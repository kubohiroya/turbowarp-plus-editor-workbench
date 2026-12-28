import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test, {type TestContext} from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

const bundled = await build({stdin: {resolveDir: process.cwd(), contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {useSpriteTabs, getDocumentWorkspace} from './dist/sprite-tabs.js';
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
        const props = {
            vm, multiView, locale, available: true, enabled: true, activeSection: 0,
            className: styles['sprite-tabs'], resize() {},
            popouts: {url: window.popoutUrl ?? 'about:blank'},
            viewAdapter: {capture: () => window.editor.value, restore: () => {}, renderInactive: () => {}}
        };
        function Host() {
            const tabs = useSpriteTabs(props);
            React.useLayoutEffect(() => {window.controller = tabs.controller.current;});
            return tabs.renderEditorTabRow(React.createElement('textarea', {
                id: 'native-editor', defaultValue: 'Unsaved sprite edits',
                ref: element => {if (element) window.editor = element;}
            }));
        }
        const host = createRoot(document.querySelector('main'));
        flushSync(() => host.render(React.createElement(Host)));
        window.dispose = () => flushSync(() => host.unmount());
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

async function openPanelHost(t: TestContext, locale: string, viewport = {width: 1000, height: 700}) {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport});
    await page.setContent('<!doctype html><style>html,body {margin:0;height:100%;} main {position:absolute;inset:48px 0 0 116px;display:flex;} textarea {box-sizing:border-box;width:100%;height:100%;}</style><main></main>');
    await page.addStyleTag({content: bundled.outputFiles.find(file => file.path.endsWith('.css'))!.text});
    await page.addScriptTag({content: bundled.outputFiles.find(file => file.path.endsWith('.js'))!.text});
    await page.evaluate(locale => window.mount(locale), locale);
    // This is the production React component: the styled wrapper owns a classless Dockview mount and parking slot.
    const mount = page.locator('main > div > div').first();
    await expect(mount).toHaveJSProperty('className', '');
    await expect(page.locator('main > div')).toHaveAttribute('class', /sprite-tabs/);
    await expect(page.locator('main > div > div[hidden]')).toHaveCount(1);
    await expect(page.locator('.dv-tab').first()).toBeVisible();
    return page;
}

for (const locale of ['ja', 'en']) {
    test(`panel fullscreen restores splits and preserves live editors (${locale})`, {timeout: 30000}, async t => {
        const page = await openPanelHost(t, locale);
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        const ja = locale === 'ja';
        const enter = ja ? 'パネルを全画面で開く' : 'Open panel fullscreen';
        const maximize = ja ? 'パネルを最大化して開く' : 'Maximize panel';
        const restore = ja ? 'パネルをタブ列に戻す' : 'Return panel to tab strip';
        const menu = page.getByRole('button', {name: ja ? '編集パネルのレイアウト' : 'Editor panel layout'});
        const expanded = page.locator('main > div > div[data-panel-maximized]');
        const isFullscreen = () => page.evaluate(() => Boolean(document.fullscreenElement) &&
            document.fullscreenElement === document.querySelector('main > div > div'));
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
        await expect(expanded).toHaveCSS('position', 'fixed');
        await expect.poll(() => expanded.boundingBox()).toEqual({x: 0, y: 0, width: 1000, height: 700});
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
            const root = document.querySelector('main > div > div');
            window.originalRequest = root.requestFullscreen;
            root.requestFullscreen = () => Promise.reject(new Error('Fullscreen denied'));
        });
        await notes.locator('.dv-default-tab-content').dblclick();
        await expect(expanded).toHaveCount(0);
        await page.evaluate(() => {document.querySelector('main > div > div').requestFullscreen = window.originalRequest;});

        // Closing the last tab of an expanded split releases OS fullscreen as well.
        const splitTab = page.getByRole('tab', {name: 'First(2)', exact: true});
        await splitTab.locator('.dv-default-tab-content').dblclick();
        await expect.poll(isFullscreen).toBe(true);
        await splitTab.locator('.dv-default-tab-action').click();
        await expect.poll(isFullscreen).toBe(false);
        await expect(expanded).toHaveCount(0);
        await notes.locator('.dv-default-tab-content').dblclick();
        await expect.poll(isFullscreen).toBe(true);
        await page.evaluate(() => window.dispose());
        await expect.poll(isFullscreen).toBe(false);
        await expect(expanded).toHaveCount(0);
        assert.deepEqual(errors, []);
    });
}

