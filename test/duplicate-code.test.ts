import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

// A project in the structural shape project-model searches: each script is a chain of blocks without inputs.
type FakeBlock = {id: string; opcode: string; next?: string; shadow: boolean; fields: object; inputs: object};
function fakeTarget(id: string, name: string, scripts: string[][], isStage = false) {
    const blocks = new Map<string, FakeBlock>();
    const tops: string[] = [];
    scripts.forEach((opcodes, script) => {
        const ids = opcodes.map((_, index) => `${id}-${script}-${index}`);
        tops.push(ids[0]);
        opcodes.forEach((opcode, index) => blocks.set(ids[index],
            {id: ids[index], opcode, next: ids[index + 1], shadow: false, fields: {}, inputs: {}}));
    });
    return {
        id, isStage, isOriginal: true, variables: {}, comments: {},
        getName: () => name, getCostumes: () => [], getSounds: () => [],
        blocks: {getScripts: () => tops, getBlock: (block?: string) => block === undefined ? undefined : blocks.get(block),
            remove: (block: string) => blocks.delete(block)}
    };
}
const repeated = ['event_whenflagclicked', 'motion_movesteps', 'motion_turnright', 'looks_say', 'control_wait', 'motion_movesteps'];
function fakeProject() {
    const listeners = new Set<() => void>();
    const targets = [fakeTarget('stage', 'Stage', [], true), fakeTarget('cat', 'Cat', [repeated]),
        fakeTarget('dog', 'Dog', [repeated, ['event_whenkeypressed', 'looks_hide']])];
    return {
        targets,
        getTargetById: (id: string) => targets.find(target => target.id === id),
        on: (_: string, listener: () => void) => { listeners.add(listener); },
        removeListener: (_: string, listener: () => void) => { listeners.delete(listener); },
        emitProjectChanged: () => listeners.forEach(listener => listener()),
        listenerCount: () => listeners.size
    };
}

// Waits a bounded number of turns of the event loop, so a test fails rather than hangs.
async function until(condition: () => boolean, turns = 200) {
    for (let turn = 0; turn < turns && !condition(); turn++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(condition(), 'condition not reached');
}

test('the place for results is read and written through storage that may fail', async () => {
    const {readDuplicateDisplay, writeDuplicateDisplay} = await import('../dist/duplicate-code.js');
    const values = new Map<string, string>();
    const storage = {getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }};
    assert.equal(readDuplicateDisplay(storage), 'dialog');
    writeDuplicateDisplay('tab', storage);
    assert.equal(readDuplicateDisplay(storage), 'tab');
    const broken = {getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }};
    assert.equal(readDuplicateDisplay(broken), 'dialog');
    assert.doesNotThrow(() => writeDuplicateDisplay('tab', broken));
});

test('a search finds the same script in two sprites and turns stale when the project changes', async () => {
    const {createDuplicateCodeSearch, duplicateConditionDefaults} = await import('../dist/duplicate-code.js');
    const project = fakeProject();
    const search = createDuplicateCodeSearch(project);
    assert.equal(search.state.status, 'idle');
    project.emitProjectChanged();
    assert.equal(search.state.stale, false, 'no result to be stale yet');
    search.start(duplicateConditionDefaults);
    await until(() => search.state.status === 'complete');
    assert.deepEqual(search.state.progress, {done: 3, total: 3});
    assert.deepEqual(search.state.groups.map(group => [group.blockCount, group.occurrences.map(item => item.targetId)]),
        [[6, ['cat', 'dog']]]);
    project.emitProjectChanged();
    assert.equal(search.state.stale, true);
    search.start({...duplicateConditionDefaults, scope: 'target'}, 'dog');
    await until(() => search.state.status === 'complete');
    assert.equal(search.state.stale, false);
    assert.deepEqual(search.state.groups, [], 'one copy in the edited sprite is no duplicate');
    search.dispose();
    assert.equal(project.listenerCount(), 0);
});

