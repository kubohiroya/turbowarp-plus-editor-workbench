// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {JSDOM} from 'jsdom';
import {mountTutorialChat} from '../src/tutorial-chat.ts';

function fixture() {
    const {window} = new JSDOM('<main><svg></svg></main>', {pretendToBeVisual: true});
    window.ResizeObserver = class {observe() {} disconnect() {}};
    const stage = window.document.querySelector('main');
    const target = {};
    const content = {title: '章題', first_title: '動機', second_title: '使い方'};
    let scene = 'first';
    let path = '';
    const runtime = Object.assign(new EventEmitter(), {
        getTargetForStage: () => target,
        targets: ['Pura', 'Moko', 'Heading'].map(id => ({id, getName: () => id})),
        extensionStorage: {kubohiroyakamishibairuntime4: {artifact: {controlProfile: 'tutorial'}}},
        getOpcodeFunction(opcode) {
            if (opcode.endsWith('__currentActionPathReporter')) return () => path;
            if (opcode.endsWith('__currentSceneIdReporter')) return () => scene;
            if (opcode.endsWith('__storyVariableReporter')) return ({NAME}) => content[NAME];
        }
    });
    const mount = () => mountTutorialChat(runtime, stage, 'ja', () => {});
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
    return {stage, runtime, mount, speak, frame, content};
}

test('ordinary projects and unrelated tutorials retain their own stage', () => {
    const {mount, runtime, stage} = fixture();
    const [pura] = runtime.targets.splice(0, 1);
    assert.equal(mount(), undefined);
    runtime.targets.push(pura);
    runtime.extensionStorage = {};
    assert.equal(mount(), undefined);
    assert.equal(stage.querySelector('[role=log]'), null);
});

test('chat follows live speech, steps back, survives docking and releases listeners', async () => {
    const {mount, runtime, stage, speak, frame} = fixture();
    const chat = mount();
    const texts = () => [...stage.querySelectorAll('article p')].map(p => p.textContent);
    await speak('Moko', 'first', 1, '質問');
    await speak('Moko', 'first', 1, '質問です');
    assert.deepEqual(texts(), ['質問です']);
    assert.equal(stage.querySelector('strong').textContent, '章題');
    assert.equal(stage.querySelector('article').dataset.speaker, 'moko');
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
