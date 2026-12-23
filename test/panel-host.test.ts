import assert from 'node:assert/strict';
import {test, before, after} from 'node:test';
import {JSDOM} from 'jsdom';
import {createPanelHost} from '../dist/panel-host.js';
import {claimDrawer} from '../dist/drawer-owner.js';
import {getDocumentWorkspace} from '../dist/document-workspace.js';

const dom = new JSDOM();
before(() => Object.assign(globalThis, {window: dom.window, document: dom.window.document}));
after(() => {
    Reflect.deleteProperty(globalThis, 'window');
    Reflect.deleteProperty(globalThis, 'document');
    dom.window.close();
});

test('moving the same view, hiding it and cancelling a pending popup never close the session', async () => {
    const doc = new JSDOM('<main></main>', {url: 'https://example.org/'}).window.document;
    const content = doc.createElement('div');
    const vm = {};
    let closes = 0, released = 0, finish;
    const panel = createPanelHost(vm, doc, {open: () => ({
        ready: new Promise(resolve => {finish = resolve;}),
        disconnected: new AbortController().signal, close() {released++; }
    })})({id: 'test', title: 'Test', content, japanese: false, onClose: () => closes++});
    panel.show();
    assert.ok(content.closest('aside'));
    claimDrawer(doc, 'left', () => {});
    assert.equal(content.closest('aside').hidden, false);
    claimDrawer(doc, 'right', () => {});
    assert.equal(content.closest('aside').hidden, true);
    panel.show();
    assert.equal(content.closest('aside').hidden, false);
    let session;
    getDocumentWorkspace(vm).connect(request => {
        session = request.mount(doc.querySelector('main'), () => session.dispose());
    });
    panel.show('window');
    panel.show('tab');
    finish({mount: doc.createElement('div')});
    await Promise.resolve();
    assert.equal(released, 1);
    assert.ok(content.closest('main'));
    panel.show('drawer');
    assert.equal(closes, 0);
    panel.close();
    assert.equal(closes, 1);
    assert.equal(content.isConnected, false);
    doc.defaultView.close();
});

test('blocked popup falls back to drawer, and preserves a working view on retry', () => {
    const doc = new JSDOM().window.document;
    const content = doc.createElement('div');
    const panel = createPanelHost({}, doc, {open: () => null})({
        id: 'test', title: 'Test', content, japanese: true, onClose: () => assert.fail()
    });
    panel.show('window');
    const parent = content.closest('aside');
    assert.ok(parent);
    panel.show('window');
    assert.equal(content.closest('aside'), parent);
    assert.match(parent.textContent, /開けません/);
    panel.dispose();
    doc.defaultView.close();
});

test('all six transitions preserve one view and only a user window close ends observation', async () => {
    const doc = new JSDOM('<main></main>', {url: 'https://example.org/'}).window.document;
    const vm = {};
    let session, child, disconnect, closed = 0;
    getDocumentWorkspace(vm).connect(request => {
        if (!session) session = request.mount(doc.querySelector('main'), () => {
            session.dispose();
            session = undefined;
        });
    });
    const content = doc.createElement('input');
    content.value = '16 / 17';
    const panel = createPanelHost(vm, doc, {open() {
        const target = new JSDOM('<main></main>').window;
        target.focus = () => {};
        child = target.document;
        const signal = new AbortController();
        disconnect = () => signal.abort('child-closed');
        return {ready: Promise.resolve({mount: child.querySelector('main')}), disconnected: signal.signal,
            close() {signal.abort(); target.close();}};
    }})({id: 'test', title: 'Test', content, japanese: false, onClose: () => closed++});
    for (const mode of ['drawer', 'tab', 'window', 'drawer', 'window', 'tab', 'drawer', 'window']) {
        panel.show(mode);
        await Promise.resolve();
        assert.equal(closed, 0);
        assert.equal(content.ownerDocument, mode === 'window' ? child : doc);
        assert.equal(content.value, '16 / 17');
        assert.equal(content.isConnected, true);
        assert.equal(doc.querySelectorAll('[data-panel-host]').length, mode === 'window' ? 0 : 1);
    }
    disconnect();
    assert.equal(closed, 1);
    assert.equal(content.ownerDocument, doc);
    assert.equal(content.isConnected, false);
    panel.show('drawer');
    assert.equal(content.value, '16 / 17');
    panel.dispose();
    assert.equal(closed, 1);
    doc.defaultView.close();
});

test('the stage layout button marks the active mode and supports arrows and Escape', () => {
    const doc = dom.window.document;
    const panel = createPanelHost({}, doc)({id: 'example', title: 'データ構造の観察',
        content: doc.createElement('div'), japanese: true, onClose() {}});
    panel.show();
    const trigger = doc.querySelector('button[aria-haspopup="menu"]');
    assert.equal(trigger.title, 'データ構造の観察（レイアウト）');
    assert.equal(doc.querySelector('select'), null);
    const key = (name: string) => doc.activeElement.dispatchEvent(
        new dom.window.KeyboardEvent('keydown', {key: name, bubbles: true}));
    trigger.focus();
    key('ArrowDown');
    assert.equal(doc.querySelector('[aria-current=true]').textContent, '引出しで表示');
    key('ArrowDown');
    assert.equal(doc.activeElement.textContent, 'タブで表示');
    key('Escape');
    assert.equal(doc.activeElement, trigger);
    assert.equal(doc.querySelector('[role=menu]'), null);
    panel.dispose();
});
