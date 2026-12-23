import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {createPanelHost} from '../dist/panel-host.js';
import {claimDrawer} from '../dist/drawer-owner.js';
import {getDocumentWorkspace} from '../dist/document-workspace.js';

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