test('cancelling keeps the duplicates found so far and ignores later updates', async () => {
    const {createDuplicateCodeSearch, duplicateConditionDefaults} = await import('../dist/duplicate-code.js');
    const project = fakeProject();
    const group = {id: 'd1', blockCount: 6, occurrences: [
        {targetId: 'cat', topBlockId: 'cat-0-0', endBlockId: 'cat-0-5', blockCount: 6},
        {targetId: 'dog', topBlockId: 'dog-0-0', endBlockId: 'dog-0-5', blockCount: 6}]};
    let release: () => void = () => {};
    let signal: AbortSignal | undefined;
    const find = async function* (_project: unknown, options: {signal?: AbortSignal}) {
        signal = options.signal;
        yield {progress: {done: 1, total: 3}, groups: [group], replaced: [], complete: false};
        await new Promise<void>(resolve => { release = resolve; });
        yield {progress: {done: 3, total: 3}, groups: [], replaced: [], complete: true};
    };
    const search = createDuplicateCodeSearch(project, find);
    search.start(duplicateConditionDefaults);
    await until(() => search.state.groups.length === 1);
    assert.equal(search.state.status, 'searching');
    search.cancel();
    assert.equal(signal?.aborted, true);
    assert.equal(search.state.status, 'cancelled');
    release();
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(search.state.status, 'cancelled');
    assert.deepEqual(search.state.groups, [group]);
    search.dispose();
});

test('describing a block uses the Scratch messages, then the opcode', async () => {
    const {describeBlock} = await import('../dist/duplicate-code.js');
    const project = fakeProject();
    const cat = project.targets[1];
    assert.equal(describeBlock(project, cat, 'cat-0-1', {MOTION_MOVESTEPS: 'move %1 steps'}), 'move … steps');
    assert.equal(describeBlock(project, cat, 'cat-0-0'), 'event whenflagclicked');
    assert.equal(describeBlock(project, cat, 'missing'), '');
});

