// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import JSZip from '@turbowarp/jszip';
import {IDBFactory} from 'fake-indexeddb';
import {JSDOM} from 'jsdom';
import {createIndexedDBContentCache} from '@kubohiroya/turbowarp-extension-loader/indexeddb-cache';
import {listProjectExtensions} from '@kubohiroya/sb3-toolchain/project-extensions';
import {fileFacts, readCachedCode} from '../dist/project-tools/extension-files.js';
import {createExtensionUpdates} from '../dist/project-tools/extension-updates.js';
import {renderExtensionUpgradeForm} from '../dist/project-tools/extension-upgrade-form.js';

const id = 'sample';
const other = 'other';
const icon = 'data:image/svg+xml;base64,PHN2Zy8+';
const packageName = '@outside-editor/sample';
const hex = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
const encode = (value: string) => new TextEncoder().encode(value);
/** Code whose header names its ID, version and package, as Kamishibai's build stamps it. */
const bundleOf = (version: string) =>
    `// Name: Sample\n// ID: sample\n// Version: ${version}\n// Package: ${packageName}\n// License: MIT\n\n// extension ${version}\nconst info = {id: 'sample', blockIconURI: '${icon}'};\n`;
const dataUrl = (source: string) => `data:application/javascript;base64,${Buffer.from(source).toString('base64')}`;
const versions = ['1.0.0', '1.1.0', '2.0.0'];

type Published = 'sandboxed' | 'unsandboxed' | 'optional';
function published(version: string, execution: Published = 'sandboxed') {
    const bytes = encode(bundleOf(version));
    const apiBytes = encode(JSON.stringify({id, formatVersion: 1,
        blocks: [{opcode: 'go', blockType: 'COMMAND', arguments: []}], menus: []}));
    return {
        distribution: {formatVersion: execution === 'optional' ? 3 : 1, id, package: packageName, version, name: 'Sample', description: 'Sample',
            license: 'MIT', execution, resources: {schemaVersion: 1, resources: []},
            bundle: {file: 'sample.js', size: bytes.length, sha256: hex(bytes)},
            api: {file: 'extension-manifest.json', size: apiBytes.length, sha256: hex(apiBytes)}},
        source: {provider: 'npm', package: packageName, version, integrity: `sha512-${'A'.repeat(86)}==`},
        bytes, apiBytes,
        measurements: {downloadBytes: 0, expandedBytes: 0, cacheBytes: 0, temporaryDiskBytes: 0}
    } as any;
}

/**
 * An SB3 saved by TurboWarp with its extensions as file-loaded `data:` URLs: Sample, whose header
 * names its source, and optionally Other, which names none.
 */
async function legacySb3({withOther = false} = {}) {
    const zip = new JSZip();
    const extensionURLs: Record<string, string> = {[id]: dataUrl(bundleOf('1.0.0'))};
    if (withOther) extensionURLs[other] = dataUrl('// Name: Other\n// ID: other\n\n// other\n');
    zip.file('project.json', JSON.stringify({targets: [{isStage: true, name: 'Stage',
        blocks: {a: {opcode: 'sample_go', topLevel: true}}, variables: {}, costumes: []}],
    meta: {semver: '3.0.0'}, extensions: Object.keys(extensionURLs), extensionURLs}));
    return zip.generateAsync({type: 'uint8array'});
}

async function readBack(bytes: Uint8Array) {
    const zip = await JSZip.loadAsync(bytes);
    const archive: Record<string, Uint8Array> = {};
    for (const [name, entry] of Object.entries(zip.files)) archive[name] = await entry.async('uint8array');
    const project = JSON.parse(new TextDecoder().decode(archive['project.json']));
    delete archive['project.json'];
    return {archive, project};
}

