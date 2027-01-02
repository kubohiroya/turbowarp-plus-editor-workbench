// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import type {VariablePanel} from '../src/variable-panel.ts';
import {mountTutorialChat} from '../src/tutorial-chat.ts';

function fixture() {
    const config = {layout: 'chat', history: true, chatTitle: 'プラとモコ', speakers: [
        {target: 'Pura', name: 'プラ', side: 'left'}, {target: 'Moko', name: 'モコ', side: 'right'}
    ]};
    const {window} = new JSDOM('<main><svg></svg></main>', {pretendToBeVisual: true});
    window.ResizeObserver = class {observe() {} disconnect() {}};
    const stage = window.document.querySelector('main');
    const target = {};
    const content = {title: '章題', first_title: '動機', second_title: '使い方'};
    let scene = 'first';
    let path = '';
    const runtime = Object.assign(new EventEmitter(), {
        getTargetForStage: () => target,
        findProjectOptionsComment: () => ({text: JSON.stringify({plusPresentation: config}) + ' // _twconfig_'}),
        targets: ['Pura', 'Moko', 'Heading'].map(id => ({id, getName: () => id})),
        extensionStorage: {kubohiroyakamishibairuntime4: {artifact: {controlProfile: 'tutorial'}}},
        getOpcodeFunction(opcode) {
            if (opcode.endsWith('__currentActionPathReporter')) return () => path;
            if (opcode.endsWith('__currentSceneIdReporter')) return () => scene;
            if (opcode.endsWith('__storyVariableReporter')) return ({NAME}) => content[NAME];
        }
    });
    const mount = (onNextLesson?: (project: string) => void, variables?: VariablePanel) =>
        mountTutorialChat(runtime, stage, 'ja', () => {}, onNextLesson, undefined, variables);
    const frame = () => new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()));
    const speak = async (speaker, section, id, text) => {
        scene = section;
        path = '/scenes/' + scene + '/actions/' + id;
        const svg = stage.querySelector('svg');
        svg.innerHTML = '<g visibility="visible" data-bubble-surface="' + speaker + ':0"><text/></g>';
        svg.querySelector('text').textContent = text;
        await Promise.resolve();
        await frame();
    };
    return {stage, runtime, mount, speak, frame, content, config};
}

test('neither a tutorial profile nor matching sprite names select chat', () => {
    const {mount, runtime, stage, config} = fixture();
    config.layout = 'stage';
    assert.equal(mount(), undefined);
    config.layout = 'chat';
    config.speakers[0].side = 'unknown';
    assert.equal(mount(), undefined);
    runtime.findProjectOptionsComment = () => ({text:'{} // _twconfig_'});
    assert.equal(mount(), undefined);
    runtime.findProjectOptionsComment = () => ({text:'broken // _twconfig_'});
    assert.equal(mount(), undefined);
    assert.equal(stage.querySelector('[role=log]'), null);
});

test('a lesson with chosen variables shows them in place of the conversation', async () => {
    const {mount, stage, speak} = fixture();
    let has = false;
    let listener = () => {};
    let taken: (() => void) | undefined;
    let elsewhere: 'drawer' | null = null;
    const calls: string[] = [];
    const variables = {
        hasVariables: () => has, mode: () => elsewhere, show: () => calls.push('show'),
        subscribe(value) {listener = value; return () => {};},
        embed(parent, onTaken) {
            parent.textContent = '得点 5';
            taken = onTaken;
            return () => {calls.push('release'); parent.textContent = '';};
        }
    } as unknown as VariablePanel;
    const chat = mount(undefined, variables);
    await speak('Moko', 'first', 1, 'こんにちは');
    const root = stage.querySelector<HTMLElement>('.plus-tutorial-chat')!;
    const [stageButton, button] = [...stage.querySelectorAll<HTMLButtonElement>('header button')];
    const list = stage.querySelector<HTMLElement>('.plus-tutorial-variables')!;
    assert.ok(button.hidden, 'without variables there is nothing to show');
    has = true;
    listener();
    assert.deepEqual([button.hidden, button.textContent], [false, '変数']);
    button.click();
    assert.equal(list.textContent, '得点 5');
    assert.ok(root.hasAttribute('data-variables') && !list.hidden && chat.active());
    assert.deepEqual([stageButton.textContent, button.textContent], ['ステージ', '会話に戻る']);
    stageButton.click();
    assert.ok(list.hidden && !chat.active(), 'the stage takes the place of the variables');
    assert.deepEqual([stageButton.textContent, button.textContent], ['会話に戻る', '変数']);
    button.click();
    assert.ok(!list.hidden && chat.active());
    button.click();
    assert.ok(list.hidden && chat.active(), 'back in the conversation');
    assert.deepEqual(calls, ['release', 'release']);
    // Opened in the drawer from the Panels menu, the variables leave the lesson, and the button brings them forward.
    button.click();
    elsewhere = 'drawer';
    taken!();
    assert.ok(list.hidden);
    button.click();
    assert.ok(list.hidden);
    assert.deepEqual(calls, ['release', 'release', 'show']);
    chat.dispose();
});

