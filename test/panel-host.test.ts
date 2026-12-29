import assert from 'node:assert/strict';
import {test, before, after} from 'node:test';
import {JSDOM} from 'jsdom';
import {createPanelHost, drawerPlacement} from '../dist/panel-host.js';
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

test('drawer placement chooses the free side of a visible stage and handles narrow viewports', () => {
    assert.deepEqual(drawerPlacement(1440,{left:996,right:1440,width:444,height:800}),
        {right:444,width:420,edge:'left',besideStage:true});
    assert.deepEqual(drawerPlacement(1440,{left:0,right:480,width:480,height:360}),
        {right:0,width:420,edge:'right',besideStage:true});
    assert.deepEqual(drawerPlacement(500,{left:160,right:500,width:340,height:400}),
        {right:0,width:420,edge:'left',besideStage:false});
});

test('report actual placement and fallback, not just the requested layout', async () => {
    const doc = new JSDOM('<main></main>', {url:'https://example.org/'}).window.document;
    const content=doc.createElement('div'), vm={}, reports=[];
    const panel=createPanelHost(vm,doc,{open:()=>null})({id:'inspect',title:'Inspector',
        content,japanese:false,avoidStage:true,onClose(){}});
    panel.show('tab',result=>reports.push(result));
    assert.deepEqual(reports,[{mode:'drawer',besideStage:false,fallback:true}]);
    let session;
    getDocumentWorkspace(vm).connect(request=>{
        if (!session) session=request.mount(doc.querySelector('main'),()=>{session.dispose();session=undefined;});
    });
    panel.show('tab',result=>reports.push(result));
    assert.deepEqual(reports.at(-1),{mode:'tab'});
    panel.show('window',result=>reports.push(result));
    assert.deepEqual(reports.at(-1),{mode:'tab',fallback:true});
    panel.dispose();
    doc.defaultView.close();
});

test('inspector drawer stays beside a stage and tracks stage resizing without hiding it', () => {
    const doc = new JSDOM('<div data-plus-stage-frame></div>', {url:'https://example.org/'}).window.document;
    const win = doc.defaultView;
    Object.defineProperty(win,'innerWidth',{value:1440, configurable:true});
    const stage = doc.querySelector('[data-plus-stage-frame]');
    let left = 1000;
    stage.getBoundingClientRect = () => ({left,right:1440,width:1440-left,height:600});
    let stageHidden = false;
    claimDrawer(doc,'right',()=>{stageHidden=true;});
    const content = doc.createElement('div');
    const panel = createPanelHost({},doc)({id:'data-inspector',title:'Inspector',
        japanese:false,content,avoidStage:true,onClose(){}});
    panel.show('drawer');
    const drawer=content.closest('aside');
    assert.equal(drawer.style.right,'440px');
    assert.equal(drawer.style.width,'420px');
    assert.equal(stageHidden,false);
    left=800;
    win.dispatchEvent(new win.Event('resize'));
    assert.equal(drawer.style.right,'640px');
    assert.equal(drawer.dataset.besideStage,'true');
    assert.equal(stageHidden,false);
    panel.dispose();
    win.close();
});

test('in a tab strip the panel leaves its title, layout menu and close button to the strip, and has them elsewhere', () => {
    const doc = new JSDOM('<main></main>', {url: 'https://example.org/'}).window.document;
    const vm = {}, content = doc.createElement('div');
    let closed = 0, session, request;
    getDocumentWorkspace(vm).connect(next => {
        request = next;
        session = next.mount(doc.querySelector('main'), () => session.dispose(), undefined, {tabStrip: true});
    });
    const panel = createPanelHost(vm, doc)({id: 'inspect', title: 'Inspector', content, japanese: false,
        onClose: () => closed++});
    const frame = () => content.closest<HTMLElement>('[data-panel-host]');
    const shown = () => ({menu: Boolean(frame().querySelector('[aria-haspopup=menu]')),
        bar: frame().querySelector<HTMLElement>('[aria-label=Close]').parentElement.style.display !== 'none'});
    panel.show('drawer');
    assert.deepEqual(shown(), {menu: true, bar: true});
    panel.show('tab');
    assert.deepEqual(shown(), {menu: false, bar: false});
    const items = request.layoutItems();
    assert.deepEqual(items.map(({id, current}) => [id, current]), [['window', false], ['tab', true], ['drawer', false]]);
    items.find(({id}) => id === 'drawer').onSelect();
    assert.deepEqual(shown(), {menu: true, bar: true});
    assert.equal(closed, 0);
    panel.show('tab');
    session.requestClose();
    assert.equal(closed, 1);
    doc.defaultView.close();
});

test('on a phone a drawer is above the left drawer, which is always open there, but does not cover the run view', () => {
    const doc = new JSDOM('<div data-plus-stage-frame></div>', {url: 'https://example.org/'}).window.document;
    const win = doc.defaultView;
    // The page is wider than the screen of a phone, and innerWidth is the width of the page.
    Object.defineProperty(win, 'innerWidth', {value: 1024});
    let screen = 390, stage = {left: 0, right: 0, width: 0, height: 0};
    Object.defineProperty(doc.documentElement, 'clientWidth', {get: () => screen});
    Object.defineProperty(win, 'innerHeight', {value: 2217});
    Object.defineProperty(doc.documentElement, 'clientHeight', {value: 844});
    doc.querySelector('[data-plus-stage-frame]').getBoundingClientRect = () => stage;
    const content = doc.createElement('div');
    const panel = createPanelHost({}, doc)({id: 'variables', title: 'Variables', japanese: false, content, avoidStage: true, onClose() {}});
    panel.show('drawer');
    const {style} = content.closest('aside');
    const layer = () => { win.dispatchEvent(new win.Event('resize')); return style.zIndex; };
    assert.deepEqual([layer(), style.width, style.right, style.bottom], ['130', '374px', '634px', '1373px']);
    stage = {left: 100, right: 390, width: 290, height: 220};
    assert.equal(layer(), '90', 'no room beside the run view');
    screen = 844;
    stage = {left: 0, right: 0, width: 0, height: 0};
    assert.equal(layer(), '90', 'the left drawer does not reach it');
    panel.dispose();
    win.close();
});
