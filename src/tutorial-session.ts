// SPDX-License-Identifier: MPL-2.0
import {isTutorialProject} from './project-startup.ts';
import {mountTutorialChat} from './tutorial-chat.ts';
import {allowedProjectURL, currentProjectURL, nextWorkEvent, nextWorkURL, type NextWorkOffer} from './next-work.ts';

interface Project {
    loadState(): {phase: string; sequence: number};
    subscribe(listener: () => void): () => void;
}

interface ViewState {
    current(): string;
    subscribe(listener: () => void): () => void;
}

const panelKey = 'twPlusTutorialPanel';
const ended = 'tw-plus-tutorial-ended';
const failed = 'tw-plus-tutorial-failed';
const started = 'tw-plus-tutorial-started';
const next = 'tw-plus-tutorial-next';
const nextFailed = 'tw-plus-tutorial-next-failed';
const nextTimeout = 60000;

/** The player URL for one lesson SB3. */
function playerSource(lesson: URL, player: URL, lang: string) {
    const url = new URL(player);
    url.search = '';
    url.hash = '';
    url.searchParams.set('lang', lang);
    url.searchParams.set('project_url', lesson.href);
    url.searchParams.set('autoplay', '1');
    url.searchParams.set(panelKey, '1');
    return url;
}

// Use only the host's player. A project URL is never an iframe URL.
export function tutorialSource(location: URL, player: URL) {
    const read = (key: string) => {
        const values = location.searchParams.getAll(key);
        if (values.length !== 1 || !URL.canParse(values[0])) return;
        const url = new URL(values[0]);
        const local = (host: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(host);
        if ((url.origin !== location.origin && !(local(location.hostname) && local(url.hostname))) ||
            url.username || url.password ||
            !/^https?:$/.test(url.protocol) || !url.pathname.endsWith('.sb3')) return;
        return url;
    };
    const lesson = read('tutorial_url');
    const exercise = read('project_url');
    if (!lesson || !exercise || lesson.pathname === exercise.pathname ||
        player.origin !== location.origin || location.searchParams.has(panelKey)) return;
    return playerSource(lesson, player, location.searchParams.get('lang') || 'ja');
}

function endButton(doc: Document, ja: boolean) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = ja ? '講座を終了' : 'End lesson';
    button.title = ja ? '練習の実行を止め、編集内容を残します' : 'Stop practice and keep your edits';
    return button;
}

