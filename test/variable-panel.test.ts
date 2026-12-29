// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {JSDOM} from 'jsdom';
import {connectVariablePanel, formatValue, variablePanel} from '../dist/variable-panel.js';
import {panelEntries} from '../dist/panel-registry.js';
import {getDocumentWorkspace} from '../dist/document-workspace.js';

const dom = new JSDOM();
before(() => Object.assign(globalThis, {window: dom.window, document: dom.window.document}));
after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'document');
    dom.window.close();
});

const target = (id: string, name: string, isStage: boolean, variables: object[], isOriginal = true) => ({
    id, isStage, isOriginal, getName: () => name,
    variables: Object.fromEntries(variables.map(variable => [(variable as {id: string}).id, variable]))
});
const project = (prefix = '') => [
    target(prefix + 'cat', 'ネコ', false, [{id: 'x', name: '速さ', type: '', value: 7}]),
    // A duplicated sprite keeps the ids of its variables.
    target(prefix + 'dog', 'イヌ', false, [{id: 'x', name: '速さ', type: '', value: 1}]),
    target(prefix + 'stage', 'Stage', true, [{id: 's', name: '得点', type: '', value: 0.1 + 0.2},
        {id: 'l', name: '記録', type: 'list', value: Array.from({length: 5000}, (_, i) => i * 2)}])
];
// The panel refreshes on a timer, which would keep a failed test running.
const opened: {dispose(): void}[] = [];
after(() => opened.forEach(panel => panel.dispose()));
const setup = (width = 1200, options: object = {}) => {
    const window = new JSDOM('', {url: 'https://example.org/', pretendToBeVisual: true}).window;
    Object.defineProperty(window, 'innerWidth', {value: width});
    let slice;
    let changes = 0;
    const vm = {runtime: {
        targets: project() as any[],
        getTargetById(id: string) {return this.targets.find(item => item.id === id);},
        emitProjectChanged: () => changes++
    }};
    const panel = connectVariablePanel(vm as any, window.document, {getLocale: () => 'ja',
        screenState: {register(_key, value) {slice = value; return () => undefined;}}, ...options});
    opened.push(panel);
    const names = () => [...window.document.querySelectorAll('.tw-variable-panel :is(h3,.tw-variable-panel__name)')].map(e => e.textContent);
    const entry = () => panelEntries(vm).find(({id}) => id === 'variables');
    return {window, document: window.document, vm, panel, names, entry, slice: () => slice, changes: () => changes};
};

test('checking a variable opens the panel, which groups the choice by owner and follows the values', async () => {
    const {window, document, vm, panel, names, entry, changes} = setup();
    assert.equal(variablePanel(vm), panel);
    assert.equal(entry()!.mode(), null);
    panel.setShown('cat', 'x', true);
    assert.equal(entry()!.mode(), 'drawer');
    panel.setShown('stage', 's', true);
    panel.setShown('stage', 'l', true);
    assert.equal(changes(), 3);
    assert.ok(!panel.isShown('dog', 'x'), 'the same id in another sprite is another variable');
    assert.deepEqual(names(), ['ステージ（すべてのスプライト用）', '得点', '記録', 'ネコ', '速さ']);
    const values = () => [...document.querySelectorAll('.tw-variable-panel__value')].map(e => e.textContent);
    assert.deepEqual(values(), ['0.3', '7']);
    assert.ok(document.querySelectorAll('.tw-variable-panel__item').length < 20, 'a long list draws only what is in sight');
    vm.runtime.targets[0].variables.x.value = 'はやい';
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.deepEqual(values(), ['0.3', 'はやい']);
    // Deleting a variable or its sprite removes the row.
    delete vm.runtime.targets[2].variables.s;
    vm.runtime.targets.shift();
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.deepEqual(names(), ['ステージ（すべてのスプライト用）', '記録']);
    (document.querySelector('.tw-variable-panel__row button:not(.tw-variable-panel__handle)') as HTMLButtonElement).click();
    assert.deepEqual(names(), []);
    assert.match(document.querySelector('.tw-variable-panel')!.textContent!, /まだ変数が選ばれていません。スプライトやステージの「プロパティ」で/);
    entry()!.hide();
    assert.equal(entry()!.mode(), null);
    panel.dispose();
    assert.equal(entry(), undefined);
    window.close();
});

