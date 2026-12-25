// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

async function setup(t, saved: Record<string, string> = {}) {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true, url: 'https://example.com/'});
    for (const [key, value] of Object.entries({window: dom.window, document: dom.window.document})) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    for (const [key, value] of Object.entries(saved)) dom.window.localStorage.setItem(key, value);
    const {connectPalettePanel} = await import('../dist/palette-panel.js');
    const {panelEntries} = await import('../dist/panel-registry.js');
    const {getDocumentWorkspace} = await import('../dist/document-workspace.js');
    const vm = {};
    const palettes: {hides(): boolean; updates: number; disposed: boolean}[] = [];
    const panel = connectPalettePanel(vm, dom.window.document, {
        getLocale: () => 'ja',
        mountPalette(_mount, {hidesCodePalettes}) {
            const palette = {hides: hidesCodePalettes, updates: 0, disposed: false};
            palettes.push(palette);
            return {update() {palette.updates++;}, dispose() {palette.disposed = true;}};
        }
    });
    t.after(() => {
        panel.dispose();
        dom.window.close();
        for (const key of ['window', 'document']) Reflect.deleteProperty(globalThis, key);
    });
    return {dom, panel, palettes, entry: panelEntries(vm).find(({id}) => id === 'block-palette')!,
        workspace: getDocumentWorkspace(vm), stored: () => dom.window.localStorage.getItem('tw-plus.block-palette')};
}

test('the palette is drawn while its panel is on screen, and closing the panel forgets the place', async t => {
    const {entry, palettes, stored} = await setup(t);
    assert.equal(entry.label(true), 'ブロックパレット');
    assert.equal(entry.mode(), null);
    assert.equal(palettes.length, 0);
    entry.show('drawer');
    assert.equal(entry.mode(), 'drawer');
    assert.equal(palettes.length, 1);
    assert.equal(stored(), 'drawer');
    entry.hide();
    assert.equal(entry.mode(), null);
    assert.ok(palettes[0].disposed);
    assert.equal(stored(), null);
});

test('the palettes in the code stay until the user hides them', async t => {
    const {entry, palettes} = await setup(t);
    entry.show('drawer');
    assert.equal(palettes[0].hides(), false);
    entry.option!.toggle();
    assert.ok(entry.option!.checked());
    assert.equal(palettes[0].hides(), true);
    assert.equal(palettes[0].updates, 1);
});

test('a tab comes back once the tabs of the project are in place, also after another project replaced them', async t => {
    const {entry, palettes, workspace, stored} = await setup(t, {'tw-plus.block-palette': 'tab'});
    let settled = false;
    let session: {dispose(): void} | undefined;
    workspace.connect(request => {
        const mount = document.body.appendChild(document.createElement('div'));
        session = request.mount(mount, () => {});
    }, undefined, undefined, () => settled);
    assert.equal(entry.mode(), null, 'the tabs are not in place yet');
    settled = true;
    workspace.notifySave();
    assert.equal(entry.mode(), 'tab');
    settled = false;
    session!.dispose();
    assert.equal(entry.mode(), null);
    assert.equal(stored(), 'tab', 'the user did not close it');
    settled = true;
    workspace.notifySave();
    assert.equal(entry.mode(), 'tab');
    session!.dispose();
    assert.equal(stored(), null, 'the user closed it');
    assert.equal(palettes.length, 2);
});
