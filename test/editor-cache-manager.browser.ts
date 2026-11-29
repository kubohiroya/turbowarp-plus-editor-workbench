// SPDX-License-Identifier: MPL-2.0
// Runs against an explicitly selected Editor build in a new, headless browser profile.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium, expect, type Page} from '@playwright/test';
import JSZip from '@turbowarp/jszip';
import {createProjectPayloadCodec} from '@kubohiroya/turbowarp-sb3-save-format/project-payloads';

const editor = process.env.TW_PLUS_CACHE_EDITOR_URL;
const revision = process.env.TW_PLUS_CACHE_EDITOR_REVISION;
const limits = {maxProjectBytes: 64 * 1024 * 1024, maxEntryBytes: 64 * 1024 * 1024};
const codec = createProjectPayloadCodec(limits);
const picture = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#389"/></svg>');
const sound = Buffer.from('524946463400000057415645666d74201000000001000100401f0000803e000002001000646174611000000000000000000000000000000000000000', 'hex');
const hash = (bytes: Uint8Array, algorithm = 'sha256') => createHash(algorithm).update(bytes).digest('hex');
const imageFile = `${hash(picture, 'md5')}.svg`;
const soundFile = `${hash(sound, 'md5')}.wav`;
const content = new Map([[imageFile, picture], [soundFile, sound]]);
const assetsOrigin = 'https://cache-assets.test';
const bucket = (name: string) => `https://cache-projects.test/${name}`;
const probe = await build({
    stdin: {resolveDir: process.cwd(), contents: `
        import {createIndexedDBContentCache} from '@kubohiroya/turbowarp-extension-loader/indexeddb-cache';
        globalThis.cacheProbe = createIndexedDBContentCache();
    `},
    bundle: true, write: false, platform: 'browser', format: 'iife'
});