test('the footer names the key that moves to the next line, and hides it while paused', async () => {
    const {mount, runtime, stage, speak} = fixture();
    let status = 'running';
    const find = runtime.getOpcodeFunction;
    runtime.getOpcodeFunction = opcode => opcode.endsWith('__storyStatusReporter') ? () => status : find(opcode);
    const chat = mount();
    await speak('Moko', 'first', 0, '質問');
    const footer = stage.querySelector('footer');
    const key = footer.querySelector('kbd');
    // Space pauses the story, so it must not be shown as the way to continue.
    assert.equal(key.textContent, '→');
    assert.equal(key.hidden, false);
    assert.equal(footer.querySelector('span').textContent, 'タップで次へ');
    status = 'paused';
    await speak('Moko', 'first', 0, '質問');
    assert.equal(key.hidden, true);
    assert.equal(footer.querySelector('span').textContent, 'タップで再開');
    chat.dispose();
});

test('any cast can use chat without a heading, profile or history', async () => {
    const {mount, runtime, stage, speak, config} = fixture();
    runtime.targets = ['Ren', 'Sora'].map(id => ({id, getName: () => id}));
    runtime.extensionStorage = {};
    Object.assign(config, {history: false, chatTitle:'友だち', speakers: [
        {target:'Ren', name:'レン', side:'right'}, {target:'Sora', name:'そら', side:'left'}
    ]});
    const chat = mount();
    await speak('Ren', 'first', 1, 'こんにちは');
    assert.equal(stage.querySelector('article').dataset.side, 'right');
    assert.equal(stage.querySelector('figcaption').textContent, '友だち');
    await speak('Sora', 'first', 2, 'やあ');
    assert.equal(stage.querySelectorAll('article').length, 1);
    assert.equal(stage.querySelector('article b').textContent, 'そら');
    assert.equal(stage.querySelector('article').dataset.side, 'left');
    chat.dispose();
});

test('chat follows live speech, steps back, survives docking and releases listeners', async () => {
    const {mount, runtime, stage, speak, frame} = fixture();
    const chat = mount();
    const texts = () => [...stage.querySelectorAll('article p')].map(p => p.textContent);
    await speak('Moko', 'first', 1, '質問');
    await speak('Moko', 'first', 1, '質問です');
    assert.deepEqual(texts(), ['質問です']);
    assert.equal(stage.querySelector('strong').textContent, '章題');
    assert.equal(stage.querySelector('article').dataset.side, 'right');
    await speak('Pura', 'first', 2, '<答え>');
    await speak('Pura', 'second', 1, '練習');
    assert.deepEqual(texts(), ['質問です', '<答え>', '練習']);
    assert.deepEqual([...stage.querySelectorAll('h3')].map(h => h.textContent), ['動機', '使い方']);
    await speak('Pura', 'first', 2, '<答え>');
    assert.deepEqual(texts(), ['質問です', '<答え>']);
    stage.querySelector('button').click();
    assert.equal(chat.active(), false);
    chat.dispose();
    const restored = mount();
    await frame();
    assert.equal(restored.active(), false);
    stage.querySelector('button').click();
    assert.equal(restored.active(), true);
    assert.deepEqual(texts(), ['質問です', '<答え>']);
    runtime.emit('PROJECT_STOP_ALL');
    assert.deepEqual(texts(), []);
    assert.equal(restored.active(), false);
    restored.dispose();
    assert.equal(stage.querySelector('[role=log]'), null);
    assert.equal(runtime.listenerCount('PROJECT_START'), 0);
    assert.equal(runtime.listenerCount('TW_PLUS_TUTORIAL_HELP_READY'), 0);
});

