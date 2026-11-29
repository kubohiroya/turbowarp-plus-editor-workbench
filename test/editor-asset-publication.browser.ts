// SPDX-License-Identifier: MPL-2.0
// The selected preview exposes only the public binding, using the Editor's own module instance.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';
import JSZip from '@turbowarp/jszip';

const editor = process.env.TW_PLUS_ASSET_PUBLICATION_EDITOR_URL;
const revision = process.env.TW_PLUS_ASSET_PUBLICATION_EDITOR_REVISION;
const digest = (bytes: Uint8Array, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex');
const picture = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#389"/></svg>');
const sound = Buffer.from('524946463400000057415645666d74201000000001000100401f0000803e000002001000646174611000000000000000000000000000000000000000', 'hex');
const imageFile = `${digest(picture, 'md5')}.svg`;
const soundFile = `${digest(sound, 'md5')}.wav`;
const origin = 'https://publication-assets.test';
async function project() {
    const zip = new JSZip();
    const image = {name: 'Published sky', assetId: digest(picture, 'md5'), md5ext: imageFile,
        dataFormat: 'svg', bitmapResolution: 1, rotationCenterX: 12, rotationCenterY: 12};
    zip.file('project.json', JSON.stringify({targets: [
        {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
            costumes: [image], sounds: [{name: 'Published bell', assetId: digest(sound, 'md5'), md5ext: soundFile,
                dataFormat: 'wav', rate: 8000, sampleCount: 8}], currentCostume: 0, volume: 100, layerOrder: 0,
            tempo: 60, videoTransparency: 50, videoState: 'off'}
    ], monitors: [], extensions: [], extensionURLs: {}, meta: {semver: '3.0.0', vm: '0.2.0', agent: 'publication-test'},
    turboWarpPlus: {schemaVersion: 1, uri: 'https://projects.test/publication', extensions: []},
    turboWarpPlusProject: {schemaVersion: 1, title: 'Publication'}}));
    zip.file(imageFile, picture);zip.file(soundFile, sound);
    return zip.generateAsync({type: 'uint8array'});
}
for (const format of ['remote-cacheable', 'remote-non-cacheable'] as const) {
    test(`Editor publishes, verifies, saves and reloads ${format}`, {skip: !editor, timeout: 120_000}, async t => {
        const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader']});
        t.after(() => browser.close());
        const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
        page.setDefaultTimeout(8000);
        await page.addInitScript(() => {
            const target = globalThis as any;target.publicationWrites = [];
            target.showSaveFilePicker = async () => ({kind: 'file', name: 'Publication.sb3',
                queryPermission: async () => 'granted', requestPermission: async () => 'granted',
                createWritable: async () => {
                    const parts: Blob[] = [];
                    return {async write(data: BlobPart) {parts.push(new Blob([data]));}, async close() {
                        target.publicationWrites.push([...new Uint8Array(await new Blob(parts).arrayBuffer())]);
                    }, async abort() {}};
                }});
        });
        let deployed = false;
        await page.route(`${origin}/**`, async route => {
            const path = new URL(route.request().url()).pathname.slice(1);
            const bytes = path.endsWith('.svg') ? picture : sound;
            assert.equal(path, `tw-plus-assets/${digest(bytes)}.${path.endsWith('.svg') ? 'svg' : 'wav'}`);
            await route.fulfill({status: deployed ? 200 : 404, body: deployed ? Buffer.from(bytes) : 'Not deployed',
                headers: {'access-control-allow-origin': '*'}});
        });
        const address = new URL(editor!);address.searchParams.set('lang', 'ja');address.searchParams.set('twPlusStandardLayout', '1');
        const info = await (await page.request.get(new URL('build-info.json', address).href)).json();
        assert.equal(info.localAssetPublicationPreview, true);
        if (revision) assert.equal(info.siteRevision, revision);
        t.diagnostic(`Editor ${info.siteRevision}; GUI ${info.revision}; published owner packages; local binding fixture`);
        await page.goto(address.href);
        await page.waitForFunction(() => (globalThis as any).vm?.runtime?.targets?.length > 0);
        await page.evaluate(input => (globalThis as any).vm.loadProject(new Uint8Array(input).buffer), [...await project()]);
        const openFormats = async () => {
            await page.getByText('ファイル', {exact: true}).first().locator('xpath=ancestor::div[1]').click();
            await page.getByRole('button', {name: '作品の設定', exact: true}).click();
            await page.getByRole('button', {name: '組み込みデータ…', exact: true}).click();
        };
        await openFormats();
        const launch = page.getByRole('button', {name: 'GitHub Pages に公開して参照にする…', exact: true});
        await expect(launch).toBeDisabled();
        await page.getByRole('button', {name: 'キャンセル', exact: true}).last().click();
        await page.evaluate(() => {
            const target = globalThis as any;target.publicationUploads = [];
            target.assetPublicationFixture.bindAssetPublication(target.vm, () => ({
                inspect: async () => ({remote: 'https://github.com/example/publication.git', defaultBranch: 'gh-pages',
                    branches: [{name: 'gh-pages', oid: 'a'.repeat(40)}]}),
                publish: async (request: any) => {
                    request.signal.throwIfAborted();request.guard();
                    target.publicationUploads.push(request.files.map((file: any) => ({path: file.path, bytes: [...file.bytes]})));
                    return {commit: 'b'.repeat(40), changed: true, paths: request.files.map((file: any) => file.path)};
                }
            }));
        });
        await openFormats();await expect(launch).toBeEnabled();await launch.click();
        const form = page.locator('[data-asset-publication]');await expect(form).toBeVisible();
        await form.getByRole('button', {name: 'すべて選択', exact: true}).click();
        await form.locator('[data-asset-inspect]').click();
        await expect(form.locator('[data-asset-branch] option')).toHaveCount(1);
        await form.locator('[data-asset-public-url]').fill(origin + '/');
        await form.locator('[data-asset-remote-format]').selectOption(format);
        await form.locator('[data-asset-prepare]').click();
        await expect(form.locator('[data-asset-preview]')).toContainText('2ファイル');
        assert.equal(await page.evaluate(() => (globalThis as any).publicationUploads.length), 0);
        await form.locator('[data-asset-publish]').click();
        await expect(form.locator('[role="status"]')).toContainText('未確認');
        await expect(form.locator('[data-asset-apply]')).toBeDisabled();
        const uploads = await page.evaluate(() => (globalThis as any).publicationUploads);
        assert.equal(uploads.length, 1);assert.equal(uploads[0].length, 2);
        for (const file of uploads[0]) assert.ok(file.path.includes(digest(new Uint8Array(file.bytes))));
        deployed = true;await form.locator('[data-asset-verify]').click();
        await expect(form.locator('[data-asset-apply]')).toBeEnabled();
        await form.locator('[data-asset-apply]').click();await expect(form).toHaveCount(0);
        await page.getByText('ファイル', {exact: true}).first().locator('xpath=ancestor::div[1]').click();
        await page.getByRole('button', {name: 'プロジェクトを保存', exact: true}).click();
        const save = page.getByRole('dialog', {name: 'プロジェクトを保存', exact: true});
        await save.getByRole('button', {name: '保存先を選ぶ…', exact: true}).click();
        await expect.poll(() => page.evaluate(() => (globalThis as any).publicationWrites.length)).toBe(1);
        const written = await page.evaluate(() => (globalThis as any).publicationWrites[0]);
        const saved = await JSZip.loadAsync(new Uint8Array(written));
        const json = JSON.parse(await saved.file('project.json')!.async('string'));
        assert.equal(json.turboWarpPlusPayloads.entries.length, 2);
        for (const entry of json.turboWarpPlusPayloads.entries) {
            assert.equal(entry.format, format);assert.ok(entry.url.startsWith(origin + '/tw-plus-assets/'));
        }
        await page.evaluate(input => {
            const target = globalThis as any;target.publicationLoad = target.vm.loadProject(new Uint8Array(input).buffer);
            target.publicationLoad.catch(() => {});
        }, written);
        const approval = page.getByRole('dialog', {name: '作品のデータを取得する', exact: true});
        await approval.getByRole('button', {name: format === 'remote-cacheable' ? 'キャッシュを許可して開く' : '開く', exact: true}).click();
        await page.evaluate(() => (globalThis as any).publicationLoad);
        assert.equal(await page.evaluate(() => (globalThis as any).vm.runtime.targets[0].getCostumes()[0].name), 'Published sky');
        assert.equal(await page.evaluate(() => (globalThis as any).vm.runtime.targets[0].getSounds()[0].name), 'Published bell');
    });
}
