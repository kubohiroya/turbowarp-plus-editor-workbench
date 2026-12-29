// SPDX-License-Identifier: MPL-2.0
/** Keeping costume edits and sound recordings with the costume and the sprite they were started for. */
import React from 'react';
import {extendPaintConversion, type ImageConversion} from './paint-conversion.js';
import {keepPaintCenter, type PaintCenter} from './paint-center.js';

interface EditSession {
    select(vm: any, index: number): void;
    begin(): (() => boolean) & {
        /** Where the edit belongs once its editor has left it. Code Views before 0.50.2 does not tell. */
        leftAsset?(): {target: object; index: number} | undefined;
    };
    cancelPending(): void;
    close(): void;
}
interface PaintEditorParts {
    componentDidMount?(): void;
    componentDidUpdate?(...before: any[]): void;
    shouldComponentUpdate(props: any, state: any): boolean;
    componentWillUnmount(): void;
}

/** Save a converted image to its own costume, also when another sprite is selected by now. */
function beginConversion(vm: any, edits: EditSession): ImageConversion {
    const isCurrent = edits.begin();
    return {
        isCurrent,
        saveLater(draw) {
            const left = isCurrent.leftAsset?.();
            if (!left) return;
            const {image, rotationCenterX, rotationCenterY} = draw();
            // Through the VM's own method, which other parts of the editor follow. Only this call sees the other sprite.
            vm.updateBitmap.call(Object.create(vm, {
                editingTarget: {value: left.target},
                _updateBitmap: {value: (...args: unknown[]) => vm._updateBitmap(...args)}
            }), left.index, image, rotationCenterX, rotationCenterY, 2);
        }
    };
}

/**
 * Tell the paint editor when a converted image is out of date, start its toolbar with `renderToolbar`,
 * and keep the drawing in place when the window changes its size.
 */
export function extendPaintEditor (PaintEditorWrapper: new (props: any) => React.Component<any, any> & PaintEditorParts, {
    createSession, renderToolbar
}: {
    createSession(): EditSession;
    renderToolbar(props: {onManageFonts(): void}): React.ReactNode;
}) {
    return class extends PaintEditorWrapper {
        edits = createSession();
        beginConversion = () => beginConversion(this.props.vm, this.edits);
        center?: PaintCenter;
        constructor (props: any) {
            super(props);
            this.edits.select(props.vm, props.selectedCostumeIndex);
        }
        componentDidMount () {
            super.componentDidMount?.();
            this.center = keepPaintCenter(this);
        }
        componentDidUpdate (...before: any[]) {
            super.componentDidUpdate?.(...before);
            this.center?.update();
        }
        shouldComponentUpdate (props: any, state: any) {
            // The costumes of a sprite share one view.
            if (props.zoomLevelId !== this.props.zoomLevelId) this.center?.reset();
            // Also when nothing is drawn again: the same image can now be another costume.
            this.edits.select(props.vm, props.selectedCostumeIndex);
            return super.shouldComponentUpdate(props, state);
        }
        componentWillUnmount () {
            this.edits.close();
            this.center?.stop();
            super.componentWillUnmount();
        }
        render () {
            const editor = super.render() as React.ReactElement<any> | null;
            return editor && React.cloneElement(editor, {
                extendEditor: extendPaintConversion,
                toolbarStart: renderToolbar({onManageFonts: this.props.onManageFonts}),
                beginImageConversion: this.beginConversion,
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
