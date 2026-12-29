import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

test('folder integration uses native ports, exposes workflows, and releases its VM binding on disposal', {timeout: 30000}, async t => {
    const bundled = await build({stdin: {resolveDir: process.cwd(), contents:
        `export {createProjectFolderIntegration} from './dist/project-folder-integration.js';`},
        bundle: true, write: false, format: 'iife', globalName: 'folderTest', target: 'es2022'});
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('http://localhost:41225/**', route => route.fulfill({contentType: 'text/html', body: '<!doctype html>'}));
    await page.goto('http://localhost:41225/');
    await page.addScriptTag({content: bundled.outputFiles[0].text});
    const result = await page.evaluate(async () => {
        const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
        const vm = {runtime: {on(event, callback) {vm.on(event, callback);}, off(event, callback) {vm.off(event, callback);}, storage: {}, threads: [], isActiveThread: () => false, targets: [], getTargetForStage: () => null},
            on(event, callback) {if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event)!.add(callback);},
            off(event, callback) {listeners.get(event)?.delete(callback);}};
        let current = true;
        let host;
        let readPublication;let publicationUnbound = false;
        const noop = () => undefined;
        const integration = (window as any).folderTest.createProjectFolderIntegration({
            environment: () => ({isCurrent: () => current, isProjectDirty: () => false, isRunning: () => false,
                subscribe: () => noop, markSaved: noop, clearFileHandle: noop, setTitle: noop, getTitle: () => 'Project',
                captureHost: value => {host = value;}}),
            repository: {}, tools: {bindProjectCatalogFolder: noop, loadedProjectTitle: noop, projectSaveName: noop,
                bindAssetPublication: (_vm, read) => {readPublication = read;return () => {publicationUnbound = true;};},
                projectScreenState: noop, setProjectSaveName: noop}, versions: {available: () => false}, runSavedGenerationTests: noop
        });
        const attach = () => integration.attachProjectFolder(vm, document, false, false, 'en', async () => ({}),
            {deserializeBlocks: noop, createBlockContainer: noop});
        current = false;
        const stale = attach();
        current = true;
        const mounted = attach();
        const workflows = integration.projectFolderWorkflows(vm);
        const before = {stale: stale === null, mounted: Boolean(mounted), isRunning: host.isRunning(),
            browser: workflows?.locations?.browser, directory: integration.projectFolderDirectory(vm),
            status: document.querySelectorAll('[data-project-folder-status]').length};
        mounted?.dispose();
        return {before, released: integration.projectFolderWorkflows(vm) === undefined,
            publicationUnavailable: readPublication?.() === undefined, publicationUnbound,
            statusAfter: document.querySelectorAll('[data-project-folder-status]').length};
    });
    assert.deepEqual(result, {before: {stale: true, mounted: true, isRunning: false, browser: true,
        directory: null, status: 1}, released: true, statusAfter: 0, publicationUnavailable: true, publicationUnbound: true});
    assert.deepEqual(errors, []);
});

test('a pair work restore that fails while the folder is being bound is reported without an unhandled error', {timeout: 30000}, async t => {
    const bundled = await build({stdin: {resolveDir: process.cwd(), contents:
        `export {createProjectFolderIntegration} from './dist/project-folder-integration.js';`},
        bundle: true, write: false, format: 'iife', globalName: 'folderTest', target: 'es2022',
        plugins: [{name: 'failing-pair-restore', setup(bundle) {
            const name = '@kubohiroya/turbowarp-plus-editor-pair-programming';
            bundle.onResolve({filter: new RegExp(`^${name}$`)}, ({importer, pluginData}) =>
                pluginData === 'original' || importer === 'pair' ? undefined : {path: 'pair', namespace: 'pair'});
            // Git changing the folder while it is read makes the real restore reject like this.
            bundle.onLoad({filter: /.*/, namespace: 'pair'}, async () => {
                const {path} = await bundle.resolve(name, {resolveDir: process.cwd(), kind: 'import-statement', pluginData: 'original'});
                return {resolveDir: process.cwd(), contents: `export * from ${JSON.stringify(path)};
                    import {createPairProgrammingIntegration as create} from ${JSON.stringify(path)};
                    export const createPairProgrammingIntegration = options => {
                        const pair = create(options);
                        return pair && {...pair, async restore() {
                            globalThis.pairRestores = (globalThis.pairRestores ?? 0) + 1;
                            throw new Error('changed');
                        }};
                    };`};
            });
        }}]});
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors: string[] = [], warnings: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {if (message.type() === 'warning') warnings.push(message.text());});
    await page.route('http://localhost:41225/**', route => route.fulfill({contentType: 'text/html', body: '<!doctype html>'}));
    await page.goto('http://localhost:41225/');
    await page.addScriptTag({content: bundled.outputFiles[0].text});
    const mounted = await page.evaluate(async () => {
        const noop = () => undefined;
        const vm = {runtime: {on: noop, off: noop, storage: {}, threads: [], isActiveThread: () => false, targets: [],
            getTargetForStage: noop}, on: noop, off: noop};
        const integration = (window as any).folderTest.createProjectFolderIntegration({
            environment: () => ({isCurrent: () => true, isProjectDirty: () => false, isRunning: () => false,
                subscribe: () => noop, markSaved: noop, clearFileHandle: noop, setTitle: noop, getTitle: () => 'Project'}),
            cloudflare: {bffOrigin: 'https://bff.example.invalid', proxyOrigin: 'https://proxy.example.invalid'},
            repository: {}, tools: {bindProjectCatalogFolder: noop, loadedProjectTitle: noop, projectSaveName: noop,
                projectScreenState: noop, setProjectSaveName: noop}, versions: {available: () => false}, runSavedGenerationTests: noop
        });
        const folder = integration.attachProjectFolder(vm, document, true, false, 'en', async () => ({}),
            {deserializeBlocks: noop, createBlockContainer: noop});
        return Boolean(folder);
    });
    assert.equal(mounted, true);
    await page.waitForFunction(() => (window as any).pairRestores > 0);
    // An unhandled rejection is reported after the microtasks of the task that caused it.
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve)));
    assert.deepEqual(errors, []);
    assert.match(warnings.join('\n'), /Could not restore the pair work/u);
});
