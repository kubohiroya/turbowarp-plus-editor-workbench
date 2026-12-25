// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import JSZip from '@turbowarp/jszip';
import {chromium, expect} from '@playwright/test';

test('view and play isolate the project definition and transfer the unmodified source to a new editor', {
    skip: !process.env.VIEW_EDITOR_URL, timeout: 120000
}, async t => {
    for (const flag of ['E2E_HEADED', 'E2E_NATIVE', 'TW_PLUS_NATIVE_INPUT']) assert.notEqual(process.env[flag], '1');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="white"/></svg>';
    const assetId = createHash('md5').update(svg).digest('hex');
    const project = {targets: [{isStage: true, name: 'Stage', variables: {counter: ['Runs', 0]}, lists: {}, broadcasts: {},
        blocks: {
            flag: {opcode: 'event_whenflagclicked', next: 'increment', parent: null, inputs: {}, fields: {},
                shadow: false, topLevel: true, x: 30, y: 30},
            increment: {opcode: 'data_changevariableby', next: null, parent: 'flag',
                inputs: {VALUE: [1, [4, '1']]}, fields: {VARIABLE: ['Runs', 'counter']}, shadow: false, topLevel: false}
        }, comments: {}, currentCostume: 0, costumes: [{assetId, md5ext: assetId + '.svg', dataFormat: 'svg',
            name: 'Background', bitmapResolution: 1, rotationCenterX: 240, rotationCenterY: 180}],
        sounds: [], volume: 100, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off'}],
        monitors: [], extensions: [], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'Workbench startup test'}};
    const zip = new JSZip(); zip.file('project.json', JSON.stringify(project)); zip.file(assetId + '.svg', svg);
    const bytes = await zip.generateAsync({type: 'nodebuffer'});
    const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader']});
    t.after(() => browser.close());
    const context = await browser.newContext({locale: 'ja-JP', viewport: {width: 1440, height: 900}});
    // Use the browser download fallback so no native file dialog can take focus.
    await context.addInitScript(() => { delete (window as any).showSaveFilePicker; });
    const errors: string[] = [];
    context.on('page', p => p.on('pageerror', error => errors.push(error.message)));
    const page = await context.newPage();
    const url = new URL(process.env.VIEW_EDITOR_URL!);
    url.search = '?lang=ja&mode=view';
    await page.goto(url.href);
    await page.getByLabel('SB3ファイル').setInputFiles({name: 'demo.sb3', mimeType: 'application/octet-stream', buffer: bytes});
    const output = page.locator('.tw-view-vars output');
    await expect(output).toHaveText('0', {timeout: 15000});
    const number = page.locator('.tw-view-blocks svg text').filter({hasText: /^1$/}).first();
    await expect(number).toBeVisible();
    const box = (await number.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press('Backspace');
    await expect(page.locator('.blocklyHtmlInput:visible, .blocklyDraggable, .blocklyToolboxDiv')).toHaveCount(0);
    await expect(page.getByText('ファイル', {exact: true})).toHaveCount(0);
    await page.locator('img[class*="green-flag"]:visible').first().click();
    await expect(output).toHaveText('1');
    await page.locator('img[class*="stop-all"]:visible').first().click();
    const [editor] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', {name: 'コピーを作って編集'}).click()]);
    await expect(editor).toHaveTitle(/demo のコピー/, {timeout: 20000});
    assert.equal(new URL(editor.url()).search, '?lang=ja');
    await expect(editor.locator('.tw-project-view')).toHaveCount(0);
    const counter = () => (window as any).vm.runtime.getTargetForStage().variables.counter.value;
    assert.equal(await editor.evaluate(counter), 0);
    const value = editor.locator('.blocklyWorkspace svg text:visible, .blocklyBlockCanvas text:visible').filter({hasText: /^1$/}).last();
    await value.click();
    const edit = editor.locator('.blocklyHtmlInput:visible').first();
    await edit.fill('8');
    await edit.press('Enter');
    await expect.poll(() => editor.evaluate(() => {
        const blocks = (window as any).vm.runtime.getTargetForStage().blocks;
        return String(blocks.getBlock(blocks.getBlock('increment').inputs.VALUE.block).fields.NUM.value);
    })).toBe('8');
    await expect(output).toHaveText('1');
    await editor.getByText('ファイル', {exact: true}).first().click();
    await editor.getByText(/^プロジェクトを保存/).filter({visible: true}).first().click();
    const [download] = await Promise.all([editor.waitForEvent('download'),
        editor.getByRole('button', {name: '保存', exact: true}).click()]);
    assert.equal(download.suggestedFilename(), 'demo のコピー.sb3');
    const reopened = await context.newPage();
    await reopened.goto(url.href);
    await reopened.getByLabel('SB3ファイル').setInputFiles({
        name: download.suggestedFilename(), mimeType: 'application/octet-stream', buffer: await readFile(await download.path())
    });
    await expect(reopened.locator('.tw-view-vars output')).toHaveText('0');
    await reopened.locator('img[class*="green-flag"]:visible').first().click();
    await expect(reopened.locator('.tw-view-vars output')).toHaveText('8');
    await expect(output).toHaveText('1');
    await reopened.close();
    await editor.getByText('ファイル', {exact: true}).first().click();
    await expect(editor.getByText('閲覧専用で開く…', {exact: true})).toBeVisible();
    const [play] = await Promise.all([context.waitForEvent('page'), editor.getByText('再生専用で開く…', {exact: true}).click()]);
    await play.getByLabel('SB3ファイル').setInputFiles({name: 'demo.sb3', mimeType: 'application/octet-stream', buffer: bytes});
    await play.waitForFunction(() => (window as any).vm?.runtime.getTargetForStage()?.variables.counter);
    await expect(play.locator('.tw-view-inspector, .blocklyWorkspace')).toHaveCount(0);
    await expect(play.getByText('コピーを作って編集')).toHaveCount(0);
    await play.locator('img[class*="green-flag"]:visible').first().click();
    await expect.poll(() => play.evaluate(counter)).toBe(1);
    await play.evaluate(() => (window as any).vm.runtime.once('PROJECT_STOP_ALL', () => (window as any).stoppedByUI = true));
    await play.locator('img[class*="stop-all"]:visible').first().click();
    await expect.poll(() => play.evaluate(() => (window as any).stoppedByUI)).toBe(true);
    // A phone shows the whole stage, and a touch still reaches the point it is over.
    await play.setViewportSize({width: 390, height: 844});
    const canvas = play.locator('[data-gui-stage] canvas').first();
    await expect.poll(async () => Math.round((await canvas.boundingBox())!.width)).toBeLessThan(390);
    const area = (await canvas.boundingBox())!;
    assert.ok(area.x >= 0 && area.x + area.width <= 390, 'the stage stays inside the window');
    await play.mouse.move(area.x + area.width * 0.75, area.y + area.height * 0.25);
    await expect.poll(() => play.evaluate(() => {
        const {mouse} = (window as any).vm.runtime.ioDevices;
        return Math.max(Math.abs(mouse.getScratchX() - 120), Math.abs(mouse.getScratchY() - 90));
    })).toBeLessThan(3);
    const flag = (await play.locator('img[class*="green-flag"]:visible').first().boundingBox())!;
    assert.ok(flag.x >= 0 && flag.y + flag.height <= area.y + 1, 'the controls stay above the stage');
    await play.setViewportSize({width: 1440, height: 900});
    await expect.poll(async () => Math.round((await canvas.boundingBox())!.width)).toBe(480);
    const direct = await context.newPage();
    await direct.route('**/sample.sb3', route => route.fulfill({body: bytes}));
    url.search = '?lang=ja&readonly=1&project_url=sample.sb3&screen=editor&autoplay=1';
    await direct.goto(url.href);
    await expect(direct.locator('.tw-view-vars output')).toHaveText('1', {timeout: 15000});
    await expect(direct.getByText('ファイル', {exact: true})).toHaveCount(0);
    await expect(direct.locator('.blocklyDraggable')).toHaveCount(0);
    // The same link to a project on another site opens it, but only the viewer starts it.
    await direct.route('https://other.example/**', route => route.fulfill({body: bytes, headers: {'access-control-allow-origin': '*'}}));
    url.search = '?lang=ja&readonly=1&project_url=https://other.example/sample.sb3&autoplay=1';
    await direct.goto(url.href);
    await expect(direct.getByTestId('project-notice-snackbar')).toContainText('other.example', {timeout: 15000});
    await expect(direct.locator('.tw-view-vars output')).toHaveText('0');
    assert.deepEqual(errors, []);
});