test('the choice is saved by sprite name and comes back with the panel open', () => {
    const first = setup();
    first.panel.setShown('dog', 'x', true);
    first.panel.setShown('stage', 's', true);
    const saved = JSON.parse(JSON.stringify(first.slice().capture()));
    assert.deepEqual(saved, {variables: [{sprite: null, id: 's'}, {sprite: 'イヌ', id: 'x'}], open: true});
    first.panel.dispose();
    const second = setup();
    // A loaded project has new target ids.
    second.vm.runtime.targets = project('new-');
    second.slice().apply({variables: [...saved.variables, {sprite: 'いない', id: 'x'}, {sprite: null, id: 'gone'}, null], open: true});
    assert.deepEqual(second.names(), ['ステージ（すべてのスプライト用）', '得点', 'イヌ', '速さ']);
    assert.equal(second.entry()!.mode(), 'drawer');
    second.slice().apply({variables: 'broken'});
    assert.ok(second.panel.isShown('new-dog', 'x'));
    second.panel.dispose();
    const none = setup();
    assert.equal(none.slice().capture(), undefined);
    none.panel.dispose();
});

test('the handle reorders the variables of one owner, by drag and by the arrow keys, and the order is saved', () => {
    const {window, document, panel, slice} = setup();
    for (const id of ['s', 'l']) panel.setShown('stage', id, true);
    panel.setShown('cat', 'x', true);
    const ids = () => slice().capture().variables.map((entry: {id: string}) => entry.id);
    const handle = (id: string) => document.querySelector(`[data-variable-id="${id}"] .tw-variable-panel__handle`) as HTMLElement;
    const place = () => [...document.querySelectorAll('[data-variable-id]')].forEach((row, index) => {
        row.getBoundingClientRect = () => ({top: index * 30, bottom: index * 30 + 30, height: 30}) as DOMRect;
    });
    const pointer = (target: EventTarget, type: string, clientY: number) => {
        const event = new window.MouseEvent(type, {bubbles: true, cancelable: true, clientY, button: 0});
        Object.defineProperty(event, 'pointerId', {value: 1});
        target.dispatchEvent(event);
    };
    const drag = (id: string, from: number, to: number) => {
        place();
        pointer(handle(id), 'pointerdown', from);
        pointer(document, 'pointermove', to);
    };
    drag('s', 15, 50);
    assert.equal(document.querySelector('[data-drop]')!.getAttribute('data-drop'), 'after');
    pointer(document, 'pointerup', 50);
    assert.deepEqual(ids(), ['l', 's', 'x']);
    assert.equal(document.querySelector('[data-drop],[data-dragging]'), null);
    // Escape leaves the order, and a variable does not leave its owner.
    drag('s', 45, 5);
    document.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
    pointer(document, 'pointerup', 5);
    assert.deepEqual(ids(), ['l', 's', 'x']);
    drag('l', 15, 85);
    pointer(document, 'pointerup', 85);
    assert.deepEqual(ids(), ['s', 'l', 'x']);
    handle('l').dispatchEvent(new window.KeyboardEvent('keydown', {key: 'ArrowUp', bubbles: true}));
    assert.deepEqual(ids(), ['l', 's', 'x']);
    assert.equal(document.activeElement, handle('l'), 'the handle keeps the focus');
    panel.dispose();
});

