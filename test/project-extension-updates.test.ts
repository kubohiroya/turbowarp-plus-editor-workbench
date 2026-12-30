// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import JSZip from '@turbowarp/jszip';
import {JSDOM} from 'jsdom';
import {listProjectExtensions} from '@kubohiroya/sb3-toolchain/project-extensions';
import {createExtensionUpdates} from '../dist/project-tools/extension-updates.js';
import {renderExtensionUpdateForm} from '../dist/project-tools/extension-update-form.js';
import {createProjectDialogService} from '../dist/project-tools/dialog.js';

const id = 'sample';
const packageName = '@outside-editor/sample';
const hex = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
const encode = (value: string) => new TextEncoder().encode(value);
const bundleOf = (version: string) => `// Name: Sample\n// ID: sample\n// License: MIT\n\n// extension ${version}\n`;
const fileDataUrl = (source: string) => `data:application/javascript;base64,${Buffer.from(source).toString('base64')}`;

/** A page of its own; React reads the global window while it draws the extension rows. */
function openPage(url = 'https://workbench.test') {
    const dom = new JSDOM('<!doctype html><body></body>', {url});
    Object.defineProperty(globalThis, 'window', {value: dom.window, configurable: true, writable: true});
    return dom;
}

/** A verified npm publication, as the toolchain's resolver returns it. */
function published(version: string, execution: 'sandboxed' | 'optional' = 'sandboxed') {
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

/** An ordinary SB3 whose extension TurboWarp saved as a file-loaded `data:` URL, with a costume. */
async function legacySb3(code = bundleOf('1.0.0'), score = 3) {
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify({targets: [{isStage: true, name: 'Stage',
        blocks: {a: {opcode: 'sample_go', topLevel: true}}, variables: {v: ['score', score]}, costumes: []}],
    meta: {semver: '3.0.0'}, extensions: [id], extensionURLs: {[id]: fileDataUrl(code)}}));
    zip.file('costume.svg', '<svg/>');
    return zip.generateAsync({type: 'uint8array'});
}

/** The Loader's authoring controller as far as this feature uses it: snapshot, prepare, load. */
function fakeAuthoring(load: (bytes: Uint8Array, manifest: unknown) => void) {
    return {
        calls: 0,
        async apply(_request, _options, prepare, snapshot) {
            this.calls++;
            const prepared = await prepare(await snapshot());
            load(prepared.projectBytes, prepared.manifest);
        }
    };
}

async function readBack(bytes: Uint8Array) {
    const zip = await JSZip.loadAsync(bytes);
    const archive: Record<string, Uint8Array> = {};
    for (const [name, entry] of Object.entries(zip.files)) archive[name] = await entry.async('uint8array');
    const project = JSON.parse(new TextDecoder().decode(archive['project.json']));
    delete archive['project.json'];
    return {archive, project};
}

function host(initial: Uint8Array, pageLoaded?: string[], execution?: 'optional') {
    let current = initial;
    const opened: File[] = [];
    let key = 1;
    const resolved: string[] = [];
    const loaded: {bytes: Uint8Array; manifest: unknown}[] = [];
    const authoring = fakeAuthoring((bytes, manifest) => { loaded.push({bytes, manifest}); current = bytes; });
    const updates = () => createExtensionUpdates({
        authoring, zip: JSZip as any, snapshot: async () => current, projectKey: () => key,
        ...(pageLoaded ? {loadedExtensions: () => pageLoaded,
            openInNewPage: (file: File) => { opened.push(file); return true; }} : {}),
        resolve: async reference => {
            resolved.push(reference);
            const version = reference.slice(reference.lastIndexOf('@') + 1);
            return published(version === 'latest' ? '1.1.0' : version, execution);
        }
    });
    return {updates, authoring, resolved, loaded, opened,
        set project(value: Uint8Array) { current = value; }, replace() { key++; }};
}

