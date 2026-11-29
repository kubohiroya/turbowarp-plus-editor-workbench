import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

const bundled = await build({stdin: {resolveDir: process.cwd(), contents: `
    import {mountSpriteTabs, getDocumentWorkspace} from './dist/sprite-tabs.js';
    import styles from './src/editor.css';
    import './src/sprite-layout-menu.css';
    import 'dockview/dist/styles/dockview.css';
    window.mount = (locale, multiView = true) => {
        const listeners = new Set();
        const targets = ['First', 'Second'].map(id => ({id, isStage: false, isOriginal: true, getName: () => id}));
        const vm = {editingTarget: targets[0], runtime: {targets},
            on: (_, listener) => listeners.add(listener),
            removeListener: (_, listener) => listeners.delete(listener),
            setEditingTarget(id) {this.editingTarget = targets.find(target => target.id === id);
                for (const listener of listeners) listener();}};
        const root = document.querySelector('main');
        root.className = styles['sprite-tabs'];
        const editor = document.createElement('textarea');
        editor.value = 'Unsaved sprite edits';
        editor.id = 'native-editor';
        window.editor = editor;
        window.controller = mountSpriteTabs(root, editor, {
            vm, multiView, locale, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {},
            popouts: {url: 'about:blank'},
            viewAdapter: {capture: () => editor.value, restore: () => {}, renderInactive: () => {}}
        });
        window.openDocument = () => getDocumentWorkspace(vm).open({
            reference: {providerId: 'test', documentId: 'document'}, filename: 'notes.yml', title: 'Notes',
            mount(element, close) {
                window.documentMounts = (window.documentMounts || 0) + 1;
                const input = document.createElement('textarea'); input.id = 'draft';
                input.value = 'Unsaved document edits'; element.append(input);
                return {requestClose: close, dispose() {}};
            }
        });
    };
`}, bundle: true, write: false, outdir: '/virtual', format: 'iife', target: 'es2022',
plugins: [{name: 'editor-css-modules', setup(build) {
    build.onLoad({filter: /\/src\/editor\.css$/}, async args => ({
        contents: await readFile(args.path, 'utf8'), loader: 'local-css'
    }));
}}]});

