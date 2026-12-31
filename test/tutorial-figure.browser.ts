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

test('a lesson figure covers the exercise and returns focus to its thumbnail', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1194, height: 710}});
    const styles = await build({entryPoints: [fileURLToPath(new URL('../src/editor.css', import.meta.url))],
        loader: {'.css': 'local-css'}, write: false});
    await page.setContent('<button id="exercise">Edit</button><aside class="plus-tutorial-panel"><iframe></iframe></aside>');
    await page.addStyleTag({content: styles.outputFiles[0].text});
    const player = page.frames()[1];
    await player.addScriptTag({content: bundle});
    await player.evaluate(() => {
        const w = window as any;
        w.figures = w.tutorialFigures.createTutorialFigures(document, true);
        w.figures.append(document.body, {asset: 'test', alt: '図', caption: 'ブロックの説明'}, {
            openFigure() {return true;}, // A runtime viewer in this frame would be clipped.
            async resolveFigure() {
                const url = URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="500" height="380"/>'],
                    {type: 'image/svg+xml'}));
                return {url, mimeType: 'image/svg+xml', release() {URL.revokeObjectURL(url);}};
            }
        });
    });
    const thumb = player.getByRole('button', {name: '図（拡大）'});
    const modal = page.getByRole('dialog', {name: 'ブロックの説明'});
    await thumb.click();
    assert.equal(await modal.count(), 1);
    await modal.locator('img').evaluate((image: HTMLImageElement) => image.decode());
    const image = await modal.locator('img').boundingBox();
    assert.ok(image.y < 300 && image.height > 500);
    await page.locator('#exercise').focus();
    assert.ok(await modal.evaluate(el => el.contains(document.activeElement)));
    await page.keyboard.press('Escape');
    assert.equal(await modal.count(), 0);
    assert.ok(await thumb.evaluate(el => el === document.activeElement));
    await page.setViewportSize({width: 1366, height: 888});
    await thumb.click();
    assert.ok((await modal.boundingBox()).width > 1024);
    await modal.getByRole('button', {name: '閉じる'}).click();
    await thumb.click();
    await page.mouse.click(2, 2);
    assert.equal(await modal.count(), 0);
    await thumb.click();
    await page.locator('iframe').evaluate(el => el.remove());
    assert.equal(await modal.count(), 0);
});

test('only a wide stacked conversation places figures opposite the speaker', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1194, height: 298}});
    const styles = await build({entryPoints: [fileURLToPath(new URL('../src/editor.css', import.meta.url))],
        loader: {'.css': 'local-css'}, write: false});
    await page.setContent(`<main class="plus-tutorial-chat" data-lesson-exit data-native="false">
        <header><strong>Lesson</strong><button>End</button></header>
        <div role="log"><article data-side="left"><div class="plus-tutorial-with-figure"><b>Name</b><p>Message</p>
            <button class="plus-tutorial-figure"><img width="502" height="381"
                src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='502' height='381'/%3E">
                <span>Enlarge</span></button></div></article></div><footer>Next</footer></main>`);
    await page.addStyleTag({content: styles.outputFiles[0].text});
    const row = page.locator('article');
    const log = page.getByRole('log');
    const measure = () => row.evaluate(el => {
        const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect().toJSON();
        return {text: box('p'), figure: box('button'), image: box('img')};
    });
    const left = await measure();
    assert.ok(left.text.right < left.figure.left && left.text.top < left.figure.bottom);
    assert.ok(left.figure.height <= await log.evaluate(el => el.clientHeight));
    assert.ok(Math.abs(left.image.width / left.image.height - 502 / 381) < 0.01);
    await row.evaluate(el => el.setAttribute('data-side', 'right'));
    const right = await measure();
    assert.ok(right.figure.right < right.text.left && right.text.top < right.figure.bottom);
    await page.setViewportSize({width: 375, height: 300});
    const narrow = await measure();
    assert.ok(narrow.text.bottom < narrow.figure.top);
    assert.ok(await log.evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.locator('main').evaluate(el => el.removeAttribute('data-lesson-exit'));
    await page.setViewportSize({width: 1194, height: 710});
    const standalone = await measure();
    assert.ok(standalone.text.bottom < standalone.figure.top);
});