test('a legacy data: extension of unknown source is listed and updated through the Loader', async () => {
    const context = host(await legacySb3());
    const updates = context.updates();
    const [listed] = await updates.list();
    assert.equal(listed.id, id);
    assert.equal(listed.format, 'embedded-data');
    assert.equal(listed.source.kind, 'unknown');
    assert.deepEqual(listed.diagnostics.map(item => item.code), ['LEGACY_DATA_URL', 'SOURCE_UNKNOWN']);

    const requests = {[id]: {reference: packageName, version: 'latest'}};
    const plan = await updates.plan(requests);
    assert.equal(plan.blocked, false);
    assert.equal(plan.steps[0].change, 'version');
    assert.equal(plan.steps[0].to.version, '1.1.0');
    assert.equal(context.loaded.length, 0, 'checking never changes the project');

    await updates.apply(plan);
    assert.equal(context.loaded.length, 1);
    // The version is resolved once: the candidate applied is the one that was shown.
    assert.deepEqual(context.resolved, [`${packageName}@latest`]);
    const {archive, project} = await readBack(context.loaded[0].bytes);
    const [after] = await listProjectExtensions(archive, project);
    assert.equal(after.version, '1.1.0');
    assert.equal(after.sha256, hex(encode(bundleOf('1.1.0'))));
    assert.deepEqual(after.source, {kind: 'npm', package: packageName, version: '1.1.0'});
    assert.equal((context.loaded[0].manifest as any).extensions[0].id, id);
    assert.deepEqual(project.targets[0].variables, {v: ['score', 3]});
    assert.equal(new TextDecoder().decode(archive['costume.svg']), '<svg/>');
});

test('a form-only change keeps the bytes and their digest', async () => {
    const context = host(await legacySb3());
    const updates = context.updates();
    const plan = await updates.plan({[id]: {format: 'embedded-file'}});
    assert.equal(plan.steps[0].change, 'format');
    await updates.apply(plan);
    const {archive, project} = await readBack(context.loaded[0].bytes);
    const [after] = await listProjectExtensions(archive, project);
    assert.equal(after.format, 'embedded-file');
    assert.equal(after.sha256, hex(encode(bundleOf('1.0.0'))));
    assert.equal(context.resolved.length, 0);
});

test('a plan is not applied to a project that changed, was replaced, or to another plan', async () => {
    const context = host(await legacySb3());
    const updates = context.updates();
    const requests = {[id]: {reference: packageName, version: 'latest'}};

    const plan = await updates.plan(requests);
    context.project = await legacySb3(bundleOf('0.9.0'));
    await assert.rejects(updates.apply(plan), {code: 'PLAN_CHANGED'});
    assert.equal(context.loaded.length, 0);

    // The new plan replaces the old one, which can no longer be applied.
    const fresh = await updates.plan(requests);
    await assert.rejects(updates.apply(plan), {code: 'PLAN_STALE'});

    context.replace();
    await assert.rejects(updates.apply(fresh), {code: 'PROJECT_REPLACED'});
    assert.equal(context.loaded.length, 0);
    assert.equal(context.authoring.calls, 1, 'a replaced project never reaches the Loader');
});

test('a blocked plan cannot be applied', async () => {
    const context = host(await legacySb3());
    const updates = context.updates();
    // Without a published source, nothing can be resolved for this code.
    const plan = await updates.plan({[id]: {version: 'latest'}});
    assert.equal(plan.blocked, true);
    assert.deepEqual(plan.steps[0].diagnostics.map(item => item.code), ['SOURCE_UNKNOWN']);
    await assert.rejects(updates.apply(plan), {code: 'PLAN_BLOCKED'});
});