async function mountHost(t, locale: string, {storage = new Map<string, string>(), find}: {storage?: Map<string, string>; find?: unknown} = {}) {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
    const globals = {window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true};
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    const React = await import('react');
    const {act} = React;
    const {createRoot} = await import('react-dom/client');
    const {DuplicateCodeHost, duplicateCodeOpener} = await import('../dist/duplicate-code.js');
    const {getDocumentWorkspace} = await import('../dist/document-workspace.js');
    const {connectProjectSearchNavigation} = await import('@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections');
    const project = fakeProject();
    const vm = {runtime: project, editingTarget: project.targets[1]};
    const moves: string[] = [];
    let current = 'cat';
    const views = {
        views: () => [{id: 'view', groupId: 'group', targetId: current, section: 0}],
        currentView: () => ({id: 'view', groupId: 'group', targetId: current, section: 0}),
        activateView: () => true,
        select: (id: string) => { current = id; vm.editingTarget = project.getTargetById(id)!; moves.push(`select ${id}`); },
        setViewSection: () => true,
        selectAsset() {}
    };
    const disconnectNavigation = connectProjectSearchNavigation(project as never, {
        getViews: () => views as never,
        getTarget: (id: string) => project.getTargetById(id) as never,
        getEditingTarget: () => vm.editingTarget as never,
        centerBlock: (id: string) => { moves.push(`center ${id}`); },
        centerComment() {}
    });
    const selected: string[] = [];
    const getScratchBlocks = () => ({Msg: {}, getMainWorkspace: () => ({
        getBlockById: (id: string) => ({select: () => selected.push(id)})})});
    const localStorage = {getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => { storage.set(key, value); }};
    const root = createRoot(dom.window.document.querySelector('main')!);
    const render = () => act(() => root.render(React.createElement(DuplicateCodeHost, {vm, locale, getScratchBlocks,
        storage: localStorage, ...(find ? {find} : {})})));
    render();
    t.after(() => {
        act(() => root.unmount());
        disconnectNavigation();
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    const document = dom.window.document;
    const open = () => act(() => duplicateCodeOpener(project)!());
    const dialog = () => document.querySelector('dialog');
    const submit = async (within: ParentNode = dialog()!) => {
        await act(async () => { (within.querySelector('button[type="submit"]') as HTMLButtonElement).click(); });
    };
    const settle = (condition: () => boolean) => act(async () => { await until(condition); });
    return {document, project, vm, moves, selected, storage, open, dialog, submit, act, settle, getDocumentWorkspace, render,
        duplicateCodeOpener};
}

test('the dialog offers the conditions with their defaults and a × to close it', async t => {
    const {open, dialog, act, project, duplicateCodeOpener} = await mountHost(t, 'ja');
    assert.ok(duplicateCodeOpener(project), 'the host connects the opener for its project');
    open();
    const frame = dialog()!;
    assert.equal(frame.querySelector('.tw-plus-dialog__title')!.textContent, '重複コードの検索');
    const close = frame.querySelector<HTMLButtonElement>('.tw-plus-dialog__close')!;
    assert.equal(close.getAttribute('aria-label'), '閉じる');
    assert.equal(close.getAttribute('title'), '閉じる');
    assert.ok(close.querySelector('svg'), 'the close button is an icon');
    assert.equal(close.textContent, '');
    assert.equal(frame.querySelector('select')!.value, 'structure');
    assert.deepEqual([...frame.querySelectorAll('option')].map(option => option.textContent), ['構造一致', '名前・値の違いを許す', '完全一致']);
    assert.equal(frame.querySelector<HTMLInputElement>('input[type="number"]')!.value, '5');
    const checked = [...frame.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
        .map(input => [input.parentElement!.textContent, input.checked]);
    assert.deepEqual(checked, [['作品全体', true], ['編集中のスプライト', false], ['このダイアログ', true], ['タブ', false]]);
    act(() => close.click());
    assert.equal(dialog(), null);
});

test('results list the sprites, the first block, the size and the count, and a place moves the editor there', async t => {
    const {open, dialog, submit, moves, selected, storage, act, settle} = await mountHost(t, 'en');
    open();
    // The search button sits in the shared action row as the main action.
    const searchButton = dialog()!.querySelector('button[type="submit"]') as HTMLButtonElement;
    assert.equal(searchButton.dataset.dialogAction, 'confirm');
    assert.ok(searchButton.parentElement!.classList.contains('tw-plus-dialog-actions'));
    await submit();
    await settle(() => Boolean(dialog()?.querySelector('.tw-duplicate-code__group')));
    assert.equal(storage.get('tw-plus-duplicate-code-display'), 'dialog');
    assert.equal(dialog()!.querySelector('[role="status"]')!.textContent, 'Found 1 duplicate.');
    const summary = [...dialog()!.querySelectorAll('.tw-duplicate-code__summary > span')].map(span => span.textContent);
    assert.deepEqual(summary, ['Cat, Dog', 'event whenflagclicked', '6 blocks', '2 places']);
    const places = [...dialog()!.querySelectorAll<HTMLButtonElement>('.tw-duplicate-code__places button')];
    assert.deepEqual(places.map(button => button.getAttribute('aria-label')),
        ['Go to place 1: Cat, event whenflagclicked', 'Go to place 2: Dog, event whenflagclicked']);
    act(() => places[1].click());
    await settle(() => selected.length > 0);
    assert.deepEqual(moves, ['select dog', 'center dog-0-0']);
    assert.deepEqual(selected, ['dog-0-0']);
    assert.equal(dialog(), null, 'moving from the dialog closes it');
});

test('a changed project marks the results stale, and a removed place asks for a new search', async t => {
    const {open, dialog, submit, project, act, moves, settle} = await mountHost(t, 'en');
    open();
    await submit();
    await settle(() => Boolean(dialog()?.querySelector('.tw-duplicate-code__group')));
    act(() => project.emitProjectChanged());
    assert.match(dialog()!.querySelector('[data-kind="stale"]')!.textContent!, /project has changed/);
    assert.ok(dialog()!.querySelector('.tw-duplicate-code__results[data-stale]'));
    project.targets[2].blocks.remove('dog-0-0');
    act(() => dialog()!.querySelectorAll<HTMLButtonElement>('.tw-duplicate-code__places button')[1].click());
    assert.equal(dialog()!.querySelector('[role="alert"]')!.textContent, 'That code is no longer there. Search again.');
    assert.deepEqual(moves, []);
    assert.equal(dialog()!.querySelector('button[type="submit"]')!.textContent, 'Search again');
});

test('while searching the dialog shows progress, partial results and a cancel button; cancelling keeps them', async t => {
    let release: () => void = () => {};
    const find = async function* () {
        yield {progress: {done: 1, total: 4}, replaced: [], complete: false, groups: [{id: 'd1', blockCount: 6, occurrences: [
            {targetId: 'cat', topBlockId: 'cat-0-0', endBlockId: 'cat-0-5', blockCount: 6},
            {targetId: 'dog', topBlockId: 'dog-0-0', endBlockId: 'dog-0-5', blockCount: 6}]}]};
        await new Promise<void>(resolve => { release = resolve; });
    };
    const {open, dialog, submit, act, settle} = await mountHost(t, 'ja', {find});
    open();
    await submit();
    await settle(() => Boolean(dialog()?.querySelector('.tw-duplicate-code__group')));
    const progress = dialog()!.querySelector('progress')!;
    assert.equal(progress.getAttribute('value'), '1');
    assert.equal(progress.getAttribute('max'), '4');
    assert.equal(dialog()!.querySelector('[role="status"] span')!.textContent, '検索中… 4 個のスクリプトのうち 1 個');
    const cancel = [...dialog()!.querySelectorAll('button')].find(button => button.textContent === '検索をやめる')!;
    act(() => cancel.click());
    await act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 5)); });
    assert.equal(dialog()!.querySelector('progress'), null);
    assert.equal(dialog()!.querySelector('[role="status"]')!.textContent,
        '検索を途中で止めました。それまでに見つかった 1 件を示しています。');
    assert.ok(dialog()!.querySelector('.tw-duplicate-code__results[data-partial] .tw-duplicate-code__group'));
});

