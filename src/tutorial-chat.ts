// SPDX-License-Identifier: MPL-2.0
import type {VariablePanel} from './variable-panel.ts';
import {storedStage} from './stage-runtime.ts';
import {isMap, isScalar, isSeq, parseDocument} from 'yaml';
import {appendChatRuns, createTutorialFigures, type ChatFigure, type ChatRun, type FigureSource} from './tutorial-figure.ts';

type Speaker = {target: string; name: string; side: 'left' | 'right'};
type Line = {path: string; scene: string; section: string; speaker: Speaker; text: string; portrait: string; runs?: readonly ChatRun[]; figure?: ChatFigure;
    unit?: string; unitTitle?: string; stamp?: boolean};

// The runtime reports action paths, including setup and waits. Index only dialogue,
// in source order, without expanding aliases or retaining unrevealed speech.
function speechPositions(source: string) {
    const positions = new Map<string, number>();
    const waits = new Set<string>();
    try {
        const document = parseDocument(source, {logLevel: 'silent'});
        const scenes = document.get('scenes');
        if (document.errors.length || !isMap(scenes)) return;
        for (const {key, value} of scenes.items) {
            if (!isScalar(key) || typeof key.value !== 'string' || !isSeq(value)) return;
            const id = key.value.replaceAll('~', '~0').replaceAll('/', '~1');
            for (const [index, action] of value.items.entries()) {
                if (!isMap(action)) return;
                const command = action.items[0]?.key;
                if (isScalar(command) && command.value === 'broadcastMessageAndWait') {
                    waits.add(`/scenes/${id}/actions/${index}`);
                }
                if (isScalar(command) && typeof command.value === 'string' && command.value.endsWith('.say')) {
                    positions.set(`/scenes/${id}/actions/${index}`, positions.size + 1);
                }
            }
        }
        return {positions, waits};
    } catch {
        // Optional progress must never prevent playback.
        return;
    }
}

function isSpeaker(value: unknown): value is Speaker {
    const s = value as Speaker;
    return typeof s?.target === 'string' && !!s.target && typeof s.name === 'string' && !!s.name &&
        (s.side === 'left' || s.side === 'right');
}

// Only accept identifiers. Project data must not supply a destination URL.
function lessonDestinations(navigation: {course?: unknown; next?: unknown}, ja: boolean) {
    // Projects saved before the guide repository moved still carry the old slug.
    const course = navigation?.course === 'intro' ? 'editor' : navigation?.course;
    if (typeof course !== 'string' || !/^[a-z0-9-]+$/.test(course)) return;
    const root = new URL(`https://kubohiroya.github.io/turbowarp-plus-guides-${course}/`);
    const catalog = new URL('talk-lessons/index.html', root);
    const id = navigation.next;
    if (id === null) return {catalog};
    if (typeof id !== 'string' || !/^[a-z0-9_-]+$/.test(id)) return;
    const project = new URL(`work/${id}-4.0.sb3`, root).href;
    const next = new URL('/turbowarp-plus-editor/editor.html', root);
    next.search = new URLSearchParams({lang: ja ? 'ja' : 'en', autoplay: '1', screen: 'editor',
        project_url: project}).toString();
    return {catalog, next, project};
}

type Conversation = {lines: Line[]; native: boolean; variables?: boolean; popout?: boolean; cue?: {path: string; point: unknown}};
// Docking and full screen can replace the viewport while the same story is playing.
const conversations = new WeakMap<object, Conversation>();
const portraits = new WeakMap<object, string>();
// Kamishibai's setSkin swaps the drawn skin without changing currentCostume.
// Prefer the costume whose skin is on screen, so expression changes are seen.
function shownCostume(actor) {
    const costumes = actor.getCostumes?.() ?? [];
    const skin = actor.runtime?.renderer?._allDrawables?.[actor.drawableID]?.skin?.id;
    return (skin !== undefined && costumes.find(costume => costume?.skinId === skin)) || costumes[actor.currentCostume];
}
function portrait(actor): string {
    const asset = shownCostume(actor)?.asset;
    // An <img> never runs scripts or loads outside files from an SVG, so it is as safe as a PNG.
    if (!['png', 'svg'].includes(asset?.dataFormat) || !asset.encodeDataURI) return '';
    if (!portraits.has(asset)) portraits.set(asset, asset.encodeDataURI());
    return portraits.get(asset);
}