test('the screen applies only the plan its last check showed', async t => {
    const dom = openPage();
    t.after(() => dom.window.close());
    const {document} = dom.window;
    const context = host(await legacySb3());
    let closed = 0;
    const view = renderExtensionUpdateForm(document as any, 'en', () => { closed++; }, context.updates());
    document.body.append(view.element);
    const until = async (condition: () => boolean) => {
        for (let attempt = 0; attempt < 200 && !condition(); attempt++) await new Promise(resolve => setTimeout(resolve, 5));
        assert.ok(condition());
    };
    const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent === text)!;
    await until(() => document.querySelector(`[data-extension-id="${id}"]`) !== null);
    const check = button('Check Changes');
    const apply = button('Apply');
    assert.equal(apply.disabled, true);

    const version = document.getElementById(`extension-version-${id}`) as HTMLSelectElement;
    const reference = document.getElementById(`extension-reference-${id}`) as HTMLInputElement;
    version.value = 'latest';
    version.dispatchEvent(new dom.window.Event('change'));
    reference.value = packageName;
    reference.dispatchEvent(new dom.window.Event('input'));
    check.click();
    await until(() => !apply.disabled);
    assert.match(document.querySelector('[data-extension-plan]')!.textContent!, /1\.1\.0/);
    assert.equal(context.loaded.length, 0);

    // Editing a choice after the check asks for a new one.
    reference.dispatchEvent(new dom.window.Event('input'));
    assert.equal(apply.disabled, true);
    check.click();
    await until(() => !apply.disabled);
    (view.element as HTMLFormElement).requestSubmit();
    await until(() => closed === 1);
    assert.equal(context.loaded.length, 1);
    view.dispose();
});

test('the screen opens the settings an extension registered, also of one it does not list', async t => {
    const dom = openPage();
    t.after(() => dom.window.close());
    const {document} = dom.window;
    const calls: string[] = [];
    const setting = (settingsFor: string, label: string) => ({settingsFor, label, icon: '🧠', onClick: () => calls.push(label)});
    const settings = [setting(id, 'Backend (Auto)'), setting('unlisted', 'Other')];
    const show = async (updates: any, count: number) => {
        const view = renderExtensionUpdateForm(document as any, 'en', () => calls.push('close'), updates, {settings});
        document.body.replaceChildren(view.element);
        for (let n = 0; n < 200 && document.querySelectorAll('[data-extension-settings]').length < count; n++) {
            await new Promise(resolve => setTimeout(resolve, 5));
        }
        return [...document.querySelectorAll<HTMLButtonElement>('[data-extension-settings]')];
    };
    const buttons = await show(host(await legacySb3()).updates(), 2);
    assert.deepEqual(buttons.map(button => [button.textContent, button.closest('li')!.dataset.extensionId]),
        [['🧠 Settings: Backend (Auto)', id], ['🧠 Settings: Other', 'unlisted']]);
    buttons[0].click();
    assert.deepEqual(calls, ['close', 'Backend (Auto)'], 'the dialog makes way for the settings');
    // A project that cannot be inspected still offers them.
    assert.equal((await show({list: () => Promise.reject(new Error('broken'))}, 2)).length, 2);
});

test('the screen shows each extension as the security dialog does, from its header and then the catalog', async t => {
    const dom = openPage();
    t.after(() => dom.window.close());
    const {document} = dom.window;
    const code = '// Name: Sample tool\n// ID: sample\n// Description: Says hello.\n// By: Someone\n';
    const entry = (sha256: string) => ({id, name: 'Catalog name', description: 'From the catalog.', version: '1.0.0',
        execution: 'sandboxed', dependencies: [], sha256, url: 'https://example.com/sample.js'});
    const show = async (sha256: string) => {
        let answer: (value: unknown) => void;
        const read = new Promise<any>(resolve => { answer = resolve; });
        const updates = createExtensionUpdates({authoring: fakeAuthoring(() => {}), zip: JSZip as any,
            snapshot: () => legacySb3(code), projectKey: () => 1, catalog: {read: () => read}} as any);
        const view = renderExtensionUpdateForm(document as any, 'en', () => {}, updates);
        document.body.replaceChildren(view.element);
        const row = () => document.querySelector<HTMLElement>(`[data-extension-id="${id}"]`);
        for (let n = 0; n < 200 && !row(); n++) await new Promise(resolve => setTimeout(resolve, 5));
        const before = row()!.textContent!;
        const version = document.getElementById(`extension-version-${id}`);
        answer!({catalog: {formatVersion: 1, extensions: [entry(sha256)]}});
        await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(document.getElementById(`extension-version-${id}`), version, 'the controls stay when the catalog answers');
        return {before, after: row()!.textContent!, view};
    };
    const listed = await show(hex(encode(code)));
    assert.match(listed.before, /Sample tool.*Says hello\..*Someone/s);
    assert.match(listed.after, /Catalog name.*From the catalog\./s);
    assert.match(listed.before, /Unknown version/);
    assert.match(listed.after, /Version 1\.0\.0/i);
    assert.doesNotMatch(listed.after, /Unknown version/, 'the catalog states the version');
    listed.view.dispose();
    const other = await show('0'.repeat(64));
    assert.equal(other.after, other.before, 'the catalog does not describe other code under the same ID');
    other.view.dispose();
});

