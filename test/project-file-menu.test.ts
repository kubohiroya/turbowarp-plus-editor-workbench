import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {createFileMenuItem} from '../src/extension-file-menu.ts';

async function mountMenu(t, locale: string, folder?: Record<string, unknown>, openRemote?: () => void,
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
    const {default: ProjectFileMenu} = await import('../dist/project-file-menu.js');
    const h = React.createElement;
    const MenuItem = ({command, onClick, children}) => h('li', {'data-command': command, onClick}, children);
    const MenuSection = ({children}) => h('ul', null, children);
    const calls: string[] = [];
    const root = createRoot(dom.window.document.querySelector('main')!);
    t.after(() => {
        act(() => root.unmount());
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
        if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    });
    const storage = {canSave: true, filename: 'a.sb3', write: async () => {}, download: async () => {},
        finish() {}, fail() {}};
    act(() => root.render(h(ProjectFileMenu, {locale, MenuItem, MenuSection, close: () => calls.push('close'),
        entries: {create: () => calls.push('create'), open: () => calls.push('open'), restore() {}, storage, folder, openRemote,
            saveAs: () => calls.push('save-as'),
            git: h('li', {'data-command': 'git'}), externalYaml: h('li', {'data-command': 'yaml'}), ...extra}})));
    const {document} = dom.window;
    const labels = (items: Iterable<Element>) => [...items].map(item => [item.getAttribute('data-command'),
        (item.querySelector('button[aria-controls]') ?? item).textContent]);
    const commandItem = (command: string) => document.querySelector<HTMLElement>(`[data-command="${command}"]`);
    return {calls, document,
        items: labels(document.querySelectorAll('main > ul:first-of-type > li')),
        all: labels(document.querySelectorAll('main > ul > li, main > li')),
        commandItem,
        click: (command: string) => act(() => commandItem(command)!.click()),
        group(command: string) {
            const button = commandItem(command)?.querySelector<HTMLButtonElement>('button[aria-controls]');
            assert.ok(button, `No submenu button for ${command}`);
            const list = document.getElementById(button.getAttribute('aria-controls')!);
            assert.ok(list instanceof dom.window.HTMLUListElement);
            return {button, list, items: labels(list.children), click: () => act(() => button.click())};
        },
        press: (target: Element, key: string) => act(() => {
            target.dispatchEvent(new dom.window.KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
        })};
}

test('the open section keeps the SB3 file at the top level and groups other locations', async t => {
    const folder = {open() {}, detach() {}, openBrowser() {}};
    const menu = await mountMenu(t, 'en', folder);
    assert.deepEqual(menu.items, [
        ['open', 'Open SB3 File…'],
        ['open-other', 'Open from Another Location']
    ]);
    assert.deepEqual(menu.group('open-other').items, [
        ['project-folder-open', 'Open Folder…'],
        ['project-folder-open-browser', 'Open Folder Saved in This Browser…'],
        ['yaml', '']
    ]);
});

test('submenus show one group at a time and Escape returns focus to its button', async t => {
    const menu = await mountMenu(t, 'ja', undefined, undefined, {
        exportProject: () => menu.calls.push('export'), properties() {}, payloads() {}, extensions() {}, upgradeExtensions() {}
    });
    const opening = menu.group('open-other');
    const publishing = menu.group('export-publish');
    const settings = menu.group('project-settings');
    assert.equal(opening.button.textContent, '別の場所から開く');
    assert.equal(publishing.button.textContent, '書き出し・公開');
    assert.equal(settings.button.textContent, '作品の設定');
    assert.deepEqual(publishing.items, [['package', '書き出し…'], ['git', '']]);
    assert.deepEqual(settings.items, [
        ['properties', '作品のプロパティ'], ['payloads', '組み込みデータ…'], ['extension', '機能拡張…'],
        ['extension-upgrade', '機能拡張をアップグレードする…']
    ]);
    for (const group of [opening, publishing, settings]) {
        assert.equal(group.button.getAttribute('aria-expanded'), 'false');
        assert.equal(group.list.hidden, true);
    }

    opening.click();
    assert.equal(opening.button.getAttribute('aria-expanded'), 'true');
    assert.equal(opening.list.hidden, false);
    settings.click();
    assert.equal(opening.button.getAttribute('aria-expanded'), 'false');
    assert.equal(opening.list.hidden, true);
    assert.equal(settings.button.getAttribute('aria-expanded'), 'true');
    assert.equal(settings.list.hidden, false);

    const properties = menu.commandItem('properties')!.querySelector<HTMLElement>('[role="button"]')!;
    properties.focus();
    assert.equal(menu.document.activeElement, properties);
    menu.press(properties, 'Escape');
    assert.equal(settings.button.getAttribute('aria-expanded'), 'false');
    assert.equal(settings.list.hidden, true);
    assert.equal(menu.document.activeElement, settings.button);
    assert.deepEqual(menu.calls, []);

    publishing.click();
    menu.click('package');
    assert.deepEqual(menu.calls, ['close', 'export']);
});

test('the menu omits submenus without commands', async t => {
    const menu = await mountMenu(t, 'en', undefined, undefined, {git: undefined, externalYaml: undefined});
    assert.deepEqual(menu.all.map(([command]) => command), ['new', 'open', 'save', 'save-as', 'restore']);
});

test('the current folder action uses the owner label and can run without opening a submenu', async t => {
    const calls: string[] = [];
    const check = 'project-folder-check-for-changes';
    const menu = await mountMenu(t, 'ja', {open() {}, detach() {}, checkForExternalChanges: {
        label: '外部変更を確認', run: () => calls.push('check')
    }});
    assert.ok(menu.all.some(([command, label]) => command === check && label === '外部変更を確認'));
    const button = menu.commandItem(check)!.querySelector<HTMLElement>('[role="button"]')!;
    menu.press(button, 'Enter');
    assert.deepEqual(menu.calls, ['close']);
    assert.deepEqual(calls, ['check']);
});

test('the host YAML action is keyboard-activatable from the opening submenu', async t => {
    const menu = await mountMenu(t, 'en', undefined, undefined, {externalYamlAction: {
        label: 'Open external YAML file…', open: () => menu.calls.push('open-yaml')
    }});
    const opening = menu.group('open-other');
    assert.deepEqual(opening.items, [['open-external-yaml', 'Open external YAML file…']]);
    opening.click();
    const yaml = menu.commandItem('open-external-yaml')!.querySelector<HTMLElement>('[role="button"]')!;
    yaml.focus();
    assert.equal(menu.document.activeElement, yaml);
    menu.press(yaml, 'Enter');
    assert.deepEqual(menu.calls, ['close', 'open-yaml']);
});

test('the common project catalog closes the file menu before it opens', async t => {
    const calls: string[] = [];
    let createProject: () => void;
    const menu = await mountMenu(t, 'ja', undefined, undefined, {catalog: create => {
        calls.push('catalog'); createProject = create;
    }});
    assert.deepEqual(menu.items[0], ['projects', 'プロジェクト一覧…']);
    menu.click('projects');
    assert.deepEqual(menu.calls, ['close']);
    assert.deepEqual(calls, ['catalog']);
    createProject();
    assert.deepEqual(menu.calls, ['close', 'create']);
});

test('the catalog receives the existing creation dialog command with its destination choices', async t => {
    let createProject: () => void;
    const requests: unknown[] = [];
    const menu = await mountMenu(t, 'ja', undefined, undefined, {
        catalog: create => {createProject = create;},
        createIn: async request => {requests.push(request); return 'created';},
        newProject: {defaultTitle: 'Scratch の作品', browserFolders: true}
    });
    menu.click('projects');
    assert.deepEqual(menu.calls, ['close']);
    createProject();
    const dialog = menu.document.querySelector('[data-new-project-dialog]')!;
    assert.equal(dialog.querySelector('h2')!.textContent, '新しいプロジェクトを作成');
    assert.deepEqual([...dialog.querySelectorAll<HTMLInputElement>('input[name="destination"]')].map(input => input.value),
        ['memory', 'browser']);
    (dialog.querySelector('[data-new-project-cancel]') as HTMLButtonElement).click();
    assert.equal(menu.document.querySelector('[data-new-project-dialog]'), null);
    assert.deepEqual(menu.calls, ['close']);
    assert.deepEqual(requests, []);
});

test('without a browser folder the menu offers only the folder picker', async t => {
    const menu = await mountMenu(t, 'ja', {open() {}, detach() {}}, undefined, {externalYaml: undefined});
    assert.deepEqual(menu.group('open-other').items, [['project-folder-open', 'フォルダを開く…']]);
});

test('the browser folder item closes the menu and opens the folder kept in the browser', async t => {
    const calls: string[] = [];
    const menu = await mountMenu(t, 'ja', {open: () => calls.push('folder'), detach() {},
        openBrowser: () => calls.push('browser')});
    const opening = menu.group('open-other');
    assert.deepEqual(opening.items[1], ['project-folder-open-browser', 'ブラウザーに保存したフォルダを開く…']);
    opening.click();
    menu.click('project-folder-open-browser');
    assert.deepEqual(menu.calls, ['close']);
    assert.deepEqual(calls, ['browser']);
});

test('both folder commands get a decorative icon', () => {
    const MenuItem = createFileMenuItem('li', '/extension.svg');
    const paths = new Set<string>();
    for (const command of ['project-folder-open', 'project-folder-open-browser'] as const) {
        const [icon, label] = MenuItem({command, children: command}).props.children.props.children;
        assert.equal(icon.type, 'svg');
        assert.equal(icon.props['data-file-menu-icon'], command);
        assert.equal(icon.props['aria-hidden'], true);
        assert.equal(icon.props.stroke, 'currentColor');
        paths.add(icon.props.children.props.d);
        assert.equal(label.props.children, command);
    }
    assert.equal(paths.size, 2);
});

test('without device folders (Safari, Firefox), Open Folder is unavailable with the reason, and the browser folder opens', async t => {
    const opened: string[] = [];
    const folder = {open: () => opened.push('device'), openBrowser: () => opened.push('browser'), detach() {}, deviceFolders: false};
    const menu = await mountMenu(t, 'ja', folder);
    menu.group('open-other').click();
    const open = menu.commandItem('project-folder-open')!.querySelector('[role="button"]')!;
    assert.equal(open.getAttribute('aria-disabled'), 'true');
    assert.equal(open.getAttribute('tabindex'), '-1');
    assert.match(open.getAttribute('title')!, /Chrome か Edge/);
    menu.click('project-folder-open');
    assert.deepEqual(opened, []);
    menu.click('project-folder-open-browser');
    assert.deepEqual(opened, ['browser']);
});

test('with device folders, Open Folder stays available and has no unavailable note', async t => {
    const menu = await mountMenu(t, 'en', {open() {}, detach() {}, deviceFolders: true});
    const open = menu.commandItem('project-folder-open')!.querySelector('[role="button"]')!;
    assert.equal(open.getAttribute('aria-disabled'), null);
    assert.equal(open.getAttribute('title'), null);
});

test('the remote Git repository item follows the browser folder only when the host offers it', async t => {
    const opened: string[] = [];
    const menu = await mountMenu(t, 'en', {open() {}, detach() {}, openBrowser() {}}, () => opened.push('remote'));
    const opening = menu.group('open-other');
    assert.deepEqual(opening.items.map(([command]) => command),
        ['project-folder-open', 'project-folder-open-browser', 'git-open-remote', 'yaml']);
    assert.equal(opening.items[2][1], 'Open Remote Git Repository…');
    opening.click();
    menu.click('git-open-remote');
    assert.deepEqual(menu.calls, ['close']);
    assert.deepEqual(opened, ['remote']);
});

test('the remote Git repository item has a Japanese label', async t => {
    const withRemote = await mountMenu(t, 'ja', undefined, () => {});
    assert.deepEqual(withRemote.group('open-other').items, [
        ['git-open-remote', 'Git のリモートリポジトリを開く…'], ['yaml', '']
    ]);
});

test('without openRemote the menu has no remote Git repository item', async t => {
    const menu = await mountMenu(t, 'en', {open() {}, detach() {}, openBrowser() {}});
    assert.equal(menu.commandItem('git-open-remote'), null);
});

test('the remote Git repository item gets its own decorative icon', () => {
    const MenuItem = createFileMenuItem('li', '/extension.svg');
    const path = (command: string) => MenuItem({command, children: command}).props.children.props.children[0];
    const icon = path('git-open-remote');
    assert.equal(icon.type, 'svg');
    assert.equal(icon.props['data-file-menu-icon'], 'git-open-remote');
    assert.equal(icon.props['aria-hidden'], true);
    assert.equal(icon.props.viewBox, '0 0 24 24');
    const others = ['open', 'project-folder-open', 'project-folder-open-browser', 'download', 'new']
        .map(command => path(command).props.children.props.d);
    assert.ok(!others.includes(icon.props.children.props.d));
});

test('the File menu lists Create New Project, Save a Copy of the Project and the rest in order', async t => {
    const en = await mountMenu(t, 'en');
    assert.deepEqual(en.all.filter(([command]) => ['new', 'open', 'save', 'save-as', 'restore'].includes(command)), [
        ['new', 'Create New Project'],
        ['open', 'Open SB3 File…'],
        ['save', 'Save ProjectCtrl+S'],
        ['save-as', 'Save a Copy of the Project…'],
        ['restore', 'Restore Points']
    ]);
    en.click('new');
    assert.deepEqual(en.calls, ['close', 'create']);
    en.click('save-as');
    assert.deepEqual(en.calls.slice(2), ['close', 'save-as']);
});

test('with createIn, Create New Project… opens the dialog, and the default creates the project in memory', async t => {
    const requests: unknown[] = [];
    const menu = await mountMenu(t, 'ja', undefined, undefined, {
        createIn: async (request: unknown) => {requests.push(request); return 'created';},
        newProject: {defaultTitle: 'Scratch の作品', browserFolders: true}
    });
    assert.deepEqual(menu.all.filter(([command]) => command === 'new' || command === 'save-as'), [
        ['new', '新しいプロジェクトを作成…'],
        ['save-as', 'プロジェクトのコピーを保存…']
    ]);
    menu.click('new');
    assert.deepEqual(menu.calls, ['close']);
    const dialog = menu.document.querySelector('[data-new-project-dialog]');
    assert.ok(dialog);
    assert.equal(dialog.querySelector('h2').textContent, '新しいプロジェクトを作成');
    assert.deepEqual([...dialog.querySelectorAll<HTMLInputElement>('input[name="destination"]')].map(input => input.value),
        ['memory', 'browser']);
    (dialog.querySelector('button[type="submit"]') as HTMLButtonElement).click();
    assert.deepEqual(menu.calls, ['close', 'create']);
    assert.deepEqual(requests, []);
    assert.equal(menu.document.querySelector('[data-new-project-dialog]'), null);
});

test('Save Project with no target opens the save form, and the copy stays separate', async t => {
    const none = await mountMenu(t, 'ja', undefined, undefined, {saveNew: () => none.calls.push('save-new')});
    const save = () => none.document.querySelector('[data-command="save"] [role="button"]');
    assert.equal(save().getAttribute('aria-disabled'), null);
    assert.equal(save().textContent, 'プロジェクトを保存Ctrl+S');
    none.click('save');
    none.click('save-as');
    assert.deepEqual(none.calls, ['close', 'save-new', 'close', 'save-as']);
});

test('Save Project with a target overwrites it', async t => {
    const base = {canSave: true, filename: 'a.sb3', write: async () => {}, download: async () => {}, finish() {}, fail() {}};
    const target = await mountMenu(t, 'en', undefined, undefined, {
        saveNew: () => target.calls.push('save-new'),
        storage: {...base, overwrite: () => target.calls.push('overwrite')}
    });
    target.click('save');
    assert.deepEqual(target.calls, ['close', 'overwrite']);
});

test('Save Project with no target and no save form stays disabled', async t => {
    const without = await mountMenu(t, 'en');
    assert.equal(without.document.querySelector('[data-command="save"] [role="button"]').getAttribute('aria-disabled'), 'true');
});

test('the URL command is in the opening submenu and closes the menu before opening', async t => {
    let opened = 0;
    const menu = await mountMenu(t, 'ja', {open() {}, detach() {}}, undefined, {openURL: () => {opened++;}});
    const opening = menu.group('open-other');
    assert.deepEqual(opening.items.slice(0, 2), [
        ['open-url', 'SB3ファイルのURLを開く…'], ['project-folder-open', 'フォルダを開く…']
    ]);
    opening.click();
    menu.click('open-url');
    assert.deepEqual(menu.calls, ['close']);
    assert.equal(opened, 1);
});
