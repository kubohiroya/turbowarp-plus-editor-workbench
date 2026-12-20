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
        const blocks = new Map(opcodes.map(([blockId, opcode, properties]) =>
            [blockId, {id: blockId, opcode, next: null, shadow: false, topLevel: true, fields: {}, inputs: {}, ...properties}]));
        return {id, isStage: false, isOriginal: true, variables: {}, comments: {}, getName: () => name,
            getCostumes: () => [], getSounds: () => [], blocks: {getScripts: () => [...blocks.keys()], getBlock: block => blocks.get(block)}};
    };
    const cat = makeTarget('cat', 'Cat', [['a', 'motion_movesteps'], ['b', 'motion_turnright'], ['c', 'motion_movesteps']]);
    const dog = makeTarget('dog', 'Dog', [
        ['d', 'motion_movesteps'], ['e', 'event_whenflagclicked'],
        ['sum', 'operator_add', {inputs: {NUM1: {block: 'num'}}}],
        ['num', 'math_number', {shadow: true, fields: {NUM: {value: 42}}}],
        ['equals', 'operator_equals'],
        ['def', 'procedures_definition', {inputs: {custom_block: {block: 'proto'}}}],
        ['proto', 'procedures_prototype', {shadow: true, mutation: {proccode: 'score'}}],
        ['call', 'procedures_call', {mutation: {proccode: 'score'}}],
        ['report', 'procedures_call', {mutation: {proccode: 'score', return: '1'}}],
        ['named', 'kubohiroyanamedfunctions_defineFunction', {inputs: {NAME: {block: 'name'}}}],
        ['name', 'text', {shadow: true, fields: {TEXT: {value: '合計'}}}],
        ['invoke', 'kubohiroyanamedfunctions_callFunction', {inputs: {NAME: {block: 'ref'}}}],
        ['ref', 'text', {shadow: true, fields: {TEXT: {value: '合計'}}}]
    ]);
    dog.comments.note = {text: 'score'};
    const targets = [{...makeTarget('stage', 'Stage', []), isStage: true}, cat, dog];
    const events = new EventTarget();
    const project = {targets, getBlocksJSON: () => [
        {type: 'kubohiroyanamedfunctions_defineFunction', colour: '#7531ae', nextStatement: null},
        {type: 'kubohiroyanamedfunctions_callFunction', colour: '#7531ae', output: 'String'}
    ], getTargetById: id => targets.find(target => target.id === id),
        on: events.addEventListener.bind(events), removeListener: events.removeEventListener.bind(events)};
    const image = (name, colour) => ({name, asset: {encodeDataURI() {
        window.encodes++;
        return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30">' +
            '<rect width="40" height="30" fill="' + colour + '"/></svg>');
    }}});
    window.encodes = 0;
    for (const target of [cat, targets[0]]) {
        const costumes = [image('alternate', 'blue'), image('current', target.isStage ? 'green' : 'red')];
        costumes.push({name: 'broken', asset: {encodeDataURI: () => 'data:image/png;base64,AAAA'}});
        target.currentCostume = 1;
        target.getCostumes = () => costumes;
        target.getCurrentCostume = () => costumes[target.currentCostume];
    }
    window.switchCostumes = index => {
        cat.currentCostume = targets[0].currentCostume = index;
        events.dispatchEvent(new Event('TARGETS_UPDATE'));
    };
    const canvas = document.querySelector('.blocklyBlockCanvas');
    const workspace = {
        scale: 1,
        getParentSvg: () => document.querySelector('svg.blocklySvg'),
        getCanvas: () => canvas,
        getBlockById: id => { const root = document.getElementById(id); return root && {getSvgRoot: () => root, getColour: () => '#315fab', previousConnection: {}}; },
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
        replacementContext: () => ({workspace, Blockly: {Colours: {motion: {primary: '#467ddd'}}}})
    });
    const root = createRoot(document.querySelector('main'));
    flushSync(() => root.render(React.createElement(ProjectSearch, {locale: document.documentElement.lang || 'en', project,
        getMessages: () => ({MOTION_MOVESTEPS: 'move %1 steps', MOTION_TURNRIGHT: 'turn %1 degrees'})})));