test('the screen says new code for a loaded extension opens in a new tab, not a reload here', async t => {
    for (const pageLoaded of [undefined, [id]]) {
        const dom = openPage();
        t.after(() => dom.window.close());
        const {document} = dom.window;
        const context = host(await legacySb3(), pageLoaded);
        const view = renderExtensionUpdateForm(document as any, 'en', () => {}, context.updates());
        t.after(() => view.dispose());
        document.body.append(view.element);
        const until = async (condition: () => boolean) => {
            for (let attempt = 0; attempt < 200 && !condition(); attempt++) await new Promise(resolve => setTimeout(resolve, 5));
            assert.ok(condition());
        };
        const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent === text)!;
        await until(() => document.querySelector(`[data-extension-id="${id}"]`) !== null);
        const version = document.getElementById(`extension-version-${id}`) as HTMLSelectElement;
        const reference = document.getElementById(`extension-reference-${id}`) as HTMLInputElement;
        version.value = 'latest';
        version.dispatchEvent(new dom.window.Event('change'));
        reference.value = packageName;
        reference.dispatchEvent(new dom.window.Event('input'));
        button('Check Changes').click();
        const apply = button('Apply');
        await until(() => !apply.disabled);
        const status = document.querySelector('[role="status"]')!.textContent!;
        if (pageLoaded) {
            assert.match(status, /opens the changed project in a new tab/);
            assert.doesNotMatch(status, /reloads the project/);
        } else {
            assert.match(status, /Applying reloads the project/);
            assert.doesNotMatch(status, /new tab/);
        }
    }
});

test('the screen asks for the mode of a release that runs both ways when the project records none', async t => {
    const dom = openPage();
    t.after(() => dom.window.close());
    const {document} = dom.window;
    const context = host(await legacySb3(), undefined, 'optional');
    const view = renderExtensionUpdateForm(document as any, 'en', () => {}, context.updates());
    t.after(() => view.dispose());
    document.body.append(view.element);
    const until = async (condition: () => boolean) => {
        for (let attempt = 0; attempt < 200 && !condition(); attempt++) await new Promise(resolve => setTimeout(resolve, 5));
        assert.ok(condition());
    };
    const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent === text)!;
    const status = () => document.querySelector('[role="status"]')!.textContent!;
    const check = button('Check Changes');
    const apply = button('Apply');
    const radios = () => [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    await until(() => !check.disabled);
    const version = document.getElementById(`extension-version-${id}`) as HTMLSelectElement;
    const reference = document.getElementById(`extension-reference-${id}`) as HTMLInputElement;
    version.value = 'latest';
    version.dispatchEvent(new dom.window.Event('change'));
    reference.value = packageName;
    reference.dispatchEvent(new dom.window.Event('input'));
    check.click();
    await until(() => radios().length === 2 && !check.disabled);
    assert.deepEqual(radios().map(input => input.checked), [false, false]);
    assert.match(status(), /Choose the execution mode/);
    assert.equal(apply.disabled, true);

    radios().find(input => input.value === 'unsandboxed')!.click();
    assert.equal(apply.disabled, true, 'a choice is checked before it is applied');
    check.click();
    await until(() => !apply.disabled);
    assert.match(document.querySelector('[data-extension-plan]')!.textContent!, /Execution mode · Not recorded → Unsandboxed/);
    (view.element as unknown as HTMLFormElement).requestSubmit();
    await until(() => context.loaded.length === 1);
    const {archive, project} = await readBack(context.loaded[0].bytes);
    assert.equal((await listProjectExtensions(archive, project))[0].execution, 'unsandboxed');

    // Another version may not run both ways, so editing the request takes the question back.
    version.value = 'keep';
    version.dispatchEvent(new dom.window.Event('change'));
    assert.equal(radios().length, 0);
});

