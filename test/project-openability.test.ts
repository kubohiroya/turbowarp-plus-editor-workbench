// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test, type TestContext} from 'node:test';
import JSZip from '@turbowarp/jszip';
import {JSDOM} from 'jsdom';
import {blockedEnvironments, createOpenabilityMemory, environmentCauses, inspectProjectOpenability, renderOpenabilityView}
    from '../dist/project-openability.js';
import {readConversionNotes} from '@kubohiroya/turbowarp-plus-editor-code-views/conversion-notes';
import {notesOf, shownEnvironment} from '../dist/environment-notes.js';
import {connectNoteSearchOpener} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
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
        [['plus', 'true'], ['html', 'true'], ['packager', 'false'], ['turbowarp', 'false'], ['scratch', 'false']]);
    assert.equal(both.querySelector('b'), null);
    assert.match(both.textContent!, /<b>Mine<\/b>（1個）/);
    both.querySelector<HTMLButtonElement>('li button')!.click();
    assert.equal(changes, 1);
    const allowed = view(project(['mine_go'], {extensionURLs: {mine: 'data:,'}}), 'en');
    assert.equal(allowed.querySelector('li button'), null);
    assert.match(allowed.querySelector('[data-environment="turbowarp"]')!.textContent!, /opens.*has to allow/);
});

