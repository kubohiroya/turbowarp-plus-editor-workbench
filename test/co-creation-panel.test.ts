// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

test('the co-creation panel opens in the drawer, not in a window, and stays mounted while hidden', async t => {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true, url: 'https://example.com/'});
    for (const [key, value] of Object.entries({window: dom.window, document: dom.window.document})) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    t.after(() => {
        dom.window.close();
        for (const key of ['window', 'document']) Reflect.deleteProperty(globalThis, key);
    });
    const {connectCoCreationPanel} = await import('../dist/co-creation-panel.js');
    const {panelEntries} = await import('../dist/panel-registry.js');
    const vm = {};
    const log: string[] = [];
    const panel = connectCoCreationPanel(vm, dom.window.document, {
        getLocale: () => 'ja',
        mountCoCreation(element) {
            log.push('mounted');
            element.textContent = 'invite';
            return {dispose() {log.push('disposed'); element.textContent = '';}};
        }
    });
    const [entry] = panelEntries(vm);
    assert.deepEqual([entry.id, entry.label(true), entry.label(false), entry.mode()],
        ['co-creation', '友だちといっしょに作る', 'Make together with a friend', null]);
    assert.deepEqual((['drawer', 'tab', 'window'] as const).map(mode => entry.can!(mode)), [true, true, false]);
    assert.deepEqual(log, [], 'nothing is mounted before it is opened');

    entry.show('drawer');
    assert.equal(entry.mode(), 'drawer');
    const button = (label: string) => dom.window.document.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    button('隠す').click();
    assert.equal(entry.mode(), null);
    entry.show('drawer');
    assert.deepEqual(log, ['mounted']);
    button('閉じる').click();
    assert.deepEqual(log, ['mounted', 'disposed']);
    entry.show('drawer');
    panel.dispose();
    assert.deepEqual(log, ['mounted', 'disposed', 'mounted', 'disposed']);
    assert.equal(panelEntries(vm).length, 0);
    assert.equal(dom.window.document.querySelector('[data-panel-host]'), null);
});
