// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {paintIcon, stageIcon, variablesIcon} from '../dist/panel-icons.js';

test('the icon of the variables takes the accent color, and other icons stay images', () => {
    const image = new JSDOM('<img>').window.document.querySelector('img')!;
    paintIcon(image, variablesIcon);
    assert.match(image.style.backgroundColor, /--looks-secondary/);
    assert.notEqual(image.src, variablesIcon);
    paintIcon(image, stageIcon);
    assert.equal(image.src, stageIcon);
    assert.equal(image.style.backgroundColor, '');
});