for (const locale of ['ja', 'en']) {
    test(`panel fullscreen restores splits and preserves live editors (${locale})`, {timeout: 30000}, async t => {
        const browser = await chromium.launch({headless: true});
        t.after(() => browser.close());
        const page = await browser.newPage({viewport: {width: 1000, height: 700}});
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.setContent('<!doctype html><style>html,body {margin:0;height:100%;} main {position:absolute;inset:70px 100px;} textarea {width:100%;height:100%;}</style><main></main>');
        await page.addStyleTag({content: bundled.outputFiles.find(file => file.path.endsWith('.css'))!.text});
        await page.addScriptTag({content: bundled.outputFiles.find(file => file.path.endsWith('.js'))!.text});
        await page.evaluate(locale => window.mount(locale), locale);
        const ja = locale === 'ja';
        const enter = ja ? 'パネルを全画面で開く' : 'Open panel fullscreen';
        const maximize = ja ? 'パネルを最大化して開く' : 'Maximize panel';
        const restore = ja ? 'パネルをタブ列に戻す' : 'Return panel to tab strip';
        const menu = page.getByRole('button', {name: ja ? '編集パネルのレイアウト' : 'Editor panel layout'});
        const expanded = page.locator('main[data-panel-maximized]');
        const isFullscreen = () => page.evaluate(() => document.fullscreenElement === document.querySelector('main'));
        const first = page.locator('.dv-tab').filter({hasText: 'First'}).first();
        const editor = page.locator('#native-editor');
        await expect(first).toBeVisible();
        await page.evaluate(() => window.controller.split('right'));
        const groups = page.locator('.dv-groupview');
        await expect(groups).toHaveCount(2);
        const before = await page.locator('main').boundingBox();
        const splitBefore = await groups.first().boundingBox();
        await first.locator('.dv-default-tab-action').dispatchEvent('dblclick');
        assert.equal(await isFullscreen(), false, 'the close action is not a fullscreen shortcut');

        await menu.last().click();
        const labels = await page.getByRole('menuitem').allTextContents();
        assert.equal(labels[labels.indexOf(enter) + 1], ja ? 'パネルを別画面で開く' : 'Open panel in another window');
        await page.getByRole('menuitem', {name: maximize, exact: true}).click();
        await expect(expanded).toHaveCount(1);
        assert.equal(await isFullscreen(), false);
        await expect.poll(async () => (await expanded.boundingBox())?.width).toBe(1000);
        await expect.poll(async () => (await expanded.boundingBox())?.height).toBe(700);
        await expect.poll(async () => (await groups.last().boundingBox())?.width).toBe(1000);
        if (process.env.PANEL_FULLSCREEN_SCREENSHOT && ja) await page.screenshot({path: process.env.PANEL_FULLSCREEN_SCREENSHOT});
        await expect(editor).toHaveValue('Unsaved sprite edits');
        await menu.last().click();
        await expect(page.getByRole('menuitem', {name: restore, exact: true})).toBeVisible();
        await page.getByRole('menuitem', {name: restore, exact: true}).click();
        await expect(expanded).toHaveCount(0);
        await expect.poll(() => page.locator('main').boundingBox()).toEqual(before);
        await expect.poll(() => groups.first().boundingBox()).toEqual(splitBefore);

        // Double-clicking an inactive tab selects that tab before expanding its group.
        await first.locator('.dv-default-tab-content').dblclick();
        await expect.poll(isFullscreen).toBe(true);
        await expect(expanded).toHaveCount(1);
        await expect(page.locator('.dv-active-group .dv-tab.dv-active-tab')).toHaveText('First');
        await menu.first().click();
        await expect(page.getByRole('menuitem', {name: maximize, exact: true})).toBeHidden();
        await page.getByRole('menuitem', {name: restore, exact: true}).click();
        await expect.poll(isFullscreen).toBe(false);
        await expect(expanded).toHaveCount(0);
        await expect.poll(() => groups.first().boundingBox()).toEqual(splitBefore);
        assert.equal(await page.evaluate(() => document.querySelector('#native-editor') === window.editor), true);

        // Document/utility tabs share the shortcut without remounting or losing drafts.
        await page.evaluate(() => window.openDocument());
        const notes = page.locator('.dv-tab').filter({hasText: 'Notes'});
        await page.locator('#draft').fill('Still unsaved');
        await notes.locator('.dv-default-tab-content').dblclick();
        await expect.poll(isFullscreen).toBe(true);
        await expect(page.locator('#draft')).toHaveValue('Still unsaved');
        await notes.locator('.dv-default-tab-content').dblclick();
        await expect.poll(isFullscreen).toBe(false);
        await expect(expanded).toHaveCount(0);
        assert.equal(await page.evaluate(() => window.documentMounts), 1);

        // The vertical header keeps the same fullscreen/restore commands.
        await menu.first().click();
        await page.getByRole('menuitem', {name: ja ? 'タブを垂直に並べて表示' : 'Show tabs vertically'}).click();
        await notes.locator('.dv-default-tab-content').dblclick();
        await expect.poll(isFullscreen).toBe(true);
        await notes.locator('.dv-default-tab-content').dblclick();
        await expect.poll(isFullscreen).toBe(false);
        await expect(expanded).toHaveCount(0);

        // Leaving OS fullscreen through the browser preserves a maximization that preceded it.
        await menu.first().click();
        await page.getByRole('menuitem', {name: maximize, exact: true}).click();
        await menu.first().click();
        await page.getByRole('menuitem', {name: enter, exact: true}).click();
        await expect.poll(isFullscreen).toBe(true);
        await page.evaluate(() => document.exitFullscreen());
        await expect.poll(isFullscreen).toBe(false);
        await expect(expanded).toHaveCount(1);
        await menu.first().click();
        await page.getByRole('menuitem', {name: restore, exact: true}).click();
        await expect(expanded).toHaveCount(0);

        // A denied request restores the editor instead of leaving it unexpectedly maximized.
        await page.evaluate(() => {
            const root = document.querySelector('main');
            window.originalRequest = root.requestFullscreen;
            root.requestFullscreen = () => Promise.reject(new Error('Fullscreen denied'));
        });
        await notes.locator('.dv-default-tab-content').dblclick();
        await expect(expanded).toHaveCount(0);
        await page.evaluate(() => {document.querySelector('main').requestFullscreen = window.originalRequest;});

        // Closing the last tab of an expanded split releases OS fullscreen as well.
        const splitTab = page.getByRole('tab', {name: 'First(2)', exact: true});
        await splitTab.locator('.dv-default-tab-content').dblclick();
        await expect.poll(isFullscreen).toBe(true);
        await splitTab.locator('.dv-default-tab-action').click();
        await expect.poll(isFullscreen).toBe(false);
        await expect(expanded).toHaveCount(0);
        await notes.locator('.dv-default-tab-content').dblclick();
        await expect.poll(isFullscreen).toBe(true);
        await page.evaluate(() => window.controller.dispose());
        await expect.poll(isFullscreen).toBe(false);
        await expect(expanded).toHaveCount(0);
        assert.deepEqual(errors, []);
    });
}