interface HostOptions {
    execution?: Published;
    /** IDs the page has loaded; their new code must open in a new page. */
    pageLoaded?: string[];
    /** What opening a new page returns; leave out for a host that cannot open one. */
    newPage?: boolean;
    /** Finds the release that published a digest, as the host's catalog does. */
    locatePublished?: (code: {id: string; sha256: string}) => Promise<string | undefined>;
}

function host(initial: Uint8Array, {execution = 'sandboxed', pageLoaded, newPage, locatePublished}: HostOptions = {}) {
    const opened: File[] = [];
    let current = initial;
    const listed: string[] = [];
    const resolved: string[] = [];
    const loaded: Uint8Array[] = [];
    const authoring = {
        async apply(_request, _options, prepare, snapshot) {
            const prepared = await prepare(await snapshot());
            loaded.push(prepared.projectBytes);
            current = prepared.projectBytes;
        }
    };
    // The published address serves the published bytes, so a reference form can be verified.
    const fetchImpl = (async (url: string) => {
        const version = /@(\d+\.\d+\.\d+)\//u.exec(String(url))?.[1];
        if (!version) return new Response('not found', {status: 404});
        return new Response(bundleOf(version), {status: 200, headers: {'content-type': 'application/javascript'}});
    }) as typeof fetch;
    const planned: unknown[] = [];
    const ports: {cachedCode: (digests: readonly string[]) => Promise<ReadonlyMap<string, {bytes: number; storedAt: number}>>} =
        {cachedCode: async () => new Map()};
    const updates = () => {
        const session = createExtensionUpdates({
            authoring, zip: JSZip as any, snapshot: async () => current, projectKey: () => 1, fetch: fetchImpl, cachedCode: digests => ports.cachedCode(digests),
            ...(pageLoaded ? {loadedExtensions: () => pageLoaded} : {}),
            ...(newPage === undefined ? {} : {openInNewPage: (file: File) => { opened.push(file); return newPage; }}),
            fileName: () => 'legacy',
            ...(locatePublished ? {locatePublished} : {}),
            listVersions: async reference => {
                listed.push(reference);
                return versions.map(version => ({version, reference: `${packageName}@${version}`}));
            },
            resolve: async reference => {
                resolved.push(reference);
                return published(reference.slice(reference.lastIndexOf('@') + 1), execution);
            }
        });
        const planUpgrades = session.planUpgrades;
        session.planUpgrades = (choices, signal) => {
            planned.push(structuredClone(choices));
            return planUpgrades(choices, signal);
        };
        return session;
    };
    return Object.assign(ports, {updates, listed, resolved, loaded, planned, opened});
}

test('a header suggestion is used only once confirmed, then plans the newest compatible release', async () => {
    const context = host(await legacySb3());
    const updates = context.updates();
    const [listed] = await updates.list();
    assert.deepEqual(listed.suggestedReference, {reference: packageName, version: '1.0.0', package: packageName,
        basis: 'code-header'});

    const unconfirmed = await updates.planUpgrades();
    const [row] = unconfirmed.upgrades;
    assert.equal(row.needsConfirmation, true);
    assert.ok(row.blockedBy.includes('INSTALLED_VERSION_UNKNOWN'));
    assert.equal(unconfirmed.plan.blocked, true);
    assert.deepEqual(context.listed, [], 'an unconfirmed suggestion is never looked up');

    const confirmed = await updates.planUpgrades({confirmedSuggestions: [id]});
    const [upgrade] = confirmed.upgrades;
    assert.equal(upgrade.needsConfirmation, false);
    assert.equal(upgrade.upgrade, true);
    assert.deepEqual(upgrade.blockedBy, []);
    assert.equal(upgrade.step.to.version, '1.1.0', '2.0.0 is outside ^1.0.0');
    assert.equal(upgrade.step.to.format, 'remote-cacheable');
    assert.ok(upgrade.step.diagnostics.some(item => item.code === 'NEWER_MAJOR_AVAILABLE'));

    await updates.apply(confirmed.plan);
    const {archive, project} = await readBack(context.loaded[0]);
    const [after] = await listProjectExtensions(archive, project);
    assert.equal(after.format, 'remote-cacheable');
    assert.equal(after.version, '1.1.0');
    assert.deepEqual(after.source, {kind: 'npm', package: packageName, version: '1.1.0'});
});

