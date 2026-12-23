import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

// The Code menu with stand-ins for the GUI's menu bar parts and for the code area's commands.
async function render(t, locale = 'ja', overrides: Record<string, unknown> = {}) {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
    const globals = {window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true};
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    const React = await import('react');
    const {act} = React;
    const {createRoot} = await import('react-dom/client');
    const {CodeMenu} = await import('../dist/code-menu.js');
    const h = React.createElement;
    const calls: unknown[][] = [];
    const record = (name: string, result?: unknown) => (...args: unknown[]) => { calls.push([name, ...args]); return result; };
    const commands = {
        canArrange: () => true, cleanUp: record('cleanUp'), open: record('open'),
        view: {view: 'free', chooseView: record('chooseView'), canRelate: () => true, openRelationLayout: record('relation'),
            canFoldAll: () => false, foldAll: record('foldAll')},
        unattachedBlocks: () => 3, deleteUnattachedBlocks: record('deleteUnattached', 3),
        unusedVariables: () => ['a', 'b'], deleteUnusedVariables: record('deleteUnused', 2),
        ...overrides
    };
    const MenuLabel = ({open, onOpen, onClose, children}) =>
        h('div', {'data-label': '', onClick: event => { if (!event.target.closest('button')) (open ? onClose : onOpen)(); }}, children);
    const MenuBarMenu = ({open, children}) => open ? h('ul', null, children) : null;
    const MenuSection = ({children}) => h('section', null, children);
    const MenuItem = ({children}) => h('li', null, children);
    const root = createRoot(dom.window.document.querySelector('main')!);
    t.after(() => {
        act(() => root.unmount());
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    const vm = overrides.vm as object | undefined;
    act(() => root.render(h(CodeMenu, {locale, vm, inspectData: overrides.inspectData, getCode: () => commands, MenuLabel, MenuBarMenu, MenuSection, MenuItem,
        renderIcon: icon => h('i', {'data-icon': icon})})));
    const document = dom.window.document;
    const openMenu = () => act(() => (document.querySelector('[data-label]') as HTMLElement).click());
    const buttons = () => [...document.querySelectorAll('button')] as HTMLButtonElement[];
    const press = (label: string) => act(() => buttons().find(button => button.textContent!.includes(label))!.click());
    return {document, openMenu, buttons, press, calls};
}

test('the Code menu lists layout, view and tidying in three groups, with the counts of what would be deleted', async t => {
    const {document, openMenu, buttons} = await render(t);
    assert.equal(document.querySelector('[data-label]')!.textContent, 'コード');
    openMenu();
    assert.deepEqual([...document.querySelectorAll('section')].map(section => [...section.querySelectorAll('button')]
        .map(button => button.textContent)), [
        ['きれいにする', 'コードブロックの再配置…', 'スクリプトを意味に応じて再配置する…'],
        ['✓通常配置の見え方', 'Z配置の見え方', 'N配置の見え方', 'すべて折りたたむ', '折りたたみをすべて解除'],
        ['ハットにつながっていないブロックを削除（3個）', '使われていない変数とリストを削除（2個）'],
        ['重複コードの検索…']
    ]);
    // Folding works only in a serial layout.
    // Without a project whose editor tabs connected the duplicate search, it cannot open.
    assert.deepEqual(buttons().filter(button => button.disabled).map(button => button.textContent),
        ['すべて折りたたむ', '折りたたみをすべて解除', '重複コードの検索…']);
});

test('choosing a command closes the menu and runs it in the code area', async t => {
    const {document, openMenu, press, calls} = await render(t);
    openMenu();
    press('ハットにつながっていない');
    assert.equal(document.querySelector('ul'), null);
    openMenu();
    press('Z配置');
    openMenu();
    press('意味に応じて');
    assert.deepEqual(calls, [['deleteUnattached'], ['chooseView', 'z'], ['relation']]);
});

test('nothing to delete and a code area that cannot be changed leave the commands unavailable', async t => {
    const {openMenu, buttons} = await render(t, 'en', {canArrange: () => false, unattachedBlocks: () => 0, unusedVariables: () => []});
    openMenu();
    const enabled = buttons().filter(button => !button.disabled).map(button => button.textContent);
    assert.deepEqual(enabled, ['✓Normal layout view', 'Z layout view', 'N layout view']);
    assert.ok(buttons().some(button => button.textContent === 'Delete 0 blocks not under a hat'));
});

test('Find Duplicate Code opens what the editor tabs connected for the project, even when the code area is busy', async t => {
    const {connectDuplicateCodeOpener} = await import('../dist/duplicate-code.js');
    const project = {targets: []};
    const opened: string[] = [];
    const disconnect = connectDuplicateCodeOpener(project, () => opened.push('open'));
    t.after(disconnect);
    const {document, openMenu, buttons, press} = await render(t, 'en', {vm: {runtime: project}, canArrange: () => false});
    openMenu();
    const item = buttons().find(button => button.textContent === 'Find Duplicate Code…')!;
    assert.equal(item.disabled, false);
    assert.equal(item.querySelector('[data-icon]')!.getAttribute('data-icon'), 'findAndReplace');
    press('Find Duplicate Code');
    assert.deepEqual(opened, ['open']);
    assert.equal(document.querySelector('ul'), null);
});

test('inspector can be opened without a code area or an extension', async t => {
    const modes = [];
    const {openMenu, press} = await render(t, 'ja', {
        canArrange: () => false, inspectData: mode => modes.push(mode)
    });
    for (const label of ['タブで表示', '別ウィンドウで表示', '引出しで表示']) {
        openMenu();
        press('データ構造の観察');
        press(label);
    }
    assert.deepEqual(modes, ['tab', 'window', 'drawer']);
});
