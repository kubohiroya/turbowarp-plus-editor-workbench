// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {attachRestartIndicator} from '../dist/restart-indicator.js';

const setup = (t: import('node:test').TestContext, {running = false, locale = 'ja'} = {}) => {
    t.mock.timers.enable({apis: ['setTimeout']});
    const button = new JSDOM('<img src="https://host.test/flag.svg" title="実行">').window.document.querySelector('img')!;
    const runtime = Object.assign(new EventEmitter(), {threads: running ? [{}] : [{updateMonitor: true}]});
    const dispose = attachRestartIndicator(button, {runtime, locale});
    return {button, runtime, dispose, tick: (ms: number) => t.mock.timers.tick(ms)};
};
const original = ['https://host.test/flag.svg', '実行'];
const state = (button: HTMLImageElement) => [button.src, button.title];

test('shows the restart arrow while running and returns to the host button', t => {
    const {button, runtime, tick} = setup(t);
    tick(500);
    assert.deepEqual(state(button), original);
    runtime.emit('PROJECT_RUN_START');
    tick(199);
    assert.deepEqual(state(button), original);
    tick(1);
    assert.match(button.src, /^data:image\/svg\+xml,/);
    assert.equal(button.title, '最初からやり直す');
    runtime.emit('PROJECT_RUN_START');
    runtime.emit('PROJECT_RUN_STOP');
    assert.deepEqual(state(button), original);
});

test('short runs never change the button', t => {
    const {button, runtime, tick} = setup(t);
    for (let run = 0; run < 5; run++) {
        runtime.emit('PROJECT_RUN_START');
        tick(150);
        runtime.emit('PROJECT_RUN_STOP');
        tick(150);
        assert.deepEqual(state(button), original);
    }
});

test('a button created during a run shows the arrow, and disposing restores it', t => {
    const {button, runtime, dispose, tick} = setup(t, {running: true, locale: 'en'});
    tick(200);
    assert.equal(button.title, 'Restart');
    dispose();
    assert.deepEqual(state(button), original);
    assert.equal(runtime.listenerCount('PROJECT_RUN_START') + runtime.listenerCount('PROJECT_RUN_STOP'), 0);
});

test('a title the host changes during a run is kept', t => {
    const {button, runtime, tick} = setup(t);
    runtime.emit('PROJECT_RUN_START');
    tick(200);
    button.title = 'Go';
    runtime.emit('PROJECT_RUN_STOP');
    assert.deepEqual(state(button), [original[0], 'Go']);
});
