// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {after, before, test, type TestContext} from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {connectProjectSearchNavigation} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import {onPanelUnread, panelEntries} from '../dist/panel-registry.js';
import {connectProblemsPanel} from '../dist/problems-panel.js';
import {watchProjectProblems} from '../dist/project-problems.js';

const dom = new JSDOM('<main></main>', {pretendToBeVisual: true, url: 'https://example.com/'});
const {document} = dom.window;
before(() => Object.assign(globalThis, {window: dom.window, document}));
after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'document');
    dom.window.close();
});

const messages = {MOTION_MOVESTEPS: 'move %1 steps', MOTION_TURNRIGHT: 'turn %1 degrees'};
const target = (id: string, name: string, opcodes: Record<string, string>, isStage = false) => {
    const blocks = new Map(Object.entries(opcodes).map(([block, opcode]) => [block, {id: block, opcode, fields: {}, inputs: {}}]));
    return {id, isStage, isOriginal: true, variables: {}, comments: {}, getName: () => name, getCostumes: () => [], getSounds: () => [],
        blocks: {_cache: {compiledScripts: new Map<string, unknown>()}, getScripts: () => [...blocks.keys()],
            getBlock: (block?: string) => blocks.get(block!), remove: (block: string) => blocks.delete(block)}};
};
type Target = ReturnType<typeof target>;
type Note = {blockId: string; message: string; level?: string};
function project() {
    const cat = target('cat', 'ネコ', {a: 'motion_movesteps', b: 'motion_turnright'}), dog = target('dog', 'イヌ', {d: 'motion_movesteps'});
    const notes: Record<'conversion' | 'environment', Record<string, Note[]>> = {conversion: {}, environment: {}};
    const runtime = Object.assign(new EventEmitter(), {targets: [target('stage', 'Stage', {}, true), cat, dog], threads: [] as object[],
        [Symbol.for('@kubohiroya/turbowarp-compute/conversion-notes/v1')]: {notes: (id: string) => notes.conversion[id]},
        [Symbol.for('@kubohiroya/turbowarp-plus-editor/environment-notes/v1')]: {notes: (id: string) => notes.environment[id]}});
    /** Runs a script as the VM does: it keeps the result, and reports an error only when it compiles. */
    const run = (owner: Target, topBlock: string, error?: string, of = owner) => {
        const thread = {target: owner, topBlock, triedToCompile: true, isCompiled: false};
        runtime.threads.push(thread);
        const {compiledScripts} = of.blocks._cache;
        if (!compiledScripts.has(topBlock)) {
            if (error) runtime.emit('COMPILE_ERROR', owner, new Error(error));
            compiledScripts.set(topBlock, error ? null : {});
        }
        thread.isCompiled = Boolean(compiledScripts.get(topBlock));
    };
    const edit = (owner: Target) => {
        owner.blocks._cache.compiledScripts = new Map();
        runtime.emit('PROJECT_CHANGED');
    };
    return {runtime, cat, dog, notes, run, edit};
}
const summary = (problems: ReturnType<ReturnType<typeof watchProjectProblems>['read']>) =>
    problems.map(({level, target, result, messages}) => [level, target.id, result?.block.id, ...messages]);
const watched = (t: TestContext, runtime: object) => {
    const calls = {changed: 0, failed: 0};
    const watch = watchProjectProblems(runtime as never, {onChange: () => {calls.changed++;}, onCompileError: () => {calls.failed++;}});
    t.after(() => watch.dispose());
    return {watch, calls, read: () => summary(watch.read(messages, 'en'))};
};
const failure = (text: string) => `Cannot be compiled, so it runs in a slower way: Error: ${text}`;

test('the notes of all sprites are listed once for each block, the errors of a sprite first', t => {
    const {runtime, notes} = project(), {read, watch} = watched(t, runtime);
    assert.deepEqual(read(), []);
    notes.environment = {cat: [{blockId: 'a', message: 'sandbox', level: 'caution'}, {blockId: 'gone', message: 'no such block'}],
        dog: [{blockId: 'd', message: 'missing', level: 'caution'}]};
    notes.conversion = {cat: [{blockId: 'b', message: 'moves'}], dog: [{blockId: 'd', message: 'waits'}]};
    assert.deepEqual(read(), [['error', 'cat', 'b', 'moves'], ['warning', 'cat', 'a', 'sandbox'], ['error', 'dog', 'd', 'waits', 'missing']]);
    assert.equal(watch.read(messages, 'en')[1].result!.label, 'move … steps', 'as the project search names it');
});