test('a group folds, moves with its variables and shows the costume of its owner', () => {
    const first = setup();
    const {window, document, vm, panel, slice} = first;
    vm.runtime.targets[0].getCurrentCostume = () => ({asset: {encodeDataURI: () => 'data:image/png;base64,Y2F0'}});
    panel.setShown('cat', 'x', true);
    panel.setShown('dog', 'x', true);
    panel.setShown('stage', 's', true);
    const group = (id: string) => document.querySelector(`[data-target-id="${id}"]`) as HTMLElement;
    const order = () => [...document.querySelectorAll('[data-target-id]')].map(node => (node as HTMLElement).dataset.targetId);
    assert.deepEqual(order(), ['stage', 'cat', 'dog']);
    assert.deepEqual([...group('cat').querySelector('.tw-variable-panel__heading')!.children].map(node => node.tagName),
        ['BUTTON', 'BUTTON', 'IMG', 'H3']);
    assert.equal(group('cat').querySelector('img')!.src, 'data:image/png;base64,Y2F0');
    assert.ok(group('dog').querySelector('img')!.hidden, 'an owner without an image has only its name');
    const toggle = (id: string) => group(id).querySelector('.tw-variable-panel__toggle') as HTMLElement;
    toggle('cat').click();
    assert.equal(toggle('cat').getAttribute('aria-expanded'), 'false');
    assert.ok((group('cat').querySelector('.tw-variable-panel__content') as HTMLElement).hidden);
    const handle = group('stage').querySelector('.tw-variable-panel__heading .tw-variable-panel__handle')!;
    handle.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'ArrowDown', bubbles: true}));
    assert.deepEqual(order(), ['cat', 'stage', 'dog']);
    assert.equal(toggle('cat').getAttribute('aria-expanded'), 'false', 'moving a group leaves the others folded');
    const saved = JSON.parse(JSON.stringify(slice().capture()));
    assert.deepEqual(saved.variables.map((entry: {sprite: string}) => entry.sprite), ['ネコ', null, 'イヌ']);
    assert.deepEqual(saved.collapsed, ['ネコ']);
    panel.dispose();
    const second = setup();
    second.slice().apply(saved);
    assert.deepEqual([...second.document.querySelectorAll('.tw-variable-panel__toggle')].map(node => node.getAttribute('aria-expanded')),
        ['false', 'true', 'true']);
    assert.deepEqual(second.names().slice(0, 1), ['ネコ']);
    second.panel.dispose();
});

test('a lesson borrows the content, and opening the panel takes it back', () => {
    const {document, panel, entry} = setup();
    assert.ok(!panel.hasVariables());
    panel.setShown('cat', 'x', true);
    assert.ok(panel.hasVariables());
    const lesson = document.createElement('section');
    let taken = 0;
    const release = panel.embed(lesson, () => taken++);
    assert.equal(entry()!.mode(), null);
    assert.match(lesson.textContent!, /速さ/);
    entry()!.show('drawer');
    assert.equal(taken, 1);
    assert.equal(lesson.childNodes.length, 0);
    assert.match(document.querySelector('aside .tw-variable-panel')!.textContent!, /速さ/);
    release();
    assert.equal(entry()!.mode(), 'drawer', 'a lesson that lost the content leaves the panel alone');
    panel.embed(lesson, () => taken++)();
    assert.equal(taken, 1);
    entry()!.show('drawer');
    assert.match(document.querySelector('aside')!.textContent!, /速さ/);
    panel.dispose();
});

test('on a narrow screen checking says where the panel is instead of covering the list', () => {
    const {document, panel, entry} = setup(390);
    panel.setShown('cat', 'x', true);
    assert.equal(entry()!.mode(), null);
    assert.match(document.querySelector('.tw-project-notice')!.textContent!, /「パネル」→「変数一覧」/);
    entry()!.show('drawer');
    assert.equal(document.querySelector('.tw-project-notice'), null);
    panel.dispose();
});

test('values are written as the stage monitors write them', () => {
    assert.deepEqual([1 / 3, 5, true, '', 'x'.repeat(3000)].map(formatValue).map(text => text.length > 20 ? text.length : text),
        ['0.333333', '5', 'true', '', 2001]);
});

