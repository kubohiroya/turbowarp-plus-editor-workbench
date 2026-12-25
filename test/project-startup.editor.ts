// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import JSZip from '@turbowarp/jszip';
import {chromium, expect} from '@playwright/test';

test('the real Editor honors startup modes, runs once, and leaves failed or disabled starts stopped', {
    skip: !process.env.STARTUP_EDITOR_URL, timeout: 180000
}, async t => {
    for (const flag of ['E2E_HEADED', 'E2E_NATIVE', 'TW_PLUS_NATIVE_INPUT']) assert.notEqual(process.env[flag], '1');
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><rect width="480" height="360" fill="white"/></svg>';
    const assetId = createHash('md5').update(svg).digest('hex');
    const project = {targets: [{isStage: true, name: 'Stage', variables: {counter: ['Runs', 0]}, lists: {}, broadcasts: {},
        blocks: {
            flag: {opcode: 'event_whenflagclicked', next: 'increment', parent: null, inputs: {}, fields: {},
                shadow: false, topLevel: true, x: 30, y: 30},
            increment: {opcode: 'data_changevariableby', next: null, parent: 'flag',
                inputs: {VALUE: [1, [4, '1']]}, fields: {VARIABLE: ['Runs', 'counter']}, shadow: false, topLevel: false}
        }, comments: {}, currentCostume: 0, costumes: [{assetId, md5ext: assetId + '.svg', dataFormat: 'svg',
            name: 'Background', bitmapResolution: 1, rotationCenterX: 240, rotationCenterY: 180}],
        sounds: [], volume: 100, layerOrder: 0, tempo: 60, videoTransparency: 50, videoState: 'off'}],
        monitors: [], extensions: [], meta: {semver: '3.0.0', vm: '0.2.0', agent: 'Workbench startup test'}};
    const zip = new JSZip(); zip.file('project.json', JSON.stringify(project)); zip.file(assetId + '.svg', svg);
    const bytes = await zip.generateAsync({type: 'nodebuffer'});
    const browser = await chromium.launch({headless: true, args: ['--enable-unsafe-swiftshader',
        ...(process.platform === 'darwin' ? ['--single-process', '--no-zygote', '--disable-crash-reporter'] : [])]});
    const context = await browser.newContext({viewport: {width: 1500, height: 1000}});
    let page = await context.newPage(); page.setDefaultTimeout(20000);
    const errors: string[] = [], expectedErrors: string[] = [], results: any[] = [];
    let expectingDownloadFailure = false;
    const pageError = (error: Error) => {
        if (expectingDownloadFailure && error.message === 'Request returned status 404') expectedErrors.push(error.message);
        else errors.push(error.message);
    };
    page.on('pageerror', pageError);
    await context.addInitScript(() => {
        if (!new URL(location.href).searchParams.has('testStopBeforeAutoplay')) return;
        let store: any;
        Object.defineProperty(window, 'ReduxStore', {configurable: true, get: () => store, set(value) {
            store = value;
            let stopped = false;
            const unsubscribe = store.subscribe(() => {
                if (stopped || !store.getState().scratchGui.projectState.loadingState.startsWith('SHOWING_')) return;
                stopped = true; unsubscribe();
                // Deliver the same VM operation as Stop after all ready-state subscribers, before the next paint.
                queueMicrotask(() => {(window as any).vm.stopAll(); (window as any).startupTestStopped = true;});
            });
        }});
    });
    t.after(async () => {
        if (process.env.STARTUP_EVIDENCE_DIR) {
            await mkdir(process.env.STARTUP_EVIDENCE_DIR, {recursive: true});
            await writeFile(path.join(process.env.STARTUP_EVIDENCE_DIR, 'startup-results.json'), JSON.stringify({results, errors, expectedErrors}, null, 2));
            await page.screenshot({path: path.join(process.env.STARTUP_EVIDENCE_DIR, 'startup-final.png')}).catch(() => {});
        }
        await browser.close();
    });
    await context.route('**/startup-fixture.sb3', route => route.fulfill({contentType: 'application/zip', body: bytes}));
    await context.route('**/startup-failed.sb3', route => route.fulfill({status: 404, body: 'Missing project'}));
    const base = new URL(process.env.STARTUP_EDITOR_URL!);
    const fixture = new URL('startup-fixture.sb3', base).href;
    const counter = () => page.evaluate(() => (window as any).vm?.runtime.getTargetForStage()?.variables.counter?.value);
    const open = async (query: Record<string, string>, projectURL = fixture) => {
        const url = new URL(base); url.searchParams.set('project_url', projectURL); url.searchParams.set('lang', 'en');
        for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
        await page.goto(url.href, {waitUntil: 'domcontentloaded'});
    };
    const ready = () => page.waitForFunction(() => (window as any).vm?.runtime.getTargetForStage()?.variables.counter &&
        (window as any).ReduxStore?.getState().scratchGui.projectState.loadingState.startsWith('SHOWING_'));
    for (const screen of ['editor', 'player', 'fullscreen']) {
        await open({autoplay: '1', screen}); await ready();
        await expect.poll(counter).toBe(1);
        const mode = await page.evaluate(() => (window as any).ReduxStore.getState().scratchGui.mode);
        assert.equal(mode.isPlayerOnly, screen === 'player');
        assert.equal(mode.isFullScreen, screen === 'fullscreen');
        await page.evaluate(() => (window as any).vm.stopAll());
        await page.waitForTimeout(100); assert.equal(await counter(), 1);
        results.push({screen, runs: await counter(), mode});
    }
    const embed = new URL('embed.html', base);
    embed.searchParams.set('project_url', fixture); embed.searchParams.set('autoplay', '1');
    embed.searchParams.set('screen', 'fullscreen');
    await page.goto(embed.href, {waitUntil: 'domcontentloaded'}); await ready();
    await expect.poll(counter).toBe(1); await page.waitForTimeout(150);
    assert.equal(await counter(), 1);
    assert.equal(await page.evaluate(() => (window as any).ReduxStore.getState().scratchGui.mode.isEmbedded), true);
    results.push({embedRuns: 1});
    await open({autoplay: '1', testStopBeforeAutoplay: '1'}); await ready();
    await page.waitForFunction(() => (window as any).startupTestStopped === true);
    await page.waitForTimeout(150); assert.equal(await counter(), 0);
    results.push({stopBeforeAutoplayRuns: 0});
    for (const query of [{}, {autoplay: '0'}, {autoplay: 'invalid'}]) {
        await open(query); await ready(); await page.waitForTimeout(150);
        assert.equal(await counter(), 0); results.push({query, runs: 0});
    }
    await context.route('https://other.example/**', route => route.fulfill({contentType: 'application/zip', body: bytes,
        headers: {'access-control-allow-origin': '*'}}));
    for (const screen of ['editor', 'player']) {
        await open({autoplay: '1', screen}, 'https://other.example/a.sb3'); await ready();
        await expect(page.getByTestId('project-notice-snackbar')).toContainText('other.example');
        assert.equal(await counter(), 0); results.push({outside: screen, runs: 0});
    }
    // The viewer still starts it with the green flag.
    await page.locator('img[class*="green-flag_green-flag"], [data-testid="green-flag"]').first().click();
    await expect.poll(counter).toBe(1);
    for (const value of ['', '1', '0']) {
        embed.searchParams.set('project_url', 'https://other.example/a.sb3'); embed.searchParams.set('autoplay', value);
        await page.goto(embed.href, {waitUntil: 'domcontentloaded'}); await ready(); await page.waitForTimeout(500);
        assert.equal(await counter(), 0);
        await page.locator('[class*="green-flag-overlay"] img').click();
        await expect.poll(counter).toBe(1);
        results.push({outsideEmbed: value, runs: 0, afterClick: 1});
    }
    await open({autoplay: '1'}); await ready(); await expect.poll(counter).toBe(1);
    await page.evaluate(async url => {
        const vm = (window as any).vm; vm.stopAll(); await vm.loadProject(await (await fetch(url)).arrayBuffer());
    }, fixture);
    await page.waitForTimeout(150); assert.equal(await counter(), 0);
    results.push({replacementRuns: 0});
    expectingDownloadFailure = true;
    await open({autoplay: '1'}, new URL('startup-failed.sb3', base).href);
    await page.waitForFunction(() => (window as any).ReduxStore?.getState().scratchGui.projectState.loadingState === 'ERROR');
    await page.evaluate(async url => {
        const vm = (window as any).vm; await vm.loadProject(await (await fetch(url)).arrayBuffer());
        (window as any).ReduxStore.dispatch({type: 'scratch-gui/project-state/RETURN_TO_SHOWING'});
    }, fixture);
    await page.waitForTimeout(150); assert.equal(await counter(), 0);
    results.push({downloadFailureReplacementRuns: 0});
    expectingDownloadFailure = false;
    if (process.env.STARTUP_TUTORIAL_SB3) {
        // Cancellation returns to a previous usable page; use a fresh tab to observe its stopped state.
        await page.close(); page = await context.newPage(); page.setDefaultTimeout(20000); page.on('pageerror', pageError);
        // Exercise rejection with a separate unlisted fixture, independent of the official tutorial.
        const unlisted = await JSZip.loadAsync(bytes);
        const stage = project.targets[0];
        const blocks = {...stage.blocks, fixture: {opcode: 'startupfixture_value', next: null, parent: null,
            inputs: {}, fields: {}, shadow: false, topLevel: true, x: 30, y: 200}};
        unlisted.file('project.json', JSON.stringify({...project, targets: [{...stage, blocks}], extensions: ['startupfixture'],
            extensionURLs: {startupfixture: 'data:text/javascript,' + encodeURIComponent(
                '// Name: Startup fixture\n// ID: startupfixture\n// Unsandboxed: required\nvoid 0;')}}));
        const unlistedBytes = await unlisted.generateAsync({type: 'nodebuffer'});
        await page.route('**/startup-unlisted.sb3', route => route.fulfill({contentType: 'application/zip', body: unlistedBytes}));
        await open({autoplay: '1', screen: 'editor', lang: 'ja'}, new URL('startup-unlisted.sb3', base).href);
        await page.getByRole('button', {name: '実行しない', exact: true}).waitFor();
        assert.equal(await page.evaluate(() => (window as any).vm.runtime.threads.length), 0);
        await page.getByRole('button', {name: '実行しない', exact: true}).click();
        await page.waitForFunction(() => (window as any).ReduxStore?.getState().scratchGui.projectState.loadingState === 'NOT_LOADED');
        await page.evaluate(async url => {
            await (window as any).vm.loadProject(await (await fetch(url)).arrayBuffer());
            (window as any).ReduxStore.dispatch({type: 'scratch-gui/project-state/RETURN_TO_SHOWING'});
        }, fixture);
        await page.waitForTimeout(150); assert.equal(await counter(), 0);
        results.push({extensionApprovalCancelledReplacementRuns: 0});
        const tutorial = await readFile(process.env.STARTUP_TUTORIAL_SB3);
        await page.route('**/startup-tutorial.sb3', route => route.fulfill({contentType: 'application/zip', body: tutorial}));
        await open({autoplay: '1', screen: 'editor', lang: 'ja'}, new URL('startup-tutorial.sb3', base).href);
        const running = page.waitForFunction(() => {
            const vm = (window as any).vm;
            return vm?.runtime?.targets.some((target: any) => target.getName() === 'Pura') &&
                vm.runtime.threads.length > 0 &&
                (window as any).ReduxStore.getState().scratchGui.projectState.loadingState.startsWith('SHOWING_');
        }, undefined, {timeout: 60000});
        await Promise.race([running, page.locator('.twextsec-review').first()
            .waitFor({state: 'attached', timeout: 60000})
            .then(() => assert.fail('Unexpected extension approval in the official tutorial'))]);
        results.push({tutorial: path.basename(process.env.STARTUP_TUTORIAL_SB3), running: true});
    }
    assert.deepEqual(errors, []);
});
