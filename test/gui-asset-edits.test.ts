import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {captureRecordingTarget, createAssetEditSession} from '@kubohiroya/turbowarp-plus-editor-code-views/asset-edit-session';
import {extendPaintEditor, extendRecordModal} from '../dist/gui-asset-edits.js';

const settle = () => new Promise(resolve => setImmediate(resolve));

/** Records, encodes and adds a sound as the GUI's modal does. The encoding waits to be let through. */
const setupRecording = () => {
    const log: string[] = [];
    const sprites: any = {cat: {id: 'cat'}, dog: {id: 'dog'}};
    let encoded: () => void;
    let decoded: (() => void) | undefined;
    class RecordModal extends React.Component<any, any> {
        constructor (props: any) {
            super(props);
            this.state = {recording: false, encoding: false, samples: 'samples'};
            this.handleRecord = this.handleRecord.bind(this);
            this.handleSubmit = this.handleSubmit.bind(this);
        }
        setState (change: any, done?: () => void) {
            this.state = {...this.state, ...change};
            done?.();
        }
        handleRecord () { this.setState({recording: true}); }
        handleSubmit () {
            this.setState({encoding: true}, () => {
                const {vm} = this.props;
                const {samples} = this.state;
                void new Promise<void>(resolve => { encoded = resolve; }).then(() => {
                    vm.addSound({asset: vm.runtime.storage.createAsset(samples)}).then(() => {
                        this.props.onClose();
                        this.props.onNewSound();
                    });
                });
            });
        }
    }
    const vm = {
        editingTarget: sprites.cat,
        runtime: {getTargetById: (id: string) => sprites[id], storage: {createAsset: (samples: string) => `${samples}.wav`}},
        addSound (this: unknown, sound: any, id: string) {
            assert.equal(this, vm);
            return new Promise<void>(resolve => { decoded = resolve; }).then(() => { log.push(`${sound.asset} to ${id}`); });
        }
    };
    const Extended = extendRecordModal(RecordModal as any, {captureTarget: captureRecordingTarget as any});
    const modal: any = new Extended({vm, onClose: () => log.push('close'), onNewSound: () => log.push('new sound')});
    return {modal, vm, sprites, log,
        encode: async () => { encoded(); await settle(); },
        decode: async () => { decoded?.(); await settle(); }};
};

test('a recording is added to the sprite it was started for', async () => {
    const {modal, log, encode, decode} = setupRecording();
    modal.handleRecord();
    assert.equal(modal.state.recording, true);
    modal.handleSubmit();
    assert.equal(modal.state.encoding, true);
    await encode();
    assert.deepEqual(log, []);
    await decode();
    assert.deepEqual(log, ['samples.wav to cat', 'close', 'new sound']);
});

test('the sound tab is not told while it shows another sprite', async () => {
    // The other sprite is selected before the recording is saved, while it is encoded, and while it is added.
    for (const moment of ['submit', 'encode', 'decode']) {
        const {modal, vm, sprites, log, encode, decode} = setupRecording();
        const selectAt = (now: string) => { if (now === moment) vm.editingTarget = sprites.dog; };
        modal.handleRecord();
        selectAt('submit');
        modal.handleSubmit();
        selectAt('encode');
        await encode();
        selectAt('decode');
        await decode();
        assert.deepEqual(log, ['samples.wav to cat', 'close'], moment);
    }
    const {modal, vm, sprites, log, encode, decode} = setupRecording();
    modal.handleRecord();
    vm.editingTarget = sprites.dog;
    modal.handleSubmit();
    await encode();
    vm.editingTarget = sprites.cat;
    await decode();
    assert.deepEqual(log, ['samples.wav to cat', 'close', 'new sound']);
});

test('a recording whose sprite is gone is added nowhere', async () => {
    const {modal, vm, sprites, log, encode, decode} = setupRecording();
    modal.handleRecord();
    modal.handleSubmit();
    delete sprites.cat;
    vm.editingTarget = sprites.dog;
    await encode();
    await decode();
    assert.deepEqual(log, ['close']);
});

test('each recording has its own sprite', async () => {
    const {modal, vm, sprites, log, encode, decode} = setupRecording();
    modal.handleRecord();
    vm.editingTarget = sprites.dog;
    modal.handleRecord();
    modal.handleSubmit();
    await encode();
    await decode();
    assert.deepEqual(log, ['samples.wav to dog', 'close', 'new sound']);
});