test('the screen shows execution conditions for an update with unchanged code', async t => {
    const dom = openPage();
    t.after(() => dom.window.close());
    const {document} = dom.window;
    const base = host(await legacySb3()).updates();
    const [extension] = await base.list();
    const updates = {
        ...base,
        async plan(requests) {
            const narrower = requests[id].version === '1.0.0';
            const blocked = !narrower && !requests[id].allowExecutionChange;
            return {input: 'test', blocked, steps: [{
                id, change: 'source', blocked,
                from: {...extension, execution: narrower ? 'unsandboxed' : 'sandboxed',
                    capabilities: narrower ? ['camera'] : [], dependencies: ['priorExtension']},
                to: {...extension, execution: 'sandboxed',
                    capabilities: narrower ? [] : ['camera'], dependencies: ['newExtension']},
                apiChanges: [],
                diagnostics: [{
                    severity: narrower ? 'info' : blocked ? 'error' : 'warning',
                    code: 'CAPABILITIES_CHANGED',
                    message: 'Capabilities change.'
                }]
            }]};
        }
    };
    const view = renderExtensionUpdateForm(document as any, 'en', () => {}, updates as any);
    t.after(() => view.dispose());
    document.body.append(view.element);
    const until = async (condition: () => boolean) => {
        for (let attempt = 0; attempt < 200 && !condition(); attempt++) await new Promise(resolve => setTimeout(resolve, 5));
        assert.ok(condition());
    };
    const button = (text: string) => [...document.querySelectorAll('button')].find(item => item.textContent === text)!;
    const check = button('Check Changes');
    const apply = button('Apply');
    await until(() => !check.disabled);
    const version = document.getElementById(`extension-version-${id}`) as HTMLSelectElement;
    version.value = 'latest';
    version.dispatchEvent(new dom.window.Event('change'));
    check.click();

    const allowance = () => document.querySelector<HTMLInputElement>('input[type="checkbox"]');
    await until(() => allowance() !== null);
    const summary = document.querySelector('[data-extension-plan]')?.textContent;
    assert.match(summary, /Extension dependencies · priorExtension → newExtension/);
    assert.match(summary, /Execution capabilities · None → camera/);
    assert.match(summary, /Execution permission for the updated extension is checked/);
    assert.match(allowance()!.parentElement!.textContent, /Request broader execution conditions/);
    assert.equal(apply.disabled, true);
    allowance()!.click();
    check.click();
    await until(() => !apply.disabled);
    assert.match(document.querySelector('[role="status"]')!.textContent, /Applying reloads the project/);

    version.value = 'exact';
    version.dispatchEvent(new dom.window.Event('change'));
    const exact = document.getElementById(`extension-exact-${id}`) as HTMLInputElement;
    exact.value = '1.0.0';
    exact.dispatchEvent(new dom.window.Event('input'));
    check.click();
    await until(() => !apply.disabled);
    const narrowed = document.querySelector('[data-extension-plan]')?.textContent;
    assert.match(narrowed, /Execution mode · Unsandboxed → Sandboxed/);
    assert.match(narrowed, /Execution capabilities · camera → None/);
    assert.equal(allowance(), null);
});

