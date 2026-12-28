// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

test('the exercise fits beside or above the lesson without losing its right or bottom edge', async t => {
    const css = (await readFile(new URL('../src/editor.css', import.meta.url), 'utf8')).replace(/:global\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, '$1');
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage();
    // The GUI specifies minimum dimensions inline, even inside a smaller exercise area.
    await page.setContent(`<style>body{margin:0}${css}</style>
        <div id="app" data-tutorial-exercise>
            <div class="gui_page-wrapper_test" data-plus-sprite-tabs data-plus-multi-view style="height:100%;min-width:1024px;min-height:640px"></div>
        </div>
        <aside class="plus-tutorial-panel"></aside>`);
    const host = await build({bundle: true, write: false, stdin: {
        resolveDir: fileURLToPath(new URL('..', import.meta.url)),
        contents: `
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {createStandardLayout} from './src/standard-layout.ts';
            const h = React.createElement;
            const styles = {standardBody: 'standard-body', floatingStage: 'floating-stage', stageDrawer: 'stage-drawer'};
            const {StandardLayout} = createStandardLayout(React, {styles, targetStyles: {}, context: React.createContext({})});
            createRoot(document.querySelector('#app > div')).render(h(StandardLayout, {
                enabled: true, stageDrawer: true, stageAspect: 4 / 3, defaultStageWidth: 360,
                render: layout => h('div', {ref: layout.observe, className: layout.bodyClassName,
                    style: {...layout.bodyStyle, height: 'calc(100% - 48px)', top: 48}},
                    h('div', {className: 'sprite-tabs', 'data-multi-view': ''}),
                    h('div', {id: 'stage', className: layout.stageClassName,
                        style: {height: layout.stageDisplayWidth * 3 / 4 + 52}}))
            }));
        `
    }});
    await page.addScriptTag({content: host.outputFiles[0].text});
    for (const width of [1366, 1344, 1343, 1280, 1194, 1024, 1440, 1920]) {
        await page.setViewportSize({width, height: width === 1194 ? 710 : 888});
        const {exercise, lesson} = await page.evaluate(() => ({
            exercise: document.querySelector('#app > div')!.getBoundingClientRect().toJSON(),
            lesson: document.querySelector('aside')!.getBoundingClientRect().toJSON()
        }));
        await expect.poll(() => page.locator('#stage').evaluate(node => node.getBoundingClientRect().bottom))
            .toBeLessThanOrEqual(exercise.bottom + 1);
        if (width >= 1344) {
            assert.equal(exercise.right, lesson.left);
            assert.ok(exercise.width >= 1024);
            assert.ok(lesson.width >= 320 && lesson.width <= 440);
        } else {
            assert.equal(exercise.bottom, lesson.top);
            assert.equal(exercise.width, width);
            assert.equal(lesson.width, width);
        }
    }
});