for (const layout of ['columns', 'nested']) {
    test(`fullscreen round trips preserve production split geometry (${layout})`, {timeout: 30000}, async t => {
        const page = await openPanelHost(t, 'en', {width: 1440, height: 1000});
        await page.evaluate(layout => {
            window.controller.split('right');
            if (layout === 'nested') window.controller.split('below');
        }, layout);
        const groups = page.locator('.dv-groupview');
        await expect(groups).toHaveCount(layout === 'nested' ? 3 : 2);
        const bounds = () => groups.evaluateAll(groups => groups.map(group => {
            const {x, y, width, height} = group.getBoundingClientRect();
            return {x, y, width, height};
        }));
        const before = await bounds();
        assert.equal(before[0].width, 662, 'the deployed editor has a 116px drawer beside its workspace');
        const active = page.locator('.dv-active-group');
        const menu = active.locator('.tw-plus-sprite-layout-menu-trigger');
        const fullscreen = () => page.evaluate(() => Boolean(document.fullscreenElement));
        for (const exit of ['menu', 'double-click', 'browser', 'menu', 'double-click']) {
            await menu.click();
            await page.getByRole('menuitem', {name: 'Open panel fullscreen', exact: true}).click();
            await expect.poll(fullscreen).toBe(true);
            if (exit === 'menu') {
                await menu.click();
                await page.getByRole('menuitem', {name: 'Return panel to tab strip', exact: true}).click();
            } else if (exit === 'double-click') {
                await active.locator('.dv-active-tab .dv-default-tab-content').dblclick();
            } else await page.evaluate(() => document.exitFullscreen());
            await expect.poll(fullscreen).toBe(false);
            await expect.poll(bounds, {message: exit + ' restores every split without accumulated drift'}).toEqual(before);
            await expect(page.locator('#native-editor')).toHaveValue('Unsaved sprite edits');
        }
    });
}

for (const [locale, open, notice] of [
    ['ja', 'パネルを別画面で開く', /ポップアップを止めた/], ['en', 'Open panel in another window', /blocked the pop-up/]
] as const) {
    test(`a blocked separate window is reported and keeps the panel (${locale})`, {timeout: 30000}, async t => {
        const page = await openPanelHost(t, locale);
        await page.evaluate(() => {window.open = () => null;});
        const menu = page.locator('.tw-plus-sprite-layout-menu-trigger').first();
        await menu.click();
        await page.getByRole('menuitem', {name: open, exact: true}).click();
        await expect(page.getByTestId('project-notice-snackbar')).toContainText(notice);
        await expect(page.locator('#native-editor')).toHaveValue('Unsaved sprite edits');
        await expect(page.locator('#native-editor')).toBeVisible();
    });
}

test('a panel in a separate window keeps padded editors inside the panel', {timeout: 30000}, async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1000, height: 700}});
    // The GUI sizes everything under its body wrapper this way; the separate window has no such wrapper.
    await page.context().route('http://panel.test/**', route => route.fulfill({contentType: 'text/html', body:
        route.request().url().endsWith('/popout.html') ? '<!doctype html><body></body>' :
            '<!doctype html><style>html,body {margin:0;height:100%;} main {position:absolute;inset:0;display:flex;} main * {box-sizing:border-box;}</style><main></main>'}));
    await page.goto('http://panel.test/');
    await page.addStyleTag({content: bundled.outputFiles.find(file => file.path.endsWith('.css'))!.text});
    await page.addScriptTag({content: bundled.outputFiles.find(file => file.path.endsWith('.js'))!.text});
    await page.evaluate(() => {
        window.popoutUrl = 'http://panel.test/popout.html';
        window.mount('en');
        // Laid out like the paint editor: a full-height box with padding inside the panel.
        window.editor.insertAdjacentHTML('afterend',
            '<div style="height:60px"><div id="padded" style="height:100%;padding:12px"></div></div>' +
            '<style>.explicit {box-sizing:content-box;}</style><div class="explicit"></div>');
        window.padded = document.querySelector('#padded');
    });
    const overflow = () => page.evaluate(() => window.padded.offsetHeight - window.padded.parentElement.clientHeight);
    assert.equal(await overflow(), 0);
    await page.locator('.tw-plus-sprite-layout-menu-trigger').first().click();
    const [panel] = await Promise.all([
        page.waitForEvent('popup'),
        page.getByRole('menuitem', {name: 'Open panel in another window', exact: true}).click()
    ]);
    await expect(panel.locator('#native-editor')).toBeVisible();
    await expect(panel.locator('body')).toHaveClass(/sprite-tabs/);
    assert.equal(await overflow(), 0);
    await expect(panel.locator('.explicit')).toHaveCSS('box-sizing', 'content-box');
});
