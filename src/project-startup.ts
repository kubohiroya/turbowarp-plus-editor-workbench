// SPDX-License-Identifier: MPL-2.0
/** Apply a link's presentation and run its first successfully loaded project once. */
export type StartupScreenMode = 'editor' | 'player' | 'fullscreen';

export function readProjectStartup(search: string): {autoplay: boolean; screen?: StartupScreenMode} {
    const query = new URLSearchParams(search);
    const autoplay = query.getAll('autoplay');
    const screen = query.getAll('screen');
    return {
        autoplay: autoplay.length === 1 && ['', '1', 'true'].includes(autoplay[0]),
        screen: screen.length === 1 && ['editor', 'player', 'fullscreen'].includes(screen[0]) ?
            screen[0] as StartupScreenMode : undefined
    };
}

export interface ProjectStartupPorts {
    search: string;
    /** The upstream embed entry already owns its autoplay callback. */
    embedded?: boolean;
    vm: {
        start(): void;
        greenFlag(): void;
        on?(event: string, listener: () => void): unknown;
        off?(event: string, listener: () => void): unknown;
        runtime?: {
            on?(event: string, listener: () => void): unknown;
            off?(event: string, listener: () => void): unknown;
        };
    };
    loadState(): {phase: string; sequence: number};
    subscribeLoad(listener: () => void): (() => void) | undefined;
    /** The host's project-state reducer, including fetch failures before VM loading. */
    viewState(): string;
    subscribeView(listener: () => void): () => void;
    setScreenMode?(mode: StartupScreenMode): void;
    nextFrame?(callback: () => void): () => void;
}

function nextFrame(callback: () => void) {
    if (typeof requestAnimationFrame === 'function') {
        const id = requestAnimationFrame(callback);
        return () => cancelAnimationFrame(id);
    }
    const id = setTimeout(callback, 16);
    return () => clearTimeout(id);
}

/** A failed, cancelled or superseded first load consumes the request, as does manual stop. */
export function installProjectStartup(ports: ProjectStartupPorts): () => void {
    const request = readProjectStartup(ports.search);
    if (ports.embedded || (!request.autoplay && !request.screen)) return () => {};
    const schedule = ports.nextFrame ?? nextFrame;
    const events = ports.vm.runtime ?? ports.vm;
    let stopped = false;
    let sequence: number | undefined;
    let preparing = false;
    let modeApplied = false;
    let cancelFrame: (() => void) | undefined;
    let unsubscribeLoad: (() => void) | undefined;
    let unsubscribeView: (() => void) | undefined;
    const stop = () => {
        if (stopped) return;
        stopped = true;
        cancelFrame?.();
        unsubscribeLoad?.();
        unsubscribeView?.();
        events.off?.('PROJECT_STOP_ALL', stop);
    };
    const ready = () => {
        if (stopped) return false;
        const load = ports.loadState();
        const view = ports.viewState();
        if (load.phase !== 'idle') sequence ??= load.sequence;
        if (load.phase === 'failed' || view === 'ERROR' ||
            (sequence !== undefined && load.sequence !== sequence)) {
            stop();
            return false;
        }
        return load.phase === 'loaded' && view.startsWith('SHOWING_');
    };
    const changed = () => {
        if (!ready() || preparing) return;
        // Mode dispatches can notify the store synchronously; do not queue playback twice.
        preparing = true;
        events.on?.('PROJECT_STOP_ALL', stop);
        if (!modeApplied && request.screen) ports.setScreenMode?.(request.screen);
        modeApplied = true;
        if (stopped) return;
        // Let the requested view commit and paint before the first green-flag blocks run.
        cancelFrame = schedule(() => {
            cancelFrame = schedule(() => {
                if (!ready()) {
                    preparing = false;
                    events.off?.('PROJECT_STOP_ALL', stop);
                    return;
                }
                stop();
                if (request.autoplay) {
                    ports.vm.start();
                    ports.vm.greenFlag();
                }
            });
        });
    };
    unsubscribeLoad = ports.subscribeLoad(changed);
    unsubscribeView = ports.subscribeView(changed);
    changed();
    return stop;
}