export function mountTutorialChat(runtime, stage: HTMLElement, locale: string, refresh: () => void,
    onNextLesson?: (project: string) => void, toolbarHost?: HTMLElement, variables?: VariablePanel) {
    const config = storedStage(runtime).presentation as Record<string, any> | undefined;
    if (config?.layout !== 'chat' || !Array.isArray(config.speakers) || !config.speakers.length ||
        !config.speakers.every(isSpeaker) || (config.history !== undefined && typeof config.history !== 'boolean')) return;
    const target = runtime.getTargetForStage();
    const speakers = (config.speakers as Speaker[]).map(speaker => ({
        speaker, actor: runtime.targets.find(t => t.isOriginal !== false && t.getName?.() === speaker.target)
    }));
    if (speakers.some(s => !s.actor) || new Set(speakers.map(s => s.actor)).size !== speakers.length) return;
    const caption = typeof config.chatTitle === 'string' && config.chatTitle ||
        speakers.map(s => s.speaker.name).join(' · ');

    const doc = stage.ownerDocument;
    const view = doc.defaultView;
    const ja = /^ja\b/i.test(locale);
    const figures = createTutorialFigures(doc, ja);
    let source: FigureSource | undefined = runtime.kamishibaiChatPresentation;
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
    const heading = add(header, 'strong');
    const title = add(heading, 'span');
    const progress = add(heading, 'span');
    let indexedSource: string | undefined;
    let scriptIndex: ReturnType<typeof speechPositions>;
    const actions = add(header, 'div');
    const toggle = add(actions, 'button');
    toggle.type = 'button';
    if (toolbarHost) {
        actions.className = 'plus-tutorial-toolbar';
        actions.hidden = true;
        actions.dataset.kamishibaiKeymapIgnore = '';
        toolbarHost.append(actions);
    }
    // Shows the values of the exercise apart from its stage, when the lesson has chosen variables for the panel.
    const values = variables && add(actions, 'button', ja ? '変数' : 'Variables');
    if (values) {
        values.type = 'button';
        values.hidden = !variables.hasVariables();
    }
    const help = add(actions, 'span');
    // Only lessons with an explicit practice binding can request an editor overlay.
    const practices = config.guidePractices;
    const left = speakers.find(s => s.speaker.side === 'left');
    const right = speakers.find(s => s.speaker.side === 'right');
    const popout = practices && speakers.length === 2 && left && right ? add(actions, 'label') : null;
    if (popout) {
        popout.hidden = true;
        const checkbox = add(popout, 'input');
        checkbox.type = 'checkbox';
        // A course can opt in. Keep an explicit opt-out across same-tab lesson changes.
        const preference = 'tw-plus-tutorial-popout-disabled';
        const automatic = config.guideAutoPopout === true;
        if (automatic && state.popout === undefined) {
            state.popout = true;
            try {state.popout = view.sessionStorage.getItem(preference) !== '1';} catch { /* Storage may be unavailable. */ }
        }
        checkbox.checked = !!state.popout;
        checkbox.onchange = () => {
            state.popout = checkbox.checked;
            if (automatic) {
                try {
                    if (checkbox.checked) view.sessionStorage.removeItem(preference);
                    else view.sessionStorage.setItem(preference, '1');
                } catch { /* The conversation still remembers the choice. */ }
            }
            syncPoint();
        };
        const prefix = ja ? 'とびだす' : 'Pop-out ';
        const noun = ja ? 'ガイド' : 'guide';
        const label = prefix + noun;
        popout.title = label;
        checkbox.setAttribute('aria-label', label);
        const caption = add(popout, 'span');
        add(caption, 'span', prefix);
        caption.append(noun);
    }
    const log = add(root, 'div');
    log.setAttribute('role', 'log');
    log.setAttribute('aria-label', caption);
    const intro = add(log, 'figure');
    const picture = (parent: HTMLElement, src: string) => {
        if (!src) return;
        const img = add(parent, 'img');
        img.alt = '';
        img.src = src;
    };
    if (left) picture(intro, portrait(left.actor));
    add(intro, 'figcaption', caption);
    if (right) picture(intro, portrait(right.actor));
    const list = add(root, 'section');
    list.className = 'plus-tutorial-variables';
    list.hidden = true;
    list.setAttribute('aria-label', ja ? '変数一覧' : 'Variable list');
    let releaseList: (() => void) | undefined;
    const footer = add(root, 'footer');
    const hint = add(footer, 'span');
    // Space pauses the story; the right arrow moves to the next line.
    const key = add(footer, 'kbd', '→');
    const destinations = lessonDestinations(config.lessonNavigation, ja);
    // Every lesson can be read again from its last line; the next lesson and the course top need their addresses.
    const navigation = add(footer, 'nav');
    {
        navigation.hidden = true;
        navigation.setAttribute('aria-label', ja ? '単元の移動' : 'Lesson navigation');
        navigation.dataset.kamishibaiKeymapIgnore = '';
        const action = (label: string, title: string, activate: () => void, primary = false) => {
            const button = add(navigation, 'button', label);
            button.type = 'button';
            button.title = title;
            if (primary) button.dataset.primary = '';
            button.onclick = event => {
                event.stopPropagation();
                activate();
            };
        };
        // The green flag stops the story and clears this history on PROJECT_START.
        action(ja ? 'この単元の最初に戻る' : 'Restart this lesson',
            ja ? '最初のセリフからやり直す' : 'Play again from the first line', () => runtime.greenFlag?.());
        if (destinations?.next) {
            action(ja ? '次の単元を開く' : 'Open the next lesson', ja ? 'このタブで開く' : 'Open in this tab', () => {
                if (onNextLesson) onNextLesson(destinations.project);
                else view.open(destinations.next.href, '_self');
            }, true);
        }
        if (destinations) action(ja ? 'この講座のトップに戻る' : 'Back to the course top', ja ? '新しいタブで開く' : 'Open in a new tab',
            () => view.open(destinations.catalog.href, '_blank', 'noopener,noreferrer'), !destinations.next);
    }
    stage.append(root);
    const active = () => !root.hidden && !state.native;
    const listed = () => !!state.variables && !root.hidden && !!variables?.hasVariables();
    const syncList = () => {
        const shown = listed();
        list.hidden = !shown;
        root.toggleAttribute('data-variables', shown);
        if (shown) {
            releaseList ??= variables!.embed(list, () => {
                // The user opened the panel in the drawer, a tab or a window.
                releaseList = undefined;
                state.variables = false;
                mode();
            });
        } else {
            releaseList?.();
            releaseList = undefined;
        }
    };
    // The stylesheet reads these marks. A `:has()` rule on the stage or its frame would make the browser check every block
    // of the editor whenever anything is added.
    const showActions = (shown: boolean) => {
        if (!toolbarHost) return;
        actions.hidden = !shown;
        toolbarHost.closest('[data-plus-stage-frame]')?.toggleAttribute('data-plus-lesson-toolbar', shown);
    };
    const markChat = () => {stage.toggleAttribute('data-plus-lesson-chat', active());};
    const mode = () => {
        showActions(!root.hidden);
        root.dataset.native = String(state.native);
        markChat();
        syncList();
        const back = ja ? '会話に戻る' : 'Show chat';
        const stageLabel = ja ? 'ステージ' : 'Stage';
        toggle.textContent = state.native ? back : stageLabel;
        if (values) {
            values.hidden = !variables!.hasVariables();
            values.textContent = listed() ? back : ja ? '変数' : 'Variables';
        }
        refresh();
    };
    toggle.onclick = e => {
        e.stopPropagation();
        toggle.blur();
        figures.close();
        state.native = !state.native;
        state.variables = false;
        mode();
        syncPoint();
        scroll();
    };
    if (values) values.onclick = event => {
        event.stopPropagation();
        values.blur();
        figures.close();
        // The user has it beside the lesson already.
        if (variables!.mode()) return variables!.show();
        state.variables = !listed();
        state.native = false;
        mode();
        syncPoint();
        scroll();
    };
    const stopVariables = variables?.subscribe(() => {if (!root.hidden) mode();});
    const scroll = () => {
        const last = log.lastElementChild as HTMLElement;
        if (last) log.scrollTop = Math.min(last.offsetTop - 8, log.scrollHeight - log.clientHeight);
    };
    // The SVG arrives after the initial scroll, without resizing the log viewport.
    log.addEventListener('load', event => {
        if (active() && event.target instanceof view.HTMLImageElement && event.target.closest('.plus-tutorial-figure')) scroll();
    }, true);
    const draw = (line: Line, previous?: Line) => {
        // Mark where the story enters another unit, as the stage heading does.
        if (line.unit && line.unitTitle && (line.unit !== previous?.unit || line.unitTitle !== previous?.unitTitle)) {
            if (previous) add(log, 'hr');
            add(log, 'h2', line.unitTitle);
        }
        if (line.scene !== previous?.scene && line.section) add(log, 'h3', line.section);
        const row = add(log, 'article');
        row.dataset.side = line.speaker.side;
        picture(row, line.portrait);
        const content = add(row, 'div');
        add(content, 'b', line.speaker.name);
        const p = add(content, 'p');
        if (line.runs) appendChatRuns(p, line.runs); else p.textContent = line.text;
        if (line.figure && source) {
            content.className = 'plus-tutorial-with-figure';
            figures.append(content, line.figure, source);
        }
        // A changed expression is shown once, as a sticker below the speech.
        if (line.stamp && line.portrait) {
            const stamp = add(content, 'img');
            stamp.className = 'plus-tutorial-stamp';
            stamp.alt = ja ? line.speaker.name + 'の表情' : line.speaker.name + "'s expression";
            stamp.src = line.portrait;
        }
    };
    const redraw = () => {
        log.replaceChildren(intro);
        lines.forEach((line, i) => draw(line, lines[i - 1]));
        figures.releaseUnused(new Set(lines.flatMap(line => line.figure ? [line.figure.asset] : [])));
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
    let pointing: AbortController | undefined;
    function clearPoint() {
        pointing?.abort();
        pointing = undefined;
        root.removeAttribute('data-popout');
    }
    function syncPoint() {
        if (!popout) return;
        clearPoint();
        const practice = Object.hasOwn(practices, helpUnit) && practices[helpUnit];
        popout.hidden = !practice;
        const line = lines.at(-1);
        if (!practice || !state.popout || !active() || listed() || !line || state.cue?.path !== line.path) return;
        pointing = new AbortController();
        const {signal} = pointing;
        runtime.emit?.('TW_PLUS_TUTORIAL_POINT', {
            point: state.cue.point, practice, signal, text: line.text,
            origin: () => log.getBoundingClientRect(),
            onSpeechVisible(visible: boolean) {
                if (!signal.aborted) root.toggleAttribute('data-popout', visible);
            },
            actors: [left.actor.id, right.actor.id], speaker: line.speaker.side
        });
    }
    const cue = (event: {path: string; point: unknown} | null) => {
        state.cue = event || undefined;
        syncPoint();
    };
    if (popout) runtime.on('KAMISHIBAI_GUIDE_POINT', cue);
    const resetHelp = () => {
        helpLifetime?.abort();
        helpLifetime = undefined;
        helpUnit = '';
    };
    const storyComponent = () => {
        const storage = runtime.extensionStorage;
        return storage?.kubohiroyakamishibai4?.components?.kubohiroyakamishibairuntime4 ??
            storage?.kubohiroyakamishibairuntime4;
    };
    const unitOf = (scene: string) => {
        const entry = storyComponent()?.sourceDocuments?.entryPath;
        return scene.includes('__') ? scene.split('__')[0] :
            typeof entry === 'string' ? entry.match(/^([a-z0-9_-]+)\.k4\.yml$/)?.[1] : undefined;
    };
    // Combined lessons keep each unit's title as `<unit>__title`; a single unit uses `title`.
    const unitTitleOf = (scene: string, unit: string | undefined) => scene.includes('__') ?
        (unit ? report('storyVariableReporter', unit + '__title') : '') : report('storyVariableReporter', 'title');
    const updateHelp = (scene: string) => {
        const unit = unitOf(scene);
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
        syncPoint();
    };
    runtime.on('TW_PLUS_TUTORIAL_HELP_READY', helpReady);
    // Kamishibai 4.0.109-4.0.124 returns to its title menu after the story. Once the lesson's
    // last line is read, keep the conversation over that menu so it cannot restart the story.
    const covered = new Set<HTMLElement>();
    const cover = (ended: boolean) => {
        root.toggleAttribute('data-ended', ended);
        toggle.hidden = ended;
        if (values) values.hidden = ended || !variables!.hasVariables();
        if (ended && state.variables) {
            state.variables = false;
            syncList();
        }
        showActions(!ended && !root.hidden);
        const menus = ended ? stage.querySelectorAll<HTMLElement>(
            '[data-dsl4-title-controls], [data-turbowarp-app-shell-title-controls]') : [];
        for (const menu of menus) {
            if (covered.has(menu) || menu.inert) continue;
            menu.inert = true;
            covered.add(menu);
        }
        if (ended) return;
        for (const menu of covered) menu.inert = false;
        covered.clear();
    };
    const hide = () => {
        clearPoint();
        cover(false);
        if (root.hidden) return;
        root.hidden = true;
        markChat();
        syncList();
        showActions(false);
        refresh();
    };
    // Use only the speech already revealed by the running lesson, including script edits.
    const render = () => {
        const surface = stage.querySelector('[data-bubble-surface][visibility="visible"]');
        const id = surface?.getAttribute('data-bubble-surface');
        const current = speakers.find(s => id?.startsWith(s.actor.id + ':'));
        const path = report('currentActionPathReporter');
        const nextSource = runtime.kamishibaiChatPresentation;
        if (source !== nextSource) {
            figures.clear();
            source = nextSource;
            lines.length = 0;
            redraw();
        }
        const snapshot = nextSource?.getSnapshot?.();
        const speech = snapshot?.path === path && snapshot.actor === current?.actor.id ? snapshot : undefined;
        const runs: readonly ChatRun[] | undefined = speech?.runs;
        const text = runs ? runs.map(run => run.type === 'ruby' ? run.base : run.text).join('') : surface?.querySelector('text')?.textContent;
        // The bubble disappears during a guide's blocking broadcast. Keep the
        // revealed lines, without exposing the next speech or replaying its cue.
        if (lines.length && scriptIndex?.waits.has(path) &&
            ['running', 'paused'].includes(report('storyStatusReporter'))) {
            root.setAttribute('data-practice', '');
            clearPoint();
            cover(false);
            key.hidden = true;
            hint.textContent = ja ? '案内に沿って操作すると続きます' : 'Follow the instructions to continue';
            if (root.hidden) {
                root.hidden = false;
                mode();
            }
            return;
        }
        if (!current || !text || !path) {
            // Keep the last speech and actions available after a final stage tap.
            if (!navigation.hidden && lines.length &&
                ['finished', 'title', 'idle', 'stopped'].includes(report('storyStatusReporter'))) {
                clearPoint();
                if (state.native) {
                    state.native = false;
                    mode();
                }
                cover(true);
                if (root.hidden) {
                    root.hidden = false;
                    mode();
                }
                return;
            }
            return hide();
        }
        cover(false);
        const {actor, speaker} = current;
        const paused = report('storyStatusReporter') === 'paused';
        if (!hint.textContent || key.hidden !== paused || root.hasAttribute('data-practice')) {
            root.removeAttribute('data-practice');
            key.hidden = paused;
            hint.textContent = paused ? (ja ? 'タップで再開' : 'Tap to resume') : (ja ? 'タップで次へ' : 'Tap to continue');
        }
        const last = lines.at(-1);
        if (!root.hidden && path === last?.path && last.text === text && last.speaker.target === speaker.target &&
            JSON.stringify(last.runs) === JSON.stringify(runs) && JSON.stringify(last.figure) === JSON.stringify(speech?.figure)) return;
        const scene = report('currentSceneIdReporter');
        const section = report('storyVariableReporter', scene + '_title');
        const unit = unitOf(scene);
        const unitTitle = unitTitleOf(scene, unit);
        const index = config.history === false ? 0 : lines.findIndex(old => old.path === path);
        const face = portrait(actor);
        const before = (index < 0 ? lines : lines.slice(0, index)).findLast(old => old.speaker.target === speaker.target);
        const line: Line = {path, scene, section, text, speaker, portrait: face, runs, figure: speech?.figure, unit, unitTitle,
            stamp: !!face && !!before?.portrait && before.portrait !== face};
        if (index < 0) {
            lines.push(line);
            draw(line, last);
        } else {
            lines.splice(index, lines.length - index, line);
            redraw();
        }
        title.textContent = unitTitle || report('storyVariableReporter', 'title') || log.getAttribute('aria-label');
        const component = storyComponent();
        const script = component?.artifact?.controlProfile === 'tutorial' ? component.source?.text : undefined;
        if (script !== indexedSource) {
            indexedSource = script;
            scriptIndex = typeof script === 'string' ? speechPositions(script) : undefined;
        }
        const positions = scriptIndex?.positions;
        const number = positions?.get(path);
        progress.textContent = number ? `(${number}/${positions.size})` : '';
        navigation.hidden = !number || number !== positions.size;
        footer.toggleAttribute('data-lesson-end', !navigation.hidden);
        updateHelp(scene);
        if (root.hidden) {
            root.hidden = false;
            mode();
        }
        syncPoint();
        scroll();
    };
    let frame = 0;
    const schedule = () => {
        if (!frame) frame = view.requestAnimationFrame(() => {
            frame = 0;
            render();
        });
    };
    runtime.on('KAMISHIBAI_CHAT_PRESENTATION', schedule);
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
        figures.clear();
        state.cue = undefined;
        lines.length = 0;
        log.replaceChildren(intro);
        hide();
    };
    runtime.on('PROJECT_STOP_ALL', clear);
    runtime.on('PROJECT_START', clear);
    // Keep pointer taps on the real canvas so the lesson retains its own input arbitration.
    const wheel = (event: WheelEvent) => {
        if (!active() || listed() || event.ctrlKey || !event.deltaY) return;
        event.preventDefault();
        event.stopPropagation();
        log.scrollTop += event.deltaY * [1, 18, log.clientHeight][event.deltaMode];
    };
    // The native stage disables touch scrolling. A drag reads history without consuming a line.
    let drag: {id: number; y: number; top: number; moved: boolean} | undefined;
    const down = (event: PointerEvent) => {
        if (!active() || listed() || event.target !== stage.querySelector('canvas') || !event.isPrimary) return;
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
        header,
        dispose() {
            figures.dispose();
            stopVariables?.();
            releaseList?.();
            runtime.off('KAMISHIBAI_CHAT_PRESENTATION', schedule);
            clearPoint();
            cover(false);
            if (popout) runtime.off('KAMISHIBAI_GUIDE_POINT', cue);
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
            showActions(false);
            if (toolbarHost) actions.remove();
            root.remove();
            stage.removeAttribute('data-plus-lesson-chat');
        }
    };
}
