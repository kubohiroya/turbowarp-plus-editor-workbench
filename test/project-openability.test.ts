// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test, type TestContext} from 'node:test';
import JSZip from '@turbowarp/jszip';
import {JSDOM} from 'jsdom';
import {blockedEnvironments, createOpenabilityMemory, inspectProjectOpenability, renderOpenabilityView}
    from '../dist/project-openability.js';
import {connectProjectSave} from '../dist/project-save-connection.js';
import {createProjectDialogService} from '../dist/project-tools/dialog.js';
import {createProjectTools} from '../dist/project-tools/integration.js';
import {createProjectProperties} from '../dist/project-tools/properties.js';

const project = (opcodes: string[], extra: object = {}) => ({targets: [{isStage: true, name: 'Stage',
    blocks: Object.fromEntries(opcodes.map((opcode, index) => [`b${index}`, {opcode}]))}], ...extra});
const blocked = (value: object) => blockedEnvironments(inspectProjectOpenability(value));

test('core blocks and the extensions both editors have open everywhere', () => {
    assert.deepEqual(blocked(project(['event_whenflagclicked', 'procedures_call', 'argument_reporter_boolean',
        'math_number', 'note', 'pen_clear', 'music_playDrumForBeats', 'videoSensing_videoOn'])), []);
    // A top-level variable is an array, and an extension no block uses is not loaded.
    assert.deepEqual(blocked({targets: [{blocks: {a: [12, 'score', 'id', 0, 0]}}], extensions: ['unused']}), []);
});

test('an extension without an address opens in neither, and one with an address in TurboWarp only', () => {
    const without = inspectProjectOpenability(project(['mine_go', 'mine_go'], {monitors: [{opcode: 'mine_value'}]}));
    assert.deepEqual(without.blocked, {scratch: [{id: 'mine', uses: 3}], turbowarp: [{id: 'mine', uses: 3}]});
    const withData = inspectProjectOpenability(project(['mine_go'], {extensionURLs: {mine: 'data:application/javascript,1'}}));
    assert.deepEqual(blockedEnvironments(withData), ['scratch']);
    assert.deepEqual(withData.permission, [{id: 'mine', uses: 1}]);
    const trusted = inspectProjectOpenability(project(['fetch_get'],
        {extensionURLs: {fetch: 'https://extensions.turbowarp.org/fetch.js'}}));
    assert.deepEqual(trusted.permission, []);
    assert.deepEqual(blockedEnvironments(trusted), ['scratch']);
});

test('extensions built into only one of them are told apart', () => {
    assert.deepEqual(blocked(project(['tw_getLastKeyPressed'])), ['scratch']);
    assert.deepEqual(blocked(project(['faceSensing_goToPart'])), []);
    assert.throws(() => inspectProjectOpenability({}), TypeError);
    assert.throws(() => inspectProjectOpenability(null), TypeError);
});

test('a project is reported once, again only for a new environment, and never once silenced', () => {
    const values = new Map<string, string>();
    const storage = {getItem: (key: string) => values.get(key) ?? null, setItem(key: string, value: string) { values.set(key, value); }};
    const memory = createOpenabilityMemory(storage);
    assert.equal(memory.shouldTell('a', ['scratch']), true);
    assert.equal(memory.shouldTell('a', ['scratch']), false);
    // Another visit reads what this one stored.
    assert.equal(createOpenabilityMemory(storage).shouldTell('a', ['scratch']), false);
    assert.equal(memory.shouldTell('a', ['scratch', 'turbowarp']), true);
    memory.silence('b');
    assert.equal(memory.shouldTell('b', ['scratch', 'turbowarp']), false);
    for (let index = 0; index < 250; index++) memory.shouldTell(`p${index}`, ['scratch']);
    assert.equal(JSON.parse([...values.values()][0]).length, 200);
    const refusing = createOpenabilityMemory({getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }});
    assert.equal(refusing.shouldTell('a', ['scratch']), true);
    assert.equal(refusing.shouldTell('a', ['scratch']), false);
    values.set([...values.keys()][0], '{broken');
    assert.equal(createOpenabilityMemory(storage).shouldTell('z', ['scratch']), true);
});

test('the view names extensions as text and offers to change their stored form only when that helps', t => {
    const {window} = new JSDOM('<body></body>');
    t.after(() => window.close());
    let changes = 0;
    const view = (value: object, locale = 'ja') => renderOpenabilityView(window.document, locale,
        inspectProjectOpenability(value), () => {}, {nameOf: () => '<b>Mine</b>', changeFormats: () => { changes++; }});
    const both = view(project(['mine_go']));
    assert.deepEqual([...both.querySelectorAll('li')].map(({dataset}) => [dataset.environment, dataset.opens]),
        [['plus', 'true'], ['html', 'true'], ['turbowarp', 'false'], ['scratch', 'false']]);
    assert.equal(both.querySelector('b'), null);
    assert.match(both.textContent!, /<b>Mine<\/b>（1個）/);
    both.querySelector<HTMLButtonElement>('li button')!.click();
    assert.equal(changes, 1);
    const allowed = view(project(['mine_go'], {extensionURLs: {mine: 'data:,'}}), 'en');
    assert.equal(allowed.querySelector('li button'), null);
    assert.match(allowed.querySelector('[data-environment="turbowarp"]')!.textContent!, /opens.*has to allow/);
});