/** A page of its own; React reads the global window while it draws the extension rows. */
function page() {
    const dom = new JSDOM('<!doctype html><body></body>', {url: 'https://workbench.test'});
    Object.defineProperty(globalThis, 'window', {value: dom.window, configurable: true, writable: true});
    return dom;
}

async function open(t, project: Uint8Array, options: HostOptions = {}) {
    const dom = page();
    const {document} = dom.window;
    const context = host(project, options);
    let closed = 0;
    const view = renderExtensionUpgradeForm(document as any, 'en', () => { closed++; }, context.updates());
    t.after(() => { view.dispose(); dom.window.close(); });
    document.body.append(view.element);
    const until = async (condition: () => boolean) => {
        for (let attempt = 0; attempt < 400 && !condition(); attempt++) await new Promise(resolve => setTimeout(resolve, 5));
        assert.ok(condition());
    };
    const upgrade = [...document.querySelectorAll('button')].find(item => item.textContent === 'Upgrade')!;
    const row = (name: string) => document.querySelector<HTMLElement>(`[data-extension-id="${name}"]`);
    const select = (name: string) => row(name)?.querySelector<HTMLInputElement>('.twextsec-pick input');
    await until(() => Boolean(row(id)?.querySelector('.tw-extension-upgrade')));
    return {dom, document, context, upgrade, row, select, until, get closed() { return closed; },
        submit: () => (view.element as HTMLFormElement).requestSubmit()};
}

test('the screen shows the candidate source and gates the row on its confirmation', async t => {
    const screen = await open(t, await legacySb3());
    const {row, select, upgrade, until, dom} = screen;
    // The row is the one every list of extensions uses: name, ID, version, license and picture.
    await until(() => /Sample/.test(row(id)!.querySelector('.twextsec-head')!.textContent!));
    assert.match(row(id)!.querySelector('.twextsec-head')!.textContent!, /sample.*1\.0\.0/);
    const more = row(id)!.querySelector<HTMLButtonElement>('.tw-extension-more')!;
    assert.equal(more.getAttribute('aria-expanded'), 'false', 'what it says about itself starts folded');
    assert.equal(row(id)!.dataset.extensionFolded, 'true');
    assert.equal(row(id)!.querySelector('[data-extension-facts]'), null);
    more.click();
    assert.equal(more.getAttribute('aria-expanded'), 'true');
    assert.equal(row(id)!.dataset.extensionFolded, 'false');
    assert.match(row(id)!.querySelector('[data-extension-facts]')!.textContent!, /License: MIT/);
    assert.ok(row(id)!.querySelector('.twextsec-preview-pick'));
    await until(() => /File size: 2\d\d B$/.test(row(id)!.querySelector('[data-extension-file]')?.textContent ?? ''));
    const suggestion = row(id)!.querySelector('[data-extension-suggestion]')!;
    assert.match(suggestion.textContent!, /1\.0\.0/);
    assert.match(suggestion.textContent!, new RegExp(packageName));
    assert.equal(select(id)!.disabled, true);
    assert.equal(select(id)!.checked, false);
    assert.equal(upgrade.disabled, true);
    assert.ok(row(id)!.querySelector('[data-extension-blocked]'));

    const confirm = row(id)!.querySelector<HTMLInputElement>('[data-extension-confirm]')!;
    confirm.checked = true;
    confirm.dispatchEvent(new dom.window.Event('change'));
    await until(() => select(id)?.disabled === false);
    assert.equal(select(id)!.checked, true, 'an upgradable row starts selected');
    assert.equal(upgrade.disabled, false);
    assert.equal(row(id)!.querySelector('[data-extension-versions]')!.textContent, '1.0.0 → 1.1.0');
    assert.match(row(id)!.querySelector('[data-extension-sizes]')!.textContent!, /^File size: 2\d\d B → 2\d\d B$/);
    assert.ok(row(id)!.querySelector('details:not([open]) [data-code="NEWER_MAJOR_AVAILABLE"]'), 'a newer major is told in the details, not chosen');
    assert.equal(row(id)!.querySelector<HTMLInputElement>('[data-extension-confirm]')!.checked, true);
    assert.deepEqual(screen.context.planned.at(-1), {confirmedSuggestions: [id], allowExecutionChange: []});

    // Unticking the row leaves nothing to upgrade.
    select(id)!.click();
    assert.equal(select(id)!.checked, false);
    assert.equal(upgrade.disabled, true);
    select(id)!.click();
    assert.equal(upgrade.disabled, false, 'and ticking it again brings it back');
    assert.equal(screen.context.loaded.length, 0, 'showing and choosing never change the project');
});

