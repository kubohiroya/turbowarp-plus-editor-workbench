// SPDX-License-Identifier: MPL-2.0
// A long work can be split into several SB3 files. When one ends naturally, the Kamishibai
// runtime offers the next work through the VM runtime event KAMISHIBAI_NEXT_WORK. The host starts
// that work as a child and closes this one only after the child reports that it started.
import {showNotice} from './project-notice.ts';
import {projectMode} from './project-view-mode.ts';

export const nextWorkEvent = 'KAMISHIBAI_NEXT_WORK';
export const nextWorkParameter = 'twPlusNextWork';
const startTimeout = 60000;

export interface NextWorkOffer {
    next: string;
    accept(): () => void;
}

interface Runtime {
    on(name: string, listener: (payload: unknown) => void): void;
    off(name: string, listener: (payload: unknown) => void): void;
}

interface Project {
    loadState(): {phase: string; sequence: number};
    subscribe(listener: () => void): () => void;
}

const local = (host: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(host);

/** Same rules as a launch URL: http(s), this origin (or loopback in development), no credentials, .sb3. */
export function allowedProjectURL(value: string, base: URL | string, location: URL) {
    if (typeof value !== 'string' || !URL.canParse(value, base)) return;
    const url = new URL(value, base);
    if ((url.origin !== location.origin && !(local(location.hostname) && local(url.hostname))) ||
        url.username || url.password || url.search || url.hash ||
        !/^https?:$/.test(url.protocol) || !url.pathname.endsWith('.sb3')) return;
    return url;
}

/** The next work named by an offer, resolved against the work that made it. */
export function nextWorkURL(offer: unknown, current: URL | string | undefined, location: URL) {
    if (!current || !offer || typeof offer !== 'object') return;
    const {next, accept} = offer as Partial<NextWorkOffer>;
    if (typeof next !== 'string' || typeof accept !== 'function') return;
    const url = allowedProjectURL(next, current, location);
    if (!url || url.href === new URL(current, location).href) return;
    return url;
}

/** The project URL this page was started with, if it is an allowed project URL. */
export function currentProjectURL(location: URL) {
    const values = location.searchParams.getAll('project_url');
    return values.length === 1 ? allowedProjectURL(values[0], location, location) : undefined;
}

/**
 * Report to the tab that started this one, once the next work has loaded and begun to run.
 * Returns undefined when this tab was not started as a next work.
 */
function installChild(view: Window & typeof globalThis, project: Project, runtime: Runtime) {
    const location = new URL(view.location.href);
    const token = location.searchParams.get(nextWorkParameter);
    if (!token || !/^[0-9a-f-]{36}$/u.test(token)) return;
    // Reloading this tab later must not report again.
    location.searchParams.delete(nextWorkParameter);
    view.history.replaceState(view.history.state, '', location.href);
    const channel = new view.BroadcastChannel(`tw-plus-next-work-${token}`);
    let sequence: number | undefined;
    let running = false;
    let done = false;
    const finish = (type: 'started' | 'failed') => {
        if (done) return;
        done = true;
        channel.postMessage({type});
        stop();
    };
    // Started means this tab's project loaded and its run began, in either order.
    const update = () => {
        const state = project.loadState();
        if (state.phase === 'idle') return;
        sequence ??= state.sequence;
        if (state.sequence !== sequence || state.phase === 'failed') finish('failed');
        else if (state.phase === 'loaded' && running) finish('started');
    };
    const started = () => {
        running = true;
        update();
    };
    runtime.on('PROJECT_RUN_START', started);
    const unsubscribe = project.subscribe(update);
    const stop = () => {
        runtime.off('PROJECT_RUN_START', started);
        unsubscribe();
        view.removeEventListener('pagehide', closed);
        channel.close();
    };
    const closed = () => finish('failed');
    view.addEventListener('pagehide', closed);
    update();
    return () => {
        if (!done) finish('failed');
    };
}

/**
 * In a play-mode tab, start the next work in a new tab and close this tab once the next work has
 * started. A tab that is being edited is never closed: it only shows where the next work is.
 */
export function installNextWorkTabs(doc: Document, project: Project, vm: {stopAll(): void; runtime: Runtime},
    locale: () => string, player = false) {
    const view = doc.defaultView;
    if (!view || view.top !== view) return;
    const location = new URL(view.location.href);
    if (!/^https?:$/.test(location.protocol)) return;
    const child = installChild(view, project, vm.runtime);
    const playing = player || projectMode(location.search) === 'play';
    const pending = new Set<() => void>();
    const ja = () => locale().startsWith('ja');

    const launch = (url: URL, fail: () => void) => {
        const token = view.crypto.randomUUID();
        const target = new URL(view.location.href);
        target.hash = '';
        target.searchParams.set('project_url', url.href);
        target.searchParams.set('autoplay', '1');
        target.searchParams.set(nextWorkParameter, token);
        const channel = new view.BroadcastChannel(`tw-plus-next-work-${token}`);
        let opened: Window | null = null;
        let timer: number | undefined;
        let watch: number | undefined;
        const cleanup = () => {
            view.clearTimeout(timer);
            view.clearInterval(watch);
            channel.close();
            pending.delete(cleanup);
        };
        const failed = () => {
            cleanup();
            try {opened?.close();} catch {}
            fail();
            showNotice(doc, ja() ? '次の作品を開けませんでした。' : 'Could not open the next work.', {locale: locale()});
        };
        channel.onmessage = event => {
            if (event.data?.type === 'failed') return failed();
            if (event.data?.type !== 'started') return;
            cleanup();
            // The next work runs on its own; this work ends here.
            vm.stopAll();
            view.close();
            // A tab the person opened can refuse to close: say where the story went on.
            view.setTimeout(() => {
                if (!view.closed) showNotice(doc, ja() ? '次の作品を新しいタブで始めました。このタブは閉じてかまいません。' :
                    'The next work started in a new tab. You can close this tab.', {locale: locale()});
            }, 300);
        };
        pending.add(cleanup);
        try {
            opened = view.open(target.href, '_blank');
        } catch {
            opened = null;
        }
        if (!opened) {
            // Without a recent click the browser blocks new tabs. Continue in this tab instead,
            // so the reader still needs no extra step.
            cleanup();
            target.searchParams.delete(nextWorkParameter);
            vm.stopAll();
            view.location.assign(target.href);
            return;
        }
        timer = view.setTimeout(failed, startTimeout);
        watch = view.setInterval(() => {
            if (opened?.closed) failed();
        }, 1000);
    };

    const offered = (offer: unknown) => {
        const url = nextWorkURL(offer, currentProjectURL(new URL(view.location.href)), location);
        if (!url) return;
        if (!playing) {
            // Editing: keep this tab and its unsaved changes; only point to the next work.
            const name = url.pathname.split('/').at(-1);
            const target = new URL(view.location.href);
            target.hash = '';
            target.searchParams.set('project_url', url.href);
            showNotice(doc, ja() ? `この作品の続きは ${name} です。` : `This work continues in ${name}.`, {
                locale: locale(),
                action: {label: ja() ? '新しいタブで開く' : 'Open in a new tab',
                    run: () => view.open(target.href, '_blank', 'noopener')}
            });
            return;
        }
        const fail = (offer as NextWorkOffer).accept();
        launch(url, fail);
    };
    vm.runtime.on(nextWorkEvent, offered);
    return () => {
        vm.runtime.off(nextWorkEvent, offered);
        for (const cleanup of pending) cleanup();
        child?.();
    };
}
