// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

test('the sheet fills the screen of a phone, though the page is wider', async t => {
    const bundled = await build({stdin: {resolveDir: process.cwd(), contents: `
        import {openScreenSheet, screenWidth} from './dist/screen-sheet.js';
        window.width = () => screenWidth(document);
        window.open = () => openScreenSheet(document, {title: '記録', closeLabel: '閉じる', opener: document.querySelector('#opener'),
            mount(element) { element.innerHTML = '<div id="content" style="height:100%"></div>'; return {dispose() { window.disposed = true; }}; }});
    `}, bundle: true, write: false, format: 'iife'});
    const browser = await chromium.launch(process.env.CHROMIUM ? {executablePath: process.env.CHROMIUM} : {});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
    await page.setContent('<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<style>html,body{margin:0;height:100%}</style><div style="width:1024px;height:100%"><button id="opener">open</button></div>');
    await page.addScriptTag({content: bundled.outputFiles[0].text});
    assert.deepEqual(await page.evaluate(() => [innerWidth, (window as any).width()]), [1024, 390]);
    await page.evaluate(() => { (window as any).open(); });
    const box = (selector: string) => page.locator(selector).boundingBox();
    const sheet = await box('[data-screen-sheet]');
    assert.deepEqual([sheet!.x, sheet!.y, sheet!.width, sheet!.height], [0, 0, 390, 844]);
    const content = await box('#content');
    assert.deepEqual([content!.width, content!.y + content!.height], [390, 844]);
    await page.setViewportSize({width: 844, height: 390});
    await page.waitForFunction(() => document.querySelector('[data-screen-sheet]')!.getBoundingClientRect().width === 844);
    assert.equal((await box('[data-screen-sheet]'))!.height, 390);
    assert.equal((await box('#content'))!.height, 480, 'the rest is reached by scrolling');
    // Turned on its side the page is zoomed in, and the button is out of view until the user pans.
    await page.getByRole('button', {name: '閉じる'}).evaluate((button: HTMLElement) => button.click());
    assert.equal(await page.locator('[data-screen-sheet]').count(), 0);
    assert.deepEqual(await page.evaluate(() => [document.activeElement!.id, (window as any).disposed]), ['opener', true]);
});