test('the title follows script position through jumps, rewinds and script edits', async () => {
    const {runtime, stage, mount, speak} = fixture();
    const source = {text: `scenes:
  first:
    - stage: board
    - Moko.say: {text: A}
    - broadcastMessageAndWait: ready
    - Pura.say: {text: B}
    - goto: second
  second:
    - Pura.say: {text: C}
`};
    Object.assign(runtime.extensionStorage.kubohiroyakamishibairuntime4, {source});
    const chat = mount();
    const heading = () => stage.querySelector('header strong').textContent;
    await speak('Moko', 'first', 1, 'A');
    assert.equal(heading(), '章題(1/3)');
    await speak('Pura', 'second', 0, 'C');
    assert.equal(heading(), '章題(3/3)');
    await speak('Pura', 'first', 3, 'B');
    assert.equal(heading(), '章題(2/3)');
    source.text += '    - Moko.say: {text: D}\n';
    await speak('Moko', 'second', 1, 'D');
    assert.equal(heading(), '章題(4/4)');
    assert.equal(stage.querySelectorAll('footer nav button').length, 1, 'a lesson without addresses can only be read again');
    source.text = 'scenes: [';
    await speak('Moko', 'first', 1, 'A');
    assert.equal(heading(), '章題');
    chat.dispose();
});

test('last speech offers a restart, the next project and the course top, including after a final tap', async () => {
    const {runtime, stage, mount, speak, config, frame} = fixture();
    Object.assign(config, {lessonNavigation: {course: 'intro', next: 'keyword-search'}});
    Object.assign(runtime.extensionStorage.kubohiroyakamishibairuntime4, {
        source: {text: 'scenes: {first: [{Moko.say: A}, {Pura.say: B}]}'}
    });
    const opened = [];
    stage.ownerDocument.defaultView.open = (...args) => {opened.push(args); return null;};
    const chat = mount();
    const nav = stage.querySelector('footer nav');
    await speak('Moko', 'first', 0, 'A');
    assert.ok(nav.hidden);
    await speak('Pura', 'first', 1, 'B');
    assert.equal(nav.hidden, false);
    const buttons = [...nav.querySelectorAll('button')];
    assert.deepEqual(buttons.map(b => b.textContent), ['この単元の最初に戻る', '次の単元を開く', 'この講座のトップに戻る']);
    assert.deepEqual(buttons.map(b => b.title), ['最初のセリフからやり直す', 'このタブで開く', '新しいタブで開く']);
    for (const b of buttons.slice(1)) b.click();
    const next = new URL(opened[0][0]);
    assert.equal(next.origin + next.pathname, 'https://kubohiroya.github.io/turbowarp-plus-editor/editor.html');
    assert.equal(next.searchParams.get('project_url'), 'https://kubohiroya.github.io/turbowarp-plus-guides-editor/work/keyword-search-4.0.sb3');
    assert.equal(next.searchParams.get('autoplay'), '1');
    assert.equal(opened[1][0], 'https://kubohiroya.github.io/turbowarp-plus-guides-editor/talk-lessons/index.html');
    assert.equal(opened[0][1], '_self');
    assert.deepEqual(opened[1].slice(1), ['_blank', 'noopener,noreferrer']);
    await speak('Moko', 'first', 0, 'A');
    assert.ok(nav.hidden);
    await speak('Pura', 'first', 1, 'B');
    const get = runtime.getOpcodeFunction;
    runtime.getOpcodeFunction = opcode => opcode.endsWith('__storyStatusReporter') ? () => 'finished' : get(opcode);
    stage.querySelector('svg').replaceChildren();
    runtime.emit('KAMISHIBAI_CHAT_PRESENTATION');
    await frame();
    assert.ok(chat.active() && !nav.hidden);
    runtime.emit('PROJECT_STOP_ALL');
    assert.ok(!chat.active());
    chat.dispose();
});

