import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

// Find Duplicate Code in a real browser: the modal frame of turbowarp-plus-editor-windows, a search that is
// held partway so its progress and Cancel can be seen, and the results in a Dockview tab of the sprite tabs.
const bundle = await build({stdin: {resolveDir: process.cwd(), contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {useSpriteTabs} from './dist/sprite-tabs.js';
    import {DuplicateCodeHost, duplicateCodeOpener} from './dist/duplicate-code.js';
    import {findDuplicateCode} from '@kubohiroya/turbowarp-plus-editor-project-model/duplicate-code';
    import {connectProjectSearchNavigation} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
    import styles from './src/editor.css';
    import './src/sprite-layout-menu.css';
    import './src/project-file-menu.css';
    import './src/project-search.css';
    import '@kubohiroya/turbowarp-plus-editor-windows/styles.css';
    import 'dockview/dist/styles/dockview.css';
    const script = ['event_whenflagclicked', 'motion_movesteps', 'motion_turnright', 'looks_say', 'control_wait', 'motion_movesteps'];
    const makeTarget = (id, name, scripts, isStage = false) => {
        const blocks = new Map(), tops = [];
        scripts.forEach((opcodes, index) => {
            const ids = opcodes.map((_, at) => id + '-' + index + '-' + at);
            tops.push(ids[0]);
            opcodes.forEach((opcode, at) => blocks.set(ids[at], {id: ids[at], opcode, next: ids[at + 1], shadow: false, fields: {}, inputs: {}}));
        });
        return {id, isStage, isOriginal: true, variables: {}, comments: {}, getName: () => name,
            getCostumes: () => [], getSounds: () => [], blocks: {getScripts: () => tops, getBlock: block => blocks.get(block)}};
    };
    const targets = [makeTarget('stage', 'Stage', [], true), makeTarget('cat', 'Cat', [script]),
        makeTarget('dog', 'Dog', [script]), makeTarget('fox', 'Fox', [script])];
    const runtime = {targets, getTargetById: id => targets.find(target => target.id === id), on() {}, removeListener() {}};
    const vm = {editingTarget: targets[1], runtime, on() {}, removeListener() {}, setEditingTarget() {}};
    window.moves = [];
    connectProjectSearchNavigation(runtime, {
        getViews: () => ({views: () => [], currentView: () => ({id: 'v', groupId: 'g', targetId: vm.editingTarget.id, section: 0}),
            activateView: () => true, setViewSection: () => true, selectAsset() {},
            select(id) { vm.editingTarget = runtime.getTargetById(id); window.moves.push('select ' + id); }}),
        getTarget: id => runtime.getTargetById(id), getEditingTarget: () => vm.editingTarget,
        centerBlock: id => window.moves.push('center ' + id), centerComment() {}
    });
    // The real search, held after its first update until the test lets it go on.
    let release;
    window.release = () => release?.();
    const find = async function* (project, options) {
        let first = true;
        for await (const update of findDuplicateCode(project, {...options, batchBlocks: 1})) {
            yield first ? {...update, complete: false} : update;
            if (first) await new Promise(resolve => { release = resolve; });
            first = false;
        }
    };
    window.mount = locale => {
        const props = {vm, multiView: true, locale, enabled: true, available: true, activeSection: 0,
            className: styles['sprite-tabs'], resize() {},
            viewAdapter: {capture: () => '', restore() {}, renderInactive() {}}};
        function Host() {
            const tabs = useSpriteTabs(props);
            return React.createElement(React.Fragment, null, tabs.renderEditorTabRow(React.createElement('div')),
                React.createElement(DuplicateCodeHost, {vm, locale, find,
                    getScratchBlocks: () => ({Msg: {MOTION_MOVESTEPS: 'move %1 steps', EVENT_WHENFLAGCLICKED: 'when %1 clicked'}})}));
        }
        const root = createRoot(document.querySelector('main'));
        flushSync(() => root.render(React.createElement(Host)));
        window.open = () => duplicateCodeOpener(runtime)();
        window.dispose = () => flushSync(() => root.unmount());
    };
`}, bundle: true, write: false, outdir: '/virtual', format: 'iife', target: 'es2022',
plugins: [{name: 'css-modules', setup(build) {
    build.onLoad({filter: /\/src\/editor\.css$/}, async args => ({contents: await readFile(args.path, 'utf8'), loader: 'local-css'}));
}}]});

for (const locale of ['en', 'ja']) test(`Find Duplicate Code shows progress, keeps results after Cancel and moves to a tab (${locale})`, async t => {
    const en = locale === 'en';
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1100, height: 760}});
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<style>body {margin:0} main {position:absolute;inset:0;display:flex}</style><main></main>');
    await page.addStyleTag({content: bundle.outputFiles.find(file => file.path.endsWith('.css'))!.text});
    await page.addScriptTag({content: bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text});
    await page.evaluate(locale => (window as any).mount(locale), locale);
    await page.evaluate(() => (window as any).open());

    const title = en ? 'Find Duplicate Code' : '重複コードの検索';
    const dialog = page.getByRole('dialog', {name: title});
    await expect(dialog).toBeVisible();
    assert.equal(await dialog.evaluate(node => node.matches(':modal')), true);
    const close = dialog.getByRole('button', {name: en ? 'Close' : '閉じる', exact: true});
    await expect(close).toHaveAttribute('title', en ? 'Close' : '閉じる');
    await expect(close).toHaveText('');

    await dialog.getByRole('button', {name: en ? 'Search' : '検索', exact: true}).click();
    await expect(dialog.getByRole('progressbar')).toBeVisible();
    await expect(dialog.getByRole('status')).toContainText(en ? 'Searching… 1 of 3 scripts' : '検索中… 3 個のスクリプトのうち 1 個');
    const cancel = dialog.getByRole('button', {name: en ? 'Cancel search' : '検索をやめる'});
    await cancel.click();
    await expect(cancel).toHaveCount(0);
    await page.evaluate(() => (window as any).release());
    await expect(dialog.getByRole('status')).toContainText(en ? 'Search stopped partway' : '検索を途中で止めました');
    await expect(dialog.getByRole('progressbar')).toHaveCount(0);

    // Search again, all the way, into a tab beside the sprite tabs.
    await dialog.getByRole('radio', {name: en ? 'A tab' : 'タブ'}).check();
    await dialog.getByRole('button', {name: en ? 'Search again' : 'もう一度検索'}).click();
    await expect(dialog).toHaveCount(0);
    const tab = page.locator('.dv-tab').filter({hasText: title});
    await expect(tab).toHaveCount(1);
    await page.evaluate(() => (window as any).release());
    const panel = page.locator('.tw-duplicate-code[data-place="tab"]');
    await expect(panel.getByRole('status')).toHaveText(en ? 'Found 1 duplicate.' : '重複が 1 件見つかりました。');
    await expect(panel.locator('.tw-duplicate-code__summary')).toHaveText(
        en ? /Cat, Dog, Fox.*when … clicked.*6 blocks.*3 places/ : /Cat, Dog, Fox.*when … clicked.*6 ブロック.*3 か所/);
    await panel.getByRole('button', {name: en ? 'Go to place 3: Fox, when … clicked' : '3 か所目へ移動: Fox、when … clicked'}).click();
    await expect.poll(() => page.evaluate(() => (window as any).moves)).toEqual(['select fox', 'center fox-0-0']);
    await expect(panel).toBeVisible();

    // The next time, the tab is the default place.
    await page.evaluate(() => (window as any).open());
    await expect(page.getByRole('dialog', {name: title}).getByRole('radio', {name: en ? 'A tab' : 'タブ'})).toBeChecked();
    await page.evaluate(() => (window as any).dispose());
    assert.deepEqual(errors, []);
});