test('what Named Functions marks by itself is listed too, and a failure there does not hide the others', t => {
    const {runtime, notes} = project(), {read} = watched(t, runtime);
    const asked: string[][] = [];
    const port = {notes: (id: string, locale: string): unknown => {
        asked.push([id, locale]);
        return id === 'cat' ? [{blockId: 'a', message: 'shared', level: 'caution'}, {blockId: 'b', message: 'always 0', level: 'problem'},
            {blockId: 'gone', message: 'no such block', level: 'problem'}, null, {blockId: 'a'}] : undefined;
    }};
    Object.assign(runtime, {[Symbol.for('@kubohiroya/turbowarp-named-functions/block-notes/v1')]: port});
    notes.environment = {cat: [{blockId: 'b', message: 'sandbox', level: 'caution'}]};
    assert.deepEqual(read(), [['error', 'cat', 'b', 'sandbox', 'always 0'], ['warning', 'cat', 'a', 'shared']]);
    assert.deepEqual(asked, [['stage', 'en'], ['cat', 'en'], ['dog', 'en']]);
    t.mock.method(console, 'warn', () => {});
    port.notes = () => {throw new Error('broken');};
    assert.deepEqual(read(), [['warning', 'cat', 'b', 'sandbox']]);
});

test('an argument of a custom block is listed by its name', t => {
    const {runtime, cat, notes} = project(), {watch} = watched(t, runtime);
    Object.assign(cat.blocks.getBlock('a')!, {opcode: 'argument_reporter_string_number', fields: {VALUE: {name: 'VALUE', value: 'size'}}});
    notes.conversion = {cat: [{blockId: 'a', message: 'always 0'}]};
    assert.equal(watch.read(messages, 'en')[0].result!.label, 'size');
});

test('a compile error stays until the code of its sprite changes, also when the project runs again', t => {
    const {runtime, cat, dog, run, edit} = project(), {read, calls} = watched(t, runtime);
    run(cat, 'a', 'bad input');
    assert.deepEqual(read(), [['error', 'cat', 'a', failure('bad input')]]);
    // The VM does not report it a second time.
    runtime.threads.length = 0;
    runtime.emit('PROJECT_START');
    run(cat, 'a', 'bad input');
    edit(dog);
    assert.equal(read().length, 1);
    assert.equal(calls.failed, 1);
    edit(cat);
    assert.deepEqual(read(), []);
    run(cat, 'a', 'bad input');
    assert.equal(read().length, 1, 'it was not repaired');
    runtime.targets = [];
    assert.deepEqual(read(), [], 'another project was opened');
});

test('a compile error of a clone belongs to its sprite, and one that was asked for is left out', t => {
    const {runtime, cat, run} = project(), {read, calls} = watched(t, runtime);
    const clone = {...cat, id: 'clone', isOriginal: false};
    runtime.targets.push(clone);
    run(clone, 'b', 'bad input');
    assert.deepEqual(read(), [['error', 'cat', 'b', failure('bad input')]]);
    run(cat, 'a', 'Script explicitly disables compilation');
    assert.equal(read().length, 1);
    assert.equal(calls.failed, 1);
});

test('without a certain script a compile error names the sprite only', t => {
    const {runtime, cat, dog} = project(), {read} = watched(t, runtime);
    // The last thread belongs to another sprite.
    runtime.threads.push({target: dog, topBlock: 'd', triedToCompile: true, isCompiled: false});
    runtime.emit('COMPILE_ERROR', cat, 'bad input');
    assert.deepEqual(read(), [['error', 'cat', undefined, 'Cannot be compiled, so it runs in a slower way: bad input']]);
});

function open(t: TestContext, fixture = project()) {
    const vm = {runtime: fixture.runtime}, unread: boolean[] = [];
    const panel = connectProblemsPanel(vm as never, document, {getLocale: () => 'ja', getMessages: () => messages});
    const stop = onPanelUnread(vm, ids => {unread.push(ids.has('problems'));});
    t.after(() => {
        stop();
        panel.dispose();
    });
    const entry = panelEntries(vm).find(({id}) => id === 'problems')!;
    const text = (selector: string) => [...document.querySelectorAll(`.tw-problems ${selector}`)].map(node => node.textContent);
    return {...fixture, vm, panel, entry, unread, text};
}
const settled = () => wait(260);

