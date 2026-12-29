import assert from 'node:assert/strict';
import test, {after, before} from 'node:test';
import {JSDOM} from 'jsdom';
import {attachDebuggerPanel, debuggerReference, dockedClass, offerDebugger, openDebuggerLogs} from '../dist/debugger-panel.js';
import {panelEntries} from '../dist/panel-registry.js';
import {getDocumentWorkspace} from '../dist/document-workspace.js';

// React renders the panel's layout menu, which needs the globals.
const reactDom = new JSDOM();
before(() => Object.assign(globalThis, {window: reactDom.window, document: reactDom.window.document}));
after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'document');
    reactDom.window.close();
});

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

// A stand-in for the editor add-on: it opens and closes its window only through the inline display,
// and drags the window by its header.
const createDebugger = (document: Document) => {
    const element = document.createElement('div');
    element.className = 'sa-debugger-interface';
    const header = document.createElement('div');
    const tab = document.createElement('li');
    header.append(tab);
    element.append(header);
    const button = document.createElement('div');
    button.className = 'sa-debugger-container';
    document.body.append(button);
    const visibility: boolean[] = [];
    const setVisible = (visible: boolean) => {
        visibility.push(visible);
        element.style.display = visible ? 'flex' : '';
    };
    button.addEventListener('click', () => setVisible(true));
    let drags = 0;
    header.addEventListener('pointerdown', () => drags++);
    return {element, header, tab, button, setVisible, visibility, drags: () => drags};
};

// What the sprite tabs connect: one panel per reference, and a repeated open only activates it.
const connectWorkspace = (vm: object, document: Document) => {
    const panels = new Map<string, {slot: HTMLElement; title: string; icon?: string; session: {requestClose(): void; dispose(): void}}>();
    let activations = 0;
    const key = (reference: {providerId: string; documentId: string}) => reference.providerId + '/' + reference.documentId;
    const disconnect = getDocumentWorkspace(vm).connect(request => {
        const id = key(request.reference);
        if (panels.has(id)) {
            activations++;
            return;
        }
        const slot = document.createElement('div');
        document.body.append(slot);
        const close = () => {
            const panel = panels.get(id);
            if (!panel) return;
            panels.delete(id);
            panel.slot.remove();
            panel.session.dispose();
        };
        const panel = {slot, title: request.title, icon: request.icon, session: undefined};
        panels.set(id, panel);
        panel.session = request.mount(slot, close);
    });
    return {panel: () => panels.get(key(debuggerReference)), activations: () => activations, disconnect};
};

const click = (window: Window, element: Element) =>
    element.dispatchEvent(new window.MouseEvent('click', {bubbles: true}));

test('the debugger opens as a workspace tab and closes with it from either side', async () => {
    // The page's language is not set in every layout; the GUI's own locale names the tab.
    const {window} = new JSDOM('<!doctype html><html lang=""><body></body></html>');
    const {document} = window;
    const vm = {};
    const workspace = connectWorkspace(vm, document);
    const debug = {...createDebugger(document), getLocale: () => 'ja'};
    const attached = attachDebuggerPanel(debug, {document, vm});
    assert.equal(debug.element.parentElement, document.body, 'a closed debugger waits in the body');

    click(window, debug.button);
    await settle();
    const panel = workspace.panel();
    assert.ok(panel.slot.contains(debug.element), 'opening moves the window into the tab');
    assert.ok(debug.element.classList.contains(dockedClass));
    assert.equal(panel.title, 'デバッガー');
    // The tab carries the ladybug that marks debugging in the editor.
    assert.ok(decodeURIComponent(panel.icon ?? '').includes('\u{1F41E}'));

    // Opening it again brings the existing tab forward instead of adding another.
    click(window, debug.button);
    await settle();
    assert.equal(workspace.activations(), 1);
    assert.equal(workspace.panel(), panel);

    // In a tab the header is not a drag handle.
    debug.tab.dispatchEvent(new window.Event('pointerdown', {bubbles: true}));
    assert.equal(debug.drags(), 0);

    // The tab's close button closes the debugger through the add-on.
    panel.session.requestClose();
    await settle();
    assert.equal(workspace.panel(), undefined);
    assert.equal(debug.visibility.at(-1), false);
    assert.equal(debug.element.parentElement, document.body);
    assert.ok(!debug.element.classList.contains(dockedClass));

    // Closing the debugger itself closes its tab.
    debug.setVisible(true);
    await settle();
    assert.ok(workspace.panel());
    debug.setVisible(false);
    await settle();
    assert.equal(workspace.panel(), undefined);
    assert.equal(debug.element.parentElement, document.body);
    attached.dispose();
    workspace.disconnect();
});