test('choosing a tab shows the results in a tab and becomes the next default', async t => {
    const {open, dialog, submit, act, settle, getDocumentWorkspace, vm, document, storage} = await mountHost(t, 'en');
    const element = document.createElement('section');
    document.body.append(element);
    const requests: {title?: string; area?: string}[] = [];
    let session: {dispose(): void} | undefined;
    const disconnect = getDocumentWorkspace(vm).connect(request => {
        requests.push(request);
        session = request.mount(element, () => {});
    });
    t.after(disconnect);
    open();
    act(() => [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
        .find(input => input.parentElement!.textContent === 'A tab')!.click());
    await submit();
    assert.equal(dialog(), null, 'the dialog gives way to the tab');
    assert.deepEqual(requests.map(({title, area}) => ({title, area})), [{title: 'Find Duplicate Code', area: 'tw-plus-duplicate-code'}]);
    await settle(() => Boolean(element.querySelector('.tw-duplicate-code__group')));
    assert.ok(element.querySelector('.tw-duplicate-code[data-place="tab"]'));
    assert.equal(element.querySelectorAll('input[type="radio"]').length, 2, 'the tab offers only the scope');
    assert.equal(storage.get('tw-plus-duplicate-code-display'), 'tab');
    // The dialog opened again sets the conditions only; the results stay in the tab.
    open();
    assert.equal(dialog()!.querySelector('.tw-duplicate-code__results'), null);
    act(() => session!.dispose());
    assert.equal(element.querySelector('.tw-duplicate-code'), null);
});

test('the remembered place is the default the next time', async t => {
    const {open, dialog} = await mountHost(t, 'en', {storage: new Map([['tw-plus-duplicate-code-display', 'tab']])});
    open();
    const tab = [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
        .find(input => input.parentElement!.textContent === 'A tab')!;
    assert.equal(tab.checked, true);
});