test('the HTML each Packager makes is told apart by the kind of extension', t => {
    const {window} = new JSDOM('<body></body>');
    t.after(() => window.close());
    const url = {mine: 'https://example.test/x.js'}, data = {mine: 'data:,'};
    const pinned = {turboWarpPlus: {schemaVersion: 1, extensions: [{id: 'mine'}]}};
    const view = (value: object, locale = 'ja') => renderOpenabilityView(window.document, locale, inspectProjectOpenability(value),
        () => {}, {changeFormats() {}, isIncluded: id => id === 'plusstage'});
    const cases: [string, object, string, string][] = [
        ['core blocks only', project(['motion_movesteps']), 'true', 'true'],
        ['data in the project', project(['mine_go'], {extensionURLs: data}), 'true', 'true'],
        ['web address', project(['mine_go'], {extensionURLs: url}), 'true', 'true'],
        ['no address', project(['mine_go'], pinned), 'true', 'false'],
        ['pinned, with data', project(['mine_go'], {...pinned, extensionURLs: data}), 'true', 'true'],
        ['included only', project(['plusstage_width']), 'true', 'false'],
        ['included and custom', project(['mine_go', 'plusstage_width'], {extensionURLs: data}), 'true', 'false'],
        ['included and pinned', project(['mine_go', 'plusstage_width'], {...pinned, extensionURLs: data}), 'true', 'false'],
        ['pinned and custom', project(['mine_go', 'other_go'], {...pinned, extensionURLs: {...data, other: 'data:,'}}), 'true', 'true'],
        // Listed for a stage setting, with none of its blocks: the standard Packager starts it.
        ['included, listed only', project(['mine_go'], {extensionURLs: data, extensions: ['mine', 'plusstage']}), 'true', 'true']
    ];
    for (const [name, value, html, packager] of cases) {
        const opens = (environment: string) => view(value).querySelector<HTMLElement>(`[data-environment="${environment}"]`)!.dataset.opens;
        assert.deepEqual([opens('html'), opens('packager')], [html, packager], name);
    }
    // Only storing helps with a catalog extension, and never with one of the editor's own.
    const row = (value: object, environment: string, locale?: string) => view(value, locale).querySelector(`[data-environment="${environment}"]`)!;
    assert.match(row(cases[3][1], 'packager').textContent!, /格納方式を変える…/);
    for (const environment of ['packager', 'turbowarp']) {
        assert.match(row(cases[5][1], environment).textContent!, /plusstage（1個）。格納方式を変えても開けません/);
        assert.doesNotMatch(row(cases[5][1], environment).textContent!, /格納方式を変える…/);
    }
    // Export… puts custom extensions into the HTML itself only beside the editor's own or pinned ones.
    assert.match(row(cases[6][1], 'html').textContent!, /書き出すときに取得.*mine（1個）/);
    assert.match(row(cases[8][1], 'html', 'en').textContent!, /fetches these custom extensions.*other \(1\)/);
    for (const index of [1, 4, 5]) assert.doesNotMatch(row(cases[index][1], 'html').textContent!, /取得/);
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
    // The code area reads the notes of blocks from the runtime.
    const cat = {id: 'cat', isOriginal: true, blocks: {_blocks: {go: {opcode: 'mine_go'}, menu: {opcode: 'mine_menu_names', shadow: true}, move: {opcode: 'motion_movesteps'}}}};
    const runtime = Object.assign(new EventEmitter(), {getTargetForStage: () => stage, getTargetById: (id: string) => id === 'cat' ? cat : undefined,
        targets: [cat], _blockInfo: [{id: 'mine', name: 'My Extension'}]});
    const vm: any = Object.assign(new EventEmitter(), {
        loadProject: async (input: object) => { json = input; }, toJSON: () => JSON.stringify(json),
        runtime,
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
    return {vm, tools, document, errors, listed: () => [...notesOf(runtime, cat, 'ja', 'environment')],
        notes: (locale = 'ja') => readConversionNotes(runtime, cat as any, locale, ['environment']).map(({blockId, message}) => [blockId, message]),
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

test('an extension from a web address that needs no sandbox here may not open in TurboWarp', t => {
    const {window} = new JSDOM('<body></body>');
    t.after(() => window.close());
    const web = inspectProjectOpenability(project(['mine_go'], {extensionURLs: {mine: 'https://example.com/mine.js'}}));
    const data = inspectProjectOpenability(project(['mine_go'], {extensionURLs: {mine: 'data:,'}}));
    assert.deepEqual([web.sandboxed, data.sandboxed], [[{id: 'mine', uses: 1}], []]);
    const causes = (value: typeof web, unsandboxed: boolean) => [...environmentCauses(value, 'turbowarp', () => unsandboxed)];
    assert.deepEqual([causes(web, true), causes(web, false), causes(data, true)], [[['mine', 'caution']], [], []]);
    assert.deepEqual([...environmentCauses(data, 'scratch')], [['mine', 'problem']]);
    const row = (value: typeof web, unsandboxed: boolean) => renderOpenabilityView(window.document, 'ja', value, () => {},
        {changeFormats() {}, runsUnsandboxed: () => unsandboxed}).querySelector<HTMLElement>('[data-environment="turbowarp"]')!;
    assert.deepEqual([row(web, true).dataset.opens, row(web, false).dataset.opens, row(data, true).dataset.opens], ['maybe', 'true', 'true']);
    assert.match(row(web, true).textContent!, /開けないことがある.*サンドボックスの中.*作品 JSON 内のデータ.*格納方式を変える/s);
});

test('blocks are marked for the environment that is picked, and listed in the search', async t => {
    const context = await editor(t, ['mine_go']);
    const {runtime} = context.vm;
    const events: string[] = [];
    runtime.on('TW_PLUS_BLOCK_NOTES_CHANGED', () => events.push('changed'));
    t.after(connectNoteSearchOpener(runtime, reason => events.push(reason)));
    const actions: any = context.tools.projectFileActions(context.vm, 'ja', {canSave: true} as any, () => {});
    const press = async (environment: string, name: string) => {
        await actions.openability();
        const row = [...context.document.querySelectorAll(`[data-environment="${environment}"]`)].at(-1)!;
        [...row.querySelectorAll('button')].find(({textContent}) => textContent === name)!.click();
    };
    assert.deepEqual(context.notes(), []);
    await press('turbowarp', '使えないブロックを探す');
    assert.deepEqual(events, ['changed', 'environment']);
    assert.match(context.notes()[0][1], /標準のTurboWarpでは使えません。機能拡張「My Extension」/);
    assert.equal(context.notes().length, 1);
    assert.deepEqual(context.listed(), [['go', 'My Extension']]);
    await press('scratch', '使えないブロックを探す');
    assert.match(context.notes('en')[0][1], /official Scratch.*“My Extension”/);
    await press('scratch', 'ブロックの印を消す');
    assert.deepEqual([context.notes(), shownEnvironment(runtime)], [[], undefined]);

    // Storing the extension in a form TurboWarp reads takes the marks away with the next save.
    await press('turbowarp', '使えないブロックを探す');
    await context.vm.loadProject({...JSON.parse(context.vm.toJSON()), extensionURLs: {mine: 'data:,'}});
    await context.download();
    assert.deepEqual([context.notes(), shownEnvironment(runtime)], [[], undefined]);
    // So does another project.
    await press('scratch', '使えないブロックを探す');
    runtime.emit('PROJECT_LOADED');
    assert.equal(shownEnvironment(runtime), undefined);
});
