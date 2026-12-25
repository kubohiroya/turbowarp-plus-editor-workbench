// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {build} from 'esbuild';
import {chromium, type Browser} from '@playwright/test';

const bundled = await build({stdin: {resolveDir: process.cwd(), contents: `
    import {connectVariablePanel} from './dist/variable-panel.js';
    import './src/editor.css';
    const target = (id, isStage, variables) => ({id, isStage, isOriginal: true, getName: () => id,
        variables: Object.fromEntries(variables.map(item => [item.id, item]))});
    window.start = () => {
        const targets = [target('Stage', true, [{id: 's', name: '得点', type: '', value: 1200},
            {id: 'l', name: '持ち物', type: 'list', value: ['かぎ', '地図', 'りんご']}])];
        window.panel = connectVariablePanel({runtime: {targets, getTargetById: id => targets.find(item => item.id === id)}},
            document, {getLocale: () => 'ja'});
        window.panel.setShown('Stage', 's', true);
        window.panel.setShown('Stage', 'l', true);
    };`}, bundle: true, write: false, outdir: 'out', format: 'iife', loader: {'.css': 'local-css'},
define: {'process.env.NODE_ENV': '"production"'}});
const output = (suffix: string) => bundled.outputFiles.find(({path}) => path.endsWith(suffix))!.text;

let browser: Browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const open = async (theme: 'light' | 'dark') => {
    const page = await browser.newPage({viewport: {width: 1024, height: 600}});
    const colors = theme === 'dark' ? '--ui-white:#111111;--ui-secondary:#1e1e1e;--ui-tertiary:#2e2e2e;--text-primary:#eeeeee' :
        '--ui-white:#ffffff;--ui-secondary:#e6f0ff;--ui-tertiary:#d9e3f2;--text-primary:#575e75';
    // The panel host remembers its place in localStorage, which needs an origin.
    await page.route('https://example.org/', route => route.fulfill({contentType: 'text/html',
        body: `<!doctype html><html style="--color-scheme:${theme};color-scheme:${theme};${colors}"><style>${output('.css')}</style><body></body></html>`}));
    await page.goto('https://example.org/');
    await page.addScriptTag({content: output('.js')});
    await page.evaluate(() => (window as any).start());
    return page;
};
/** The background and the lowest text contrast of the elements that show text. */
const look = (page: Awaited<ReturnType<typeof open>>, selector: string) => page.locator(selector).evaluate(root => {
    const parse = (color: string) => color.match(/[\d.]+/g)!.map(Number);
    const solid = (node: Element | null): number[] => {
        for (; node; node = node.parentElement) {
            const color = parse(getComputedStyle(node).backgroundColor);
            if (color[3] !== 0) return color;
        }
        return [255, 255, 255];
    };
    const luminance = (color: number[]) => color.slice(0, 3).map(value => value / 255)
        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
        .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    const contrast = [...root.querySelectorAll('*')].filter(node => node.tagName !== 'STYLE' && (node as HTMLElement).offsetParent &&
        [...node.childNodes].some(child => child.nodeType === 3 && child.textContent!.trim())).map(node => {
        const [a, b] = [luminance(parse(getComputedStyle(node).color)), luminance(solid(node))].sort((x, y) => y - x);
        return (a + .05) / (b + .05);
    });
    return {background: solid(root).slice(0, 3).join(), texts: contrast.length, contrast: Math.min(...contrast)};
});

for (const [theme, background] of [['light', '255,255,255'], ['dark', '17,17,17']] as const) {
    test(`the variable list and its frame are readable in the ${theme} theme`, async () => {
        const page = await open(theme);
        await page.locator('.tw-panel-layout button').first().click();
        assert.equal((await look(page, '.tw-variable-panel')).background, background);
        const frame = await look(page, '[data-panel-host=variables]');
        assert.equal(frame.background, background);
        assert.ok(frame.texts >= 10, 'the title, the open layout menu, the values and the list items are measured');
        assert.ok(frame.contrast >= 4.5, `the lowest contrast is ${frame.contrast}`);
        await page.close();
    });
}

test('the variables in place of a lesson conversation stay light in the dark theme', async () => {
    const page = await open('dark');
    await page.evaluate(() => {
        document.body.insertAdjacentHTML('beforeend', '<div class="plus-tutorial-chat" data-variables><section class="plus-tutorial-variables"></section></div>');
        (window as any).panel.embed(document.querySelector('.plus-tutorial-variables'), () => undefined);
    });
    const view = await look(page, '.plus-tutorial-variables .tw-variable-panel');
    assert.equal(view.background, '255,255,255');
    assert.ok(view.contrast >= 4.5, `the lowest contrast is ${view.contrast}`);
    await page.close();
});