test('the reload that applying starts closes the screen without cancelling the change', async t => {
    const dom = openPage();
    t.after(() => dom.window.close());
    const {document} = dom.window;
    const updates = createExtensionUpdates({zip: JSZip as any, snapshot: async () => current, projectKey: () => 1,
        authoring: {
            async apply(_request, options, prepare, snapshot) {
                const prepared = await prepare(await snapshot());
                // The Editor closes its project dialogs as soon as a project starts loading.
                view.dispose();
                await new Promise(resolve => setTimeout(resolve, 5));
                if (options.signal?.aborted) throw Object.assign(new Error('cancelled during the load'), {code: 'PROJECT_CHANGED'});
                current = prepared.projectBytes;
                loads++;
            }
        }});
    let current = await legacySb3();
    let loads = 0;
    const view = renderExtensionUpdateForm(document as any, 'en', () => {}, updates,
        {inclusion: {current: false, apply() { assert.fail('The candidate owns both changes'); }}});
    document.body.append(view.element);
    const until = async (condition: () => boolean) => {
        for (let attempt = 0; attempt < 200 && !condition(); attempt++) await new Promise(resolve => setTimeout(resolve, 5));
        assert.ok(condition());
    };
    await until(() => document.querySelector(`[data-extension-id="${id}"]`) !== null);
    view.element.querySelector<HTMLInputElement>('[data-testid="include-unused-extensions"]')!.click();
    const format = document.getElementById(`extension-format-${id}`) as HTMLSelectElement;
    format.value = 'embedded-file';
    format.dispatchEvent(new dom.window.Event('change'));
    const apply = [...document.querySelectorAll('button')].find(item => item.textContent === 'Apply')!;
    assert.equal(apply.disabled, true);
    [...document.querySelectorAll('button')].find(item => item.textContent === 'Check Changes')!.click();
    await until(() => !apply.disabled);
    (view.element as HTMLFormElement).requestSubmit();
    await until(() => loads === 1);
    const {archive, project} = await readBack(current);
    assert.equal(project.turboWarpPlusProject.includeUnusedExtensions, true);
    assert.equal((await listProjectExtensions(archive, project))[0].format, 'embedded-file');
});

for (const recoveryCurrent of [true, false]) {
    test(recoveryCurrent ? 'failed restoration offers the pre-update SB3 after the extension form closes' :
        'failed restoration does not cover the replacement project', async t => {
        const dom = openPage('https://workbench.test/editor.html?twPlusOpenTab=1');
        t.after(() => dom.window.close());
        const {document} = dom.window;
        dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
        let current = await legacySb3();
        const snapshot = await legacySb3(undefined, 901);
        let recovery: Blob | undefined;
        let filename: string | undefined;
        let restorationFailed = false;
        t.mock.method(URL, 'createObjectURL', (blob: Blob) => { recovery = blob; return 'blob:recovery'; });
        t.mock.method(dom.window.HTMLAnchorElement.prototype, 'click', function (this: HTMLAnchorElement) {
            filename = this.download;
        });
        const updates = createExtensionUpdates({zip: JSZip as any, snapshot: async () => current, projectKey: () => 1,
            collectPendingEdits: async () => {current = snapshot;},
            authoring: {
                async apply(_request, _options, prepare, original) {
                    const bytes = await original();
                    await prepare(bytes);
                    view.dispose();
                    view.element.remove();
                    restorationFailed = true;
                    throw Object.assign(new Error('restore failed'), {code: 'PROJECT_RECOVERY_REQUIRED',
                        originalProject: bytes, isRecoveryCurrent: () => recoveryCurrent});
                }
            }});
        const view = renderExtensionUpdateForm(document as any, 'en', () => {}, updates);
        document.body.append(view.element);
        const until = async (condition: () => boolean) => {
            for (let attempt = 0; attempt < 200 && !condition(); attempt++) await new Promise(resolve => setTimeout(resolve, 5));
            assert.ok(condition());
        };
        const button = (label: string) => [...document.querySelectorAll('button')].find(item => item.textContent === label);
        await until(() => Boolean(button('Check Changes') && !button('Check Changes')!.disabled));
        const format = document.getElementById(`extension-format-${id}`) as HTMLSelectElement;
        format.value = 'embedded-file';
        button('Check Changes')!.click();
        await until(() => !button('Apply')!.disabled);
        (view.element as HTMLFormElement).requestSubmit();
        await until(() => restorationFailed);
        if (!recoveryCurrent) {
            assert.equal(document.querySelector('[data-testid="project-load-failure"]'), null);
            return;
        }
        await until(() => Boolean(button('Download the pre-update SB3')));
        assert.equal(view.element.isConnected, false);
        for (const label of ['Go back', 'Return to confirmation', 'Close this tab']) {
            assert.equal(button(label)?.hidden, true);
        }
        button('Download the pre-update SB3')!.click();
        assert.equal(filename, 'project-before-extension-update.sb3');
        assert.deepEqual(new Uint8Array(await recovery!.arrayBuffer()), snapshot);
    });
}