test('English labels name the same three lesson actions', async () => {
    const {runtime, stage, speak, config} = fixture();
    Object.assign(config, {lessonNavigation: {course: 'intro', next: 'keyword-search'}});
    Object.assign(runtime.extensionStorage.kubohiroyakamishibairuntime4, {source: {text: 'scenes: {first: [{Moko.say: A}]}'}});
    const chat = mountTutorialChat(runtime, stage, 'en', () => {});
    await speak('Moko', 'first', 0, 'A');
    assert.deepEqual([...stage.querySelectorAll('footer nav button')].map(b => b.textContent),
        ['Restart this lesson', 'Open the next lesson', 'Back to the course top']);
    chat.dispose();
});

for (const [status, addresses] of [['finished', true], ['title', true], ['idle', true], ['title', false]] as const) {
    test(`the ended lesson keeps its chat over the title menu when the story is ${status}${addresses ? '' : ', without lesson addresses'}`, async () => {
        const {runtime, stage, mount, speak, config, frame} = fixture();
        if (addresses) Object.assign(config, {lessonNavigation: {course: 'intro', next: 'keyword-search'}});
        Object.assign(runtime.extensionStorage.kubohiroyakamishibairuntime4, {
            source: {text: 'scenes: {first: [{Moko.say: A}, {Pura.say: B}]}'}
        });
        let story = 'running';
        const get = runtime.getOpcodeFunction;
        runtime.getOpcodeFunction = opcode => opcode.endsWith('__storyStatusReporter') ? () => story : get(opcode);
        const chat = mount();
        const root = stage.querySelector<HTMLElement>('.plus-tutorial-chat');
        const nav = stage.querySelector('footer nav');
        await speak('Moko', 'first', 0, 'A');
        await speak('Pura', 'first', 1, 'B');
        assert.ok(!root.hasAttribute('data-ended'));
        // The final tap ends the story; older Kamishibai then shows its title menu.
        story = status;
        const menu = stage.ownerDocument.createElement('section');
        menu.dataset.dsl4TitleControls = 'true';
        menu.append(stage.ownerDocument.createElement('button'));
        stage.querySelector('svg').replaceChildren();
        stage.append(menu);
        await Promise.resolve();
        await frame();
        assert.ok(chat.active() && !nav.hidden);
        assert.equal(stage.querySelectorAll('article').length, 2);
        assert.ok(root.hasAttribute('data-ended'));
        assert.ok(menu.inert, 'the covered title menu takes no focus or keys');
        assert.ok(stage.querySelector<HTMLElement>('header button').hidden);
        // A story that speaks again releases the menu and lets taps reach the stage.
        story = 'running';
        await speak('Moko', 'first', 0, 'A');
        assert.ok(!root.hasAttribute('data-ended') && !menu.inert);
        chat.dispose();
    });
}

test('the ended chat still closes while the lesson keeps playing without speech', async () => {
    const {runtime, stage, mount, speak, config, frame} = fixture();
    Object.assign(config, {lessonNavigation: {course: 'intro', next: null}});
    Object.assign(runtime.extensionStorage.kubohiroyakamishibairuntime4, {source: {text: 'scenes: {first: [{Moko.say: A}]}'}});
    const get = runtime.getOpcodeFunction;
    runtime.getOpcodeFunction = opcode => opcode.endsWith('__storyStatusReporter') ? () => 'running' : get(opcode);
    const chat = mount();
    await speak('Moko', 'first', 0, 'A');
    stage.querySelector('svg').replaceChildren();
    runtime.emit('KAMISHIBAI_CHAT_PRESENTATION');
    await frame();
    assert.ok(!chat.active());
    chat.dispose();
});

test('restarting the lesson presses the green flag and starts the history over', async () => {
    const {runtime, stage, mount, speak, config, frame} = fixture();
    Object.assign(config, {lessonNavigation: {course: 'intro', next: 'keyword-search'}});
    Object.assign(runtime.extensionStorage.kubohiroyakamishibairuntime4, {
        source: {text: 'scenes: {first: [{Moko.say: A}, {Pura.say: B}]}'}
    });
    let flags = 0;
    Object.assign(runtime, {greenFlag() {
        flags++;
        runtime.emit('PROJECT_STOP_ALL');
        runtime.emit('PROJECT_START');
    }});
    const get = runtime.getOpcodeFunction;
    runtime.getOpcodeFunction = opcode => opcode.endsWith('__storyStatusReporter') ? () => 'title' : get(opcode);
    const chat = mount();
    await speak('Moko', 'first', 0, 'A');
    await speak('Pura', 'first', 1, 'B');
    stage.querySelector('svg').replaceChildren();
    await Promise.resolve();
    await frame();
    assert.ok(chat.active());
    const restart = stage.querySelector<HTMLButtonElement>('footer nav button');
    assert.equal(restart.textContent, 'この単元の最初に戻る');
    restart.click();
    assert.equal(flags, 1);
    assert.ok(!chat.active());
    assert.ok(!stage.querySelector('.plus-tutorial-chat').hasAttribute('data-ended'));
    await speak('Moko', 'first', 0, 'A');
    assert.equal(stage.querySelectorAll('article').length, 1);
    assert.ok(stage.querySelector('footer nav').hidden);
    chat.dispose();
});