`}, bundle: true, write: false, outdir: '/virtual', format: 'iife', target: 'es2022', loader: {'.css': 'css'}});
const script = bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text;

const css = bundle.outputFiles.find(file => file.path.endsWith('.css'))!.text;

const html = `<!doctype html><style>body{margin:0}#surface{position:relative;width:400px;height:300px;margin-top:60px}
#surface > svg{position:absolute;left:0;top:0}</style><main></main>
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
    await page.addStyleTag({content: css});
    await page.addScriptTag({content: script});

    const field = page.getByRole('combobox', {name: 'Search project'});
    await field.fill('move');
    const options = page.getByRole('option');
    await expect(options).toHaveCount(3);
    await expect(options.first().locator('[data-shape="stack"] path')).toHaveCSS('fill', 'rgb(49, 95, 171)');
    await expect(options.last().locator('[data-shape="stack"] path')).toHaveCSS('fill', 'rgb(70, 125, 221)');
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

    // Compare rendered colours so CSS colour spaces and serialisation do not affect the test.
    const selected = page.getByRole('option', {selected: true});
    const tint = (row: Locator) => row.evaluate(element => {
        const context = document.createElement('canvas').getContext('2d')!;
        context.fillStyle = getComputedStyle(element).backgroundColor;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data);
    });
    await expect(active).toHaveCSS('fill', 'rgb(250, 204, 21)');
    const [red, green, blue, alpha] = await tint(selected);
    assert.ok(Math.abs(red - 250) <= 1 && Math.abs(green - 204) <= 1 && Math.abs(blue - 21) <= 1);
    assert.ok(Math.abs(alpha - 128) <= 1);
    await options.first().hover();
    assert.ok((await tint(options.first()))[3] < alpha);
    await page.addStyleTag({content: ':root {--tw-block-guide-color: #00ff00; --color-scheme: dark;}'});
    await expect(active).toHaveCSS('fill', 'rgb(0, 255, 0)');
    assert.deepEqual(await tint(selected), [0, 255, 0, 64]);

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

