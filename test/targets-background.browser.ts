import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {chromium, expect} from '@playwright/test';

test('the sticky stage covers scrolling sprites and stays clickable in both themes', async t => {
    const css = await readFile(new URL('../src/targets.css', import.meta.url), 'utf8');
    const browser = await chromium.launch();
    t.after(() => browser.close());
    for (const colorScheme of ['light', 'dark'] as const) {
        const page = await browser.newPage({colorScheme});
        await page.setContent(`
            <style>
                ${css}
                :root { color-scheme: light dark; --ui-secondary: light-dark(#e7ebfa, #333); }
                * { box-sizing: border-box; }
                #scroll { width: 220px; height: 160px; overflow: auto; }
                .sprite { background: magenta; height: 80px; }
            </style>
            <div id="scroll"><div class="grid" data-backdrop-placement="top-right" style="--target-columns:2">
                <div class="backdrop-cell"><button class="backdrop" aria-pressed="false"
                    onclick="this.setAttribute('aria-pressed','true')">Stage</button></div>
                ${'<div class="sprite"></div>'.repeat(15)}
            </div></div>`);
        const scroll = page.locator('#scroll');
        const cell = page.locator('.backdrop-cell');
        const stage = page.getByRole('button', {name: 'Stage'});
        const top = await scroll.evaluate(el => el.getBoundingClientRect().top);
        await scroll.evaluate(el => { el.scrollTop = 92; });
        await expect(scroll).toHaveJSProperty('scrollTop', 92);
        expect(await cell.evaluate(el => el.getBoundingClientRect().top)).toBe(top);
        // The rounded button alone leaves the corners of its rectangular cell exposed.
        await expect(cell).toHaveCSS('background-color', colorScheme === 'light' ? 'rgb(231, 235, 250)' : 'rgb(51, 51, 51)');
        await stage.click();
        await expect(stage).toHaveAttribute('aria-pressed', 'true');
        await page.close();
    }
});