test('a pause brings the docked debugger tab forward', async () => {
    const {window} = new JSDOM('<!doctype html><html><body></body></html>');
    const {document} = window;
    const vm = {};
    const workspace = connectWorkspace(vm, document);
    const debug = {...createDebugger(document), getLocale: () => 'ja'};
    const unpause = document.createElement('div');
    unpause.className = 'sa-debugger-unpause-container';
    unpause.style.display = 'none';
    debug.element.append(unpause);
    const attached = attachDebuggerPanel(debug, {document, vm});
    click(window, debug.button);
    await settle();
    assert.ok(workspace.panel());
    const opened = workspace.activations();

    // The add-on pauses: its Continue button appears while the window itself stays open.
    unpause.style.display = '';
    await settle();
    assert.equal(workspace.activations(), opened + 1, 'the pause brings the tab forward');

    // Staying paused, or continuing, does not move the tab again.
    debug.element.style.display = 'flex';
    await settle();
    unpause.style.display = 'none';
    await settle();
    assert.equal(workspace.activations(), opened + 1);

    // The next pause brings it forward again.
    unpause.style.display = '';
    await settle();
    assert.equal(workspace.activations(), opened + 2);
    attached.dispose();
    workspace.disconnect();
});

test('without a workspace that takes panels the debugger stays the floating window', async () => {
    const {window} = new JSDOM('<!doctype html><html lang="en"><body></body></html>');
    const {document} = window;
    const debug = createDebugger(document);
    attachDebuggerPanel(debug, {document, vm: {}});
    debug.setVisible(true);
    await settle();
    assert.equal(debug.element.parentElement, document.body);
    assert.ok(!debug.element.classList.contains(dockedClass));
    debug.header.dispatchEvent(new window.Event('pointerdown', {bubbles: true}));
    assert.equal(debug.drags(), 1, 'the floating window still drags by its header');
});

test('the Panels menu moves the debugger, and turns on an add-on that is off', async () => {
    const {window} = new JSDOM('<!doctype html><html lang="ja"><body></body></html>', {url: 'https://example.org/'});
    const {document} = window;
    const vm = {};
    let enabled = 0;
    offerDebugger(vm, () => enabled++);
    const entry = () => panelEntries(vm).find(({id}) => id === 'debugger');
    assert.equal(entry().mode(), null);
    entry().show('drawer');
    assert.equal(enabled, 1);
    const debug = createDebugger(document);
    debug.tab.className = 'sa-debugger-tab-selected';
    const attached = attachDebuggerPanel(debug, {document, vm});
    await settle();
    assert.equal(entry().mode(), 'drawer', 'it opens where the menu asked');
    assert.ok(debug.element.closest('aside'));
    entry().hide();
    await settle();
    assert.equal(entry().mode(), null);
    assert.equal(debug.element.parentElement, document.body);
    assert.equal(debug.visibility.at(-1), false);
    attached.dispose();
});

// The docked toolbar continues the debugger's own tab, so it must share the selected tab's color
// rather than the unselected tabs' (which, in the dark theme, made the panel look like another tab's).
test('the docked debugger toolbar takes the selected tab color', async () => {
    const {readFile} = await import('node:fs/promises');
    const editor = await readFile(new URL('../src/editor.css', import.meta.url), 'utf8');
    const panel = await readFile(new URL('../src/debugger-panel.css', import.meta.url), 'utf8');
    const color = (source: string, pattern: RegExp) => source.match(pattern)?.[1]?.trim();
    const selected = color(editor, /--dv-activegroup-visiblepanel-tab-background-color:\s*var\((--[\w-]+)/);
    const unselected = color(editor, /--dv-activegroup-hiddenpanel-tab-background-color:\s*var\((--[\w-]+)/);
    const toolbar = color(panel,
        /\.tw-plus-debugger-docked \[class\*="card_header-buttons_"\] \{\s*background-color:\s*var\((--[\w-]+)/);
    assert.ok(selected);
    assert.equal(toolbar, selected);
    assert.notEqual(toolbar, unselected);
});

test('opening the logs selects their tab and shows the debugger where it belongs', async () => {
    const {window} = new JSDOM('<!doctype html><html lang=""><body></body></html>');
    const {document} = window;
    const vm = {};
    openDebuggerLogs(vm);
    const workspace = connectWorkspace(vm, document);
    const debug = createDebugger(document);
    debug.header.className = 'sa-debugger-tabs';
    const threads = document.createElement('li');
    debug.header.append(threads);
    const selected: string[] = [];
    debug.tab.addEventListener('click', () => selected.push('logs'));
    threads.addEventListener('click', () => selected.push('threads'));
    const panel = attachDebuggerPanel(debug, {document, vm, getLocale: () => 'ja'});
    openDebuggerLogs(vm);
    assert.deepEqual(selected, ['logs']);
    assert.deepEqual(debug.visibility, [true]);
    assert.ok(workspace.panel()!.slot.contains(debug.element));
    // Open behind another tab: it comes forward.
    const before = workspace.activations();
    openDebuggerLogs(vm);
    assert.ok(workspace.activations() > before);
    panel.dispose();
    openDebuggerLogs(vm);
    assert.equal(selected.length, 2, 'a detached debugger is left alone');
});

test('the project\'s VM gives the language when the add-on does not', async () => {
    const {window} = new JSDOM('<!doctype html><html lang="en"><body></body></html>');
    const {document} = window;
    const vm = {getLocale: () => 'ja'};
    const workspace = connectWorkspace(vm, document);
    const debug = createDebugger(document);
    const attached = attachDebuggerPanel(debug, {document, vm});
    click(window, debug.button);
    await settle();
    assert.equal(workspace.panel()!.title, 'デバッガー');
    attached.dispose();
    workspace.disconnect();
});
