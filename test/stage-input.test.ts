import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {attachStageInput} from '../src/stage-input.ts';

test('external input routes pointer events and releases held input on blur and detach', () => {
    const {window} = new JSDOM('<canvas></canvas><input>');
    const {document} = window;
    const canvas = document.querySelector('canvas');
    const messages = [];
    let pointerHeld = true;
    let moves = 0;
    let ups = 0;
    const detach = attachStageInput({
        document, canvas,
        onMove: () => { moves++; },
        onUp: () => { ups++; },
        releasePointer: () => {
            const held = pointerHeld;
            pointerHeld = false;
            return held;
        },
        postIO: (device, data) => messages.push([device, data])
    });
    const press = (element, options = {}) => element.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: ' ', code: 'Space', keyCode: 32, bubbles: true, cancelable: true, ...options
    }));
    assert.equal(press(document.querySelector('input')), true);
    assert.equal(press(canvas, {ctrlKey: true}), true);
    assert.equal(press(canvas), false);
    assert.equal(press(canvas, {repeat: true}), false);
    document.dispatchEvent(new window.Event('mousemove'));
    document.dispatchEvent(new window.Event('touchend'));
    window.dispatchEvent(new window.Event('blur'));
    assert.deepEqual(messages, [
        ['keyboard', {key: ' ', keyCode: 32, isDown: true}],
        ['keyboard', {key: ' ', keyCode: 32, isDown: false}],
        ['mouse', {button: 0, wasDragged: true, isDown: false}]
    ]);
    assert.deepEqual([moves, ups], [1, 1]);

    press(canvas, {key: 'Dead', code: 'Quote', keyCode: 222});
    detach();
    assert.deepEqual(messages.slice(3), [
        ['keyboard', {key: 222, keyCode: 222, isDown: true}],
        ['keyboard', {key: 222, keyCode: 222, isDown: false}]
    ]);
    document.dispatchEvent(new window.Event('mousemove'));
    document.dispatchEvent(new window.Event('mouseup'));
    press(canvas);
    assert.deepEqual([moves, ups, messages.length], [1, 1, 5]);
    window.close();
});

test('keys pressed on the focused frame around the canvas reach the project', () => {
    const {window} = new JSDOM('<div tabindex="-1" id="frame"><button>Go</button><canvas></canvas></div>');
    const {document} = window;
    const canvas = document.querySelector('canvas');
    const messages = [];
    const detach = attachStageInput({
        document, canvas, onMove: () => {}, onUp: () => {}, releasePointer: () => false,
        postIO: (device, data) => messages.push([device, data])
    });
    const key = (element, type) => element.dispatchEvent(new window.KeyboardEvent(type, {
        key: 'a', code: 'KeyA', keyCode: 65, bubbles: true, cancelable: true
    }));
    key(document.querySelector('button'), 'keydown');
    key(document.querySelector('button'), 'keyup');
    assert.deepEqual(messages, []);
    key(document.getElementById('frame'), 'keydown');
    key(document.getElementById('frame'), 'keyup');
    assert.deepEqual(messages, [
        ['keyboard', {key: 'a', keyCode: 65, isDown: true}],
        ['keyboard', {key: 'a', keyCode: 65, isDown: false}]
    ]);
    detach();
    window.close();
});

test('chat and guide focus, IME composition and hiding release stage keys without a second keyup', () => {
    const {window} = new JSDOM('<canvas tabindex="0"></canvas><input><button>Next</button>');
    const {document} = window;
    const canvas = document.querySelector('canvas');
    const messages = [];
    const detach = attachStageInput({
        document, canvas, onMove: () => {}, onUp: () => {}, releasePointer: () => false,
        postIO: (_, data) => messages.push(data)
    });
    const key = (name, options = {}) => canvas.dispatchEvent(new window.KeyboardEvent(name, {
        key: 'Process', code: 'KeyA', keyCode: 229, bubbles: true, ...options
    }));
    const pair = [{key: 'a', keyCode: 65, isDown: true}, {key: 'a', keyCode: 65, isDown: false}];
    for (const control of document.querySelectorAll('input,button')) {
        canvas.focus();
        key('keydown');
        control.focus();
        assert.deepEqual(messages.splice(0), pair);
        canvas.focus();
        key('keydown', {repeat: true});
        key('keyup');
        assert.deepEqual(messages, []);
    }
    key('keydown', {isComposing: true});
    key('keydown');
    canvas.dispatchEvent(new window.CompositionEvent('compositionstart', {bubbles: true}));
    key('keydown');
    key('keyup');
    canvas.dispatchEvent(new window.CompositionEvent('compositionend', {bubbles: true}));
    assert.deepEqual(messages.splice(0), pair);
    key('keydown');
    Object.defineProperty(document, 'hidden', {value: true});
    document.dispatchEvent(new window.Event('visibilitychange'));
    key('keyup');
    detach();
    assert.deepEqual(messages, pair);
    window.close();
});