test('embedded chat hands the next project to the panel without navigating the player', async () => {
    const {runtime, stage, mount, speak, config} = fixture();
    Object.assign(config, {lessonNavigation: {course: 'editor', next: 'chapter_02'}});
    Object.assign(runtime.extensionStorage.kubohiroyakamishibairuntime4, {
        source: {text: 'scenes: {first: [{Moko.say: A}]}'}
    });
    const projects = [];
    const opened = [];
    stage.ownerDocument.defaultView.open = (...args) => {opened.push(args); return null;};
    const chat = mount(url => projects.push(url));
    await speak('Moko', 'first', 0, 'A');
    stage.querySelector<HTMLButtonElement>('footer nav:not([hidden]) button[data-primary]').click();
    assert.deepEqual(projects, ['https://kubohiroya.github.io/turbowarp-plus-guides-editor/work/chapter_02-4.0.sb3']);
    assert.deepEqual(opened, []);
    chat.dispose();
});

test('last unit only links the catalog and malformed destinations never create links', async () => {
    for (const next of [null, '../other', 'https://example.org', '']) {
        const {runtime, stage, mount, speak, config} = fixture();
        Object.assign(config, {lessonNavigation: {course: 'intro', next}});
        Object.assign(runtime.extensionStorage.kubohiroyakamishibairuntime4, {
            source: {text: 'scenes: {first: [{Moko.say: A}]}'}
        });
        const chat = mount();
        await speak('Moko', 'first', 0, 'A');
        const buttons = stage.querySelectorAll('footer nav:not([hidden]) button');
        assert.deepEqual([...buttons].map(b => b.textContent), next === null ? ['この単元の最初に戻る', 'この講座のトップに戻る'] : ['この単元の最初に戻る']);
        chat.dispose();
    }
});

test('an opted-in course starts automatically and keeps the learner choice across projects', async () => {
    const {config, stage, runtime, mount, speak} = fixture();
    Object.assign(config, {guideAutoPopout: true, guidePractices: {demo: {name: 'practice', prefix: ''}}});
    const seen = [];
    runtime.on('TW_PLUS_TUTORIAL_POINT', event => seen.push(event));
    const store = new Map();
    Object.defineProperty(stage.ownerDocument.defaultView, 'sessionStorage', {value: {
        getItem: key => store.get(key), setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key)
    }});
    const toggle = () => stage.querySelector('label input') as HTMLInputElement;
    for (const enabled of [true, false, true]) {
        const project = {};
        runtime.getTargetForStage = () => project;
        const chat = mount();
        const count = seen.length;
        runtime.emit('KAMISHIBAI_GUIDE_POINT', {path: '/scenes/demo__first/actions/2', point: 'editor.stage'});
        await speak('Pura', 'demo__first', '2', 'Here');
        assert.equal(toggle().checked, enabled);
        assert.equal(seen.length, count + Number(enabled));
        toggle().click();
        assert.equal(seen.at(-1).signal.aborted, enabled);
        assert.ok(seen.at(-1).origin());
        chat.dispose();
    }
});

