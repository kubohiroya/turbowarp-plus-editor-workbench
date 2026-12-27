// SPDX-License-Identifier: MPL-2.0
/**
 * The GUI's sound editor encodes each edit before it stores it. Another sound, sprite or edit can come first, so an edit
 * is stored only while it is still the current one, and undo and redo move the history only when their sound is stored.
 */
import React from 'react';

type IsCurrent = () => boolean;

interface EditSession {
    select(vm: any, index: number): void;
    begin(): IsCurrent;
    close(): void;
}
interface SoundEditorParts {
    redoStack: any[];
    audioBufferPlayer: {buffer: {length: number}};
    resetState(samples: Float32Array, sampleRate: number): void;
    submitNewSamples(samples: Float32Array, sampleRate: number, skipUndo?: boolean | (() => void), isCurrent?: IsCurrent): Promise<boolean>;
    handleEffect(name: string): void;
    handleUndo(): unknown;
    handleRedo(): unknown;
    componentWillReceiveProps(props: any): void;
    componentWillUnmount(): void;
}

export function extendSoundEditor (SoundEditor: new (props: any) => React.Component<any, any> & SoundEditorParts, {
    createSession, moveHistory
}: {
    createSession(): EditSession;
    moveHistory(editor: any, direction: 'undo' | 'redo'): unknown;
}) {
    /** The same editor for one call of the GUI's method, with some of its parts replaced. */
    const during = (editor: object, parts: PropertyDescriptorMap) => Object.create(editor, parts);

    return class extends SoundEditor {
        edits = createSession();
        constructor (props: any) {
            super(props);
            this.edits.select(props.vm, props.soundIndex);
        }
        componentWillReceiveProps (props: any) {
            this.edits.select(props.vm, props.soundIndex);
            super.componentWillReceiveProps(props);
        }
        componentWillUnmount () {
            this.edits.close();
            super.componentWillUnmount();
        }
        /** `skipUndo` as a function updates the history itself, once the sound is accepted. */
        submitNewSamples (samples: Float32Array, sampleRate: number, skipUndo: boolean | (() => void) = false,
            isCurrent: IsCurrent = this.edits.begin()) {
            if (!isCurrent()) return Promise.resolve(false);
            // The GUI stores nothing and answers false when anything here fails.
            const check = () => {
                if (!isCurrent()) throw new Error('A newer edit or another sound came first');
            };
            return super.submitNewSamples.call(during(this, {
                // Once the sound is encoded, the GUI first starts a new redo stack, unless it skips the history.
                redoStack: {
                    get: () => this.redoStack,
                    set: stack => {
                        check();
                        this.redoStack = stack;
                    }
                },
                resetState: {value: (...sound: [Float32Array, number]) => {
                    check();
                    if (typeof skipUndo === 'function') skipUndo();
                    this.resetState(...sound);
                }}
            }), samples, sampleRate, Boolean(skipUndo));
        }
        handleEffect (name: string) {
            if (this.audioBufferPlayer.buffer.length < 2) return;
            // The effect itself takes time, so the edit begins here.
            const isCurrent = this.edits.begin();
            super.handleEffect.call(during(this, {
                submitNewSamples: {value: (samples: Float32Array, sampleRate: number) =>
                    this.submitNewSamples(samples, sampleRate, false, isCurrent).then(stored => stored && isCurrent())},
                setState: {value: (...change: [any, (() => void)?]) => this.setState(...change)}
            }), name);
        }
        handleUndo () {
            return moveHistory(this, 'undo');
        }
        handleRedo () {
            return moveHistory(this, 'redo');
        }
    };
}