test('the Enter that commits an IME search reveals the final match once, without taking over composition', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent(html);
    await page.addStyleTag({content: css});
    await page.addScriptTag({content: script});
    const field = page.getByRole('combobox');
    const centered = () => page.evaluate(() => (window as unknown as {centered: string[]}).centered);
    const ime = await page.context().newCDPSession(page);
    const compose = (text: string) => ime.send('Input.imeSetComposition', {
        text, selectionStart: text.length, selectionEnd: text.length
    });
    const enter = (key = 'Enter') => ime.send('Input.dispatchKeyEvent', {
        type: 'rawKeyDown', code: 'Enter', key, windowsVirtualKeyCode: 229
    });
    const release = () => ime.send('Input.dispatchKeyEvent', {
        type: 'keyUp', code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13
    });
    const afterNavigation = () => page.evaluate(() => new Promise<void>(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

    await field.focus();
    await compose('move');
    await enter();
    await compose('');
    await release();
    await afterNavigation();
    assert.deepEqual(await centered(), []);
    await compose('no-such-block');
    await enter();
    await ime.send('Input.insertText', {text: 'no-such-block'});
    await release();
    await afterNavigation();
    await expect(page.getByText('No matches')).toBeVisible();
    assert.deepEqual(await centered(), []);

    await field.fill('');
    await compose('move');
    await enter();
    await expect(field).toHaveAttribute('aria-expanded', 'true');
    assert.deepEqual(await centered(), []);
    // The confirmed text, and even its first match, can differ from the preedit.
    await ime.send('Input.insertText', {text: 'turn'});
    await release();
    await expect(field).toHaveValue('turn');
    await expect(field).toHaveAttribute('aria-expanded', 'false', {timeout: 1500});
    await expect.poll(centered).toEqual(['b']);
    await expect(page.locator('.tw-block-guides rect[data-active]')).toHaveCount(2);

    await field.fill('');
    await compose('合計');
    await enter('Process');
    await ime.send('Input.insertText', {text: '合計'});
    await release();
    await expect.poll(centered).toEqual(['b', 'named']);
    await field.fill('');
    await compose('move');
    await ime.send('Input.insertText', {text: 'move'});
    await afterNavigation();
    await expect(page.getByRole('option')).toHaveCount(3);
    await field.press('ArrowDown');
    await field.press('ArrowDown');
    await field.press('Enter');
    await expect.poll(centered).toEqual(['b', 'named', 'c']);
    await field.fill('mov');
    await field.press('Enter');
    await expect.poll(centered).toEqual(['b', 'named', 'c', 'a']);
});

test('block icons and function roles follow the owning block, including hits inside arguments of another sprite', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent(html);
    await page.evaluate(() => {document.documentElement.lang = 'ja';});
    await page.addStyleTag({content: css});
    await page.addScriptTag({content: script});
    const field = page.getByRole('combobox');
    const results = page.getByRole('option');
    await field.fill('score');
    await expect(results).toHaveCount(4);
    await expect(results.locator('[data-role]')).toHaveText(['定義', '呼び出し', '呼び出し']);
    await expect(results.nth(0).locator('[data-shape="hat"]')).toBeVisible();
    await expect(results.nth(1).locator('[data-shape="stack"]')).toBeVisible();
    await expect(results.nth(2).locator('[data-shape="reporter"]')).toBeVisible();
    await expect(results.nth(3).locator('svg')).toHaveCount(0);
    await field.fill('合計');
    await expect(results.locator('[data-role]')).toHaveText(['定義', '呼び出し']);
    await expect(results.first().locator('[data-shape="hat"] path')).toHaveCSS('fill', 'rgb(117, 49, 174)');
    await expect(results.last().locator('[data-shape="reporter"] path')).toHaveCSS('fill', 'rgb(117, 49, 174)');
    await field.fill('42');
    await expect(results.locator('[data-shape="reporter"] path')).toHaveCSS('fill', 'rgb(89, 192, 89)');
    await field.fill('operator_equals');
    await expect(results.locator('[data-shape="boolean"]')).toBeVisible();
    await field.fill('event_whenflagclicked');
    await expect(results.locator('[data-shape="hat"]')).toBeVisible();
    assert.deepEqual(await page.evaluate(() => (window as unknown as {centered: string[]}).centered), []);
});

test('rows show the current costume or backdrop and follow changes without losing selection', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.setContent(html);
    await page.addStyleTag({content: css});
    await page.addScriptTag({content: script});
    const field = page.getByRole('combobox');
    const options = page.getByRole('option');
    const cat = options.filter({hasText: 'Cat'});
    const stage = options.filter({hasText: 'Stage'});
    await field.fill('move');
    await expect(cat.locator('small img')).toHaveCount(2);
    await expect(options.filter({hasText: 'Dog'}).locator('img')).toHaveCount(0);
    assert.equal(await page.evaluate(() => (window as unknown as {encodes: number}).encodes), 1);
    await cat.first().locator('img').click();
    await expect(cat.first()).toHaveAttribute('aria-selected', 'true');

    // Even a match on a different costume's name shows the target's current image.
    await field.fill('alternate');
    await expect(stage.locator('img[data-stage]')).toHaveAttribute('src', /green/);
    await expect(cat.locator('img')).toHaveAttribute('src', /red/);
    await expect.poll(() => stage.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(40);
    await field.press('ArrowDown');
    const selected = page.getByRole('option', {selected: true});
    const id = await selected.getAttribute('id');
    const change = (index: number) => page.evaluate(value =>
        (window as unknown as {switchCostumes(index: number): void}).switchCostumes(value), index);
    await change(0);
    await expect(stage.locator('img')).toHaveAttribute('src', /blue/);
    await expect(cat.locator('img')).toHaveAttribute('src', /blue/);
    await expect(selected).toHaveAttribute('id', id!);
    await change(2);
    await expect(cat.locator('img')).toBeHidden();
    await change(1);
    await expect(cat.locator('img')).toBeVisible();
    await change(3);
    await expect(options.locator('img')).toHaveCount(0);
    await expect(stage).toBeVisible();
    await expect(cat).toBeVisible();
    await field.press('Escape');
    await change(1);
    await expect(options).toHaveCount(0);
});
