// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

test('the views of the left drawer move to a tab and back from the Panels menu', async t => {
    const dom = new JSDOM('<main></main><section></section>', {pretendToBeVisual: true, url: 'https://example.org/'});
    const {window} = dom;
    Object.assign(window, {ResizeObserver: class {observe() {} disconnect() {}}});
    const globals = {window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node,
        ResizeObserver: (window as any).ResizeObserver,
        requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame,
        IS_REACT_ACT_ENVIRONMENT: true};
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    const React = await import('react');
    const {act} = React;
    const {createRoot} = await import('react-dom/client');
    const {WindowDesktop} = await import('@kubohiroya/turbowarp-plus-editor-windows');
    const {createSurfaceRecovery} = await import('@kubohiroya/turbowarp-plus-editor-windows/surfaces');
    const {createBasicPanel} = await import('../dist/basic-panel.js');
    const {panelEntries} = await import('../dist/panel-registry.js');
    const {getDocumentWorkspace} = await import('../dist/document-workspace.js');
    const h = React.createElement;
    const vm = {};
    let drawerView = 'sprites';
    let pinned = true;
    const context = React.createContext<any>({});
    const {BasicPanel} = createBasicPanel({WindowLayoutContext: context, PopupLayout: () => null,
        surfaceRecovery: createSurfaceRecovery(null), styles: {drawerViewTab: 'tab'}});
    const root = createRoot(window.document.querySelector('main')!);
    const render = () => act(async () => root.render(h(WindowDesktop as any, {locale: 'ja'}, h(context.Provider, {value: {
        plusLayout: true, locale: 'ja', vm, drawerView, targetsPinned: pinned,
        selectDrawerView: (view: string) => {drawerView = view;}, setTargetsPinned: (value: boolean) => {pinned = value;}
    }}, h(BasicPanel as any, {id: 'project', title: 'プロジェクトフォルダ'}, h('input', {id: 'content'})),
    h(BasicPanel as any, {id: 'stage', title: '実行画面'})))));
    t.after(async () => {
        await act(async () => root.unmount());
        window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    await render();
    const [entry, ...others] = panelEntries(vm);
    assert.deepEqual([entry.id, entry.label(true), others.length], ['project', 'プロジェクトフォルダ', 0], 'the stage has its own entry');
    assert.equal(entry.mode(), null, 'another view is selected in the drawer');
    assert.ok(!entry.can!('tab') && !entry.can!('window'), 'without a workspace or a window host only the drawer is left');
    await act(async () => entry.show('drawer'));
    await render();
    assert.deepEqual([drawerView, entry.mode()], ['project', 'drawer']);

    let session: any;
    let closes = 0;
    const slot = window.document.querySelector('section')!;
    getDocumentWorkspace(vm).connect((request: any) => {
        assert.equal(request.title, 'プロジェクトフォルダ');
        session = request.mount(slot, () => {closes++; session.dispose();});
    });
    const input = window.document.querySelector('#content') as HTMLInputElement;
    input.value = '入力中';
    await act(async () => entry.show('tab'));
    await render();
    assert.equal(entry.mode(), 'tab');
    assert.equal(pinned, false, 'the drawer that would be left empty folds');
    assert.equal(slot.querySelector<HTMLInputElement>('#content')?.value, '入力中', 'the view keeps its state');
    // The user closes the tab: the view returns, and the closed tab is not closed again.
    await act(async () => session.dispose());
    await render();
    assert.deepEqual([entry.mode(), closes, slot.querySelector('#content')], ['drawer', 0, null]);
    // Another view opened in the drawer meanwhile stays there.
    await act(async () => entry.show('tab'));
    drawerView = 'sprites';
    pinned = true;
    await render();
    await act(async () => session.dispose());
    await render();
    assert.deepEqual([drawerView, pinned, entry.mode()], ['sprites', true, null]);
    await act(async () => entry.show('drawer'));
    await render();
    await act(async () => entry.show('tab'));
    await render();
    await act(async () => entry.show('drawer'));
    await render();
    assert.deepEqual([entry.mode(), closes], ['drawer', 1]);
    await act(async () => entry.hide());
    await render();
    assert.deepEqual([pinned, entry.mode()], [false, null]);
});

test('a panel whose separate window is blocked stays in place and says why', async t => {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true, url: 'https://example.org/'});
    const {window} = dom;
    Object.assign(window, {ResizeObserver: class {observe() {} disconnect() {}}});
    const globals = {window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node,
        ResizeObserver: (window as any).ResizeObserver,
        requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame,
        IS_REACT_ACT_ENVIRONMENT: true};
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    const React = await import('react');
    const {act} = React;
    const {createRoot} = await import('react-dom/client');
    const {WindowDesktop} = await import('@kubohiroya/turbowarp-plus-editor-windows');
    const {createSurfaceRecovery} = await import('@kubohiroya/turbowarp-plus-editor-windows/surfaces');
    const {createBasicPanel} = await import('../dist/basic-panel.js');
    const {panelEntries} = await import('../dist/panel-registry.js');
    const h = React.createElement;
    const vm = {};
    const context = React.createContext<any>({plusLayout: true, locale: 'ja', vm, drawerView: 'project', targetsPinned: true,
        selectDrawerView() {}, setTargetsPinned() {}});
    const {BasicPanel} = createBasicPanel({WindowLayoutContext: context, PopupLayout: () => null,
        surfaceRecovery: createSurfaceRecovery(null), styles: {}});
    const root = createRoot(window.document.querySelector('main')!);
    t.after(async () => {
        await act(async () => root.unmount());
        window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    await act(async () => root.render(h(WindowDesktop as any, {locale: 'ja'}, h(BasicPanel as any,
        {id: 'project', title: 'プロジェクトフォルダ', externalHost: {open: () => null}, decorate: () => () => {}},
        h('input', {id: 'content'})))));
    const [entry] = panelEntries(vm);
    await act(async () => entry.show('window'));
    assert.match(window.document.querySelector('[data-testid="project-notice-snackbar"]')?.textContent ?? '', /ポップアップを止めた/);
    assert.equal(entry.mode(), 'drawer');
    assert.ok(window.document.querySelector('#content'));
});