test('point is opt-in, matched to the current speech and withdrawn on navigation and stop', async () => {
    const {config, stage, runtime, mount, speak} = fixture();
    Object.assign(config, {guidePractices: {demo: {name: 'practice', prefix: 'demo:'}}});
    const seen = [];
    runtime.on('TW_PLUS_TUTORIAL_POINT', event => seen.push(event));
    const chat = mount();
    const cue = {path: '/scenes/demo__first/actions/2', point: {block: 'call', input: 'count'}};
    runtime.emit('KAMISHIBAI_GUIDE_POINT', cue);
    await speak('Pura', 'demo__first', '2', 'Here');
    assert.equal(seen.length, 0);
    const toggle = stage.querySelector('label input');
    toggle.click();
    assert.deepEqual(seen[0].point, cue.point);
    assert.deepEqual(seen[0].actors, ['Pura', 'Moko']);
    assert.equal(seen[0].practice.prefix, 'demo:');
    const dimmed = () => !!stage.querySelector('.plus-tutorial-chat[data-popout]');
    assert.equal(dimmed(), false);
    seen[0].onSpeechVisible(true);
    assert.equal(dimmed(), true);
    seen[0].onSpeechVisible(false);
    assert.equal(dimmed(), false);
    seen[0].onSpeechVisible(true);
    await speak('Moko', 'demo__first', '3', 'There');
    assert.ok(seen[0].signal.aborted);
    seen[0].onSpeechVisible(true);
    assert.equal(dimmed(), false);
    assert.equal(seen.length, 1);
    await speak('Pura', 'demo__first', '2', 'Back');
    seen[1].onSpeechVisible(true);
    toggle.click();
    assert.ok(seen[1].signal.aborted);
    assert.equal(dimmed(), false);
    toggle.click();
    seen[2].onSpeechVisible(true);
    runtime.emit('PROJECT_STOP_ALL');
    assert.ok(seen[2].signal.aborted);
    assert.equal(dimmed(), false);
    chat.dispose();
    assert.equal(runtime.listenerCount('KAMISHIBAI_GUIDE_POINT'), 0);
});

test('help follows units, not individual lines, and releases pending work on stop and detach', async () => {
    const {runtime, mount, stage, speak, content} = fixture();
    const app = runtime.extensionStorage.kubohiroyakamishibairuntime4;
    runtime.extensionStorage = {kubohiroyakamishibai4: {components: {
        kubohiroyakamishibairuntime4: {...app, sourceDocuments: {entryPath: 'git-snapshot.k4.yml'}}
    }}};
    const chat = mount();
    await speak('Pura', 'motivation', 1, '動機を確認');
    const requests = [];
    runtime.on('TW_PLUS_TUTORIAL_HELP', request => {
        requests.push(request);
        request.container.textContent = '解説';
        request.signal.addEventListener('abort', () => request.container.replaceChildren());
    });
    runtime.emit('TW_PLUS_TUTORIAL_HELP_READY');
    assert.equal(requests[0].unit, 'git-snapshot');
    assert.equal(requests[0].title, content.title);
    assert.ok(stage.querySelector('header').contains(requests[0].container));
    await speak('Moko', 'practice', 2, '操作を確認');
    assert.equal(requests.length, 1);
    await speak('Pura', 'git-branch__feature', 3, '別の単元');
    assert.equal(requests[0].signal.aborted, true);
    assert.equal(requests[1].unit, 'git-branch');
    runtime.emit('PROJECT_STOP_ALL');
    assert.equal(requests[1].signal.aborted, true);
    await speak('Pura', 'chapter_01__motivation', 1, '初めから');
    assert.equal(requests[2].unit, 'chapter_01');
    chat.dispose();
    assert.equal(requests[2].signal.aborted, true);
    assert.equal(runtime.listenerCount('TW_PLUS_TUTORIAL_HELP_READY'), 0);
});

test('combined units name the current unit in the header and divide the timeline', async () => {
    const {mount, stage, speak, content} = fixture();
    Object.assign(content, {title: '講座', chapter_01__title: '第1単元', chapter_01__motivation_title: '動機',
        chapter_02__title: '第2単元', chapter_02__motivation_title: '動機'});
    const chat = mount();
    const heading = () => stage.querySelector('header strong span').textContent;
    const timeline = () => [...stage.querySelectorAll('[role=log] > :is(hr, h2, h3)')]
        .map(node => node.tagName === 'HR' ? '---' : node.tagName + ':' + node.textContent);
    await speak('Moko', 'chapter_01__motivation', 0, 'A');
    await speak('Pura', 'chapter_01__motivation', 1, 'B');
    assert.equal(heading(), '第1単元');
    assert.deepEqual(timeline(), ['H2:第1単元', 'H3:動機']);
    await speak('Moko', 'chapter_02__motivation', 0, 'C');
    assert.equal(heading(), '第2単元');
    assert.deepEqual(timeline(), ['H2:第1単元', 'H3:動機', '---', 'H2:第2単元', 'H3:動機']);
    await speak('Pura', 'chapter_01__motivation', 1, 'B');
    assert.equal(heading(), '第1単元');
    assert.deepEqual(timeline(), ['H2:第1単元', 'H3:動機']);
    chat.dispose();
});

