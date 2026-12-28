// SPDX-License-Identifier: MPL-2.0
/** Keeping costume edits and sound recordings with the costume and the sprite they were started for. */
import React from 'react';

interface EditSession {
    select(vm: any, index: number): void;
    begin(): () => boolean;
    cancelPending(): void;
    close(): void;
}
interface PaintEditorParts {
    shouldComponentUpdate(props: any, state: any): boolean;
    componentWillUnmount(): void;
}

/** Tell the paint editor when a converted image is out of date, and start its toolbar with `renderToolbar`. */
export function extendPaintEditor (PaintEditorWrapper: new (props: any) => React.Component<any, any> & PaintEditorParts, {
    createSession, renderToolbar
}: {
    createSession(): EditSession;
    renderToolbar(props: {onManageFonts(): void}): React.ReactNode;
}) {
    return class extends PaintEditorWrapper {
        edits = createSession();
        constructor (props: any) {
            super(props);
            this.edits.select(props.vm, props.selectedCostumeIndex);
        }
        shouldComponentUpdate (props: any, state: any) {
            // Also when nothing is drawn again: the same image can now be another costume.
            this.edits.select(props.vm, props.selectedCostumeIndex);
            return super.shouldComponentUpdate(props, state);
        }
        componentWillUnmount () {
            this.edits.close();
            super.componentWillUnmount();
        }
        render () {
            const editor = super.render() as React.ReactElement<any> | null;
            return editor && React.cloneElement(editor, {
                toolbarStart: renderToolbar({onManageFonts: this.props.onManageFonts}),
                beginImageConversion: this.edits.begin,
                cancelImageConversion: this.edits.cancelPending
            });
        }
    };
}

interface RecordModalParts {
    handleRecord(): void;
    handleSubmit(): void;
}

/**
 * Add a recording to the sprite it was started for, even when another one is selected before it is saved.
 * `captureTarget` gives a function that finds that sprite's id again, or nothing once the sprite is gone.
 */
export function extendRecordModal (RecordModal: new (props: any) => React.Component<any, any> & RecordModalParts, {captureTarget}: {
    captureTarget(vm: any): (vm: any) => string | undefined;
}) {
    return class extends RecordModal {
        recordingTarget: (vm: any) => string | undefined;
        handleRecord () {
            this.recordingTarget = captureTarget(this.props.vm);
            super.handleRecord();
        }
        handleSubmit () {
            let targetId: string | undefined;
            // The GUI encodes the recording first and then calls `addSound`, so the sprite is looked up only then.
            const vmForRecording = (vm: any) => Object.create(vm, {
                addSound: {value: (sound: object) => {
                    targetId = this.recordingTarget(vm);
                    return targetId ? vm.addSound(sound, targetId) : Promise.resolve();
                }}
            });
            // The same modal for this one call of the GUI's method, with its own `props`.
            super.handleSubmit.call(Object.create(this, {
                props: {get: () => ({
                    ...this.props,
                    vm: vmForRecording(this.props.vm),
                    onNewSound: () => {
                        // The sound tab selects the newest sound of the sprite it shows.
                        if (targetId && targetId === this.props.vm.editingTarget?.id) this.props.onNewSound();
                    }
                })},
                setState: {value: (...change: [any, (() => void)?]) => this.setState(...change)}
            }));
        }
    };
}
