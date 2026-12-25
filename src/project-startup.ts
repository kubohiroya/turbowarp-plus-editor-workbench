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

const loopback = (host: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(host);

/**
 * The host of the project a link opens, when it is not served by this site. Anyone can write such a link,
 * so opening it must not run the project. Loopback addresses count as one site during development.
 * The play and view pages (`viewer`) also accept an address relative to the page.
 */
export function outsideProjectHost(page: URL, viewer = false): string | undefined {
    const value = page.searchParams.get('project_url');
    // Without an address, a number after # names a project on the Scratch site.
    if (!value) return !viewer && /#\d/.test(page.hash) ? 'scratch.mit.edu' : undefined;
    let project: URL | undefined;
    try {
        // Read the address as the page does: the editor's loader takes one without a known scheme as a host name.
        project = new URL(viewer || /^(https?|data):/.test(value) ? value : 'https://' + value, page);
    } catch {/* An address that cannot be read is not this site's. */}
    if (project && /^https?:$/.test(project.protocol) && (project.origin === page.origin ||
        (loopback(page.hostname) && loopback(project.hostname)))) return;
    return project?.host || 'URL';
}

/**
 * The page's address with the search the editor started with. A page such as `about:blank` has no address
 * to build on, so no project can come from its site.
 */
export function startupPage(search: string, location: {href: string; hash: string}): URL {
    const query = (search || '?') + location.hash;
    try {return new URL(query, location.href);} catch {return new URL(query, 'https://page.invalid/');}
}

/** A tutorial is identified by the embedded app, even after a local Save As. */
export function isTutorialProject(runtime?: {extensionStorage?: any; targets?: {getName?(): string; name?: string}[]}): boolean {
    const storage = runtime?.extensionStorage;
    const component = storage?.kubohiroyakamishibai4?.components?.kubohiroyakamishibairuntime4 ??
        storage?.kubohiroyakamishibairuntime4;
    if (component?.artifact?.controlProfile === 'tutorial') return true;
    // Earlier Pura and Moko courses use the production profile with no navigation bindings.
    if (component?.application?.startup !== 'story' || component.artifact?.controlProfile !== 'production' ||
        Object.keys(component.artifact.resolvedKeymap ?? {}).length) return false;
    if (!Array.isArray(runtime?.targets)) return false;
    const names = new Set(runtime.targets.map(target =>
        typeof target?.getName === 'function' ? target.getName() : target?.name));
    return ['Pura', 'Moko', 'Heading'].every(name => names.has(name));
}

export interface ProjectStartupPorts {
    search: string;
    /** Set when another site serves the project: the link's autoplay is then reported here instead of run. */
    refuseAutoplay?(): void;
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
    beforePresentation?(): Promise<boolean> | undefined;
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

/**
 * The upstream embed page runs any project on load when its link has `autoplay`, whatever its value. For a project
 * from another site, ignore that until the person clicks or presses a key. The page then shows its green flag,
 * as it does without `autoplay`. The methods stay wrapped, since another owner may have wrapped them again.
 */
export function holdEmbeddedAutoplay(search: string, vm: {start(): void; greenFlag(): void},
    current: () => Event | undefined = () => globalThis.event): void {
    if (!new URLSearchParams(search).has('autoplay')) return;
    let held = true;
    const allowed = () => {
        // The event being handled: a page's script cannot make a trusted one.
        const event = current();
        if (event?.isTrusted && ['click', 'keydown', 'keyup'].includes(event.type)) held = false;
        return !held;
    };
    const {start, greenFlag} = vm;
    vm.start = () => {if (allowed()) start.call(vm);};
    vm.greenFlag = () => {if (allowed()) greenFlag.call(vm);};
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
    const present = () => {
        if (!ready()) return;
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
                if (request.autoplay && ports.refuseAutoplay) ports.refuseAutoplay();
                else if (request.autoplay) {
                    ports.vm.start();
                    ports.vm.greenFlag();
                }
            });
        });
    };
    const changed = () => {
        if (!ready() || preparing) return;
        // Mode dispatches can notify the store synchronously; do not queue playback twice.
        preparing = true;
        events.on?.('PROJECT_STOP_ALL', stop);
        const decision = ports.beforePresentation?.();
        if (decision) void decision.then(accepted => accepted ? present() : stop(), stop);
        else present();
    };
    unsubscribeLoad = ports.subscribeLoad(changed);
    unsubscribeView = ports.subscribeView(changed);
    changed();
    return stop;
}
