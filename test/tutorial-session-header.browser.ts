// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

test('a stacked lesson shares one header and keeps an exit while loading and showing the stage', async t => {
    const css = (await readFile(new URL('../src/editor.css', import.meta.url), 'utf8')).replace(/:global\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, '$1');
    const bundle = await build({bundle: true, write: false, stdin: {
        resolveDir: fileURLToPath(new URL('..', import.meta.url)),
        contents: `
            import {installTutorialSession} from './src/tutorial-session.ts';
            const project = {loadState: () => ({phase: 'loaded', sequence: 1}), subscribe: () => () => {}};
            const config = {layout: 'chat', chatTitle: 'A very long title '.repeat(10),
                speakers: [{target: 'Pura', name: 'Pura', side: 'left'}]};
            const runtime = {
                on() {}, off() {}, getTargetForStage: () => ({}),
                targets: [{id: 'p', getName: () => 'Pura'}],
                extensionStorage: {kubohiroyakamishibairuntime4: {artifact: {controlProfile: 'tutorial'}}},
                findProjectOptionsComment: () => ({text: JSON.stringify({plusPresentation: config}) + ' // _twconfig_'}),
                getOpcodeFunction: name => () => name.endsWith('__currentActionPathReporter') ? '/scenes/one/actions/0' : ''
            };
            installTutorialSession(document, '/player', project, {runtime, stopAll() {document.title = 'stopped';}}, 'ja');
        `
    }});
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1194, height: 710}});
    await page.route('http://lesson.test/**', route => route.fulfill({contentType: 'text/html', body:
        `<!doctype html><style>body{margin:0}${css}</style><div id="app"><div data-gui-stage></div></div>` +
        `<script>${bundle.outputFiles[0].text}</script>`}));
    await page.goto('http://lesson.test/?project_url=http://lesson.test/work.sb3&tutorial_url=http://lesson.test/talk.sb3');
    const outer = page.locator('.plus-tutorial-panel > header');
    const player = page.frameLocator('iframe');
    const header = player.locator('.plus-tutorial-chat > header');
    const end = player.getByRole('button', {name: '講座を終了'});
    await expect(outer).toBeVisible();
    await player.locator('[data-gui-stage]').evaluate(el => {
        el.insertAdjacentHTML('beforeend', `<svg><g visibility="visible" data-bubble-surface="p:0"><text>${'Hello '.repeat(40)}</text></g></svg>`);
    });
    await expect(header).toBeVisible();
    for (const width of [1194, 1344, 1343, 375]) {
        await page.setViewportSize({width, height: 710});
        if (width === 1344) {
            await expect(outer).toBeVisible();
            await expect(end).toBeHidden();
            await expect(player.locator('.plus-tutorial-chat')).not.toHaveAttribute('data-lesson-exit');
        } else {
            await expect(outer).toBeHidden();
            await expect(end).toBeVisible();
            await expect(player.locator('.plus-tutorial-chat')).toHaveAttribute('data-lesson-exit', '');
            const box = await header.boundingBox();
            assert.ok(box && box.height <= 50);
            assert.ok(await header.evaluate(el => el.scrollWidth <= el.clientWidth));
        }
        const log = player.getByRole('log');
        const row = log.locator('article');
        await expect(row).toBeVisible();
        assert.ok(await log.evaluate(el => el.scrollWidth <= el.clientWidth));
        if (width === 1194 || width === 1343) {
            const line = await row.boundingBox();
            const bubble = await row.locator('p').boundingBox();
            assert.ok(line && line.width > width * 0.9);
            assert.ok(bubble && bubble.width > width * 0.7);
        }
    }
    await player.getByRole('button', {name: 'ステージ'}).click();
    await expect(outer).toBeVisible();
    await player.getByRole('button', {name: '会話に戻る'}).click();
    await expect(outer).toBeHidden();
    await end.click();
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page).toHaveTitle('stopped');
});