test('a list opens in a tab for editing, where the host gives an editor and the workspace has tabs', async () => {
    const mounted: any[] = [];
    let disposed = 0;
    const {document, vm, panel, window} = setup(1200, {mountList(element, list) {
        mounted.push({element, ...list});
        return {dispose: () => disposed++};
    }});
    panel.setShown('cat', 'x', true);
    panel.setShown('stage', 'l', true);
    const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('.tw-variable-panel__edit')];
    assert.equal(buttons().length, 0, 'there are no tabs yet');
    const requests: any[] = [];
    const disconnect = getDocumentWorkspace(vm).connect(request => requests.push(request));
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.deepEqual(buttons().map(button => button.title), ['「記録」をタブで編集'], 'only a list gets the button');
    assert.equal(panel.mode(), 'drawer');
    buttons()[0].click();
    assert.equal(panel.mode(), null, 'the drawer does not cover the tab');
    assert.equal(panel.isShown('stage', 'l'), true, 'the choice stays');
    const [request] = requests;
    assert.deepEqual(request.reference, {providerId: 'variable-list', documentId: '["stage","l"]'});
    assert.equal(request.title, '記録');
    assert.equal(request.transient, true);
    let closed = 0;
    const element = document.createElement('div');
    const session = request.mount(element, () => closed++);
    assert.equal(mounted[0].element, element);
    assert.deepEqual([mounted[0].targetId, mounted[0].variableId], ['stage', 'l']);
    mounted[0].onGone();
    assert.equal(closed, 1);
    session.dispose();
    assert.equal(disposed, 1);
    disconnect();
    panel.dispose();
    const plain = setup();
    getDocumentWorkspace(plain.vm).connect(() => undefined);
    plain.panel.setShown('stage', 'l', true);
    assert.equal(plain.document.querySelector('.tw-variable-panel__edit'), null, 'no editor, no button');
    plain.panel.dispose();
    window.close();
});

test('on a narrow screen a list opens over the whole screen, and closing it leads back to the panel', async () => {
    const mounted: any[] = [];
    let disposed = 0;
    // The page is wider than a phone's screen, and innerWidth is the width of the page.
    const {document, vm, panel} = setup(1024, {mountList(element, list) {
        mounted.push({element, ...list});
        return {dispose: () => disposed++};
    }});
    Object.defineProperty(document.documentElement, 'clientWidth', {value: 390});
    const requests: unknown[] = [];
    const disconnect = getDocumentWorkspace(vm).connect(request => requests.push(request));
    panel.setShown('stage', 'l', true);
    assert.equal(panel.mode(), null, 'the panel would cover the list of variables');
    panel.show('drawer');
    const edit = document.querySelector<HTMLButtonElement>('.tw-variable-panel__edit')!;
    assert.equal(edit.title, '「記録」を編集');
    const sheets = () => [...document.querySelectorAll<HTMLElement>('[data-screen-sheet]')];
    edit.click();
    assert.equal(requests.length, 0);
    assert.equal(sheets()[0].getAttribute('aria-label'), '記録');
    assert.equal(sheets()[0].style.width, '390px');
    assert.ok(sheets()[0].contains(mounted[0].element));
    const close = [...sheets()[0].querySelectorAll('button')].find(button => button.textContent === '閉じる')!;
    assert.equal(document.activeElement, close);
    close.click();
    assert.deepEqual([sheets().length, disposed], [0, 1]);
    assert.equal(document.activeElement, edit);
    assert.equal(panel.mode(), 'drawer');
    edit.click();
    mounted[1].onGone();
    assert.deepEqual([sheets().length, disposed], [0, 2], 'the list is gone');
    edit.click();
    panel.dispose();
    assert.deepEqual([sheets().length, disposed], [0, 3]);
    disconnect();
});