async function project(name: string) {
    const image = (label: string) => ({name: label, assetId: hash(picture, 'md5'), md5ext: imageFile,
        dataFormat: 'svg', bitmapResolution: 1, rotationCenterX: 12, rotationCenterY: 12});
    const json = {
        targets: [
            {isStage: true, name: 'Stage', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                costumes: [image(`${name} sky`)], sounds: [{name: `${name} bell`, assetId: hash(sound, 'md5'),
                    md5ext: soundFile, dataFormat: 'wav', rate: 8000, sampleCount: 8}], currentCostume: 0,
                volume: 100, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off'},
            {isStage: false, name: 'Sprite', variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {},
                costumes: [image(`${name} cloud`)], sounds: [], currentCostume: 0, volume: 100, layerOrder: 1,
                visible: true, x: 0, y: 0, size: 100, direction: 90, draggable: false, rotationStyle: 'all around'}
        ],
        monitors: [], extensions: [], extensionURLs: {}, meta: {semver: '3.0.0', vm: '0.2.0', agent: 'cache-manager-test'},
        turboWarpPlus: {schemaVersion: 1, uri: bucket(name), extensions: []},
        turboWarpPlusProject: {schemaVersion: 1, title: name}
    };
    const files = Object.fromEntries(content);
    const items = codec.inventory(json, files);
    const settings = await codec.configurePayloads(items, new Map([...items.keys()].map(id =>
        [id, {format: 'remote-cacheable' as const, url: `${assetsOrigin}/${id.slice('assets:'.length)}`}]
    )), {fetch: async input => {
        const response = new Response(content.get(new URL(String(input)).pathname.slice(1))!);
        Object.defineProperty(response, 'url', {value: String(input)});
        return response;
    }});
    const output = codec.encodePayloads(json, files, settings);
    const zip = new JSZip();
    for (const [path, bytes] of Object.entries(output.files)) zip.file(path, bytes);
    return zip.generateAsync({type: 'uint8array'});
}

async function load(page: Page, bytes: Uint8Array) {
    await page.evaluate(input => {
        const target = globalThis as any;
        target.cacheLoad = target.vm.loadProject(new Uint8Array(input).buffer);
        target.cacheLoad.catch(() => {});
    }, [...bytes]);
    await page.getByRole('button', {name: /キャッシュを許可して開く/}).click();
    await page.evaluate(() => (globalThis as any).cacheLoad);
}

for (const format of ['embedded-data', 'embedded-file'] as const) {
test(`Editor manages shared assets and saves ${format} before releasing cached copies`,
    {skip: !editor, timeout: 120_000}, async t => {
        const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader']});
        const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
        page.setDefaultTimeout(5000);
        t.after(async () => {
            if (process.env.TW_PLUS_CACHE_SCREENSHOT) await page.screenshot({path: process.env.TW_PLUS_CACHE_SCREENSHOT + '.final.png'});
            await browser.close();
        });
        await page.addInitScript(() => {
            const target = globalThis as any;
            target.cacheWrites = [];
            target.cacheFailSave = false;
            target.cacheSaveAttempts = 0;
            target.showSaveFilePicker = async () => ({kind: 'file', name: 'Cache story.sb3',
                queryPermission: async () => 'granted', requestPermission: async () => 'granted',
                createWritable: async () => {
                    const output: Blob[] = [];
                    return {async write(data: BlobPart) { output.push(new Blob([data])); },
                        async close() {
                            target.cacheSaveAttempts++;
                            if (target.cacheFailSave) throw new Error('Test storage refused the save');
                            target.cacheWrites.push([...new Uint8Array(await new Blob(output).arrayBuffer())]);
                        }, async abort() {}};
                }});
        });
        await page.route(`${assetsOrigin}/**`, route => route.fulfill({
            body: Buffer.from(content.get(new URL(route.request().url()).pathname.slice(1))!),
            headers: {'access-control-allow-origin': '*'}
        }));
        const address = new URL(editor!);
        address.searchParams.set('lang', 'ja');
        address.searchParams.set('twPlusStandardLayout', '1');
        const info = await (await page.request.get(new URL('build-info.json', address).href)).json();
        if (revision) assert.equal(info.siteRevision, revision);
        t.diagnostic(`Editor ${info.siteRevision}; GUI ${info.revision}`);
        await page.goto(address.href);
        await page.waitForFunction(() => (globalThis as any).vm?.runtime?.targets?.length > 0);
        await page.addScriptTag({content: probe.outputFiles[0]!.text});
        await load(page, await project('Other'));
        await load(page, await project('Current'));

        await page.getByLabel('TurboWarp Plus プロジェクト情報', {exact: true}).first().click();
        await page.getByRole('button', {name: 'キャッシュ管理…', exact: true}).click();
        const manager = page.locator('[data-turbowarp-title-menu-cache-manager]');
        await expect(manager).toBeVisible();
        await expect(manager.locator('[data-cache-row]')).toHaveCount(4);
        const mine = manager.locator('[data-cache-row]').filter({hasText: 'Current'});
        await expect(mine).toHaveCount(2);
        await expect(mine.filter({hasText: 'Current sky'})).toContainText('Current cloud');
        await expect(manager.locator('[data-cache-row]').filter({hasText: 'Other'})).toHaveCount(2);

        const search = manager.locator('[data-cache-search]');
        await search.fill('Current cloud');
        await expect(manager.locator('[data-cache-row]')).toHaveCount(1);
        await search.fill('');
        await manager.locator('[data-cache-kind]').selectOption('sound');
        await expect(manager.locator('[data-cache-row]')).toHaveCount(2);
        await manager.locator('[data-cache-kind]').selectOption('');
        await manager.locator('[data-cache-sort="name"]').click();
        await expect(manager.locator('th[aria-sort="ascending"]')).toHaveCount(1);

        // Drop one other project's sound claim; our copy and both image claims remain.
        await manager.locator('[data-cache-row]').filter({hasText: 'Other bell'}).locator('[data-cache-select]').check();
        await manager.locator('[data-cache-release]').click();
        await manager.locator('[data-cache-confirm]').click();
        await expect(manager.locator('[data-cache-row]')).toHaveCount(3);

        await manager.locator('[data-cache-project]').selectOption(bucket('Current'));
        await manager.locator('[data-cache-select-shown]').click();
        await manager.locator('[data-cache-embed-format]').selectOption(format);
        await expect(manager.locator('[data-cache-original-size]').first()).toContainText('元の容量');
        await expect(manager.locator('[data-cache-compressed-size]').first()).toContainText('圧縮後');
        await expect(manager.locator('[data-cache-embed-compatibility]')).toContainText(format === 'embedded-file' ? '標準SB3' : '標準TurboWarp');
        await expect(manager.locator('[data-cache-embed-offline]')).toContainText('オフライン動作を保証');
        if (process.env.TW_PLUS_CACHE_SCREENSHOT) await page.screenshot({path: process.env.TW_PLUS_CACHE_SCREENSHOT});
        await manager.locator('[data-cache-embed-release]').click();
        await expect(manager.locator('[role="status"]')).toContainText('2');
        const claims = () => page.evaluate(async () => (await (globalThis as any).cacheProbe.listEntries())
            .flatMap((entry: any) => entry.claims.map((claim: any) => ({bucket: claim.bucket, key: entry.key}))));
        assert.equal((await claims()).filter((claim: any) => claim.bucket === bucket('Current')).length, 2);

        await manager.getByRole('button', {name: '閉じる', exact: true}).click();
        await page.getByText('ファイル', {exact: true}).first().locator('xpath=ancestor::div[1]').click();
        await page.getByRole('button', {name: 'プロジェクトを保存', exact: true}).click();
        const save = page.getByRole('dialog', {name: 'プロジェクトを保存', exact: true});
        await expect(save).toBeVisible();
        await page.evaluate(() => { (globalThis as any).cacheFailSave = true; });
        await save.getByRole('button', {name: '保存先を選ぶ…', exact: true}).click();
        await expect.poll(() => page.evaluate(() => (globalThis as any).cacheSaveAttempts)).toBe(1);
        assert.equal(await page.evaluate(() => (globalThis as any).cacheWrites.length), 0);
        assert.equal((await claims()).filter((claim: any) => claim.bucket === bucket('Current')).length, 2,
            'a failed write must leave both recoverable cache copies');
        await page.evaluate(() => { (globalThis as any).cacheFailSave = false; });
        await save.getByRole('button', {name: '保存先を選ぶ…', exact: true}).click();
        await expect.poll(() => page.evaluate(() => (globalThis as any).cacheWrites.length)).toBe(1);
        await expect.poll(async () => (await claims()).filter((claim: any) => claim.bucket === bucket('Current')).length).toBe(0);
        assert.deepEqual((await claims()).map((claim: any) => claim.bucket), [bucket('Other')]);
        const written = await page.evaluate(() => (globalThis as any).cacheWrites[0]);
        const saved = await JSZip.loadAsync(new Uint8Array(written));
        const json = JSON.parse(await saved.file('project.json')!.async('string'));
        assert.ok(json.turboWarpPlusPayloads.entries.every((entry: any) => entry.format === format));
        assert.ok(json.turboWarpPlusPayloadOrigins.entries.every((entry: any) => entry.url.startsWith(assetsOrigin)));
        // No remote request is needed to reopen the embedded output.
        await page.unroute(`${assetsOrigin}/**`);
        await page.route(`${assetsOrigin}/**`, route => route.abort());
        await page.evaluate(input => (globalThis as any).vm.loadProject(new Uint8Array(input).buffer), written);
        await expect.poll(() => page.evaluate(() => (globalThis as any).vm.runtime.targets[0].getCostumes()[0].name)).toBe('Current sky');
    });
}

for (const problem of ['missing', 'corrupt', 'unavailable'] as const) {
    test(`Editor diagnoses ${problem} cache data and uses only its verified project copy`,
        {skip: !editor, timeout: 120_000}, async t => {
            const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader']});
            t.after(() => browser.close());
            const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
            page.setDefaultTimeout(10_000);
            await page.route(`${assetsOrigin}/**`, route => route.fulfill({
                body: Buffer.from(content.get(new URL(route.request().url()).pathname.slice(1))!),
                headers: {'access-control-allow-origin': '*'}
            }));
            const address = new URL(editor!);
            address.searchParams.set('lang', 'ja');
            address.searchParams.set('twPlusStandardLayout', '1');
            const info = await (await page.request.get(new URL('build-info.json', address).href)).json();
            if (revision) assert.equal(info.siteRevision, revision);
            t.diagnostic(`Editor ${info.siteRevision}; GUI ${info.revision}`);
            await page.goto(address.href);
            await page.waitForFunction(() => (globalThis as any).vm?.runtime?.targets?.length > 0);
            await page.addScriptTag({content: probe.outputFiles[0]!.text});
            await load(page, await project('Current'));
            await page.getByLabel('TurboWarp Plus プロジェクト情報', {exact: true}).first().click();
            await page.getByRole('button', {name: 'キャッシュ管理…', exact: true}).click();
            const manager = page.locator('[data-turbowarp-title-menu-cache-manager]');
            await expect(manager.locator('[data-cache-row]')).toHaveCount(2);
            await manager.locator('[data-cache-select-shown]').click();
            await page.evaluate(async problem => {
                const cache = (globalThis as any).cacheProbe;
                if (problem === 'missing') await cache.clear();
                if (problem === 'corrupt') {
                    for (const entry of await cache.listEntries()) {
                        // Public cache writes are untrusted; the payload host must check the pin.
                        await cache.put(entry.key, new TextEncoder().encode('corrupt content under a pinned key'));
                    }
                }
                if (problem === 'unavailable') {
                    const original = IDBDatabase.prototype.transaction;
                    (globalThis as any).restoreCacheTransactions = () => { IDBDatabase.prototype.transaction = original; };
                    IDBDatabase.prototype.transaction = function (...args: Parameters<typeof original>) {
                        if (args[1] === 'readwrite') throw new DOMException('Test storage denied', 'UnknownError');
                        return original.apply(this, args);
                    };
                }
            }, problem);
            await manager.locator('[data-cache-embed]').click();
            const expected = {missing: 'キャッシュが消失', corrupt: 'キャッシュが破損', unavailable: 'キャッシュストレージを読み取れません'}[problem];
            await expect(manager.locator('[role="status"]')).toContainText(expected);
            await expect(manager.locator('[role="status"]')).toContainText('SHA-256を照合した作品内コピー');
            await page.evaluate(() => (globalThis as any).restoreCacheTransactions?.());
            await expect.poll(() => page.evaluate(() => (globalThis as any).vm.runtime.targets[0].getCostumes()[0].name)).toBe('Current sky');
            const copies = await page.evaluate(() => (globalThis as any).vm.serializeAssets().map(
                ({fileName, fileContent}: {fileName: string; fileContent: Uint8Array}) => ({name: fileName, bytes: [...fileContent]})
            ));
            assert.deepEqual(new Set(copies.map((copy: {name: string}) => copy.name)), new Set(content.keys()));
            for (const copy of copies) assert.deepEqual(new Uint8Array(copy.bytes), new Uint8Array(content.get(copy.name)!), 'fallback must preserve project bytes');
        });
}