const setupPainting = () => {
    const log: string[] = [];
    const Drawn = () => null;
    class PaintEditorWrapper extends React.Component<any, any> {
        shouldComponentUpdate (next: any) { return this.props.imageId !== next.imageId; }
        componentWillUnmount () { log.push('unmount'); }
        render () {
            return this.props.imageId ? React.createElement(Drawn as any, {name: this.props.name, theme: 'light'}) : null;
        }
    }
    const Extended = extendPaintEditor(PaintEditorWrapper as any, {
        createSession: () => createAssetEditSession('costume') as any,
        renderToolbar: ({onManageFonts}) => React.createElement('button', {onClick: onManageFonts})
    });
    const costumes = [{}, {}];
    const target = {id: 'cat', getCostumes: () => costumes, getSounds: () => []};
    const vm = {editingTarget: target, runtime: {getTargetById: () => target}};
    const onManageFonts = () => {};
    const props = {vm, selectedCostumeIndex: 0, imageId: 'cat1', name: 'costume1', onManageFonts};
    const editor: any = new Extended(props);
    /** As React does it: the new props are in place whether or not the editor is drawn again. */
    const update = (change: object) => {
        const next = {...editor.props, ...change};
        const draws = editor.shouldComponentUpdate(next, editor.state);
        editor.props = next;
        return draws;
    };
    return {editor, update, log, Drawn, onManageFonts};
};

test('the paint editor receives the toolbar and the edit session with its own props', () => {
    const {editor, update, Drawn, onManageFonts} = setupPainting();
    const drawn = editor.render();
    assert.equal(drawn.type, Drawn);
    assert.deepEqual([drawn.props.name, drawn.props.theme], ['costume1', 'light']);
    assert.equal(drawn.props.toolbarStart.props.onClick, onManageFonts);
    update({name: 'renamed', imageId: 'cat2'});
    const again = editor.render();
    assert.equal(again.props.beginImageConversion, drawn.props.beginImageConversion);
    assert.equal(again.props.cancelImageConversion, drawn.props.cancelImageConversion);
    update({imageId: ''});
    assert.equal(editor.render(), null);
});

test('a conversion is current until another costume, a newer edit or a drawing comes first', () => {
    const {editor, update, log} = setupPainting();
    const {beginImageConversion, cancelImageConversion: cancel} = editor.render().props;
    const begin = () => beginImageConversion().isCurrent;
    const first = begin();
    assert.equal(first(), true);
    assert.equal(update({}), false);
    assert.equal(first(), true);
    const second = begin();
    assert.deepEqual([first(), second()], [false, true]);
    cancel();
    assert.equal(second(), false);
    // Another costume is selected although nothing is drawn again.
    const third = begin();
    assert.equal(update({selectedCostumeIndex: 1}), false);
    assert.equal(third(), false);
    const fourth = begin();
    assert.equal(fourth(), true);
    editor.componentWillUnmount();
    assert.deepEqual([fourth(), log], [false, ['unmount']]);
});

test('a conversion its editor has left is saved to its own costume through the VM', () => {
    const cat = {id: 'cat'}, dog = {id: 'dog'};
    const image = {image: 'pixels', rotationCenterX: 3, rotationCenterY: 4};
    const saved: unknown[] = [];
    const updated: unknown[] = [];
    const vm: any = {
        editingTarget: cat,
        updateBitmap (index: number, ...rest: unknown[]) { return this._updateBitmap([this.editingTarget.id, index], ...rest); },
        _updateBitmap (...args: unknown[]) { saved.push(args); this.emitTargetsUpdate(); },
        emitTargetsUpdate () { updated.push(this === vm && this.editingTarget.id); }
    };
    let left: {target: object; index: number} | undefined;
    const editorWith = (session: object) => new (extendPaintEditor(class extends React.Component<any, any> {
        shouldComponentUpdate () { return false; }
        componentWillUnmount () {}
        render () { return React.createElement('div'); }
    } as any, {createSession: () => ({select () {}, cancelPending () {}, close () {}, ...session}) as any, renderToolbar: () => null}))(
        {vm, selectedCostumeIndex: 0}) as any;
    const conversion = editorWith({begin: () => Object.assign(() => false, {leftAsset: () => left})})
        .render().props.beginImageConversion();
    conversion.saveLater(() => assert.fail('an image that is out of date is not drawn'));
    left = {target: cat, index: 1};
    vm.editingTarget = dog;
    conversion.saveLater(() => image);
    assert.deepEqual(saved, [[['cat', 1], 'pixels', 3, 4, 2]]);
    assert.deepEqual(updated, ['dog'], 'the selected sprite stays selected');
    // An older Code Views does not tell where the edit belongs.
    editorWith({begin: () => () => false}).render().props.beginImageConversion()
        .saveLater(() => assert.fail('it is dropped as before'));
});
