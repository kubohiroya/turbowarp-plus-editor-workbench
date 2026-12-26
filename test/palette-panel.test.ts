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
    const palettes: {editing: boolean; onEditing(editing: boolean): void; disposed: boolean}[] = [];
    const panel = connectPalettePanel(vm, dom.window.document, {
        getLocale: () => 'ja',
        mountPalette(_mount, {editing, onEditing}) {
            const palette = {editing, onEditing, disposed: false};
            palettes.push(palette);
            return {edit(next) {palette.editing = next;}, dispose() {palette.disposed = true;}};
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
    assert.equal(entry.label(true), 'ブロックパレットエディタ');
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

test('whether palettes are arranged or only used is kept, and the button in the code always opens the editor', async t => {
    const {entry, palettes, panel} = await setup(t);
    entry.show('drawer');
    assert.equal(palettes[0].editing, true);
    palettes[0].onEditing(false);
    entry.hide();
    entry.show('drawer');
    assert.equal(palettes[1].editing, false);
    panel.edit();
    assert.equal(palettes[1].editing, true);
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
