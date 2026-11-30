import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

const bundle = await build({stdin: {resolveDir: process.cwd(), contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {useSpriteTabs, getDocumentWorkspace} from './dist/sprite-tabs.js';
    import styles from './src/editor.css';
    import './src/sprite-layout-menu.css';
    import 'dockview/dist/styles/dockview.css';
    window.mount = locale => {
        const listeners = new Set();
        const target = {id: 'sprite', isStage: false, isOriginal: true, getName: () => 'Sprite'};
        const vm = {editingTarget: target, runtime: {targets: [target]}, on() {}, removeListener() {}, setEditingTarget() {}};
        const workspace = getDocumentWorkspace(vm);
        const sessions = new Map(); let next = 0, required = true;
        window.utilityRenames = [];
        window.utilityTargetName = () => target.getName();
        const props = {vm, multiView: true, locale, enabled: true, available: true, activeSection: 0,
            className: styles['sprite-tabs'], resize() {},
            viewAdapter: {capture: () => '', restore() {}, renderInactive() {}}};
        function Host() {
            const tabs = useSpriteTabs(props);
            return tabs.renderEditorTabRow(React.createElement('textarea'));
        }
        const root = createRoot(document.querySelector('main'));
        flushSync(() => root.render(React.createElement(Host)));
        const notify = () => {for (const listener of [...listeners]) listener();};
        const open = () => {
            const id = String(++next);
            workspace.open({reference: {providerId: 'test-utility', documentId: id}, title: 'Local Git', filename: 'Git', transient: true,
                openInNewTab: open, canClose: () => !required || sessions.size > 1,
                renameTab: name => window.utilityRenames.push({id, name}),
                subscribeCloseState(listener) {listeners.add(listener);return () => listeners.delete(listener);},
                mount(element, close) {
                    const draft = document.createElement('textarea');draft.value = 'view ' + id;element.append(draft);
                    const session = {requestClose: close, dispose() {sessions.delete(id);notify();}};
                    sessions.set(id, session);notify();return session;
                }});
        };
        window.closeUtilities = () => {for (const session of [...sessions.values()]) session.requestClose();};
        window.releaseUtility = () => {required = false;notify();};
        window.utilityListenerCount = () => listeners.size;
        window.dispose = () => flushSync(() => root.unmount());
        open();
    };
`}, bundle: true, write: false, outdir: '/virtual', format: 'iife', target: 'es2022',
plugins: [{name: 'css-modules', setup(build) {
    build.onLoad({filter: /\/src\/editor\.css$/}, async args => ({contents: await readFile(args.path, 'utf8'), loader: 'local-css'}));
}}]});

for (const locale of ['ja', 'en']) test(`utility tabs offer duplication and view-only renaming while protecting their last required view (${locale})`, async t => {
    const browser = await chromium.launch({headless: true});t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1100, height: 760}});
    const errors: string[] = [];page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<style>body {margin:0} main {position:absolute;inset:0;display:flex} textarea {width:100%;height:100%}</style><main></main>');
    await page.addStyleTag({content: bundle.outputFiles.find(file => file.path.endsWith('.css'))!.text});
    await page.addScriptTag({content: bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text});
    await page.evaluate(locale => (window as any).mount(locale), locale);
    const tabs = page.locator('.dv-tab').filter({hasText: /Local Git|Send view/});
    await expect(tabs).toHaveCount(1);
    await expect(tabs.first().locator('.dv-default-tab-action')).toBeHidden();
    await tabs.first().click({button: 'right'});
    const duplicate = locale === 'ja' ? '新しいタブで開く' : 'Open in new tab';
    const rename = locale === 'ja' ? 'タブの名前を変更' : 'Rename tab';
    assert.deepEqual(await page.getByRole('menuitem').allTextContents(), [duplicate, rename]);
    await page.getByRole('menuitem', {name: duplicate, exact: true}).click();
    await expect(tabs).toHaveCount(2);
    await tabs.first().hover();
    await expect(tabs.first().locator('.dv-default-tab-action')).toBeVisible();
    await tabs.nth(1).hover();
    await expect(tabs.nth(1).locator('.dv-default-tab-action')).toBeVisible();
    const openRename = async () => {
        await tabs.nth(1).click({button: 'right'});
        await page.getByRole('menuitem', {name: rename, exact: true}).click();
        return page.getByRole('dialog', {name: rename, exact: true});
    };
    let dialog = await openRename();
    const field = locale === 'ja' ? 'タブの名前' : 'Tab name';
    await expect(dialog.getByRole('textbox', {name: field})).toHaveValue('Local Git');
    await dialog.getByRole('textbox', {name: field}).fill('   ');
    await expect(dialog.getByRole('button', {name: locale === 'ja' ? '変更' : 'Rename', exact: true})).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(tabs.nth(1)).toContainText('Local Git');
    dialog = await openRename();
    await dialog.getByRole('textbox', {name: field}).fill('Cancelled name');
    await dialog.getByRole('button', {name: locale === 'ja' ? 'キャンセル' : 'Cancel', exact: true}).click();
    await expect(tabs.nth(1)).toContainText('Local Git');
    dialog = await openRename();
    await dialog.getByRole('textbox', {name: field}).fill(' Send view ');
    await dialog.getByRole('textbox', {name: field}).press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(tabs.nth(1)).toContainText('Send view');
    assert.deepEqual(await page.evaluate(() => (window as any).utilityRenames), [{id: '2', name: 'Send view'}]);
    assert.equal(await page.evaluate(() => (window as any).utilityTargetName()), 'Sprite');
    await tabs.first().hover();
    await tabs.first().locator('.dv-default-tab-action').click();
    await expect(tabs).toHaveCount(1);
    await expect(tabs.first().locator('.dv-default-tab-action')).toBeHidden();
    await tabs.first().locator('.dv-default-tab-action').dispatchEvent('click');
    await tabs.first().press('Delete');
    await page.evaluate(() => (window as any).closeUtilities());
    await expect(tabs).toHaveCount(1);
    await tabs.first().click({button: 'middle'});
    await expect(tabs).toHaveCount(1);
    await page.evaluate(() => (window as any).releaseUtility());
    await expect(tabs.first().locator('[data-fixed-project-tab]')).toHaveCount(0);
    await tabs.first().hover();
    await expect(tabs.first().locator('.dv-default-tab-action')).toBeVisible();
    await tabs.first().locator('.dv-default-tab-action').click();
    await expect(tabs).toHaveCount(0);
    assert.equal(await page.evaluate(() => (window as any).utilityListenerCount()), 0);
    await page.evaluate(() => (window as any).dispose());
    assert.deepEqual(errors, []);
});
