import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium, expect, type Locator} from '@playwright/test';

const bundle = await build({stdin: {resolveDir: fileURLToPath(new URL('..', import.meta.url)), contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {ProjectInfoMenu} from './dist/info-menu.js';
    import ProjectFileMenu from '@kubohiroya/turbowarp-plus-editor-workbench/project-file-menu';

    const h = React.createElement;
    const calls = window.fileMenuCalls = [];
    const record = name => () => calls.push(name);
    const MenuItem = ({className, onClick, children}) => h('li', {
        className: className ? 'host-item ' + className : 'host-item', onClick
    }, children);
    const entries = {
        create: record('new'), catalog: record('catalog'), open: record('open'), openURL: record('open-url'),
        folder: {deviceFolders: true, open: record('folder'), openBrowser: record('browser-folder')},
        storage: {canSave: true}, saveNew: record('save'), saveAs: record('copy'), restore: record('restore'),
        exportProject: record('export'), properties: record('properties'), payloads: record('data'),
        extensions: record('extensions'), diagnostics: record('diagnostics')
    };
    function App() {
        const [open, setOpen] = React.useState(true);
        return h(React.Fragment, null, h('button', {onClick: () => setOpen(true)}, 'File'),
            new URLSearchParams(location.search).has('compare') && h(ProjectInfoMenu, {
                locale: 'ja', version: '0.53.4', logo: 'data:image/svg+xml,%3Csvg/%3E', leading: true,
                displaySettings: {open: true, onOpen() {}, onClose() {}, items: h('li', null,
                    h('img', {className: 'settings-menu_expand-caret_fixture', alt: '', src: 'data:image/svg+xml,%3Csvg/%3E'}))},
                renderRuntimeSettings: Item => h(Item, {}, 'test')
            }),
            open && h('ul', {id: 'file-menu', className: 'host-menu'}, h(ProjectFileMenu, {
                locale: 'en', MenuItem, MenuSection: React.Fragment, entries,
                close() {calls.push('close'); setOpen(false);}
            })));
    }
    createRoot(document.querySelector('main')).render(h(App));`},
bundle: true, write: false, format: 'iife', target: 'es2022'});
const css = (await build({entryPoints: [
    fileURLToPath(new URL('../src/project-file-menu.css', import.meta.url)),
    fileURLToPath(new URL('../src/info-menu.css', import.meta.url))
], outdir: '.', bundle: true, write: false, loader: {'.png': 'dataurl'}})).outputFiles.map(file => file.text).join('\n');

async function openMenu(t: TestContext, narrow = false, compare = false) {
    const args = process.platform === 'darwin' ? ['--single-process', '--no-zygote', '--disable-crash-reporter'] : [];
    const browser = await chromium.launch({headless: true, args});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: narrow ? {width: 390, height: 520} : {width: 1200, height: 760},
        hasTouch: narrow, isMobile: narrow});
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    t.after(() => assert.deepEqual(errors, []));
    if (compare) {
        await page.route('http://menu.test/**', route => route.fulfill({body: '<!doctype html><meta charset="utf-8"><main></main>',
            contentType: 'text/html'}));
        await page.goto('http://menu.test/?compare');
    }
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main></main>');
    // Match the dimensions and overflow of the host menu; Workbench supplies the cascade styles.
    await page.addStyleTag({content: `
        :root {--ui-white: white; --text-primary: #333; --ui-black-transparent: #0002}
        body {margin: 0; font: 12px sans-serif}
        .host-menu {position: absolute; left: ${narrow ? 184 : 48}px; top: ${narrow ? 162 : 48}px;
            min-width: 186px; margin: 0; padding: 0; border: 1px solid; overflow: visible}
        .host-item {display: block; position: relative; line-height: 34px; padding: 0 10px; white-space: nowrap}
    `});
    await page.addStyleTag({content: css});
    await page.addScriptTag({content: bundle.outputFiles[0].text});
    await expect(page.locator('#file-menu')).toBeVisible();
    return page;
}

async function bounds(locator: Locator) {
    const rect = await locator.boundingBox();
    assert.ok(rect, 'The menu must have visible geometry');
    return rect;
}

async function controlledList(trigger: Locator) {
    const id = await trigger.getAttribute('aria-controls');
    assert.ok(id);
    return trigger.page().locator(`#${id}.tw-project-file-menu__submenu-items`);
}

test('a hover cascade opens beside the File menu and remains open on click', {timeout: 30_000}, async t => {
    const page = await openMenu(t);
    const menu = page.locator('#file-menu');
    const opening = page.getByRole('button', {name: 'Open from Another Location', exact: true});
    const pane = await controlledList(opening);
    const before = await bounds(menu);
    await expect(pane).toBeHidden();
    const anchor = await bounds(opening);
    await page.mouse.move(before.x + before.width - 3, anchor.y + anchor.height / 2);
    await expect(opening).toHaveAttribute('aria-expanded', 'true');
    const panel = await bounds(pane);
    assert.deepEqual(await bounds(menu), before);
    assert.ok(Math.abs(panel.x - before.x - before.width) <= 4, 'The panel is adjacent to the right edge of the File menu');
    assert.ok(Math.abs(panel.y - anchor.y) <= 3, 'The panel starts at its parent row');

    const url = page.getByRole('button', {name: 'Open SB3 File URL…', exact: true});
    const leaf = await bounds(url);
    await page.mouse.move(leaf.x + leaf.width / 2, leaf.y + leaf.height / 2, {steps: 10});
    await url.click();
    await expect(menu).toHaveCount(0);
    assert.deepEqual(await page.evaluate(() => (window as Window & {fileMenuCalls: string[]}).fileMenuCalls), ['close', 'open-url']);

    await page.getByRole('button', {name: 'File', exact: true}).click();
    const reopenedPane = await controlledList(opening);
    await opening.hover();
    await expect(opening).toHaveAttribute('aria-expanded', 'true');
    await opening.click();
    await expect(opening).toHaveAttribute('aria-expanded', 'true');
    await expect(reopenedPane).toBeVisible();
    await opening.click();
    await expect(reopenedPane).toBeHidden();
    assert.deepEqual(await bounds(menu), before);
});

test('tap and arrow keys operate a cascade that flips and fits within a narrow viewport', {timeout: 30_000}, async t => {
    const page = await openMenu(t, true);
    const settings = page.getByRole('button', {name: 'Project Settings', exact: true});
    const pane = await controlledList(settings);
    const before = await bounds(page.locator('#file-menu'));
    const trigger = await bounds(settings);
    await settings.tap();
    await expect(settings).toHaveAttribute('aria-expanded', 'true');
    const panel = await bounds(pane);
    assert.deepEqual(await bounds(page.locator('#file-menu')), before);
    assert.ok(Math.abs(panel.x + panel.width - before.x) <= 4, 'The panel flips to the left edge of the File menu');
    assert.ok(panel.x >= 0 && panel.y >= 0 && panel.x + panel.width <= 390 && panel.y + panel.height <= 520,
        'The panel stays within the viewport');
    assert.ok(panel.y < trigger.y - 1, 'The panel moves above the parent row to avoid clipping at the bottom');
    await settings.tap();
    await expect(pane).toBeHidden();

    const properties = page.getByRole('button', {name: 'Project Properties', exact: true});
    const data = page.getByRole('button', {name: 'Project Data…', exact: true});
    await settings.press('ArrowRight');
    await expect(properties).toBeFocused();
    await properties.press('ArrowDown');
    await expect(data).toBeFocused();
    await data.press('ArrowLeft');
    await expect(pane).toBeHidden();
    await expect(settings).toBeFocused();

    await settings.press('Enter');
    await expect(settings).toBeFocused();
    await settings.press('Tab');
    await expect(properties).toBeFocused();
    await properties.press('Escape');
    await expect(pane).toBeHidden();
    await expect(settings).toBeFocused();

    await settings.tap();
    await data.tap();
    await expect(page.locator('#file-menu')).toHaveCount(0);
    assert.deepEqual(await page.evaluate(() => (window as Window & {fileMenuCalls: string[]}).fileMenuCalls), ['close', 'data']);
});

test('File, project information and nested display settings share the same cascade glyph', async t => {
    const page = await openMenu(t, false, true);
    const file = page.getByRole('button', {name: 'Open from Another Location', exact: true});
    await page.locator('.tw-info-menu summary').click();
    const display = page.getByRole('button', {name: '表示設定', exact: true});
    const info = display.locator('.tw-info-menu__caret');
    await expect(info).toBeVisible();
    await display.click();
    const native = page.locator('.tw-info-menu__display img[class*="settings-menu_expand-caret_"]');
    await expect(native).toBeVisible();
    const shape = (node: Locator, pseudo?: string) => node.evaluate((element, p) => {
        const style = getComputedStyle(element, p);
        return [style.clipPath, style.width, style.height, style.transform];
    }, pseudo);
    const expected = await shape(file, '::after');
    assert.notEqual(expected[0], 'none');
    assert.deepEqual(await shape(info), expected);
    assert.deepEqual(await shape(native), expected);
    await page.locator('html').evaluate(node => node.setAttribute('dir', 'rtl'));
    const rtl = await shape(file, '::after');
    assert.notEqual(rtl[3], expected[3]);
    assert.deepEqual(await shape(info), rtl);
    assert.deepEqual(await shape(native), rtl);
});
