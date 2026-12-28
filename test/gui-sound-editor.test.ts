import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {createAssetEditSession} from '@kubohiroya/turbowarp-plus-editor-code-views/asset-edit-session';
import {extendSoundEditor} from '../dist/gui-containers.js';

/** As the host does it: the history moves when the sound is accepted. */
const moveHistory = async (editor: any, direction: 'undo' | 'redo') => {
    const [from, to] = direction === 'undo' ? [editor.undoStack, editor.redoStack] : [editor.redoStack, editor.undoStack];
    const {samples, sampleRate, trimStart, trimEnd} = from.at(-1);
    const accepted = () => {
        to.push(editor.getUndoItem());
        from.pop();
    };
    if (await editor.submitNewSamples(samples, sampleRate, accepted)) editor.setState({trimStart, trimEnd}, () => editor.handlePlay());
};

/** Encodes, stores and undoes as the GUI's editor does. Each encoding and each effect waits to be let through. */
const setup = () => {
    const waiting: (() => void)[] = [];
    const wait = () => new Promise<void>(resolve => { waiting.push(resolve); });
    const next = async () => {
        waiting.shift()!();
        await new Promise(resolve => setImmediate(resolve));
    };
    const stored: [number, string][] = [];
    class SoundEditor extends React.Component<any, any> {
        redoStack: any[] = [];
        undoStack: any[] = [];
        audioBufferPlayer = {buffer: {length: 9, sound: 'original'}};
        played = 0;
        constructor (props: any) {
            super(props);
            this.state = {trimStart: null, trimEnd: null};
            for (const name of ['handleUndo', 'handleRedo', 'submitNewSamples', 'handlePlay']) (this as any)[name] = (this as any)[name].bind(this);
        }
        setState (change: any, done?: () => void) {
            this.state = {...this.state, ...change};
            done?.();
        }
        handlePlay () { this.played++; }
        componentWillReceiveProps () {}
        componentWillUnmount () {}
        resetState (sound: any) { this.audioBufferPlayer = {buffer: {length: 9, sound}}; }
        getUndoItem () { return {samples: this.audioBufferPlayer.buffer.sound, sampleRate: 1, ...this.state}; }
        submitNewSamples (samples: any, sampleRate: number, skipUndo?: unknown) {
            return wait().then(() => {
                if (!skipUndo) {
                    this.redoStack = [];
                    this.undoStack.push(this.getUndoItem());
                }
                (this as any).resetState(samples, sampleRate);
                stored.push([this.props.soundIndex, samples]);
                return true;
            }).catch(() => false);
        }
        handleEffect (name: string) {
            void wait().then(() => this.submitNewSamples(name, 1)).then(done => {
                if (done) this.setState({trimStart: 0}, this.handlePlay);
            });
        }
        handleUndo () { assert.fail('the host moves the history'); }
        handleRedo () { assert.fail('the host moves the history'); }
    }
    const Extended = extendSoundEditor(SoundEditor as any,
        {createSession: () => createAssetEditSession('sound'), moveHistory});
    const sounds = [{}, {}];
    const target = {id: 'cat', getSounds: () => sounds, getCostumes: () => []};
    const vm = {editingTarget: target, runtime: {getTargetById: () => target}};
    const editor: any = new Extended({vm, soundIndex: 0});
    const show = (soundIndex: number) => {
        editor.componentWillReceiveProps({vm, soundIndex});
        editor.props = {vm, soundIndex};
    };
    const history = () => [editor.undoStack, editor.redoStack].map(stack => stack.map((item: any) => item.samples));
    return {editor, next, show, stored, history, sound: () => editor.audioBufferPlayer.buffer.sound};
};

test('edits, undo and redo are stored with their history', async () => {
    const {editor, next, stored, history, sound} = setup();
    editor.handleEffect('echo');
    await next(); await next();
    assert.deepEqual([sound(), history(), editor.state.trimStart, editor.played], ['echo', [['original'], []], 0, 1]);
    void editor.handleUndo();
    assert.deepEqual(history(), [['original'], []]);
    await next();
    assert.deepEqual([sound(), history(), editor.state.trimStart, editor.played], ['original', [[], ['echo']], null, 2]);
    void editor.handleRedo();
    await next();
    assert.deepEqual([sound(), history(), editor.played], ['echo', [['original'], []], 3]);
    void editor.submitNewSamples('cut', 1);
    await next();
    assert.deepEqual([history(), stored], [[['original', 'echo'], []], [[0, 'echo'], [0, 'original'], [0, 'echo'], [0, 'cut']]]);
});

test('an edit that is no longer current changes neither a sound nor the history', async () => {
    const {editor, next, show, stored, history, sound} = setup();
    void editor.submitNewSamples('first', 1);
    await next();
    void editor.handleUndo();
    await next();
    const before = [history(), sound(), [...stored], editor.played];
    // Another sound is shown while each kind of edit is on its way.
    for (const begin of [() => editor.submitNewSamples('late', 1), () => editor.handleRedo(), () => editor.handleEffect('late')]) {
        show(0);
        void begin();
        show(1);
        await next();
        assert.deepEqual([history(), sound(), stored, editor.played], before);
    }
    // A newer edit wins, also over one that ends later.
    show(0);
    const answers = [editor.submitNewSamples('older', 1), editor.submitNewSamples('newer', 1)];
    await next(); await next();
    assert.deepEqual([await Promise.all(answers), sound()], [[false, true], 'newer']);
    void editor.submitNewSamples('closed', 1);
    editor.componentWillUnmount();
    await next();
    assert.equal(sound(), 'newer');
});