test('upgrading plans again with only the selected, unblocked rows and applies that plan', async t => {
    const screen = await open(t, await legacySb3({withOther: true}));
    const {row, select, upgrade, until, dom, context, document} = screen;
    // Other names no source, so it stays blocked and can never be selected.
    assert.equal(select(other)!.disabled, true);
    assert.ok(row(other)!.querySelector('[data-extension-reason="INSTALLED_VERSION_UNKNOWN"]'), 'what stops it is not folded away');
    const confirm = row(id)!.querySelector<HTMLInputElement>('[data-extension-confirm]')!;
    confirm.checked = true;
    confirm.dispatchEvent(new dom.window.Event('change'));
    await until(() => !upgrade.disabled);
    assert.match(document.querySelector('[role="status"]')!.textContent!, /Upgrading reloads the project/);

    screen.submit();
    await until(() => screen.closed === 1);
    assert.deepEqual(context.planned.at(-1), {confirmedSuggestions: [id], allowExecutionChange: [], only: [id]});
    assert.equal(context.loaded.length, 1);
    const {archive, project} = await readBack(context.loaded[0]);
    const after = await listProjectExtensions(archive, project);
    const sample = after.find(item => item.id === id)!;
    assert.equal(sample.format, 'remote-cacheable');
    assert.equal(sample.version, '1.1.0');
    const kept = after.find(item => item.id === other)!;
    assert.equal(kept.format, 'embedded-data', 'an extension left out keeps its code');
});

test('a release that runs unsandboxed is requested only for the IDs the person confirmed', async () => {
    const context = host(await legacySb3(), {execution: 'unsandboxed'});
    const updates = context.updates();
    // A data: URL without a Plus Manifest counts as sandboxed, so the newer release widens it.
    const unconfirmed = await updates.planUpgrades({confirmedSuggestions: [id]});
    const [row] = unconfirmed.upgrades;
    assert.equal(row.needsConfirmation, false);
    assert.equal(row.needsExecutionConfirmation, true);
    assert.ok(row.blockedBy.includes('EXECUTION_WIDENED'));
    assert.equal(unconfirmed.plan.blocked, true);

    const elsewhere = await updates.planUpgrades({confirmedSuggestions: [id], allowExecutionChange: [other]});
    assert.equal(elsewhere.upgrades[0].needsExecutionConfirmation, true, 'confirming another ID does not count');

    const confirmed = await updates.planUpgrades({confirmedSuggestions: [id], allowExecutionChange: [id]});
    const [upgrade] = confirmed.upgrades;
    assert.equal(upgrade.needsExecutionConfirmation, false);
    assert.deepEqual(upgrade.blockedBy, []);
    assert.equal(upgrade.step.to.execution, 'unsandboxed');
    assert.equal(confirmed.plan.blocked, false);

    await updates.apply(confirmed.plan);
    const {archive, project} = await readBack(context.loaded[0]);
    const [after] = await listProjectExtensions(archive, project);
    assert.equal(after.version, '1.1.0');
    assert.equal(after.execution, 'unsandboxed');
});

