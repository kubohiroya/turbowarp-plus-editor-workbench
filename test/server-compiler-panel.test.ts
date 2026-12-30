// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

test('the server program panel keeps its result while hidden and shows blocks in the code area', async t => {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true, url: 'https://example.com/'});
    for (const [key, value] of Object.entries({window: dom.window, document: dom.window.document})) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    t.after(() => {
        dom.window.close();
        for (const key of ['window', 'document']) Reflect.deleteProperty(globalThis, key);
    });
    const {connectServerCompilerPanel} = await import('../dist/server-compiler-panel.js');
    const {panelEntries} = await import('../dist/panel-registry.js');
    const {connectProjectSearchNavigation} = await import('@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections');
    const frame = () => new Promise(resolve => dom.window.requestAnimationFrame(resolve));

    const make = (id: string) => {
        const blocks = new Map([[`${id}-block`, {id: `${id}-block`}]]);
        return {id, isStage: false, isOriginal: true, variables: {}, getName: () => id, blocks: {getBlock: (block: string) => blocks.get(block), blocks}};
    };
    const targets = [make('cat'), make('dog')], centered: string[] = [];
    const vm = {runtime: {targets}};
    let editing = targets[0];
    const view = {id: 'v', groupId: 'g', targetId: 'cat', section: 0};
    connectProjectSearchNavigation(vm.runtime as never, {
        getTarget: (id: string) => targets.find(target => target.id === id), getEditingTarget: () => editing,
        getViews: () => ({views: () => [view], currentView: () => view, activateView: () => true, setViewSection: () => true, selectAsset() {},
            select(id: string) {editing = targets.find(target => target.id === id)!; view.targetId = id;}}),
        centerBlock: (id: string) => centered.push(`${editing.id}/${id}`), centerComment() {}
    } as never);

    type Ports = Parameters<Parameters<typeof connectServerCompilerPanel>[2]['mountCompiler']>[1];
    const mounts: Ports[] = [];
    let disposed = 0, title = 'Board';
    const panel = connectServerCompilerPanel(vm, dom.window.document, {
        getLocale: () => 'ja', getTitle: () => title,
        mountCompiler(element, ports) {
            mounts.push(ports);
            element.textContent = 'converted';
            return {dispose() {disposed++; element.textContent = '';}};
        }
    });
    const entry = panelEntries(vm).find(({id}) => id === 'server-compiler')!;
    assert.equal(entry.label(true), 'サーバー用プログラム');
    assert.equal(entry.label(false), 'Server program');
    assert.equal(entry.mode(), null);
    assert.equal(mounts.length, 0, 'nothing is mounted before it is opened');

    entry.show('drawer');
    assert.equal(entry.mode(), 'drawer');
    assert.equal(mounts[0].vm, vm);
    assert.equal(mounts[0].locale, 'ja');
    assert.equal(mounts[0].title, 'Board');
    dom.window.document.querySelector<HTMLButtonElement>('[aria-label="隠す"]')!.click();
    assert.equal(entry.mode(), null);
    entry.show('drawer');
    assert.equal(mounts.length, 1, 'the result is kept while hidden');
    assert.equal(disposed, 0);

    mounts[0].showBlock({targetId: 'dog', blockId: 'dog-block'});
    await frame();
    assert.deepEqual(centered, ['dog/dog-block'], 'the block is centered in its own sprite');
    // Only the last of two quick choices is shown, and a block that is gone moves nothing.
    mounts[0].showBlock({targetId: 'cat', blockId: 'cat-block'});
    mounts[0].showBlock({targetId: 'dog', blockId: 'dog-block'});
    await frame();
    mounts[0].showBlock({targetId: 'cat', blockId: 'gone'});
    mounts[0].showBlock({targetId: 'gone', blockId: 'cat-block'});
    await frame();
    assert.deepEqual(centered, ['dog/dog-block', 'dog/dog-block']);
    assert.equal(editing.id, 'dog');

    mounts[0].showBlock({targetId: 'cat', blockId: 'cat-block'});
    entry.hide();
    await frame();
    assert.equal(centered.length, 2, 'closing the panel cancels the move');
    assert.equal(disposed, 1);
    title = 'Shop';
    entry.show('drawer');
    assert.equal(mounts[1].title, 'Shop');
    panel.dispose();
    assert.equal(disposed, 2);
    assert.equal(panelEntries(vm).length, 0);
    assert.equal(dom.window.document.querySelector('[data-panel-host]'), null);
});
