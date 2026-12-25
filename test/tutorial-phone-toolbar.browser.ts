// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';

test('on a phone the lesson buttons leave the run buttons free and stay readable in the dark theme', async t => {
    const css = (await readFile(new URL('../src/editor.css', import.meta.url), 'utf8')).replace(/:global\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, '$1');
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 375, height: 812}});
    const button = 'display:flex;align-items:center;gap:4px';
    await page.setContent(`<style>body{margin:0;--text-primary:#eee}${css}</style>
        <div class="dv-render-overlay"><div class="stage-header">
            <div><div style="display:flex">${['flag', 'pause', 'stop', 'volume'].map(id => `<i id="${id}" style="width:32px;height:32px"></i>`).join('')}</div></div>
            <div class="plus-tutorial-toolbar"><button>ステージ</button>
                <span><span style="display:inline-flex;gap:6px"><button style="${button}">📖 解説</button><button style="${button}">↗ 参考</button></span></span>
                <label><input type="checkbox"><span><span>とびだす</span>ガイド</span></label></div></div>
            <div class="plus-tutorial-chat"></div></div>`);
    const state = () => page.evaluate(() => {
        const at = (id: string) => {
            const r = document.getElementById(id)!.getBoundingClientRect();
            return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.id;
        };
        const boxes = [...document.querySelectorAll('.plus-tutorial-toolbar :is(button, label)')].map(e => e.getBoundingClientRect());
        return {hit: ['flag', 'pause', 'stop', 'volume'].map(at), left: Math.min(...boxes.map(b => b.left)), right: Math.max(...boxes.map(b => b.right)),
            color: getComputedStyle(document.querySelector('.plus-tutorial-toolbar label')!).color,
            caption: document.querySelector('.plus-tutorial-toolbar label span')!.getBoundingClientRect().width};
    });
    const phone = await state();
    assert.deepEqual(phone.hit, ['flag', 'pause', 'stop', 'volume']);
    assert.ok(phone.left >= 0 && phone.right <= 375, 'the buttons fit the window');
    assert.equal(phone.color, 'rgb(32, 54, 90)');
    assert.ok(phone.caption > 0, 'the caption is shown');
    await page.setViewportSize({width: 1024, height: 768});
    assert.equal((await state()).color, 'rgb(238, 238, 238)');
});
