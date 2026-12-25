// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

test('lesson variables stand under the stage and scroll there without covering it', async t => {
    const css = (await readFile(new URL('../src/editor.css', import.meta.url), 'utf8')).replace(/:global\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, '$1');
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    const monitor = (i: number) => `<div class="react-contextmenu-wrapper"><div class="react-draggable"
        style="position:absolute;left:10px;top:${i * 23}px;transform:translate(5px, 5px)">value ${i}<input type="range"></div></div>`;
    await page.setContent(`<style>${css}</style>
        <div data-gui-stage style="position:relative;overflow:hidden;width:320px;height:240px;--plus-monitor-room:90px">
            <div class="stage_monitor-wrapper_x" style="position:absolute;top:0;left:0">
                <div class="monitor-overlay" style="width:480px;height:360px;transform:scale(.6)">
                    ${Array.from({length: 12}, (_, i) => monitor(i)).join('')}</div></div></div>`);
    const boxes = () => page.evaluate(() => {
        const rect = (q: string) => document.querySelector(q)!.getBoundingClientRect();
        const {bottom, right} = rect('[data-gui-stage]');
        const list = rect('.monitor-overlay');
        return {bottom, right, listTop: list.top, listRight: list.right, listHeight: list.height,
            first: rect('.react-draggable').top, scrolls: document.querySelector('.monitor-overlay')!.scrollHeight > list.height};
    });
    const before = await boxes();
    assert.ok(before.first < before.bottom, 'variables start on the stage');
    await page.locator('[data-gui-stage]').evaluate(e => e.setAttribute('data-plus-monitors-below', ''));
    const after = await boxes();
    assert.ok(after.listTop >= after.bottom && after.first >= after.bottom, 'variables leave the stage');
    assert.ok(after.listRight <= after.right + 1);
    assert.ok(after.listHeight <= 91 && after.scrolls, 'the list scrolls inside its room');
    await page.locator('[data-gui-stage]').evaluate(e => e.removeAttribute('data-plus-monitors-below'));
    assert.deepEqual(await boxes(), before);
});