test('the screen asks to confirm a wider execution mode before the row can be upgraded', async t => {
    const screen = await open(t, await legacySb3(), {execution: 'unsandboxed'});
    const {row, select, upgrade, until, dom, context} = screen;
    assert.equal(row(id)!.querySelector('[data-extension-execution]'), null, 'nothing to confirm before the source is known');
    const confirm = row(id)!.querySelector<HTMLInputElement>('[data-extension-confirm]')!;
    confirm.checked = true;
    confirm.dispatchEvent(new dom.window.Event('change'));
    await until(() => row(id)?.querySelector('[data-extension-execution]') !== null);
    const box = row(id)!.querySelector('[data-extension-execution]')!;
    assert.match(box.textContent!, /runs unsandboxed/, 'the change is named while the row is blocked');
    assert.equal(select(id)!.disabled, true);
    assert.equal(upgrade.disabled, true);
    assert.match(row(id)!.querySelector('[data-extension-blocked]')!.textContent!, /Allow the change/);

    const allow = box.querySelector<HTMLInputElement>('[data-extension-execution-confirm]')!;
    allow.checked = true;
    allow.dispatchEvent(new dom.window.Event('change'));
    await until(() => select(id)?.disabled === false);
    assert.equal(row(id)!.querySelector<HTMLInputElement>('[data-extension-execution-confirm]')!.checked, true,
        'the confirmation stays shown once given');
    assert.match(row(id)!.querySelector('[data-extension-execution]')!.textContent!, /runs unsandboxed/);
    assert.equal(upgrade.disabled, false);

    screen.submit();
    await until(() => screen.closed === 1);
    assert.deepEqual(context.planned.at(-1), {confirmedSuggestions: [id], allowExecutionChange: [id], only: [id]});
    const {archive, project} = await readBack(context.loaded[0]);
    const [after] = await listProjectExtensions(archive, project);
    assert.equal(after.execution, 'unsandboxed');
});

