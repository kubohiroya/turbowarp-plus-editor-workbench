// SPDX-License-Identifier: MPL-2.0
import {isTutorialProject} from './project-startup.ts';

type Line = {path: string; scene: string; section: string; moko: boolean; text: string; portrait: string};
type Conversation = {lines: Line[]; native: boolean};
// Docking and full screen can replace the viewport while the same story is playing.
const conversations = new WeakMap<object, Conversation>();
const portraits = new WeakMap<object, string>();
function portrait(actor): string {
    const asset = actor.getCostumes?.()[actor.currentCostume]?.asset;
    if (asset?.dataFormat !== 'png' || !asset.encodeDataURI) return '';
    if (!portraits.has(asset)) portraits.set(asset, asset.encodeDataURI());
    return portraits.get(asset);
}

export function mountTutorialChat(runtime, stage: HTMLElement, locale: string, refresh: () => void) {
    if (!isTutorialProject(runtime)) return;
    const target = runtime.getTargetForStage?.();
    const sprite = (name: string) => runtime.targets.find(t => t.getName?.() === name);
    const pura = sprite('Pura');
    const moko = sprite('Moko');
    if (!target || !pura || !moko || !sprite('Heading')) return;

    const doc = stage.ownerDocument;
    const view = doc.defaultView;
    const ja = /^ja\b/i.test(locale);
    const state: Conversation = conversations.get(target) ?? {lines: [], native: false};
    conversations.set(target, state);
    const lines = state.lines;
    const root = doc.createElement('div');
    root.className = 'plus-tutorial-chat';
    root.hidden = true;
    function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text = '') {
        const child = doc.createElement(tag);
        child.textContent = text;
        parent.append(child);
        return child;
    }
    const header = add(root, 'header');
    const title = add(header, 'strong');
    const actions = add(header, 'div');
    const toggle = add(actions, 'button');
    toggle.type = 'button';
    const help = add(actions, 'span');
    const log = add(root, 'div');
    log.setAttribute('role', 'log');
    log.setAttribute('aria-label', ja ? 'プラとモコの会話' : 'Pura and Moko');
    const intro = add(log, 'figure');
    const picture = (parent: HTMLElement, src: string) => {
        if (!src) return;
        const img = add(parent, 'img');
        img.alt = '';
        img.src = src;
    };
    picture(intro, portrait(pura));
    add(intro, 'figcaption', ja ? 'プラとモコ' : 'Pura & Moko');
    picture(intro, portrait(moko));
    const footer = add(root, 'footer');
    const hint = add(footer, 'span');
    const key = add(footer, 'kbd', 'Space');
    stage.append(root);
    const active = () => !root.hidden && !state.native;
    const mode = () => {
        root.dataset.native = String(state.native);
        toggle.textContent = state.native ? (ja ? '会話に戻る' : 'Show chat') : (ja ? 'ステージ' : 'Stage');
        refresh();
    };
    toggle.onclick = e => {
        e.stopPropagation();
        toggle.blur();
        state.native = !state.native;
        mode();
        scroll();
    };
    const scroll = () => {
        const last = log.lastElementChild as HTMLElement;
        if (last) log.scrollTop = Math.min(last.offsetTop - 8, log.scrollHeight - log.clientHeight);
    };
    const draw = (line: Line, previous?: Line) => {
        if (line.scene !== previous?.scene && line.section) add(log, 'h3', line.section);
        const row = add(log, 'article');
        row.dataset.speaker = line.moko ? 'moko' : 'pura';
        picture(row, line.portrait);
        const content = add(row, 'div');
        add(content, 'b', line.moko ? (ja ? 'モコ' : 'Moko') : (ja ? 'プラ' : 'Pura'));
        add(content, 'p', line.text);
    };
    const redraw = () => {
        log.replaceChildren(intro);
        lines.forEach((line, i) => draw(line, lines[i - 1]));
    };
    redraw();
    const report = (name: string, NAME = '') => {
        const opcode = 'kubohiroyakamishibai4_kubohiroyakamishibairuntime4__' + name;
        const value = runtime.getOpcodeFunction?.(opcode)?.({NAME}, {target});
        return typeof value === 'string' ? value : '';
    };
    // Single-unit files keep their original entry name after Save As.
    // Combined lessons prefix each scene with the current unit's identifier.
    let helpUnit = '';
    let helpLifetime: AbortController | undefined;
    const resetHelp = () => {
        helpLifetime?.abort();
        helpLifetime = undefined;
        helpUnit = '';
    };
    const updateHelp = (scene: string) => {
        const storage = runtime.extensionStorage;
        const component = storage?.kubohiroyakamishibai4?.components?.kubohiroyakamishibairuntime4 ??
            storage?.kubohiroyakamishibairuntime4;
        const entry = component?.sourceDocuments?.entryPath;
        const unit = scene.includes('__') ? scene.split('__')[0] :
            typeof entry === 'string' ? entry.match(/^([a-z0-9_-]+)\.k4\.yml$/)?.[1] : undefined;
        if (unit === helpUnit) return;
        resetHelp();
        if (!unit) return;
        helpUnit = unit;
        helpLifetime = new AbortController();
        runtime.emit?.('TW_PLUS_TUTORIAL_HELP', {
            container: help, signal: helpLifetime.signal, locale, unit,
            title: title.textContent, summary: report('storyVariableReporter', 'summary')
        });
    };
    const helpReady = () => {
        resetHelp();
        if (!root.hidden) updateHelp(report('currentSceneIdReporter'));
    };
    runtime.on('TW_PLUS_TUTORIAL_HELP_READY', helpReady);
    const hide = () => {
        if (root.hidden) return;
        root.hidden = true;
        refresh();
    };
    // Use only the speech already revealed by the running lesson, including script edits.
    const render = () => {
        const surface = stage.querySelector('[data-bubble-surface][visibility="visible"]');
        const id = surface?.getAttribute('data-bubble-surface');
        const actor = [pura, moko].find(t => id?.startsWith(t.id + ':'));
        const text = surface?.querySelector('text')?.textContent;
        if (!actor || !text) return hide();
        const path = report('currentActionPathReporter');
        if (!path) return hide();
        const paused = report('storyStatusReporter') === 'paused';
        if (!hint.textContent || key.hidden !== paused) {
            key.hidden = paused;
            hint.textContent = paused ? (ja ? 'タップで再開' : 'Tap to resume') : (ja ? 'タップで次へ' : 'Tap to continue');
        }
        const last = lines.at(-1);
        if (!root.hidden && path === last?.path && last.text === text && last.moko === (actor === moko)) return;
        const scene = report('currentSceneIdReporter');
        const section = report('storyVariableReporter', scene + '_title');
        const line = {path, scene, section, text, moko: actor === moko, portrait: portrait(actor)};
        const index = lines.findIndex(old => old.path === path);
        if (index < 0) {
            lines.push(line);
            draw(line, last);
        } else {
            lines.splice(index, lines.length - index, line);
            redraw();
        }
        title.textContent = report('storyVariableReporter', 'title') || log.getAttribute('aria-label');
        updateHelp(scene);
        if (root.hidden) {
            root.hidden = false;
            mode();
        }
        scroll();
    };
    let frame = 0;
    const schedule = () => {
        if (!frame) frame = view.requestAnimationFrame(() => {
            frame = 0;
            render();
        });
    };
    const observer = new view.MutationObserver(records => {
        if (records.some(record => !root.contains(record.target))) schedule();
    });
    observer.observe(stage, {subtree: true, childList: true, characterData: true, attributeFilter: ['visibility']});
    const resize = new view.ResizeObserver(scroll);
    resize.observe(log);
    const clear = () => {
        view.cancelAnimationFrame(frame);
        frame = 0;
        resetHelp();
        lines.length = 0;
        log.replaceChildren(intro);
        hide();
    };
    runtime.on('PROJECT_STOP_ALL', clear);
    runtime.on('PROJECT_START', clear);
    // Keep pointer taps on the real canvas so the lesson retains its own input arbitration.
    const wheel = (event: WheelEvent) => {
        if (!active() || event.ctrlKey || !event.deltaY) return;
        event.preventDefault();
        event.stopPropagation();
        log.scrollTop += event.deltaY * [1, 18, log.clientHeight][event.deltaMode];
    };
    // The native stage disables touch scrolling. A drag reads history without consuming a line.
    let drag: {id: number; y: number; top: number; moved: boolean} | undefined;
    const down = (event: PointerEvent) => {
        if (!active() || event.target !== stage.querySelector('canvas') || !event.isPrimary) return;
        drag = {id: event.pointerId, y: event.clientY, top: log.scrollTop, moved: false};
    };
    const move = (event: PointerEvent) => {
        if (drag?.id !== event.pointerId || !event.buttons || log.scrollHeight <= log.clientHeight) return;
        const dy = drag.y - event.clientY;
        if (Math.abs(dy) > 7) drag.moved = true;
        if (drag.moved) log.scrollTop = drag.top + dy;
    };
    const up = (event: PointerEvent) => {
        if (drag?.id !== event.pointerId) return;
        if (drag.moved && event.type === 'pointerup') event.stopPropagation();
        drag = undefined;
        schedule();
    };
    stage.addEventListener('pointerdown', down, true);
    stage.addEventListener('pointermove', move, true);
    stage.addEventListener('pointerup', up, true);
    stage.addEventListener('pointercancel', up, true);
    stage.addEventListener('wheel', wheel, {capture: true, passive: false});
    schedule();
    return {
        active,
        dispose() {
            view.cancelAnimationFrame(frame);
            observer.disconnect();
            resize.disconnect();
            resetHelp();
            runtime.off('TW_PLUS_TUTORIAL_HELP_READY', helpReady);
            runtime.off('PROJECT_STOP_ALL', clear);
            runtime.off('PROJECT_START', clear);
            stage.removeEventListener('pointerdown', down, true);
            stage.removeEventListener('pointermove', move, true);
            stage.removeEventListener('pointerup', up, true);
            stage.removeEventListener('pointercancel', up, true);
            stage.removeEventListener('wheel', wheel, true);
            root.remove();
        }
    };
}
