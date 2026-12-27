import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

// The run view launcher on the menu bar, with items another package adds through `menuItems`.
async function mountLauncher(t, props: Record<string, unknown>, menuItems?: (locale: string) => unknown[],
    extra: Record<string, unknown> = {}) {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
    const globals = {window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
        IS_REACT_ACT_ENVIRONMENT: true};
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    const React = await import('react');
    const {act} = React;
    const {createRoot} = await import('react-dom/client');
    const {StageLauncher} = await import('../dist/stage-launcher.js');
    const {IconMenuButton} = await import('@kubohiroya/turbowarp-plus-editor-windows');
    const root = createRoot(dom.window.document.querySelector('main')!);
    t.after(() => {
        act(() => root.unmount());
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
        if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    });
    const options = {mount: dom.window.document.body, styles: {}, MenuButton: IconMenuButton, menuItems, ...extra};
    act(() => root.render(React.createElement(StageLauncher, {locale: 'ja', options, drawerOpen: false,
        focusDrawer() {}, revealStage() {}, ...props})));
    const trigger = dom.window.document.querySelector('.tw-icon-menu__trigger') as HTMLButtonElement;
    const open = () => {
        act(() => trigger.click());
        return ([...dom.window.document.querySelectorAll('[role^="menuitem"]')] as HTMLElement[]).map(button => [
            button.textContent, button.getAttribute('aria-disabled') === 'true', button.hasAttribute('data-separator-before')]);
    };
    return {trigger, open, act, document: dom.window.document};
}

test('added items follow the placements after a separator', async t => {
    const opened: string[] = [];
    const launcher = await mountLauncher(t, {}, locale => [{id: 'tests', label: `tests:${locale}`, onSelect: () => opened.push('tests')}]);
    const items = launcher.open();
    assert.deepEqual(items.map(([label]) => label), ['別ウィンドウで表示', 'タブで表示', '引出しで表示', 'tests:ja']);
    assert.deepEqual(items.at(-1), ['tests:ja', false, true]);
    launcher.act(() => (launcher.document.querySelector('[role^="menuitem"]:last-child') as HTMLElement).click());
    assert.deepEqual(opened, ['tests']);
});

test('while the run view is shown, the menu stays open to added items only', async t => {
    const launcher = await mountLauncher(t, {drawerOpen: true}, () => [{id: 'tests', label: 'tests'}]);
    assert.equal(launcher.trigger.disabled, false);
    assert.deepEqual(launcher.open().map(([label, disabled]) => [label, disabled]),
        [['別ウィンドウで表示', true], ['タブで表示', true], ['引出しで表示', true], ['tests', false]]);
});

test('without added items the shown run view disables the menu as before', async t => {
    const launcher = await mountLauncher(t, {drawerOpen: true});
    assert.equal(launcher.trigger.disabled, true);
});

test('full screen disables the menu even with added items', async t => {
    const launcher = await mountLauncher(t, {editorFullscreen: true}, () => [{id: 'tests', label: 'tests'}]);
    assert.equal(launcher.trigger.disabled, true);
});

test('unread debugger logs take over the button only while the run view is shown', async t => {
    const opened: string[] = [];
    let report: (unread: boolean) => void = () => {};
    const debuggerLogs = {
        onUnread(listener: typeof report) {
            report = listener;
            return () => {report = () => {};};
        },
        open: () => opened.push('debugger')
    };
    const mount = async (t, state: Record<string, unknown>) => {
        const launcher = await mountLauncher(t, {...state, focusDrawer: () => opened.push('run view')}, undefined, {debuggerLogs});
        const button = launcher.document.querySelector('button') as HTMLButtonElement;
        const look = () => [button.textContent, button.disabled, button.dataset.opens];
        return {...launcher, button, look};
    };
    await t.test('shown', async t => {
        const {act, button, look, trigger} = await mount(t, {drawerOpen: true});
        assert.deepEqual(look(), ['実行画面を開く', true, 'stage']);
        const flag = button.querySelector('img')!.src;
        act(() => report(true));
        assert.deepEqual(look(), ['デバッガーを開く', false, 'debugger']);
        assert.notEqual(button.querySelector('img')!.src, flag);
        assert.equal(trigger.disabled, true, 'the menu keeps to the run view');
        act(() => button.click());
        assert.deepEqual(opened.splice(0), ['debugger']);
        act(() => report(false));
        assert.deepEqual(look(), ['実行画面を開く', true, 'stage']);
    });
    await t.test('closed', async t => {
        const {act, button, look} = await mount(t, {});
        act(() => report(true));
        assert.deepEqual(look(), ['実行画面を開く', false, 'stage']);
        act(() => button.click());
        assert.deepEqual(opened.splice(0), ['run view']);
    });
    await t.test('full screen', async t => {
        const {act, look} = await mount(t, {drawerOpen: true, editorFullscreen: true});
        act(() => report(true));
        assert.deepEqual(look(), ['実行画面を開く', true, 'stage']);
    });
});
