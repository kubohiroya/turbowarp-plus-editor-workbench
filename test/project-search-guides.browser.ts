import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium, expect, type Locator} from '@playwright/test';

// The project search marks the matches in the code area: choosing a block result draws yellow bands to
// every match in the same sprite, the chosen one stronger, and editing the query or Esc removes them.
// The code area is an SVG drawn the way Scratch Blocks draws one.
const bundle = await build({stdin: {resolveDir: process.cwd(), contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {ProjectSearch} from './dist/project-search-box.js';
    import {connectProjectSearchNavigation} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
    import './src/project-search.css';
    const makeTarget = (id, name, opcodes) => {
        const blocks = new Map(opcodes.map(([blockId, opcode]) =>
            [blockId, {id: blockId, opcode, next: null, shadow: false, topLevel: true, fields: {}, inputs: {}}]));
        return {id, isStage: false, isOriginal: true, variables: {}, comments: {}, getName: () => name,
            getCostumes: () => [], getSounds: () => [], blocks: {getScripts: () => [...blocks.keys()], getBlock: block => blocks.get(block)}};
    };
    const cat = makeTarget('cat', 'Cat', [['a', 'motion_movesteps'], ['b', 'motion_turnright'], ['c', 'motion_movesteps']]);
    const dog = makeTarget('dog', 'Dog', [['d', 'motion_movesteps']]);
    const targets = [{...makeTarget('stage', 'Stage', []), isStage: true}, cat, dog];
    const project = {targets, getTargetById: id => targets.find(target => target.id === id), on() {}, removeListener() {}};
    const canvas = document.querySelector('.blocklyBlockCanvas');
    const workspace = {
        scale: 1,
        getParentSvg: () => document.querySelector('svg.blocklySvg'),
        getCanvas: () => canvas,
        getBlockById: id => { const root = document.getElementById(id); return root && {getSvgRoot: () => root}; },
        getMetrics: () => ({contentLeft: 0, contentTop: 0, contentWidth: 400, contentHeight: 300}),
        translate(x, y) { canvas.setAttribute('transform', 'translate(' + x + ',' + y + ')'); },
        addChangeListener() {}, removeChangeListener() {}
    };
    let editing = cat;
    const view = {id: 'v', groupId: 'g', targetId: 'cat', section: 0};
    const views = {views: () => [view], currentView: () => view, activateView: () => true,
        select(id) { editing = project.getTargetById(id); view.targetId = id; }, setViewSection: () => true, selectAsset() {}};
    window.centered = [];
    connectProjectSearchNavigation(project, {
        getViews: () => views, getTarget: id => project.getTargetById(id), getEditingTarget: () => editing,
        centerBlock: id => window.centered.push(id), centerComment() {},
        replacementContext: () => ({workspace, Blockly: {}})
    });
    const root = createRoot(document.querySelector('main'));
    flushSync(() => root.render(React.createElement(ProjectSearch, {locale: 'en', project,
        getMessages: () => ({MOTION_MOVESTEPS: 'move %1 steps', MOTION_TURNRIGHT: 'turn %1 degrees'})})));
`}, bundle: true, write: false, outdir: '/virtual', format: 'iife', target: 'es2022', loader: {'.css': 'css'}});
const script = bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text;

const html = `<!doctype html><style>body{margin:0}#surface{position:relative;width:400px;height:300px;margin-top:60px}
svg{position:absolute;left:0;top:0}</style><main></main>
<div id="surface"><svg class="blocklySvg" width="400" height="300"><g class="blocklyWorkspace"><g class="blocklyBlockCanvas">
  <g id="a" transform="translate(20,20)"><path class="blocklyPath" d="M0 0h80v30h-80z"/></g>
  <g id="b" transform="translate(150,120)"><path class="blocklyPath" d="M0 0h80v30h-80z"/></g>
  <g id="c" transform="translate(260,220)"><path class="blocklyPath" d="M0 0h80v30h-80z"/></g>
</g></g></svg>
<svg class="blocklyScrollbarVertical blocklyMainWorkspaceScrollbar" width="11" height="290" style="left:389px">
  <g><rect class="blocklyScrollbarBackground" width="11" height="290"/></g></svg></div>`;

test('choosing a block result marks the matches in the code area until the query changes', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 900, height: 600}});
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent(html);
    await page.addScriptTag({content: script});

    const field = page.getByRole('combobox', {name: 'Search project'});
    await field.fill('move');
    const options = page.getByRole('option');
    await expect(options).toHaveCount(3);
    await options.filter({hasText: 'Cat'}).nth(1).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as {centered: string[]}).centered)).toEqual(['c']);

    // Both moves in Cat are marked, not the turn and not Dog's move; the chosen one is drawn stronger.
    const bands = page.locator('.tw-block-guides [data-block-guide="x"]');
    await expect(bands).toHaveCount(2);
    await expect(page.locator('.tw-block-guides [data-block-guide][data-active]')).toHaveCount(2);
    const center = (locator: Locator) => locator.evaluate(element => {
        const box = element.getBoundingClientRect();
        return box.x + box.width / 2;
    });
    const active = page.locator('.tw-block-guides [data-block-guide="x"][data-active]');
    await expect.poll(async () => Math.abs(await center(active) - await center(page.locator('#c > path')))).toBeLessThan(1);
    await expect(page.locator('.tw-block-guide-scroll-marks rect')).toHaveCount(2);

    // Editing the query takes the marks away.
    await field.press('End');
    await field.press('s');
    await expect(page.locator('.tw-block-guides')).toHaveCount(0);

    // Choosing with the keyboard closes the list and keeps the marks; Esc takes them away.
    await field.fill('move');
    await field.press('ArrowDown');
    await field.press('Enter');
    await expect(page.getByRole('option')).toHaveCount(0);
    await expect(bands).toHaveCount(2);
    await field.press('Escape');
    await expect(page.locator('.tw-block-guides')).toHaveCount(0);
    assert.deepEqual(errors, []);
});
