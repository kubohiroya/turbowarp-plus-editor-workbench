// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const bundle = (await build({entryPoints: [fileURLToPath(new URL('../src/tutorial-figure.ts', import.meta.url))],
    bundle: true, format: 'iife', globalName: 'tutorialFigures', write: false})).outputFiles[0].text;

test('named spans and SVG modal preserve chat navigation and release resources', async t => {
    const browser = await chromium.launch({headless: true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ?
        {executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox']} : {})});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 800, height: 600}});
    const styles = await build({entryPoints: [fileURLToPath(new URL('../src/editor.css', import.meta.url))],
        loader: {'.css': 'local-css'}, write: false});
    await page.setContent('<main class="plus-tutorial-chat" data-native="false"><div role="log"><article><div><p></p></div></article></div></main>');
    await page.addStyleTag({content: styles.outputFiles[0].text});
    await page.addScriptTag({content: bundle});
    await page.evaluate(() => {
        const w = window as any;
        w.keyEvents = 0; w.released = 0;
        document.addEventListener('keydown', () => w.keyEvents++, true);
        w.tutorialFigures.appendChatRuns(document.querySelector('p'), [
            {type: 'text', text: '保存', appearance: {color: '#1d4ed8', fontWeight: 'bold'}},
            {type: 'text', text: 'と'}, {type: 'ruby', base: '履歴', reading: 'りれき'}]);
        w.figures = w.tutorialFigures.createTutorialFigures(document, true);
        w.figures.append(document.querySelector('article > div'), {asset: 'test', alt: '図版', caption: '記録の違い'}, {
            async resolveFigure() {
                const url = URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="blue"/></svg>'], {type: 'image/svg+xml'}));
                return {url, mimeType: 'image/svg+xml', release() {w.released++; URL.revokeObjectURL(url);}};
            },
        });
    });
    assert.equal(await page.locator('p strong').textContent(), '保存');
    assert.equal(await page.locator('p strong').evaluate(e => getComputedStyle(e).color), 'rgb(29, 78, 216)');
    assert.equal(await page.locator('p strong').evaluate(e => getComputedStyle(e).display), 'inline');
    assert.equal(await page.locator('ruby rt').textContent(), 'りれき');
    const thumb = page.getByRole('button', {name: '図版（拡大）'});
    const preview = thumb.locator('img');
    await preview.evaluate((img: HTMLImageElement) => img.decode());
    const box = await preview.boundingBox();
    assert.ok(box.width >= 320 && Math.abs(box.width / box.height - 1.5) < 0.01, JSON.stringify(box));
    await page.setViewportSize({width: 320, height: 600});
    assert.ok((await preview.boundingBox()).width >= 200);
    assert.ok(await thumb.evaluate(e => e.getBoundingClientRect().right <= innerWidth));
    await thumb.click();
    const dialog = page.getByRole('dialog', {name: '記録の違い'});
    await dialog.waitFor();
    await page.waitForFunction(() => (document.querySelector('dialog img') as HTMLImageElement)?.naturalWidth === 120);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state: 'hidden'});
    assert.equal(await page.evaluate(() => (window as any).keyEvents), 0);
    assert.equal(await thumb.evaluate(e => e === document.activeElement), true);
    await thumb.click();
    await dialog.getByRole('button', {name: '閉じる'}).click();
    await dialog.waitFor({state: 'hidden'});
    await page.evaluate(() => (window as any).figures.dispose());
    assert.equal(await page.evaluate(() => (window as any).released), 1);
});
