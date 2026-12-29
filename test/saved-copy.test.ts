// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {chooseSavedCopy, openSavedCopy} from '../dist/saved-copy.js';

test('only the explicit open action can change the active project, protecting pending edits', async t => {
    const dom = new JSDOM('<body></body>');
    t.after(() => dom.window.close());
    const {document, HTMLDialogElement, Event} = dom.window;
    HTMLDialogElement.prototype.close = function () {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
    };
    const opens: boolean[] = [];
    let current = true;
    let dirty = false;
    const show = () => chooseSavedCopy(document, 'ja', {
        title: '星集め', location: 'browser', git: true,
        async open(newTab) {opens.push(newTab); return true;}
    }, () => current, () => dirty);
    const button = (name: string) => [...document.querySelectorAll('button')].find(b => b.textContent === name)!;
    const use = () => button('保存したコピーを開く').click();
    let done = show();
    assert.match(document.body.textContent!, /星集め.*Git 有効/);
    assert.equal(document.activeElement, button('元のプロジェクトで続ける'));
    button('元のプロジェクトで続ける').click();
    await done;
    done = show();
    document.querySelector('dialog')!.dispatchEvent(new Event('cancel', {cancelable: true}));
    await done;
    done = show();
    document.querySelector<HTMLButtonElement>('[aria-label="閉じる"]')!.click();
    await done;
    done = show();
    current = false;
    use();
    await done;
    assert.deepEqual(opens, []);
    current = true;
    done = show();
    use();
    await done;
    done = show();
    dirty = true;
    use();
    await done;
    assert.deepEqual(opens, [false, true]);
    assert.equal(document.querySelector('dialog'), null);
});

test('a copy saved to start Git opens in the same tab, and asks only when something was edited meanwhile', async t => {
    const dom = new JSDOM('<body></body>');
    t.after(() => dom.window.close());
    const {document, HTMLDialogElement, Event} = dom.window;
    HTMLDialogElement.prototype.close = function () {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
    };
    const opens: unknown[] = [];
    const copy = {title: '星集め', location: 'device' as const, git: true,
        async open(...args: unknown[]) {opens.push(args); return true;}};
    await openSavedCopy(document, 'ja', copy, () => true, () => false);
    assert.deepEqual(opens, [[false, true]]);
    assert.equal(document.querySelector('dialog'), null);
    await openSavedCopy(document, 'ja', copy, () => false, () => false);
    assert.equal(opens.length, 1);
    const asked = openSavedCopy(document, 'ja', copy, () => true, () => true);
    [...document.querySelectorAll('button')].find(button => button.textContent === '元のプロジェクトで続ける')!.click();
    await asked;
    assert.equal(opens.length, 1);
});
