// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

// The record button at the right end of a menu bar, with the package's own styles.
const bundle = await build({stdin: {resolveDir: process.cwd(), contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import StageControlsView from './dist/stage-controls-view.js';
    import {createStageControlsService} from './dist/stage-controls.js';
    import '@kubohiroya/turbowarp-plus-editor-windows/styles.css';
    import './src/stage-controls.css';
    window.calls = [];
    const service = createStageControlsService();
    window.addon = document.createElement('div');
    addon.textContent = '録画';
    addon.onclick = () => calls.push('stage');
    service.setRecordButton(addon, '録画');
    window.part = service.recordActions.addButton({id: 'plus-recorder', label: '画面の一部を録画', icon: '🎬',
        onClick: () => calls.push('part')});
    part.update({visible: true});
    createRoot(document.querySelector('nav')).render(React.createElement(StageControlsView, {service, menuLocale: 'ja'}));
`}, bundle: true, write: false, outdir: '/virtual', format: 'iife', target: 'es2022'});

test('the record button is one round button whose menu stays inside the window', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 800, height: 400}});
    await page.setContent('<body style="margin:0"><nav style="display:flex;justify-content:flex-end;height:48px;font-size:12px"></nav></body>');
    await page.addStyleTag({content: bundle.outputFiles.find(file => file.path.endsWith('.css'))!.text});
    await page.addScriptTag({content: bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text});
    const record = page.getByRole('button', {name: '録画', exact: true});
    await expect(page.getByRole('button')).toHaveCount(1);
    const size = (await record.boundingBox())!;
    assert.deepEqual([size.width, size.height], [32, 32]);

    await record.click();
    const menu = page.getByRole('menu', {name: '録画'});
    const box = (await menu.boundingBox())!;
    assert.ok(box.x >= 0 && box.x + box.width <= 800, 'the menu opens inside the window');
    const items = page.getByRole('menuitem');
    await expect(items).toHaveText(['🎥ステージを録画', '🎬画面の一部を録画']);
    // One line each: an item is no taller than its padding and a line of text.
    for (const item of await items.all()) assert.ok((await item.boundingBox())!.height < 36);
    if (process.env.RECORD_MENU_SHOT) await page.screenshot({path: process.env.RECORD_MENU_SHOT});

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    assert.deepEqual(await page.evaluate('calls'), ['part']);
    await expect(record).toBeFocused();

    await page.evaluate('addon.textContent = "録画を停止"');
    const stop = page.getByRole('button', {name: '録画を停止'});
    await expect(stop).toHaveAttribute('aria-pressed', 'true');
    await stop.click();
    await expect(menu).toHaveCount(0);
    assert.deepEqual(await page.evaluate('calls'), ['part', 'stage']);
});