// The embed entry renders a native stage without a Workbench viewport. Reuse
// the same history and input handling once both the VM and stage are ready.
function installPlayer(doc: Document, project: Project, runtime: any, locale: string, state?: ViewState) {
    const view = doc.defaultView;
    let chat: ReturnType<typeof mountTutorialChat>;
    let stage: HTMLElement;
    const notify = (type: unknown) => view.parent.postMessage(type, view.location.origin);
    const requestNext = (url: string) => notify({type: next, url});
    const exit = () => notify(ended);
    // The panel's media query owns the split. Only replace its header while the chat can host the exit.
    const frame = view.frameElement;
    const close = endButton(doc, locale.startsWith('ja'));
    // Dispatch on the owning iframe. WebKit can report a different message source after a view switch.
    close.onclick = () => frame?.dispatchEvent(new view.Event(ended));
    const syncHeader = () => {
        if (!frame) return;
        const inline = chat?.active() &&
            view.parent.getComputedStyle(frame).getPropertyValue('--tutorial-stacked').trim() === '1';
        frame.toggleAttribute('data-chat-header', Boolean(inline));
        chat?.header.parentElement?.toggleAttribute('data-lesson-exit', Boolean(inline));
        if (!inline) close.remove();
        else if (close.parentElement !== chat.header) chat.header.append(close);
    };
    view.addEventListener('resize', syncHeader);
    // Tell the panel once this lesson is on screen and running, so a previous lesson can close.
    let running = false;
    let announced = false;
    const announce = () => {
        if (announced || !running || !stage?.isConnected) return;
        announced = true;
        notify(started);
    };
    const run = () => {
        running = true;
        announce();
    };
    runtime.on?.('PROJECT_RUN_START', run);
    // The lesson names the next lesson; the panel starts it and closes this one.
    let handOff: (() => void) | undefined;
    const offered = (offer: unknown) => {
        const location = new URL(view.location.href);
        const url = handOff ? undefined : nextWorkURL(offer, currentProjectURL(location), location);
        if (!url) return;
        handOff = (offer as NextWorkOffer).accept();
        requestNext(url.href);
    };
    runtime.on?.(nextWorkEvent, offered);
    const reply = (event: MessageEvent) => {
        if (event.source !== view.parent || event.origin !== view.location.origin) return;
        if (event.data === nextFailed && handOff) {
            const fail = handOff;
            handOff = undefined;
            fail();
        }
    };
    view.addEventListener('message', reply);
    let failedOnce = false;
    const error = () => {
        if (failedOnce) return;
        failedOnce = true;
        observer.disconnect();
        notify(failed);
    };
    const sync = () => {
        if (failedOnce || stage?.isConnected) return;
        const {phase} = project.loadState();
        if (phase === 'failed' || (phase === 'loaded' && !isTutorialProject(runtime))) {
            return error();
        }
        if (phase !== 'loaded') return;
        const next = doc.querySelector<HTMLElement>('[data-gui-stage]');
        if (!next || next === stage) return;
        chat?.dispose();
        stage = next;
        chat = mountTutorialChat(runtime, stage, locale, syncHeader, requestNext);
        if (chat) stage.dataset.tutorialPlayer = '';
        syncHeader();
        announce();
    };
    const observer = new view.MutationObserver(sync);
    observer.observe(doc.body, {childList: true, subtree: true});
    const unsubscribe = project.subscribe(sync);
    // A failed project_url download never reaches the VM loader.
    const checkView = () => { if (state?.current() === 'ERROR') error(); };
    const stopView = state?.subscribe(checkView);
    checkView();
    view.addEventListener('pagehide', exit);
    sync();
    return () => {
        view.removeEventListener('pagehide', exit);
        view.removeEventListener('resize', syncHeader);
        frame?.removeAttribute('data-chat-header');
        view.removeEventListener('message', reply);
        runtime.off?.('PROJECT_RUN_START', run);
        runtime.off?.(nextWorkEvent, offered);
        observer.disconnect();
        unsubscribe();
        stopView?.();
        chat?.dispose();
        if (stage) delete stage.dataset.tutorialPlayer;
        exit();
    };
}

