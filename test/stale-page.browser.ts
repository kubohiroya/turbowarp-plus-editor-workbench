// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {after, before, test} from 'node:test';
import {chromium, type Browser} from '@playwright/test';
import {stalePageScript} from '../dist/stale-page.js';

let browser: Browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

/** A site that lets browsers keep its page for ten minutes, as GitHub Pages does, and drops the scripts of older builds. */
const site = async (t, {broken = false, guarded = true} = {}) => {
    const state = {build: 1, pages: 0, broken};
    const server = createServer((request, response) => {
        const {pathname} = new URL(request.url!, 'http://localhost');
        if (pathname === '/site/editor.html') {
            state.pages++;
            response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'max-age=600'});
            return response.end(`<!doctype html><html><head>${guarded ? `<script>${stalePageScript({scripts: '/site/js/', editable: true})}</script>` : ''}</head>
                <body><div class="splash-screen">loading</div><script src="/site/js/editor.${state.build}.js"></script></body></html>`);
        }
        if (pathname === `/site/js/editor.${state.build}.js` && !state.broken) {
            // The script itself is not kept, like a script that the browser never needed before.
            response.writeHead(200, {'content-type': 'text/javascript', 'cache-control': 'no-store'});
            return response.end(`document.querySelector('.splash-screen').hidden = true; document.body.dataset.build = '${state.build}';`);
        }
        response.writeHead(pathname === '/other' ? 200 : 404, {'content-type': 'text/html'});
        response.end();
    });
    await new Promise<void>(resolve => { server.listen(0, 'localhost', resolve); });
    const context = await browser.newContext({locale: 'ja-JP'});
    t.after(async () => { await context.close(); server.closeAllConnections(); server.close(); });
    const page = await context.newPage();
    const origin = `http://localhost:${(server.address() as AddressInfo).port}`;
    const visit = async () => {
        await page.goto(origin + '/other');
        await page.goto(origin + '/site/editor.html');
    };
    return {state, page, visit};
};

test('a page kept from an older build loads the new one instead of waiting forever', async t => {
    const {state, page, visit} = await site(t);
    await visit();
    await page.locator('body[data-build="1"]').waitFor({state: 'attached'});
    state.build = 2;
    await visit();
    await page.locator('body[data-build="2"]').waitFor({state: 'attached', timeout: 5000});
    assert.equal(state.pages, 2, 'the kept page was reloaded once');
    assert.equal(await page.getByRole('alert').count(), 0);
});

test('without the guard the kept page stays on its loading screen', async t => {
    const {state, page, visit} = await site(t, {guarded: false});
    await visit();
    state.build = 2;
    await visit();
    await page.waitForTimeout(500);
    assert.equal(state.pages, 1, 'the browser used the page it kept');
    assert.ok(await page.locator('.splash-screen').isVisible());
});

test('a site that is really broken reloads once and then says so', async t => {
    const {state, page, visit} = await site(t, {broken: true});
    await visit();
    await page.getByRole('alert').waitFor();
    assert.match(await page.getByRole('alert').innerText(), /ページを読み込めませんでした/);
    await page.waitForTimeout(500);
    assert.equal(state.pages, 2);
});

test('an open project is never reloaded by itself', async t => {
    const {state, page, visit} = await site(t);
    await visit();
    await page.locator('body[data-build="1"]').waitFor({state: 'attached'});
    const add = (src: string) => page.evaluate(value => {
        document.head.append(Object.assign(document.createElement('script'), {src: value}));
    }, src);
    await add('/elsewhere/extension.js');
    await page.waitForTimeout(300);
    assert.equal(await page.getByRole('alert').count(), 0, 'the scripts of extensions are not ours');
    await add('/site/js/lesson.1.js');
    const notice = page.getByRole('alert');
    await notice.waitFor();
    assert.match(await notice.innerText(), /作品を保存してから/);
    assert.equal(state.pages, 1);
    await notice.getByRole('button', {name: '閉じる'}).click();
    assert.equal(await notice.count(), 0);
});
