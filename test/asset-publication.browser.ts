// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

const bytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>');
const assetId = createHash('md5').update(bytes).digest('hex');
const script = await build({stdin: {resolveDir: process.cwd(), contents: `
    export {renderAssetPublicationForm} from './dist/asset-publication.js';
    export {createProjectPayloadCodec} from '@kubohiroya/turbowarp-sb3-save-format/project-payloads';
    export {createProjectPayloadService} from '@kubohiroya/turbowarp-sb3-save-format/project-payload-host';
`}, bundle: true, write: false, format: 'iife', globalName: 'AssetPublicationFixture', target: 'es2022'});

for (const [format, locale] of [['remote-cacheable', 'ja'], ['remote-non-cacheable', 'en']] as const) {
    test(`browser verifies redirects, CORS and bytes before applying ${format}`, {timeout: 30_000}, async t => {
        const browser = await chromium.launch({headless: true});t.after(() => browser.close());
        const page = await browser.newPage({viewport: {width: 1200, height: 1000}});page.setDefaultTimeout(5000);
        let phase: 'redirect' | 'cors' | 'wrong' | 'ready' = 'redirect';let followed = 0;
        await page.route('https://editor.example.test/**', route => route.fulfill({contentType: 'text/html', body: '<!doctype html><dialog id="publication"></dialog>'}));
        await page.route('https://fixture.github.io/story/tw-plus-assets/**', route => {
            if (phase === 'redirect') return route.fulfill({status: 302, headers: {Location: 'https://other.example.test/redirected', 'Access-Control-Allow-Origin': '*'}});
            return route.fulfill({body: phase === 'wrong' ? Buffer.from('wrong contents') : bytes,
                headers: {'Content-Type': 'application/octet-stream',
                    'Access-Control-Allow-Origin': phase === 'cors' ? 'https://a-different-origin.test' : '*'}});
        });
        await page.route('https://other.example.test/**', route => {followed++;return route.fulfill({body: bytes});});
        await page.goto('https://editor.example.test/');await page.addScriptTag({content: script.outputFiles[0]!.text});
        await page.evaluate(({assetId, input, locale}) => {
            const lib = (globalThis as any).AssetPublicationFixture;
            const filename = assetId + '.svg';const data = new Uint8Array(input);
            const json = {targets: [{costumes: [{assetId, md5ext: filename, dataFormat: 'svg', name: 'Sky'}], sounds: []}]};
            const state = (globalThis as any).publicationState = {changed: 0, sends: 0, closed: 0};
            const vm = {toJSON: () => JSON.stringify(json), serializeAssets: () => [{fileName: filename, fileContent: data}],
                runtime: {emitProjectChanged() {state.changed++;}}};
            const codec = lib.createProjectPayloadCodec({maxProjectBytes: 64 * 1024 * 1024, maxEntryBytes: 64 * 1024 * 1024});
            const host = lib.createProjectPayloadService(codec).createProjectPayloadHost(vm, {canEdit: true, fetch: globalThis.fetch});
            state.formats = () => host.edit().items.map(item => item.format);
            const dialog = document.getElementById('publication') as HTMLDialogElement;
            const view = lib.renderAssetPublicationForm(document, host.publication(), {
                async inspect() {return {remote: 'https://github.com/fixture/story.git', defaultBranch: 'main', branches: [{name: 'main', oid: 'a'.repeat(40)}]};},
                async publish(request) {request.guard();state.sends++;return {commit: 'b'.repeat(40), changed: true, paths: request.files.map(file => file.path)};}
            }, locale, () => {state.closed++;view.dispose();dialog.close();});
            dialog.append(view.element);dialog.showModal();
        }, {assetId, input: [...bytes], locale});
        const form = page.locator('[data-asset-publication]');
        const button = (name: string) => form.locator(`[data-asset-${name}]`);
        await button('inspect').click();await expect(button('prepare')).toBeEnabled();
        const check = form.locator('[data-asset-select]');await check.focus();await check.press('Space');await expect(check).toBeChecked();
        await form.locator('[data-asset-remote-format]').selectOption(format);
        await button('prepare').click();await expect(button('publish')).toBeVisible();
        assert.equal(await page.evaluate(() => (globalThis as any).publicationState.sends), 0);
        await button('publish').click();await expect(button('verify')).toBeEnabled();await expect(button('apply')).toBeDisabled();
        assert.equal(followed, 0, 'redirect: error must prevent following a public-asset redirect');
        assert.equal(await page.evaluate(() => (globalThis as any).publicationState.changed), 0);
        phase = 'cors';await button('verify').click();await expect(button('verify')).toBeEnabled();await expect(button('apply')).toBeDisabled();
        assert.equal(await page.evaluate(() => (globalThis as any).publicationState.changed), 0);
        phase = 'wrong';await button('verify').click();await expect(button('verify')).toBeEnabled();await expect(button('apply')).toBeDisabled();
        phase = 'ready';await button('verify').click();await expect(button('apply')).toBeEnabled();
        assert.equal(await page.evaluate(() => (globalThis as any).publicationState.changed), 0);
        await button('apply').click();await expect(page.locator('#publication')).not.toBeVisible();
        assert.deepEqual(await page.evaluate(() => {const state = (globalThis as any).publicationState;return {changed: state.changed, sends: state.sends, closed: state.closed, formats: state.formats()};}),
            {changed: 1, sends: 1, closed: 1, formats: [format]});
    });
}
