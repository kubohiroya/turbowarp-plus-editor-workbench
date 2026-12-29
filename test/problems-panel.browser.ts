// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

// The panel in a real page: its rows by keyboard, both themes, and the sheet of a phone, above which the code stays in view.
const bundle = await build({stdin: {resolveDir: process.cwd(), contents: `
    import {connectProblemsPanel} from './dist/problems-panel.js';
    import {panelEntries} from './dist/panel-registry.js';
    import {connectProjectSearchNavigation} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
    const make = (id, name, opcodes, isStage = false) => {
        const blocks = new Map(Object.entries(opcodes).map(([block, opcode]) => [block, {id: block, opcode, fields: {}, inputs: {}}]));
        return {id, isStage, isOriginal: true, variables: {}, getName: () => name,
            blocks: {getScripts: () => [...blocks.keys()], getBlock: block => blocks.get(block)}};
    };
    const targets = [make('stage', 'Stage', {}, true), make('cat', 'ネコ', {a: 'motion_movesteps', b: 'motion_turnright'}), make('dog', 'イヌ', {d: 'motion_movesteps'})];
    const notes = {cat: [{blockId: 'a', message: '標準のTurboWarpでは使えないことがあります。', level: 'caution'}, {blockId: 'b', message: '計算用に変換できません。'}],
        dog: [{blockId: 'd', message: 'とても'.repeat(60)}]};
    const listeners = new EventTarget();
    const runtime = {targets, on: listeners.addEventListener.bind(listeners), removeListener: listeners.removeEventListener.bind(listeners),
        [Symbol.for('@kubohiroya/turbowarp-compute/conversion-notes/v1')]: {notes: id => notes[id]}};
    const vm = {runtime};
    let editing = targets[1];
    const view = {id: 'v', groupId: 'g', targetId: 'cat', section: 0};
    window.centered = [];
    connectProjectSearchNavigation(runtime, {getTarget: id => targets.find(target => target.id === id), getEditingTarget: () => editing,
        getViews: () => ({views: () => [view], currentView: () => view, activateView: () => true, setViewSection: () => true, selectAsset() {},
            select(id) {editing = targets.find(target => target.id === id); view.targetId = id;}}),
        centerBlock: id => window.centered.push(editing.id + '/' + id), centerComment() {}});
    connectProblemsPanel(vm, document, {getLocale: () => 'ja', getMessages: () => ({MOTION_MOVESTEPS: '%1 歩動かす', MOTION_TURNRIGHT: '%1 度回す'})});
    panelEntries(vm).find(({id}) => id === 'problems').show('drawer');
`}, bundle: true, write: false, format: 'iife', target: 'es2022', loader: {'.css': 'text'}});

test('the problems are read, chosen by keyboard and stay inside the panel in both themes and on a phone', async t => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    for (const [scheme, width, height] of [['light', 1280, 720], ['dark', 1280, 720], ['light', 390, 844]] as const) {
        const page = await browser.newPage({viewport: {width, height}});
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>:root{--color-scheme:${scheme}}</style>`);
        await page.addScriptTag({content: bundle.outputFiles[0].text});
        const items = page.locator('.tw-problems__item');
        await expect(items).toHaveCount(3);
        await expect(page.locator('.tw-problems__item strong')).toHaveText(['… 度回す', '… 歩動かす', '… 歩動かす']);
        await items.nth(0).focus();
        await page.keyboard.press('Tab');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
        await expect.poll(() => page.evaluate('window.centered')).toEqual(['dog/d']);
        await expect(items.nth(2)).toHaveAttribute('data-current', '');
        const overflow = await page.locator('.tw-problems__list').evaluate(list => list.scrollWidth - list.clientWidth);
        assert.equal(overflow, 0, 'long reasons wrap');
        const [sign, name, reason] = await Promise.all(['.tw-problems__mark', 'strong', 'span:last-child']
            .map(async part => (await items.nth(0).locator(part).boundingBox())!));
        assert.ok(name.x > sign.x + sign.width && Math.abs(name.y - sign.y) < 6, 'the name is beside the mark');
        assert.ok(reason.x === name.x && reason.y >= name.y + name.height, 'the reason is below the name');
        // WCAG AA for the smaller text, on the panel and on the chosen row.
        const contrasts = await page.locator('.tw-problems__item span:last-child').evaluateAll(nodes => nodes.map(node => {
            const paint = document.createElement('canvas').getContext('2d', {willReadFrequently: true})!;
            const luminance = (color: string) => {
                paint.fillStyle = color;
                paint.fillRect(0, 0, 1, 1);
                const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map(value => value / 255)
                    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
                return .2126 * r + .7152 * g + .0722 * b;
            };
            let parent: Element | null = node;
            while (parent && /^(rgba\(0, 0, 0, 0\)|transparent)$/.test(getComputedStyle(parent).backgroundColor)) parent = parent.parentElement;
            const [light, dark] = [luminance(getComputedStyle(node).color), luminance(getComputedStyle(parent!).backgroundColor)].sort((a, b) => b - a);
            return (light + .05) / (dark + .05);
        }));
        assert.ok(contrasts.every(value => value >= 4.5), `${scheme}: ${contrasts}`);
        const drawer = (await page.locator('[data-panel-drawer=problems]').boundingBox())!;
        if (width < 600) assert.ok(drawer.y > height / 2, 'a low sheet');
        if (process.env.PROBLEMS_SHOTS) await page.screenshot({path: `${process.env.PROBLEMS_SHOTS}/unit-${scheme}-${width}.png`});
        assert.deepEqual(errors, []);
        await page.close();
    }
});
