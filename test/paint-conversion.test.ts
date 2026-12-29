import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import React from 'react';
import {extendPaintConversion} from '../dist/paint-conversion.js';

const native = globalThis.Image;
class FakeImage extends EventTarget {
    static last: FakeImage;
    onload?: (event: Event) => void;
    onerror?: (event: Event) => void;
    constructor () {
        super();
        FakeImage.last = this;
        // As in a browser, a handler that was assigned is called with the listeners.
        for (const type of ['load', 'error'] as const) this.addEventListener(type, event => this[`on${type}`]?.(event));
    }
}
beforeEach(() => { globalThis.Image = FakeImage as any; });
afterEach(() => { globalThis.Image = native; });

/** Changes the format and converts the image as the paint editor does, with its store in `format`. */
const setup = ({inline = (svg: string) => `${svg}+fonts`, createsImage = true} = {}) => {
    const log: string[] = [];
    const state = {current: true};
    const Drawn = () => null;
    class PaintEditor {
        canvas = {};
        props: any;
        constructor (props: any) {
            this.props = props;
            props.extendEditor?.(this);
            this.onMouseDown = this.onMouseDown.bind(this);
        }
        componentDidUpdate (before: any) {
            if (this.props.isEyeDropping !== before.isEyeDropping) log.push('eye dropper');
            if (this.props.format === 'VECTOR' && before.format.startsWith('BITMAP')) log.push('to vector');
            else if (before.format.startsWith('VECTOR') && this.props.format === 'BITMAP') {
                const {onUpdateImage, fontInlineFn} = this.props;
                const svg = fontInlineFn('svg');
                if (!createsImage) return;
                const image = new Image();
                image.onload = () => { log.push(`draw ${svg}`); onUpdateImage(false, 'BITMAP'); };
                image.onerror = () => { log.push('draw without svg'); onUpdateImage(false, 'BITMAP'); };
            }
        }
        onMouseDown () { log.push('mouse down'); }
        render () { return React.createElement(Drawn as any, {onSwitchToBitmap: this.props.handleSwitchToBitmap, name: this.props.name}); }
    }
    const update = (change: object) => {
        const before = editor.props;
        editor.props = {...before, ...change};
        editor.componentDidUpdate(before);
    };
    const props = {
        name: 'costume1', format: 'VECTOR', isEyeDropping: false, toolbarStart: 'fonts', fontInlineFn: inline,
        extendEditor: extendPaintConversion,
        beginImageConversion: () => { log.push('begin'); return {isCurrent: () => state.current}; },
        cancelImageConversion: () => { log.push('cancel'); },
        onUpdateImage: (...image: unknown[]) => log.push(`update ${image.join()} as ${editor.props.format}`),
        handleSwitchToBitmap: () => { log.push('switch'); update({format: 'BITMAP'}); }
    };
    const editor: any = new PaintEditor(props);
    return {editor, state, log, update, convert: () => editor.render().props.onSwitchToBitmap()};
};
const finish = (type: 'load' | 'error') => FakeImage.last.dispatchEvent(new Event(type));

test('the image stays a vector image until its bitmap is ready, and is converted once', () => {
    const {editor, log, convert} = setup();
    convert();
    assert.deepEqual(log, ['begin']);
    assert.equal(editor.props.format, 'VECTOR');
    finish('load');
    assert.deepEqual(log, ['begin', 'draw svg+fonts', 'update false,BITMAP as VECTOR', 'switch']);
    assert.equal(editor.props.format, 'BITMAP');
});

test('a bitmap that is out of date changes nothing', () => {
    for (const type of ['load', 'error'] as const) {
        const {editor, state, log, convert} = setup();
        convert();
        state.current = false;
        finish(type);
        assert.deepEqual(log, ['begin'], type);
        assert.equal(editor.props.format, 'VECTOR');
    }
});

test('the paint editor falls back when the drawing cannot be loaded as an image', () => {
    const {log, convert} = setup();
    convert();
    finish('error');
    assert.deepEqual(log, ['begin', 'draw without svg', 'update false,BITMAP as VECTOR', 'switch']);
});

test('only the image of the conversion is guarded', () => {
    const {convert} = setup();
    convert();
    assert.equal(globalThis.Image, FakeImage);
    const none = setup({createsImage: false});
    none.convert();
    assert.equal(globalThis.Image, FakeImage);
    const failing = setup({inline: () => { throw new Error('fonts'); }});
    assert.throws(failing.convert, /fonts/);
    assert.equal(globalThis.Image, FakeImage);
});

test('other changes of the paint editor go on as before', () => {
    const {editor, log, update} = setup();
    // Undo and an opened bitmap change the format without a conversion.
    update({format: 'BITMAP', isEyeDropping: true});
    update({format: 'VECTOR'});
    assert.deepEqual(log, ['eye dropper', 'to vector']);
    log.length = 0;
    editor.onMouseDown({target: {}});
    editor.onMouseDown({target: editor.canvas});
    assert.deepEqual(log, ['mouse down', 'cancel', 'mouse down']);
    const {props} = editor.render();
    assert.deepEqual([props.name, props.toolbarStart], ['costume1', 'fonts']);
});
