// SPDX-License-Identifier: MPL-2.0
// Opt in with a local editor and the lesson 7 files from the course checkout.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import JSZip from '@turbowarp/jszip';

const base = process.env.TW_PLUS_TUTORIAL_TEST_URL;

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
        // Fixture integrity is independent of the editor's trust decision.
        const response = await context.request.get(new URL('manifest.json', course).href);
        assert.ok(response.ok());
        const manifest = await response.json();
        const files = new Map([
            ['include.sb3', manifest.practice.find(item => item.id === 'include').sha256],
            ['include-talk-4.0.sb3', manifest.talks.find(item => item.id === 'include').sha256]
        ]);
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
        const approval = async (review: ReturnType<typeof exercise.locator>) => {
            await review.first().waitFor({state: 'attached', timeout: 45000});
            assert.fail('Unexpected extension approval in lesson 7');
        };
        await Promise.race([
            approval(exercise.locator('.twextsec-review')),
            approval(panel.locator('.twextsec-review')),
            expect(log).toBeVisible({timeout: 45000})
        ]);
        assert.equal(verified.size, 2);
        await expect(log).toContainText('ブロックが長くなってきたよ');
        const bounds = (await log.boundingBox())!;
        await exercise.mouse.click(bounds.x + 100, bounds.y + bounds.height * 0.7);
        await expect(log).toContainText('置き場所を分けると見つけやすいよ');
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
                // The practice block can start outside the scrollable workspace.
                await exercise.locator('svg text:visible').filter({hasText: /^星を見つけた！$/}).last().evaluate(node => {
                    const id = node.closest('[data-id]')?.getAttribute('data-id');
                    if (!id) throw new Error('Missing practice block');
                    (window as any).ScratchBlocks.getMainWorkspace().centerOnBlock(id);
                });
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
        assert.ok(!json.includes('ブロックが長くなってきたよ'));
    });
