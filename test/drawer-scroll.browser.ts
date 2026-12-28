// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {chromium, expect} from '@playwright/test';

test('a drawer view longer than the window scrolls on its own and leaves the menu bar in place', {timeout: 30_000}, async t => {
    const css = (await readFile(new URL('../src/editor.css', import.meta.url), 'utf8')).replace(/:global\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, '$1');
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1440, height: 900}});
    // The boxes around a drawer view in the GUI, with the GUI's own rules for them.
    await page.setContent(`<!doctype html><style>
        html,body,#app{height:100%;margin:0}
        .gui_page-wrapper_test{height:100%;display:flex;flex-direction:column;min-height:640px}
        .gui_menu-bar-position_test{flex-shrink:0;height:48px}
        .gui_body-wrapper_test{flex-grow:1}
        .gui_body-wrapper_test *{box-sizing:border-box}
        ${css}</style>
        <div id="app"><div class="gui_page-wrapper_test">
            <div class="gui_menu-bar-position_test">File</div>
            <div class="gui_body-wrapper_test" data-plus-standard-body><div style="height:100%">
                <div class="standard-body" style="display:grid;height:100%;overflow:hidden">
                    <div class="standard-targets" style="display:flex">
                        <div class="edge-drawer" data-edge="left" data-pinned><div class="edge-panel">
                            <div class="drawer-host-view"><div class="basic-panel">
                                <div class="drawer-view-content"><div style="height:3000px;flex:none">Files</div></div>
                            </div></div>
                        </div></div>
                    </div>
                </div>
            </div></div>
        </div></div>`);
    const view = page.locator('.drawer-view-content');
    const box = await view.boundingBox();
    assert.ok(box);
    assert.ok(box.y + box.height <= 900, 'the view ends within the window');
    await page.mouse.move(box.x + box.width / 2, 600);
    await page.mouse.wheel(0, 5000);
    await expect.poll(() => view.evaluate(node => node.scrollTop + node.clientHeight)).toBe(3000);
    assert.equal(await page.evaluate(() => document.scrollingElement!.scrollTop), 0);
    assert.equal((await page.locator('.gui_menu-bar-position_test').boundingBox())!.y, 0);
});
