// SPDX-License-Identifier: MPL-2.0
import {isTutorialProject} from './project-startup.ts';
import {mountTutorialChat} from './tutorial-chat.ts';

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
    const url = new URL(player);
    url.search = '';
    url.hash = '';
    url.searchParams.set('lang', location.searchParams.get('lang') || 'ja');
    url.searchParams.set('project_url', lesson.href);
    url.searchParams.set('autoplay', '1');
    url.searchParams.set(panelKey, '1');
    return url;
}

// The embed entry renders a native stage without a Workbench viewport. Reuse
// the same history and input handling once both the VM and stage are ready.
function installPlayer(doc: Document, project: Project, runtime: any, locale: string, state?: ViewState) {
    const view = doc.defaultView;
    let chat: ReturnType<typeof mountTutorialChat>;
    let stage: HTMLElement;
    const notify = (type: string) => view.parent.postMessage(type, view.location.origin);
    const exit = () => notify(ended);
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
        chat = mountTutorialChat(runtime, stage, locale, () => {});
        if (chat) stage.dataset.tutorialPlayer = '';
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
    const title = ja ? '① 講座の会話' : '① Lesson';
    panel.setAttribute('aria-label', title);
    const close = doc.createElement('button');
    close.type = 'button';
    close.textContent = ja ? '講座を終了' : 'End lesson';
    close.title = ja ? '練習の実行を止め、編集内容を残します' : 'Stop practice and keep your edits';
    const frame = doc.createElement('iframe');
    frame.title = title;
    frame.src = src.href;
    const hint = doc.createElement('p');
    hint.textContent = ja ? '②は編集中の作品です。緑の旗と赤い停止ボタンは②だけに効きます。' :
        '② is your project. The green flag and stop button control only your project.';
    heading.append(title, close);
    panel.append(heading, frame, hint);
    let sequence: number;
    let closed = false;
    let playerLoaded = false;
    const observer = new view.MutationObserver(() => {
        if (!frame.isConnected) finish();
    });
    const finish = (stop = true) => {
        if (closed) return;
        closed = true;
        unsubscribe();
        observer.disconnect();
        view.removeEventListener('message', message);
        frame.onload = frame.onerror = null;
        panel.remove();
        app.removeAttribute('data-tutorial-exercise');
        // A later project opened in this editor is never owned by the old lesson.
        if (stop && sequence !== undefined && project.loadState().sequence === sequence) vm.stopAll();
    };
    const message = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow || event.origin !== src.origin) return;
        if (event.data === ended) finish();
        if (event.data === failed) fail();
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
        frame.onload = () => {
            if (playerLoaded) return finish();
            if (!frame.contentDocument || frame.contentDocument.location.pathname !== src.pathname) return fail();
            playerLoaded = true;
        };
        frame.onerror = fail;
        app.setAttribute('data-tutorial-exercise', '');
        doc.body.append(panel);
        observer.observe(doc.body, {childList: true});
        observer.observe(panel, {childList: true});
    };
    const unsubscribe = project.subscribe(update);
    update();
    return () => finish();
}
