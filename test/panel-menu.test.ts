// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

test('the Panels menu lists the views in order and chooses one place for each', async t => {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
    const globals = {window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true};
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    const React = await import('react');
    const {act} = React;
    const {createRoot} = await import('react-dom/client');
    const {PanelMenu} = await import('../dist/panel-menu.js');
    const {registerPanel} = await import('../dist/panel-registry.js');
    const h = React.createElement;
    const vm = {};
    const {createStageControlsService} = await import('../dist/stage-controls.js');
    const stageControls = createStageControlsService();
    const calls: string[] = [];
    let mode: string | null = 'tab';
    registerPanel(vm, {id: 'variables', order: 30, label: ja => ja ? '変数一覧' : 'Variable list', mode: () => null,
        show: value => calls.push('variables ' + value), hide: () => calls.push('variables hide')});
    registerPanel(vm, {id: 'stage', order: 10, label: ja => ja ? '実行画面' : 'Run view', icon: 'data:,x', mode: () => mode as any,
        can: value => value !== 'window', show: value => {calls.push('stage ' + value);}, hide: () => {calls.push('stage hide'); mode = null;}});
    const MenuLabel = ({open, onOpen, onClose, children}: any) =>
        h('div', {'data-label': '', onClick: (event: any) => { if (!event.target.closest('button')) (open ? onClose : onOpen)(); }}, children);
    const root = createRoot(dom.window.document.querySelector('main')!);
    t.after(() => {
        act(() => root.unmount());
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    act(() => root.render(h(PanelMenu as any, {vm, locale: 'ja', stageControls, inspectData: (value: string) => calls.push('inspect ' + value), MenuLabel,
        MenuBarMenu: ({open, children}: any) => open ? h('ul', null, children) : null,
        MenuSection: ({children}: any) => h(React.Fragment, null, children), MenuItem: ({children}: any) => h('li', null, children)})));
    const document = dom.window.document;
    const openMenu = () => act(() => (document.querySelector('[data-label]') as HTMLElement).click());
    const triggers = () => [...document.querySelectorAll('.tw-project-file-menu__submenu-trigger')] as HTMLButtonElement[];
    const items = () => [...document.querySelectorAll('ul:not([hidden]) > li > [role=menuitemradio]')] as HTMLButtonElement[];
    assert.equal(document.querySelector('[data-label]')!.textContent, 'パネル');
    openMenu();
    assert.deepEqual(triggers().map(button => button.textContent), ['実行画面', '変数一覧', 'データ構造の観察']);
    assert.deepEqual(triggers().map(button => button.querySelectorAll('img').length), [1, 0, 1]);
    act(() => triggers()[0].click());
    assert.deepEqual(items().map(button => button.textContent), ['引出しで表示', '✓タブで表示', '別ウィンドウで表示', '表示しない']);
    assert.deepEqual(items().map(button => button.getAttribute('aria-checked')), ['false', 'true', 'false', 'false']);
    assert.ok(items()[2].disabled, 'a place that is not available now cannot be chosen');
    act(() => items()[0].click());
    assert.equal(document.querySelector('ul'), null, 'choosing closes the menu');
    openMenu();
    act(() => triggers()[0].click());
    act(() => items()[3].click());
    openMenu();
    act(() => triggers()[0].click());
    act(() => items()[3].click());
    openMenu();
    act(() => triggers()[1].click());
    act(() => items()[2].click());
    openMenu();
    act(() => triggers()[2].click());
    act(() => items()[1].click());
    assert.deepEqual(calls, ['stage drawer', 'stage hide', 'variables window', 'inspect tab']);

    // The debugger has no button of its own, so unread logs are marked here.
    registerPanel(vm, {id: 'debugger', order: 20, label: ja => ja ? 'デバッグ' : 'Debugger', mode: () => null, show() {}, hide() {}});
    const dots = () => [...document.querySelectorAll('.tw-panel-menu__unread')];
    const addon = document.createElement('div');
    addon.innerHTML = '<div><div></div></div>';
    act(() => stageControls.setDebuggerButton(addon));
    assert.equal(dots().length, 0);
    await act(async () => {addon.firstElementChild!.firstElementChild!.classList.add('sa-debugger-unread');});
    assert.equal(dots().length, 1);
    assert.equal(dots()[0].getAttribute('aria-label'), '未読のログがあります');
    openMenu();
    assert.deepEqual(triggers().map(button => button.querySelectorAll('.tw-panel-menu__unread').length), [0, 1, 0, 0]);
    await act(async () => {addon.firstElementChild!.firstElementChild!.classList.remove('sa-debugger-unread');});
    assert.equal(dots().length, 0);
    // Turning the add-on off takes its button, and with it the mark, away.
    await act(async () => {addon.firstElementChild!.firstElementChild!.classList.add('sa-debugger-unread');});
    assert.equal(dots().length, 2, 'the open menu marks its label and the debugger');
    act(() => stageControls.setDebuggerButton(null));
    assert.equal(dots().length, 0);
});