test('the panel opens from the Panels menu, follows the project and hides a kind', async t => {
    const {runtime, notes, entry, text} = open(t);
    assert.equal(entry.label(true), 'エラー・警告');
    entry.show('drawer');
    assert.equal(entry.mode(), 'drawer');
    assert.match(text('.tw-problems__empty')[0]!, /^エラー・警告はありません。/);
    notes.environment = {cat: [{blockId: 'a', message: '使えません'}], dog: [{blockId: 'd', message: '使えないことがあります', level: 'caution'}]};
    runtime.emit('TW_PLUS_BLOCK_NOTES_CHANGED');
    await settled();
    assert.deepEqual(text('h3'), ['ネコ', 'イヌ']);
    assert.deepEqual(text('.tw-problems__item span:last-child'), ['使えません', '使えないことがあります']);
    assert.deepEqual([...document.querySelectorAll('.tw-problems__item [role=img]')].map(node => node.getAttribute('aria-label')), ['エラー', '警告']);
    const filter = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.tw-problems__filters button')]
        .find(button => button.textContent!.includes(name))!;
    assert.equal(filter('エラー').textContent, '!エラー 1');
    filter('エラー').focus();
    filter('エラー').click();
    assert.deepEqual(text('h3'), ['イヌ']);
    assert.equal(filter('エラー').getAttribute('aria-pressed'), 'false');
    assert.equal(document.activeElement, filter('エラー'), 'the focus is kept');
    entry.hide();
    assert.equal(entry.mode(), null);
});

test('a compile error while the panel is closed marks it in the menu until it is opened or repaired', async t => {
    const {cat, run, edit, entry, unread} = open(t);
    run(cat, 'a', 'bad input');
    assert.equal(unread.at(-1), true);
    edit(cat);
    await settled();
    assert.equal(unread.at(-1), false);
    run(cat, 'a', 'bad input');
    assert.equal(unread.at(-1), true);
    entry.show('drawer');
    assert.equal(unread.at(-1), false);
    run(cat, 'b', 'bad input');
    assert.equal(unread.at(-1), false, 'it is in view');
});

test('a long list is drawn in parts', async t => {
    const fixture = project(), many = target('many', 'たくさん', Object.fromEntries(Array.from({length: 250}, (_, i) => ['m' + i, 'motion_movesteps'])));
    fixture.runtime.targets.push(many);
    fixture.notes.conversion = {many: Array.from({length: 250}, (_, i) => ({blockId: 'm' + i, message: 'x'}))};
    const {entry, text} = open(t, fixture);
    entry.show('drawer');
    assert.equal(text('.tw-problems__item').length, 100);
    assert.deepEqual(text('.tw-problems__more'), ['さらに表示（残り150件）']);
    document.querySelector<HTMLButtonElement>('.tw-problems__more')!.click();
    assert.equal(text('.tw-problems__item').length, 200);
});

test('choosing a problem opens its sprite and centers its block; a block that is gone is told', async t => {
    const fixture = project(), {runtime, cat, dog, notes} = fixture, centered: string[] = [];
    let editing: Target = cat;
    const view = {id: 'v', groupId: 'g', targetId: 'cat', section: 1};
    t.after(connectProjectSearchNavigation(runtime as never, {
        getViews: () => ({views: () => [view], currentView: () => view, activateView: () => true, selectAsset() {},
            select(id) {editing = runtime.targets.find(item => item.id === id)!; view.targetId = id;},
            setViewSection(_, section) {view.section = section; return true;}}),
        getTarget: id => runtime.targets.find(item => item.id === id), getEditingTarget: () => editing,
        centerBlock: id => {centered.push(id);}, centerComment() {}
    } as never));
    notes.conversion = {dog: [{blockId: 'd', message: 'x'}]};
    const {entry, text} = open(t, fixture);
    entry.show('drawer');
    const item = document.querySelector<HTMLButtonElement>('.tw-problems__item')!;
    item.click();
    await wait(50);
    assert.equal(editing, dog);
    assert.equal(view.section, 0, 'the code of the sprite');
    assert.deepEqual(centered, ['d']);
    assert.ok(item.hasAttribute('data-current'));
    dog.blocks.remove('d');
    item.click();
    assert.deepEqual(text('[role=status]'), ['このブロックを表示できませんでした。']);
    assert.deepEqual(centered, ['d']);
});

test('disposing withdraws the panel and its listeners', t => {
    const {runtime, vm, panel, entry} = open(t);
    entry.show('drawer');
    panel.dispose();
    assert.equal(document.querySelectorAll('.tw-problems').length, 0);
    assert.equal(panelEntries(vm).length, 0);
    assert.deepEqual(runtime.eventNames(), []);
});