test('Project Properties opens the extensions screen when the host offers it', async t => {
    const dom = openPage();
    t.after(() => dom.window.close());
    const {document} = dom.window;
    (dom.window.HTMLDialogElement.prototype as any).showModal = function () { this.open = true; };
    const {createProjectDialogs} = createProjectDialogService({styles: {dialog: 'd', preview: 'p'},
        snackbarStyles: {snackbar: 's'}});
    const properties = {snapshot: () => ({readOnly: false, loading: false}), subscribe: () => () => {},
        loadState: () => ({phase: 'loaded', sequence: 1}), projectFormatStatus: () => undefined};
    const dialogs = createProjectDialogs(document, properties, null, null, {locale: 'en'});
    let opened = 0;
    dialogs.showProperties('en', {uri: 'https://example.test/a.sb3', apply: async () => {}}, {openExtensions: () => { opened++; }});
    const extensions = document.querySelector<HTMLButtonElement>('[data-testid="project-properties-extensions"]')!;
    assert.equal(extensions.textContent, 'Extensions…');
    extensions.click();
    assert.equal(opened, 1);
    dialogs.dispose();
    dialogs.showProperties('en', {uri: 'https://example.test/a.sb3', apply: async () => {}});
    assert.equal(document.querySelector('[data-testid="project-properties-extensions"]'), null);
});

/** Opens the extensions screen on a project that loads Sample from an ordinary address. */
async function openAddress(t, url: string) {
    const dom = openPage();
    t.after(() => dom.window.close());
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify({targets: [], meta: {semver: '3.0.0'}, extensions: [id], extensionURLs: {[id]: url}}));
    const project = await zip.generateAsync({type: 'uint8array'});
    const loaded: Uint8Array[] = [];
    const updates = createExtensionUpdates({
        authoring: fakeAuthoring(bytes => { loaded.push(bytes); }), zip: JSZip as any, snapshot: async () => project, projectKey: () => 1,
        fetch: (async (address: string) => {
            const version = /@(\d+\.\d+\.\d+)\//u.exec(address)?.[1];
            return version ? new Response(bundleOf(version)) : new Response('', {status: 404});
        }) as typeof fetch,
        resolve: async reference => published(reference.endsWith('@latest') ? '1.1.0' : reference.slice(reference.lastIndexOf('@') + 1))
    });
    const {document} = dom.window;
    const view = renderExtensionUpdateForm(document as any, 'en', () => {}, updates);
    t.after(() => view.dispose());
    document.body.append(view.element);
    const until = async (condition: () => boolean) => {
        for (let attempt = 0; attempt < 400 && !condition(); attempt++) await new Promise(resolve => setTimeout(resolve, 5));
        assert.ok(condition());
    };
    await until(() => document.querySelector(`#extension-version-${id}`) !== null);
    const button = (name: string) => [...document.querySelectorAll('button')].find(item => item.textContent === name)!;
    return {dom, document, view, loaded, until, button};
}

