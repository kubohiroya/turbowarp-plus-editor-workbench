// SPDX-License-Identifier: MPL-2.0
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

test('the notice and its details fit a wide window and a phone, and work from the keyboard', {timeout: 30000}, async t => {
    const bundled = await build({stdin: {resolveDir: process.cwd(), contents: `
        export {showOpenabilityNotice, renderOpenabilityView, inspectProjectOpenability} from './dist/project-openability.js';
        export {createWorkbenchDialog} from './dist/workbench-dialog.js';`},
    bundle: true, write: false, format: 'iife', globalName: 'openability', target: 'es2022'});
    const css = await readFile('src/project-file-menu.css', 'utf8');
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    for (const [name, viewport, locale] of [['wide', {width: 1100, height: 700}, 'ja'], ['phone', {width: 375, height: 700}, 'ja'],
        ['phone-en', {width: 375, height: 700}, 'en']] as const) {
        const page = await browser.newPage({viewport});
        await page.setContent('<!doctype html><meta name="viewport" content="width=device-width"><body></body>');
        await page.addStyleTag({content: css});
        await page.addScriptTag({content: bundled.outputFiles[0].text});
        await page.evaluate(locale => {
            const {showOpenabilityNotice, renderOpenabilityView, inspectProjectOpenability, createWorkbenchDialog} = (window as any).openability;
            showOpenabilityNotice(document, locale, ['scratch', 'turbowarp'], {silence() {}, details() {
                const frame = createWorkbenchDialog(document, locale, {title: locale === 'ja' ? 'この作品を開ける環境' : 'Where This Project Opens',
                    size: 'medium', onRequestClose: () => frame.dialog.remove()});
                frame.body.append(renderOpenabilityView(document, locale, inspectProjectOpenability({targets: [{blocks: {
                    a: {opcode: 'kubohiroyanamedvalues_declare'}, b: {opcode: 'kubohiroyanamedvalues_get'}}}]}),
                () => frame.dialog.remove(), {nameOf: () => 'Named Values', changeFormats() {}}));
                document.body.append(frame.dialog);
                frame.dialog.showModal();
            }});
        }, locale);
        const notice = page.getByTestId('project-notice-snackbar');
        for (const button of await notice.getByRole('button').all()) await expect(button).toBeInViewport({ratio: 1});
        expect(await notice.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        const shots = process.env.OPENABILITY_SHOTS;
        if (shots) await page.screenshot({path: `${shots}/${name}-notice.png`});
        await notice.getByRole('button', {name: locale === 'ja' ? 'くわしく' : 'Details'}).focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog');
        await expect(dialog.locator('li[data-opens="false"]')).toHaveCount(2);
        expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        if (shots) await page.screenshot({path: `${shots}/${name}-details.png`});
        await dialog.getByRole('button', {name: locale === 'ja' ? '閉じる' : 'Close'}).last().click();
        await expect(dialog).toHaveCount(0);
        await page.close();
    }
});
