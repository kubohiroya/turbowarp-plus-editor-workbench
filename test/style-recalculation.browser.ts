// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

// A selector such as `.a:has(.b) > :first-child` or `.a [class*="b"]` ends in a part that any block could match. The
// browser then computes the style of every block again whenever something changes anywhere in the editor.
test('a small change to the editor does not style the blocks of a large sprite again', async t => {
    const css = (await readFile(new URL('../src/editor.css', import.meta.url), 'utf8')).replace(/:global\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, '$1');
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    const blocks = '<g class="blocklyDraggable"><path class="blocklyPath"></path><text class="blocklyText">block</text></g>'.repeat(1000);
    await page.setContent(`<style>${css}</style><div id="app"><div class="gui_page-wrapper_x"><div class="standard-body gui_body-wrapper_x">
        <div class="sprite-tabs" data-multi-view><div class="tab"></div>
        <div class="floating-stage"><div class="stage-frame"><div class="stage-header"><div></div><div class="plus-tutorial-toolbar"></div></div>
            <div class="stage-canvas"><div data-gui-stage data-tutorial-player><div><canvas></canvas></div><div class="plus-tutorial-chat" data-native="false"><footer><span></span><nav></nav></footer></div></div></div></div></div>
        <div class="gui_blocks-wrapper_x"><div class="injectionDiv"><svg><g class="blocklyBlockCanvas">${blocks}</g></svg></div></div>
    </div></div></div></div>`);
    const styled = async (change: string) => {
        await page.evaluate(() => {document.body.getBoundingClientRect();});
        await browser.startTracing(page, {categories: ['devtools.timeline']});
        await page.evaluate(`${change}; document.body.getBoundingClientRect()`);
        const {traceEvents} = JSON.parse((await browser.stopTracing()).toString());
        return Math.max(0, ...traceEvents.filter((event: {name: string}) => event.name === 'UpdateLayoutTree')
            .map((event: {args: {elementCount?: number}}) => event.args.elementCount ?? 0));
    };
    const counts: Record<string, number> = {};
    for (const [name, change] of [
        ['a button in a tab', "document.querySelector('.tab').append(document.createElement('button'))"],
        ['a canvas', "document.querySelector('.tab').append(document.createElement('canvas'))"],
        ['navigation', "document.querySelector('.tab').append(document.createElement('nav'))"],
        ['a new block', "document.querySelector('.blocklyBlockCanvas').append(document.createElementNS('http://www.w3.org/2000/svg', 'g'))"],
        ['a class around the blocks', "document.querySelector('.injectionDiv').classList.add('changed')"]
    ] as const) {
        counts[name] = await styled(change);
    }
    assert.ok(Object.values(counts).every(count => count < 200), `elements styled by each change: ${JSON.stringify(counts)}`);
});
