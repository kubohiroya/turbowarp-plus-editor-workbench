// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {createProjectPayloadCodec} from '@kubohiroya/turbowarp-sb3-save-format/project-payloads';
import {createProjectPayloadService} from '@kubohiroya/turbowarp-sb3-save-format/project-payload-host';
import {renderAssetPublicationForm} from '../dist/asset-publication.js';

const bytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
const assetId = createHash('md5').update(bytes).digest('hex');
const filename = assetId + '.svg';const id = 'assets:' + filename;
const base = 'https://fixture.github.io/story/';
const settle = async (condition: () => boolean) => {
    for (let count = 0; count < 200 && !condition(); count++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(condition(), 'the operation should settle');
};

function fixture(t) {
    const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://editor.test/'});
    const assets = {[filename]: bytes.slice()};
    const json = {targets: [{costumes: [{assetId, md5ext: filename, dataFormat: 'svg', name: 'Sky'}], sounds: []}],
        extensionStorage: {kubohiroyakamishibairuntime4: {source: {mode: 'embedded', text: 'scenes: {}\n'}}}};
    let changed = 0;let closed = 0;let pending = true;let beforePublish: (() => Promise<void>) | undefined;
    const published = new Map<string, Uint8Array>();const sends: any[] = [];const reads: any[] = [];
    const codec = createProjectPayloadCodec({maxProjectBytes: 64 * 1024 * 1024, maxEntryBytes: 64 * 1024 * 1024});
    const vm = {toJSON: () => JSON.stringify(json), serializeAssets: () => Object.entries(assets).map(([fileName, fileContent]) => ({fileName, fileContent})),
        runtime: {emitProjectChanged() {changed++;}}};
    const host = createProjectPayloadService(codec).createProjectPayloadHost(vm, {canEdit: true,
        fetch: async (url, init) => {
            reads.push(init);
            if (pending) return new Response('not deployed', {status: 404});
            const response = new Response(published.get(String(url))!);
            Object.defineProperty(response, 'url', {value: String(url)});return response;
        }});
    const publisher = {
        async inspect() {return {remote: 'https://github.com/fixture/story.git', defaultBranch: 'main', branches: [{name: 'main', oid: 'a'.repeat(40)}]};},
        async publish(request) {
            sends.push(request);await beforePublish?.();request.guard();
            for (const file of request.files) published.set(base + file.path, file.bytes);
            return {commit: 'b'.repeat(40), changed: true, paths: request.files.map(file => file.path)};
        }
    };
    const document = dom.window.document;
    let view: ReturnType<typeof renderAssetPublicationForm>;
    const open = (locale = 'en') => {
        view = renderAssetPublicationForm(document, host.publication(), publisher, locale, () => {closed++;view.dispose();});
        document.body.append(view.element);return view;
    };
    const button = (name: string) => document.querySelector<HTMLButtonElement>(`[data-asset-${name}]`)!;
    const review = async () => {
        button('inspect').click();await settle(() => !button('prepare').disabled);
        document.querySelector<HTMLInputElement>(`[data-asset-select="${id}"]`)!.checked = true;
        button('prepare').click();await settle(() => !button('publish').hidden);
    };
    t.after(() => {view?.dispose();dom.window.close();});
    return {open, review, button, host, document, assets, published, sends, reads,
        get changed() {return changed;}, get closed() {return closed;},
        set pending(value: boolean) {pending = value;}, set beforePublish(value: () => Promise<void>) {beforePublish = value;}};
}

for (const format of ['remote-cacheable', 'remote-non-cacheable']) {
    test(`waits for deployed bytes before explicitly applying ${format}`, async t => {
        const f = fixture(t);
        const other = f.host.edit().items.find(item => item.kind === 'source')!.id;
        await f.host.edit().apply(new Map([[other, {format: 'embedded-data'}]]), new AbortController().signal);
        const before = f.changed;f.open();
        f.document.querySelector<HTMLSelectElement>('[data-asset-remote-format]')!.value = format;
        await f.review();
        assert.equal(f.sends.length, 0, 'reviewing must not publish');
        assert.match(f.document.querySelector('[data-asset-preview]')!.textContent!, /fixture\/story/);
        f.button('publish').click();
        await settle(() => !f.button('verify').disabled && !f.button('verify').hidden);
        assert.equal(f.button('apply').disabled, true);
        assert.equal(f.changed, before);
        assert.equal(f.sends.length, 1);
        assert.match(f.document.querySelector('[role="status"]')!.textContent!, /not verified/);
        assert.match(f.document.querySelector('[data-asset-publication-outcome]')!.textContent!, /bbbbbbbbbbbb/);
        f.pending = false;f.button('verify').click();await settle(() => !f.button('apply').disabled);
        assert.equal(f.changed, before, 'verification alone must not change the project');
        assert.equal(f.reads.at(-1).credentials, 'omit');assert.equal(f.reads.at(-1).redirect, 'error');
        f.button('apply').click();
        assert.equal(f.closed, 1);assert.equal(f.changed, before + 1);
        assert.equal(f.host.edit().items.find(item => item.id === id)!.format, format);
        assert.equal(f.host.edit().items.find(item => item.id === other)!.format, 'embedded-data');
    });
}

test('a project edit while publication waits prevents the push guard and leaves the storage form unchanged', async t => {
    const f = fixture(t);f.open('ja');await f.review();
    let finish!: () => void;f.beforePublish = () => new Promise(resolve => {finish = resolve;});
    f.button('publish').click();await settle(() => !!finish);
    f.assets[filename] = new TextEncoder().encode('edited');finish();
    await settle(() => !f.button('publish').disabled);
    assert.equal(f.published.size, 0);assert.equal(f.changed, 0);assert.equal(f.closed, 0);
    assert.match(f.document.querySelector('[role="alert"]')!.textContent!, /changed/);
});

test('closing a view with an outstanding publication prevents late verification and application', async t => {
    const f = fixture(t);const view = f.open();await f.review();
    let finish!: () => void;f.beforePublish = () => new Promise(resolve => {finish = resolve;});
    f.button('publish').click();await settle(() => !!finish);view.dispose();finish();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(f.changed, 0);assert.equal(f.reads.length, 0);assert.equal(f.closed, 0);
});

test('an uncertain push retains its receipt and can be verified without resending', async t => {
    const f = fixture(t);f.open();await f.review();
    f.beforePublish = async () => {
        for (const file of f.sends.at(-1).files) f.published.set(base + file.path, file.bytes);
        throw Object.assign(new Error('connection lost'), {code: 'pushUnknown',
            publication: {commit: 'c'.repeat(40), changed: true, paths: [...f.published.keys()]}});
    };
    f.button('publish').click();await settle(() => !f.button('verify').hidden && !f.button('verify').disabled);
    assert.match(f.document.querySelector('[data-asset-publication-outcome]')!.textContent!, /Unconfirmed push.*cccccccccccc/);
    assert.equal(f.changed, 0);assert.equal(f.button('apply').disabled, true);
    f.pending = false;f.button('verify').click();await settle(() => !f.button('apply').disabled);
    f.button('apply').click();assert.equal(f.sends.length, 1);assert.equal(f.changed, 1);
});

test('Stop invalidates an outstanding upload without changing the project', async t => {
    const f = fixture(t);f.open();await f.review();
    // The form has no close button of its own; the dialog's header × closes it.
    assert.equal(f.document.querySelector('[data-dialog-action=close]'), null);
    let finish!: () => void;f.beforePublish = () => new Promise(resolve => {finish = resolve;});
    f.button('publish').click();await settle(() => !!finish);
    const stop = f.document.querySelector<HTMLButtonElement>('[data-dialog-action=cancel]')!;
    assert.equal(stop.textContent, 'Stop');
    assert.equal(stop.hidden, false);
    stop.focus();stop.click();finish();await settle(() => !f.button('prepare').disabled);
    assert.equal(stop.hidden, true);
    assert.equal(f.document.activeElement, f.button('prepare'), 'focus moves to the next step');
    assert.match(f.document.querySelector('[role="status"]')!.textContent!, /Stopped/);
    assert.equal(f.published.size, 0);assert.equal(f.changed, 0);assert.equal(f.reads.length, 0);
    assert.equal(f.button('apply').hidden, true);
});

test('a missing commit author says where to enter it, and the project stays unchanged', async t => {
    for (const [code, locale, expected] of [
        ['identity', 'ja', '本人が確認したコミット用メール'], ['identity', 'en', 'Confirmed commit email'],
        ['author', 'ja', 'コミットに使うアカウント'], ['author', 'en', 'Account for commits']
    ]) {
        const f = fixture(t);
        f.open(locale);await f.review();
        f.beforePublish = async () => {throw Object.assign(new Error(code), {code});};
        f.button('publish').click();
        await settle(() => f.document.body.textContent!.includes(expected));
        assert.equal(f.published.size, 0);
        assert.equal(f.changed, 0);
        assert.equal(f.button('publish').disabled, false, 'publishing can be retried after entering the author');
    }
});