export function installTutorialSession(doc: Document, playerPath: string, project: Project,
    vm: {stopAll(): void; runtime: any}, locale: string, state?: ViewState) {
    const view = doc.defaultView;
    const location = new URL(view.location.href);
    if (!/^https?:$/.test(location.protocol) || !doc.body ||
        (!location.searchParams.has('tutorial_url') && !location.searchParams.has(panelKey))) return;
    const player = new URL(playerPath, location);
    if (view.parent !== view) {
        if (location.pathname === player.pathname && location.searchParams.get(panelKey) === '1') {
            return installPlayer(doc, project, vm.runtime, locale, state);
        }
        return;
    }
    const src = tutorialSource(location, player);
    if (!src) return;
    const ja = locale.startsWith('ja');
    const app = doc.getElementById('app');
    if (!app) return;
    const panel = doc.createElement('aside');
    panel.className = 'plus-tutorial-panel';
    const heading = doc.createElement('header');
    const title = ja ? '講座の会話' : 'Lesson';
    panel.setAttribute('aria-label', title);
    const close = endButton(doc, ja);
    let frame = doc.createElement('iframe');
    frame.title = title;
    frame.src = src.href;
    // The next lesson loads hidden beside the current one and replaces it once it has started.
    let candidate: HTMLIFrameElement | undefined;
    let candidateTimer: number | undefined;
    const hint = doc.createElement('p');
    hint.textContent = ja ? '左の画面は練習作品です。緑の旗と赤い停止ボタンは、練習作品だけに効きます。' :
        'Your practice project is on the left. The green flag and stop button control only that project.';
    heading.append(title, close);
    panel.append(heading, frame, hint);
    let sequence: number;
    let closed = false;
    const observer = new view.MutationObserver(() => {
        if (!frame.isConnected) finish();
    });
    const finish = (stop = true) => {
        if (closed) return;
        closed = true;
        dropCandidate(false);
        unsubscribe();
        observer.disconnect();
        view.removeEventListener('message', message);
        frame.onload = frame.onerror = null;
        panel.remove();
        app.removeAttribute('data-tutorial-exercise');
        // A later project opened in this editor is never owned by the old lesson.
        if (stop && sequence !== undefined && project.loadState().sequence === sequence) vm.stopAll();
    };
    const dropCandidate = (tellCurrent: boolean) => {
        view.clearTimeout(candidateTimer);
        if (!candidate) return;
        candidate.onload = candidate.onerror = null;
        candidate.remove();
        candidate = undefined;
        // The current lesson returns to its title.
        if (tellCurrent) frame.contentWindow?.postMessage(nextFailed, src.origin);
    };
    const promote = () => {
        view.clearTimeout(candidateTimer);
        const old = frame;
        frame = candidate!;
        candidate = undefined;
        frame.removeAttribute('style');
        frame.removeAttribute('aria-hidden');
        frame.tabIndex = 0;
        // The next lesson has started: the previous one ends here.
        old.onload = old.onerror = null;
        old.remove();
    };
    const startNext = (value: unknown) => {
        if (candidate || frame.hidden) return;
        const exercise = currentProjectURL(location);
        const lesson = typeof value === 'string' ? allowedProjectURL(value, value, location) : undefined;
        if (!lesson || lesson.pathname === exercise?.pathname) {
            frame.contentWindow?.postMessage(nextFailed, src.origin);
            return;
        }
        const next = doc.createElement('iframe');
        next.title = title;
        next.src = playerSource(lesson, player, location.searchParams.get('lang') || 'ja').href;
        next.setAttribute('aria-hidden', 'true');
        next.tabIndex = -1;
        next.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;` +
            `left:${frame.offsetLeft}px;top:${frame.offsetTop}px;` +
            `width:${frame.offsetWidth}px;height:${frame.offsetHeight}px`;
        if (view.getComputedStyle(panel).position === 'static') panel.style.position = 'relative';
        candidate = next;
        watchLoad(next, () => dropCandidate(true));
        candidateTimer = view.setTimeout(() => dropCandidate(true), nextTimeout);
        frame.after(next);
    };
    const message = (event: MessageEvent) => {
        if (event.origin !== src.origin) return;
        if (candidate && event.source === candidate.contentWindow) {
            if (event.data === started) promote();
            else if (event.data === failed || event.data === ended) dropCandidate(true);
            return;
        }
        if (event.source !== frame.contentWindow) return;
        if (event.data === ended) finish();
        if (event.data === failed) fail();
        if (event.data?.type === next) startNext(event.data.url);
    };
    // A player that navigates away ends; one that is not the player fails.
    const watchLoad = (target: HTMLIFrameElement, failed: () => void) => {
        let loaded = false;
        target.addEventListener(ended, () => {
            if (target === frame) finish();
        });
        target.onload = () => {
            if (loaded) return target === frame ? finish() : failed();
            if (!target.contentDocument || target.contentDocument.location.pathname !== src.pathname) return failed();
            loaded = true;
        };
        target.onerror = failed;
    };
    const fail = () => {
        if (closed || frame.hidden) return;
        observer.disconnect();
        view.removeEventListener('message', message);
        frame.hidden = true;
        frame.remove();
        hint.setAttribute('role', 'alert');
        hint.textContent = ja ? '会話を開けませんでした。講座を終了して練習を続けられます。' :
            'Could not load the lesson. End the lesson to continue practising.';
        vm.stopAll();
        close.onclick = () => finish(false);
    };
    close.onclick = () => finish();
    const update = () => {
        const state = project.loadState();
        if (state.phase === 'idle') return;
        sequence ??= state.sequence;
        if (state.sequence !== sequence || state.phase === 'failed') return finish(false);
        if (state.phase !== 'loaded' || panel.isConnected) return;
        view.addEventListener('message', message);
        // Navigating away can discard a queued pagehide message.
        watchLoad(frame, fail);
        app.setAttribute('data-tutorial-exercise', '');
        doc.body.append(panel);
        observer.observe(doc.body, {childList: true});
        observer.observe(panel, {childList: true});
    };
    const unsubscribe = project.subscribe(update);
    update();
    return () => finish();
}
