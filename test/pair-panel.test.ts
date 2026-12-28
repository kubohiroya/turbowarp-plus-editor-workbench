// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

test('pair programming opens from the Panels menu and from its own button in the same panel', async t => {
    const dom = new JSDOM('<main></main><header></header>', {pretendToBeVisual: true, url: 'https://example.com/'});
    for (const [key, value] of Object.entries({window: dom.window, document: dom.window.document})) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    const {connectPairPanel} = await import('../dist/pair-panel.js');
    const {panelEntries} = await import('../dist/panel-registry.js');
    const {openPairPanel, registerPairController} = await import('@kubohiroya/turbowarp-plus-editor-pair-programming');
    const vm = {}, opened: unknown[] = [];
    const panel = connectPairPanel(vm, dom.window.document, {getLocale: () => 'ja',
        openFolder: (target, locale) => {opened.push([target === vm, locale]);}});
    t.after(() => {
        dom.window.close();
        for (const key of ['window', 'document']) Reflect.deleteProperty(globalThis, key);
    });
    const entry = panelEntries(vm).find(({id}) => id === 'pair-programming')!;
    const shown = () => dom.window.document.querySelectorAll('.tw-pair-panel').length;
    assert.equal(entry.label(true), 'ペアプログラミング');
    assert.equal(entry.mode(), null);
    entry.show('drawer');
    assert.equal(entry.mode(), 'drawer');
    // No Git project folder is open yet.
    [...dom.window.document.querySelectorAll<HTMLButtonElement>('.tw-pair-panel button')]
        .find(button => button.textContent === '作品フォルダーを開く')!.click();
    assert.deepEqual(opened, [[true, 'ja']]);
    entry.hide();
    assert.equal(entry.mode(), null);
    assert.equal(shown(), 0);

    const controller = {session: null, busy: false, editable: true, subscribe: () => () => {}, open: async () => {},
        host: {accounts: {modes: [], list: () => []}, workspace: async () => null}};
    const unregister = registerPairController(vm, controller as never);
    await openPairPanel(dom.window.document, controller as never, 'ja');
    assert.equal(entry.mode(), 'drawer', 'where it was shown last');
    assert.equal(shown(), 1);
    assert.equal(dom.window.document.querySelectorAll('dialog').length, 0);
    panel.dispose();
    unregister();
    assert.equal(shown(), 0);
    assert.equal(panelEntries(vm).length, 0);
});