test('the screen asks for the mode of a release that runs both ways, and preselects neither', async t => {
    for (const mode of ['sandboxed', 'unsandboxed']) {
        const screen = await open(t, await legacySb3(), {execution: 'optional'});
        const {row, select, upgrade, until, dom, context, document} = screen;
        const box = () => row(id)?.querySelector('[data-extension-execution-choice]');
        assert.equal(box(), null, 'nothing to choose before the source is known');
        const confirm = row(id)!.querySelector<HTMLInputElement>('[data-extension-confirm]')!;
        confirm.checked = true;
        confirm.dispatchEvent(new dom.window.Event('change'));
        await until(() => Boolean(box()));
        const radios = () => [...box()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
        assert.deepEqual(radios().map(input => [input.value, input.checked]), [['sandboxed', false], ['unsandboxed', false]]);
        assert.equal(select(id)!.disabled, true);
        assert.match(row(id)!.querySelector('[data-extension-blocked]')!.textContent!, /Choose the execution mode/);
        assert.equal(row(id)!.querySelector('[data-code="EXECUTION_UNRECORDED"]'), null, 'the box says it instead');

        const radio = radios().find(input => input.value === mode)!;
        radio.focus();
        radio.click();
        await until(() => select(id)?.disabled === false);
        assert.equal(radios().find(input => input.checked)!.value, mode, 'the choice stays shown and can be changed');
        assert.equal((document.activeElement as HTMLInputElement).value, mode, 'the keyboard stays on the choice');
        assert.equal(upgrade.disabled, false);

        screen.submit();
        await until(() => screen.closed === 1);
        assert.deepEqual(context.planned.at(-1), {confirmedSuggestions: [id], allowExecutionChange: [],
            execution: {[id]: mode}, only: [id]});
        const {archive, project} = await readBack(context.loaded[0]);
        assert.equal((await listProjectExtensions(archive, project))[0].execution, mode);

        // The project records the mode now, so checking it again asks nothing and keeps it.
        const again = await host(context.loaded[0], {execution: 'optional'}).updates().planUpgrades();
        assert.equal(again.upgrades[0].needsExecutionChoice, false);
        assert.equal(again.upgrades[0].step.to.execution, mode);
    }
});

test('new code for an extension the page has loaded opens in a new page and leaves this one as it is', async () => {
    const context = host(await legacySb3({withOther: true}), {pageLoaded: [id, other], newPage: true});
    const updates = context.updates();
    const {plan} = await updates.planUpgrades({confirmedSuggestions: [id], allowExecutionChange: [], only: [id]});
    assert.equal(await updates.apply(plan), 'new-page');
    assert.equal(context.loaded.length, 0, 'this page is not reloaded');
    assert.equal(context.opened.length, 1);
    const [file] = context.opened;
    assert.equal(file.name, 'legacy.sb3');
    const {archive, project} = await readBack(new Uint8Array(await file.arrayBuffer()));
    const after = await listProjectExtensions(archive, project);
    const sample = after.find(item => item.id === id)!;
    assert.equal(sample.format, 'remote-cacheable');
    assert.equal(sample.version, '1.1.0');
    assert.equal(after.find(item => item.id === other)!.format, 'embedded-data');
    await assert.rejects(updates.apply(plan), {code: 'PLAN_STALE'}, 'a plan is applied once');
});

test('code a page has not loaded still reloads in place', async () => {
    const context = host(await legacySb3(), {pageLoaded: [other], newPage: true});
    const updates = context.updates();
    const {plan} = await updates.planUpgrades({confirmedSuggestions: [id]});
    assert.equal(await updates.apply(plan), 'reloaded');
    assert.equal(context.loaded.length, 1);
    assert.equal(context.opened.length, 0);
});

test('without a new page, new code for a loaded extension is not applied at all', async () => {
    for (const [newPage, code] of [[undefined, 'NEW_PAGE_REQUIRED'], [false, 'NEW_PAGE_UNAVAILABLE']] as const) {
        const context = host(await legacySb3(), {pageLoaded: [id], newPage});
        const updates = context.updates();
        const {plan} = await updates.planUpgrades({confirmedSuggestions: [id]});
        await assert.rejects(updates.apply(plan), {code});
        assert.equal(context.loaded.length, 0, `${code}: this page is not reloaded`);
    }
});

test('the screen closes and says the upgraded project opens in a new tab', async t => {
    const screen = await open(t, await legacySb3(), {execution: 'unsandboxed', pageLoaded: [id], newPage: true});
    const {row, select, upgrade, until, dom, context, document} = screen;
    const tick = (selector: string) => {
        const box = row(id)!.querySelector<HTMLInputElement>(selector)!;
        box.checked = true;
        box.dispatchEvent(new dom.window.Event('change'));
    };
    tick('[data-extension-confirm]');
    await until(() => row(id)?.querySelector('[data-extension-execution-confirm]') !== null);
    tick('[data-extension-execution-confirm]');
    await until(() => select(id)?.disabled === false && !upgrade.disabled);
    const status = document.querySelector('[role="status"]')!.textContent!;
    assert.match(status, /opens the upgraded project in a new tab/);
    assert.doesNotMatch(status, /reloads the project/);
    screen.submit();
    await until(() => screen.closed === 1);
    assert.equal(context.loaded.length, 0);
    assert.equal(context.opened.length, 1);
    assert.match(document.body.textContent!, /opens in a new tab/);
});

test('Japanese strings follow the locale', async t => {
    const dom = page();
    const context = host(await legacySb3());
    const view = renderExtensionUpgradeForm(dom.window.document as any, 'ja', () => {}, context.updates());
    t.after(() => { view.dispose(); dom.window.close(); });
    assert.ok([...view.element.querySelectorAll('button')].some(item => item.textContent === 'アップグレード'));
    assert.match(view.element.textContent!, /機能拡張ローダー/);
    dom.window.document.body.append(view.element as any);
    // The confirmation control appears before the source metadata has loaded.
    const ready = () => view.element.querySelector('[data-extension-confirm]') &&
        view.element.querySelector('.twextsec-head')?.textContent?.includes('Sample');
    for (let n = 0; n < 400 && !ready(); n++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(ready(), 'the candidate and its source metadata are visible');
    assert.match(view.element.querySelector('[data-extension-suggestion]')!.textContent!, /取得元は @outside-editor\/sample 1\.0\.0 で正しい/);
    view.element.querySelector<HTMLButtonElement>('.tw-extension-more')!.click();
    assert.match(view.element.querySelector('[data-extension-facts]')!.textContent!, /ライセンス: MIT/);
});

/** An SB3 that loads Sample from an ordinary jsDelivr address, as TurboWarp saves it. */
async function addressSb3(version = '1.0.0', file = 'sample.js') {
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify({targets: [{isStage: true, name: 'Stage',
        blocks: {a: {opcode: 'sample_go', topLevel: true}}, variables: {}, costumes: []}], meta: {semver: '3.0.0'},
    extensions: [id], extensionURLs: {[id]: `https://cdn.jsdelivr.net/npm/${packageName}@${version}/dist/${file}`}}));
    return zip.generateAsync({type: 'uint8array'});
}

test('an extension loaded from an ordinary address is upgraded once its source is confirmed', async t => {
    const {row, upgrade, until, submit, context, select} = await open(t, await addressSb3());
    const box = row(id)!.querySelector('[data-extension-suggestion]')!;
    assert.match(box.textContent!, /1\.0\.0/);
    assert.equal(upgrade.disabled, true);
    assert.ok(row(id)!.querySelector('.tw-extension-details'));
    const confirm = box.querySelector<HTMLInputElement>('[data-extension-confirm]')!;
    confirm.checked = true;
    confirm.onchange!(undefined as any);
    await until(() => select(id)?.checked === true && !upgrade.disabled);
    assert.match(row(id)!.textContent!, /1\.0\.0 → 1\.1\.0/);
    submit();
    await until(() => context.loaded.length === 1);
    const {archive, project} = await readBack(context.loaded[0]);
    assert.deepEqual(project.extensionURLs, {});
    assert.equal((await listProjectExtensions(archive, project))[0].version, '1.1.0');
});

test('a project that uses another build of an extension is not upgraded to the ordinary one', async t => {
    const {row, upgrade, until, select} = await open(t, await addressSb3('1.0.0', 'sample.startup-flags.js'));
    const confirm = row(id)!.querySelector<HTMLInputElement>('[data-extension-confirm]')!;
    confirm.checked = true;
    confirm.onchange!(undefined as any);
    await until(() => row(id)!.querySelector('[data-extension-reason=VARIANT_REPLACED]') !== null);
    assert.match(row(id)!.querySelector('[data-extension-reason=VARIANT_REPLACED]')!.textContent!, /sample\.startup-flags\.js/);
    assert.match(row(id)!.querySelector('[data-extension-blocked]')!.textContent!, /cannot be upgraded/);
    assert.notEqual(select(id)?.checked, true);
    assert.equal(upgrade.disabled, true);
});

test('a row says when the browser stored its copy of a referenced extension, not when it was last used', async t => {
    const first = host(await legacySb3());
    const updates = first.updates();
    await updates.apply((await updates.planUpgrades({confirmedSuggestions: [id]})).plan);
    const stored = Date.UTC(2026, 11, 1, 3, 4);
    let time = stored;
    const indexedDB = new IDBFactory();
    const openCache = () => createIndexedDBContentCache({indexedDB, now: () => time});
    const session = () => host(first.loaded[0]);
    const signal = new AbortController().signal;
    const read = async () => {
        const context = session();
        context.cachedCode = digests => readCachedCode(digests, openCache);
        const current = context.updates();
        return (await current.files(await current.list(), signal)).get(id)!;
    };
    const bytes = encode(bundleOf('1.1.0'));
    const {metadata, ...missing} = await read();
    assert.deepEqual(missing, {bytes: bytes.length, storedAt: null}, 'a reference may have no copy here');

    // The project holds only a reference; the name and license come from the code it names.
    assert.deepEqual([metadata?.name, metadata?.license, metadata?.version, metadata?.icon],
        ['Sample', 'MIT', '1.1.0', icon]);

    const cache = openCache();
    await cache.put(hex(bytes), bytes);
    time += 86_400_000;
    assert.ok(await cache.get(hex(bytes)));
    await cache.close();
    const file = await read();
    assert.equal(file.storedAt, stored, 'reading the copy does not move its time');
    assert.equal(file.metadata?.name, 'Sample');
    assert.match(fileFacts(file, 'ja'), /^ファイルサイズ: 2\d\d B · キャッシュ日時: 2026\/12\/01 /);
    assert.match(fileFacts({bytes: 1536, storedAt: null}, 'ja'), /^ファイルサイズ: 1\.5 KB · キャッシュ日時: なし/);
    assert.equal(fileFacts({}, 'ja'), 'ファイルサイズ: 不明');
});

/** Code that names no version or package, as extensions were built before their headers carried them. */
const unnamed = '// Name: Sample\n// ID: sample\n// License: MIT\n\n// published as 1.0.0\n';
async function unnamedSb3() {
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify({targets: [{isStage: true, name: 'Stage',
        blocks: {a: {opcode: 'sample_go', topLevel: true}}, variables: {}, costumes: []}], meta: {semver: '3.0.0'},
    extensions: [id], extensionURLs: {[id]: dataUrl(unnamed)}}));
    return zip.generateAsync({type: 'uint8array'});
}