test('scripts without unit titles keep the story title and add no divider', async () => {
    const {mount, stage, speak} = fixture();
    const chat = mount();
    await speak('Moko', 'other__first', 0, 'A');
    assert.equal(stage.querySelector('header strong span').textContent, '章題');
    assert.equal(stage.querySelector('[role=log] :is(hr, h2)'), null);
    chat.dispose();
});

test('a changed expression appears once as a sticker under that speaker\'s line', async () => {
    const {mount, runtime, stage, speak} = fixture();
    const faces = {Pura: 0, Moko: 0};
    runtime.targets = ['Pura', 'Moko'].map(id => ({id, getName: () => id,
        get currentCostume() {return faces[id];},
        getCostumes: () => [0, 1].map(n => ({asset: {dataFormat: 'png', encodeDataURI: () => `data:image/png;base64,${id}${n}`}}))}));
    const chat = mount();
    const stamps = () => [...stage.querySelectorAll('article')].map(row => row.querySelector('img.plus-tutorial-stamp')?.getAttribute('src') ?? null);
    await speak('Pura', 'first', 1, 'こんにちは');
    await speak('Moko', 'first', 2, 'やあ');
    faces.Moko = 1;
    await speak('Pura', 'first', 3, 'どうしたの？');
    await speak('Moko', 'first', 4, 'うーん');
    await speak('Moko', 'first', 5, 'まだ考え中');
    assert.deepEqual(stamps(), [null, null, null, 'data:image/png;base64,Moko1', null]);
    assert.equal(stage.querySelectorAll('article')[3].dataset.side, 'right');
    assert.equal(stage.querySelector('img.plus-tutorial-stamp').alt, 'モコの表情');
    // Stepping back to the changed line keeps the sticker; stepping before it removes it.
    await speak('Moko', 'first', 4, 'うーん');
    assert.deepEqual(stamps(), [null, null, null, 'data:image/png;base64,Moko1']);
    faces.Moko = 0;
    await speak('Moko', 'first', 2, 'やあ');
    assert.deepEqual(stamps(), [null, null]);
    chat.dispose();
});

test('faces drawn as PNG or SVG are shown, and other formats are not', async () => {
    for (const [dataFormat, shown] of [['png', true], ['svg', true], ['gif', false]] as const) {
        const {mount, runtime, stage, speak} = fixture();
        const uri = `data:image/${dataFormat};base64,AA==`;
        runtime.targets = ['Pura', 'Moko'].map(id => ({id, getName: () => id, currentCostume: 0,
            getCostumes: () => [{asset: {dataFormat, encodeDataURI: () => uri}}]}));
        const chat = mount();
        await speak('Pura', 'first', 1, 'こんにちは');
        assert.equal([...stage.querySelectorAll('article img')].some(img => img.getAttribute('src') === uri), shown, dataFormat);
        chat.dispose();
    }
});

test('a skin swapped by the story counts as the shown expression even when the costume number stays', async () => {
    const {mount, runtime, stage, speak} = fixture();
    const drawables = [{skin: {id: 10}}, {skin: {id: 20}}];
    const renderer = {_allDrawables: drawables};
    runtime.targets = ['Pura', 'Moko'].map((id, drawableID) => ({id, drawableID, runtime: {renderer}, getName: () => id,
        currentCostume: 0,
        getCostumes: () => [0, 1].map(n => ({skinId: drawableID * 10 + 10 + n,
            asset: {dataFormat: 'png', encodeDataURI: () => `data:image/png;base64,${id}${n}`}}))}));
    const chat = mount();
    await speak('Moko', 'first', 1, 'うーん');
    drawables[1].skin = {id: 21};
    await speak('Moko', 'first', 2, 'できた！');
    const rows = [...stage.querySelectorAll('article')];
    assert.equal(rows[1].querySelector(':scope > img').getAttribute('src'), 'data:image/png;base64,Moko1');
    assert.equal(rows[1].querySelector('img.plus-tutorial-stamp').getAttribute('src'), 'data:image/png;base64,Moko1');
    // Without a readable renderer, the costume number is still used.
    drawables[0].skin = undefined;
    await speak('Pura', 'first', 3, 'よかったね');
    assert.equal(stage.querySelectorAll('article')[2].querySelector(':scope > img').getAttribute('src'), 'data:image/png;base64,Pura0');
    chat.dispose();
});