/** The project tools over a VM that saves real ZIPs, wired to the save component as the editor does. */
async function editor(t: TestContext, opcodes: string[]) {
    const dom = new JSDOM('<body></body>', {url: 'https://workbench.test'});
    const {document} = dom.window;
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', {value: document, configurable: true, writable: true});
    let json: object = project(opcodes);
    const stage = {};
    const vm: any = Object.assign(new EventEmitter(), {
        loadProject: async (input: object) => { json = input; }, toJSON: () => JSON.stringify(json),
        runtime: {getTargetForStage: () => stage, _blockInfo: [{id: 'mine', name: 'My Extension'}]},
        _saveProjectZip() { return new JSZip().file('project.json', this.toJSON()); },
        saveProjectSb3() { return this._saveProjectZip().generateAsync({type: 'uint8array'}); },
        saveProjectSb3Stream() { return this._saveProjectZip().generateInternalStream({type: 'uint8array'}); }
    });
    const tools = createProjectTools({
        installEditorExtensionHost: () => ({enabled: true, dispose() {}}),
        installProjectProperties: createProjectProperties({beginProjectArchiveRead: () => undefined,
            projectSerializationOptions: () => undefined}),
        ...createProjectDialogService({snackbarStyles: {snackbar: 'test-snackbar'}}),
        editorProjectArchives: {}, projectToolsEnabled: true, manualProjectURIEnabled: false,
        readStartupFlags: () => ({saveWorkspace: false}), projectLoadState: () => undefined
    });
    const host = tools.installProjectToolsHost(vm, {document, locale: 'ja'});
    await vm.loadProject(json);
    t.after(async () => {
        await host.dispose();
        dom.window.close();
        if (previous) Object.defineProperty(globalThis, 'document', previous);
        else Reflect.deleteProperty(globalThis, 'document');
    });
    const errors: unknown[] = [];
    let failing = false;
    const component: any = {
        props: {vm, canSaveProject: true, projectFilename: 'game.sb3', onSetFileHandle() {}, onSetProjectTitle() {},
            onShowSaveSuccessAlert() {}},
        startedSaving() {}, finishedSaving() {}, handleSaveError: (error: unknown) => errors.push(error),
        async saveToHandle(handle: any) {
            const writable = await handle.createWritable();
            this.props.vm.saveProjectSb3Stream();
            await writable.write('x');
            await writable.close();
            this.finishedSaving();
        }
    };
    let reports: Promise<void>[] = [];
    const save = connectProjectSave(component, () => { if (failing) throw new Error('disk full'); }, {document,
        prepare: tools.prepareProjectSb3Save as any,
        saved: (target, value) => { reports.push(tools.projectSb3Saved(target, value)); }});
    const settle = async () => { await Promise.all(reports); reports = []; };
    const file: any = {createWritable: async () => ({async write() {}, async close() {}, async abort() {}})};
    return {vm, tools, document, errors,
        fail: () => { failing = true; },
        async download() { await save.downloadProject(); await settle(); },
        async write() { await save.saveToHandle(file); await settle(); },
        notice: () => document.querySelector('[data-testid="project-notice-snackbar"]'),
        button: (name: string) => [...document.querySelectorAll('button')].find(({textContent}) => textContent === name)!};
}

test('saving says once where the project does not open, and leaves the VM as it was', async t => {
    const context = await editor(t, ['mine_go']);
    const makeZip = context.vm._saveProjectZip;
    await context.download();
    assert.match(context.notice()!.textContent!, /保存しました。この作品は、本家Scratchと標準のTurboWarpでは開けません。/);
    assert.equal(context.vm._saveProjectZip, makeZip);
    context.button('くわしく').click();
    assert.equal(context.notice(), null);
    assert.match(context.document.querySelector('[data-testid="project-openability"]')!.textContent!, /My Extension（1個）/);
    await context.write();
    assert.equal(context.notice(), null);
    assert.deepEqual(context.errors, []);
});

test('a file on the device is reported too, and a silenced project stays silent when it is opened again', async t => {
    const context = await editor(t, ['tw_getLastKeyPressed']);
    await context.write();
    assert.match(context.notice()!.textContent!, /本家Scratchでは開けません/);
    context.button('この作品では出さない').click();
    await context.vm.loadProject({...JSON.parse(context.vm.toJSON()), ...project(['tw_getLastKeyPressed'])});
    await context.write();
    assert.equal(context.notice(), null);
});

test('nothing is said for a project that opens everywhere, or for a save that failed', async t => {
    const context = await editor(t, ['pen_clear']);
    await context.download();
    assert.equal(context.notice(), null);
    await context.vm.loadProject(project(['mine_go']));
    context.fail();
    await context.download();
    assert.equal(context.notice(), null);
    assert.equal(context.errors.length, 1);
});

test('a project that cannot be read does not fail its save', async t => {
    const context = await editor(t, ['mine_go']);
    t.mock.method(console, 'warn', () => {});
    context.vm._saveProjectZip = () => new JSZip().file('project.json', 'not JSON');
    await context.download();
    assert.equal(context.notice(), null);
    assert.deepEqual(context.errors, []);
});

test('the file menu opens the same details at any time', async t => {
    const context = await editor(t, ['pen_clear', 'mine_go']);
    const actions: any = context.tools.projectFileActions(context.vm, 'en', {canSave: true} as any, () => {});
    await actions.openability();
    const view = context.document.querySelector('[data-testid="project-openability"]')!;
    assert.match(view.querySelector('[data-environment="scratch"]')!.textContent!, /does not open.*My Extension \(1\)/);
});
