// SPDX-License-Identifier: MPL-2.0
// Opt in with a local editor and the lesson 7 files from the course checkout.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import JSZip from '@turbowarp/jszip';

const base = process.env.TW_PLUS_TUTORIAL_TEST_URL;
const files = new Map([
    ['include.sb3', 'd05d52d1baab2cd3e9807b1d77b4d72320d457935af8162bba2742bd73482cfe'],
    ['include-talk-4.0.sb3', 'df237149cd08e768c04bfa9422a1e421f963080897883d768c6517d77a2f21e8']
]);

test('lesson 7 stays in place while the exercise runs, stops, changes and saves',
    {skip: !base, timeout: 120000}, async t => {
        const root = new URL(base!);
        assert.equal(root.hostname, '127.0.0.1');
        const course = new URL('/turbowarp-plus-guides-kamishibai-authoring/blocks/', root);
        const editor = new URL('/turbowarp-plus-editor/editor.html', root);
        const launch = new URL('include.html', course);
        launch.searchParams.set('editor', editor.href);
        const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader']});
        t.after(() => browser.close());
        const context = await browser.newContext({locale: 'ja-JP', viewport: {width: 1440, height: 900}});
        const page = await context.newPage();
        await page.goto(launch.href);
        const link = page.locator('a[data-tutorial]');
        const url = new URL((await link.getAttribute('href'))!);
        assert.equal(url.origin + url.pathname, editor.href);
        assert.equal(url.searchParams.get('project_url'), new URL('include.sb3', course).href);
        assert.equal(url.searchParams.get('tutorial_url'), new URL('include-talk-4.0.sb3', course).href);
        // Only accept the extension prompt for the two reviewed, unchanged fixtures.
        const verified = new Set<string>();
        context.on('response', async response => {
            const u = new URL(response.url());
            const name = u.pathname.split('/').pop()!;
            if (!response.ok() || !files.has(name) || u.href !== new URL(name, course).href) return;
            const digest = createHash('sha256').update(await response.body()).digest('hex');
            if (digest === files.get(name)) verified.add(u.href);
        });
        const [exercise] = await Promise.all([context.waitForEvent('page'), link.click()]);
        const panel = exercise.frameLocator('.plus-tutorial-panel iframe');
        const log = panel.locator('.plus-tutorial-chat [role=log]');
        await expect.poll(async () => {
            for (const frame of exercise.frames()) {
                const u = new URL(frame.url());
                if (u.origin !== root.origin || !verified.has(u.searchParams.get('project_url')!)) continue;
                const allow = frame.getByRole('button', {name: /すべて有効にして実行|Enable all and run/});
                if (await allow.isVisible()) await allow.click();
            }
            return log.isVisible();
        }, {timeout: 45000}).toBe(true);
        assert.equal(verified.size, 2);
        await expect(log).toContainText('昼と夜のブロックが長くなってきたよ');
        const bounds = (await log.boundingBox())!;
        await exercise.mouse.click(bounds.x + 100, bounds.y + bounds.height * 0.7);
        await expect(log).toContainText('これをインクルードと呼ぶよ');
        const history = await log.innerText();
        const flag = exercise.locator('img[class*="green-flag"]:visible').first();
        const stop = exercise.locator('img[class*="stop-all"]:visible').first();
        const status = () => exercise.evaluate(() => {
            const r = (window as any).vm.runtime;
            return r.getOpcodeFunction('kubohiroyakamishibai4_kubohiroyakamishibairuntime4__storyStatusReporter')(
                {}, {target: r.getTargetForStage()});
        });
        for (let round = 0; round < 2; round++) {
            await flag.click();
            await exercise.getByText('紙芝居を始める', {exact: true}).last().click();
            await expect.poll(status).toBe('running');
            if (round === 0) {
                await stop.click();
                await expect.poll(status).toBe('idle');
                await exercise.locator('svg text:visible').filter({hasText: /^星を見つけた！$/}).last().click();
                const field = exercise.locator('.blocklyHtmlInput:visible').first();
                await field.fill('夜の星を見つけた！');
                await field.press('Enter');
                await exercise.keyboard.press('ArrowRight');
            }
            assert.equal(await log.innerText(), history);
        }
        await exercise.getByRole('button', {name: '講座を終了'}).click();
        await expect(exercise.locator('.plus-tutorial-panel')).toHaveCount(0);
        await expect.poll(status).toBe('idle');
        const archive = await exercise.evaluate(async () => {
            const vm = (window as any).vm;
            await vm.storeProjectOptions();
            const reader = new FileReader();
            const encoded = new Promise<string>((resolve, reject) => {
                reader.onload = () => resolve(String(reader.result).split(',')[1]);
                reader.onerror = () => reject(reader.error);
            });
            reader.readAsDataURL(await vm.saveProjectSb3());
            return encoded;
        });
        const zip = await JSZip.loadAsync(Buffer.from(archive, 'base64'));
        const json = await zip.file('project.json')!.async('string');
        assert.deepEqual(JSON.parse(json).targets.map(target => target.name), ['Stage', 'Pura']);
        assert.ok(json.includes('夜の星を見つけた！'));
        assert.ok(!json.includes('昼と夜のブロックが長くなってきたよ'));
    });