test('the sticker size rule names the stamp class globally so CSS modules keep the plain class the chat sets', async () => {
    const css = await readFile(new URL('../src/editor.css', import.meta.url), 'utf8');
    const rules = css.split('\n').filter(line => line.includes('plus-tutorial-stamp'));
    assert.ok(rules.length > 0);
    for (const rule of rules) assert.match(rule, /img:global\(\.plus-tutorial-stamp\)/);
});

test('a blocking practice keeps the previous conversation until the next line or stop', async () => {
    const {runtime, stage, speak, frame} = fixture();
    const host = stage.parentElement!;
    host.setAttribute('data-plus-stage-frame', '');
    const marks = () => [stage.hasAttribute('data-plus-lesson-chat'), host.hasAttribute('data-plus-lesson-toolbar')];
    Object.assign(runtime.extensionStorage.kubohiroyakamishibairuntime4, {
        source: {text: 'scenes: {first: [{Moko.say: A}, {broadcastMessageAndWait: exercise}, {Pura.say: B}]}'}
    });
    const reporter = runtime.getOpcodeFunction;
    let waiting = false;
    runtime.getOpcodeFunction = opcode => {
        if (opcode.endsWith('__storyStatusReporter')) return () => 'running';
        if (waiting && opcode.endsWith('__currentActionPathReporter')) return () => '/scenes/first/actions/1';
        return reporter(opcode);
    };
    const chat = mountTutorialChat(runtime, stage, 'ja', () => {}, undefined, host);
    await speak('Moko', 'first', 0, '質問');
    waiting = true;
    stage.querySelector('svg').replaceChildren();
    await Promise.resolve();
    await frame();
    const toolbar = host.querySelector<HTMLElement>('.plus-tutorial-toolbar');
    const toggle = toolbar.querySelector('button');
    assert.ok(!toolbar.hidden && chat.active());
    assert.deepEqual(marks(), [true, true]);
    assert.match(stage.querySelector('footer').textContent, /案内に沿って/);
    toggle.click();
    assert.ok(!chat.active() && !toolbar.hidden);
    assert.deepEqual(marks(), [false, true], 'the native stage keeps the toolbar');
    toggle.click();
    assert.ok(chat.active());
    assert.deepEqual([...stage.querySelectorAll('article p')].map(p => p.textContent), ['質問']);
    waiting = false;
    await speak('Pura', 'first', 2, '答え');
    assert.match(stage.querySelector('footer').textContent, /タップで次へ/);
    assert.deepEqual([...stage.querySelectorAll('article p')].map(p => p.textContent), ['質問', '答え']);
    runtime.emit('PROJECT_STOP_ALL');
    assert.ok(toolbar.hidden && !chat.active());
    assert.deepEqual(marks(), [false, false]);
    await speak('Moko', 'first', 0, '質問');
    assert.deepEqual(marks(), [true, true]);
    chat.dispose();
    assert.deepEqual(marks(), [false, false]);
    assert.ok(!toolbar.isConnected);
});

test('a line with a figure is marked so that wide conversations can place the figure beside it', async () => {
    const {runtime, mount, speak, stage} = fixture();
    let figure: object | undefined;
    Object.assign(runtime, {kamishibaiChatPresentation: {
        getSnapshot: () => ({path: '/scenes/first/actions/' + (figure ? 1 : 0), actor: 'Moko', figure}),
        resolveFigure: async () => ({url: 'blob:figure', mimeType: 'image/svg+xml', release() {}})
    }});
    const chat = mount();
    await speak('Moko', 'first', 0, 'A');
    figure = {asset: 'map', alt: '図'};
    await speak('Moko', 'first', 1, 'B');
    const lines = [...stage.querySelectorAll('article > div')];
    assert.deepEqual(lines.map(line => line.matches('.plus-tutorial-with-figure')), [false, true]);
    assert.deepEqual(lines.map(line => Boolean(line.querySelector('.plus-tutorial-figure'))), [false, true]);
    chat.dispose();
});