test('an extension loaded from an ordinary address is listed, described and updated', async t => {
    const {dom, document, loaded, until, button, view} = await openAddress(t,
        `https://cdn.jsdelivr.net/npm/${packageName}@1.0.0/dist/sample.js`);
    const text = document.body.textContent!;
    assert.doesNotMatch(text, /No extensions in use/);
    assert.match(text, /Sample/, 'the name comes from the code at the address');
    assert.match(text, /1\.0\.0/, 'the version comes from the address');
    assert.match(text, /content not pinned/);
    const version = document.querySelector<HTMLSelectElement>(`#extension-version-${id}`)!;
    const reference = document.querySelector<HTMLInputElement>(`#extension-reference-${id}`)!;
    const choose = (value: string) => { version.value = value; version.dispatchEvent(new dom.window.Event('change')); };
    choose('latest');
    assert.equal(reference.value, packageName, 'the source the address names is filled in');
    choose('keep');
    assert.equal(reference.value, '');
    choose('latest');
    button('Check Changes').click();
    await until(() => !button('Apply').disabled);
    assert.match(document.querySelector('[data-extension-plan]')!.textContent!, /1\.0\.0 → 1\.1\.0/);
    (view.element as HTMLFormElement).requestSubmit();
    await until(() => loaded.length === 1);
    const {archive, project} = await readBack(loaded[0]);
    assert.equal((await listProjectExtensions(archive, project))[0].version, '1.1.0');
});

test('an extension whose address cannot be read is still listed', async t => {
    const {document} = await openAddress(t, 'https://example.test/gone.js');
    assert.match(document.body.textContent!, /The code could not be read/);
    assert.match(document.body.textContent!, /Unknown version/);
});

test('another build of an extension is replaced only when the address of the code to install is given', async t => {
    const {dom, document, loaded, until, button} = await openAddress(t,
        `https://cdn.jsdelivr.net/npm/${packageName}@1.0.0/dist/sample.startup-flags.js`);
    const version = document.querySelector<HTMLSelectElement>(`#extension-version-${id}`)!;
    version.value = 'latest';
    version.dispatchEvent(new dom.window.Event('change'));
    const plan = () => document.querySelector('[data-extension-plan]')!;
    const note = () => plan().querySelector('[data-code=VARIANT_REPLACED]');
    button('Check Changes').click();
    await until(() => note() !== null);
    assert.equal(note()!.getAttribute('data-severity'), 'error');
    assert.match(note()!.textContent!, /sample\.startup-flags\.js/, 'the file in use is named');
    assert.equal(button('Apply').disabled, true);
    const url = document.querySelector<HTMLInputElement>(`#extension-url-${id}`)!;
    url.value = `https://cdn.jsdelivr.net/npm/${packageName}@1.1.0/dist/sample.js`;
    url.dispatchEvent(new dom.window.Event('input'));
    button('Check Changes').click();
    await until(() => !button('Apply').disabled);
    assert.equal(note()!.getAttribute('data-severity'), 'warning');
    assert.equal(loaded.length, 0);
});

test('the palette setting works without extension rows and keeps the legacy state until Apply', async t => {
    const dom = openPage();
    t.after(() => dom.window.close());
    const {document} = dom.window;
    const applied: boolean[] = [];
    for (const current of [undefined, false, true]) {
        const view = renderExtensionUpdateForm(document, 'ja', () => {}, {list: async () => []} as any,
            {inclusion: {current, apply(value) { applied.push(value); }}});
        document.body.append(view.element);
        await Promise.resolve();
        const input = view.element.querySelector<HTMLInputElement>('[data-testid="include-unused-extensions"]')!;
        const submit = view.element.querySelector<HTMLButtonElement>('button[type="submit"]')!;
        assert.equal(input.indeterminate, current === undefined);
        assert.equal(input.checked, current === true);
        assert.equal(submit.disabled, true);
        assert.match(view.element.textContent, /パレットに追加しただけ/);
        const before = applied.length;
        input.click();
        if (current === undefined) input.click();
        assert.equal(input.indeterminate, false);
        assert.equal(submit.disabled, false);
        assert.equal(applied.length, before);
        submit.click();
        assert.equal(applied.length, before + 1);
        view.dispose();
        view.element.remove();
    }
    assert.deepEqual(applied, [false, true, false]);
});