test('embedded code that names no version is upgraded from the release that published the same bytes', async t => {
    const asked: unknown[] = [];
    const {row, upgrade, submit, until, context, select} = await open(t, await unnamedSb3(), {locatePublished: async code => {
        asked.push(code);
        return `https://cdn.jsdelivr.net/npm/${packageName}@1.0.0/dist/sample.js`;
    }});
    await until(() => select(id)?.checked === true && !upgrade.disabled);
    assert.equal(row(id)!.querySelector('[data-extension-confirm]'), null, 'the same bytes leave nothing to confirm');
    assert.equal(row(id)!.querySelector('[data-extension-versions]')!.textContent, '1.0.0 → 1.1.0');
    await until(() => /1\.0\.0/.test(row(id)!.querySelector('.twextsec-head')!.textContent!));
    assert.match(row(id)!.textContent!, new RegExp(`npm ${packageName}@1\\.0\\.0`));
    assert.doesNotMatch(row(id)!.textContent!, /Unknown source|unknown version/);
    submit();
    await until(() => context.loaded.length === 1);
    const {archive, project} = await readBack(context.loaded[0]);
    assert.equal((await listProjectExtensions(archive, project))[0].version, '1.1.0');
    assert.deepEqual(asked, [{id, sha256: hex(encode(unnamed))}], 'one lookup serves the whole screen');
});

test('embedded code no release published still cannot be upgraded, and is looked up again', async () => {
    let asked = 0;
    const updates = host(await unnamedSb3(), {locatePublished: async () => { asked++; return undefined; }}).updates();
    for (const expected of [1, 2]) {
        const {upgrades: [item]} = await updates.planUpgrades();
        assert.ok(item.blockedBy.includes('INSTALLED_VERSION_UNKNOWN'));
        assert.equal(item.needsConfirmation, false);
        assert.ok(asked >= expected);
    }
});
