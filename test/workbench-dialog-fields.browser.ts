import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

// A field grows along a label's row, but a field in a column box (the AI agent settings URL fields)
// keeps its own height: the shared flex basis once made those inputs 12rem tall.
const css = (await build({entryPoints: [fileURLToPath(new URL('../src/project-file-menu.css', import.meta.url))],
    outdir: '.', bundle: true, write: false})).outputFiles.map(file => file.text).join('\n');

test('dialog inputs grow along a label row but not down a column', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 800, height: 600}});
    await page.setContent(`<style>${css}
        .column{display:flex;flex-direction:column;inline-size:20rem}</style>
        <dialog open class="tw-plus-dialog tw-workbench-dialog"><div class="tw-plus-dialog__body">
        <div class="column"><input id="column" type="url" value="https://example.test/"></div>
        <label style="inline-size:30rem">Name <input id="row" type="text"></label></div></dialog>`);
    const size = (id: string) => page.locator('#' + id).evaluate(e => e.getBoundingClientRect());
    const column = await size('column'), row = await size('row');
    assert.ok(column.height < 48, `the column input stays one line high, not ${column.height}px`);
    assert.ok(row.width > 300, `the label input grows along the row, ${row.width}px`);
});
