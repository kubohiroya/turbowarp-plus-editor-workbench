// SPDX-License-Identifier: MPL-2.0
/** What this package adds to the GUI's own containers. The GUI hands each container over and uses the result. */
import React from 'react';
import type {SpriteAssetSelection} from './sprite-tabs.js';
import {attachStageInput} from './stage-input.js';

const assetTabs = {
    costume: {index: 'selectedCostumeIndex', assets: 'getCostumes', select: 'handleSelectCostume',
        fallback: (target: any) => target.currentCostume},
    sound: {index: 'selectedSoundIndex', assets: 'getSounds', select: 'handleSelectSound', fallback: () => 0}
} as const;

/** Keep the costume or sound tab's selection in its `assetSelection` prop, which each sprite tab has its own of. */
export function extendAssetTab (AssetTab: new (props: any) => React.Component<any, any>, kind: keyof typeof assetTabs) {
    const {index, assets, select, fallback} = assetTabs[kind];
    const restore = (props: {assetSelection?: SpriteAssetSelection; vm: any}, otherwise: number) => {
        const target = props.vm.editingTarget;
        return (target && props.assetSelection?.restore(target, target[assets]())) ?? otherwise;
    };
    return class extends AssetTab {
        constructor (props: any) {
            super(props);
            this.state = {...this.state, [index]: restore(props, this.state[index])};
        }
        componentDidMount () {
            super.componentDidMount?.();
            this.rememberSelection();
        }
        componentWillReceiveProps (next: any) {
            super.componentWillReceiveProps?.(next, undefined);
            const target = next.sprites[next.editingTarget] ?? next.stage;
            if (!target?.[`${kind}s`] || !next.assetSelection || (this.props.assetSelection === next.assetSelection &&
                this.props.editingTarget === next.editingTarget)) return;
            this.setState({[index]: restore(next, fallback(target))});
        }
        componentDidUpdate (...args: [any, any, any]) {
            super.componentDidUpdate?.(...args);
            this.rememberSelection();
        }
        rememberSelection () {
            const {assetSelection, vm} = this.props;
            const target = vm.editingTarget;
            if (target) assetSelection?.remember(target, target[assets]()[this.state[index]], (this as any)[select]);
        }
    };
}

const spriteName = {
    id: 'gui.SpriteInfo.spritePlaceholder',
    defaultMessage: 'Name',
    description: 'Placeholder text for sprite name'
};

/** Let a sprite be renamed from its menu, in the GUI's own prompt, where the sprite's properties are in a tab. */
export function extendTargetPane (TargetPane: React.ComponentType<any>, {Prompt}: {Prompt: React.ComponentType<any>}) {
    return function RenamingTargetPane (props: any) {
        const {vm, intl, renameSpriteLabel} = props;
        const [target, setTarget] = React.useState<any>(null);
        if (!renameSpriteLabel) return <TargetPane {...props} />;
        const close = () => setTarget(null);
        const rename = (value: string) => {
            const name = value.trim();
            if (name && vm.runtime.getTargetById(target.id) === target) vm.renameSprite(target.id, name);
            close();
        };
        return <>
            <TargetPane {...props} onRenameSprite={(id: string) => {
                const chosen = vm.runtime.getTargetById(id);
                if (chosen && !chosen.isStage) setTarget(chosen);
            }} />
            {target && <Prompt defaultValue={target.getName()} isStage={false} label={intl.formatMessage(spriteName)}
                showCloudOption={false} showListMessage={false} showVariableOptions={false} title={renameSpriteLabel}
                onCancel={close} onOk={rename} />}
        </>;
    };
}

type ContainerClass<Parts> = new (props: any) => React.Component<any, any> & Parts;

interface StageParts {
    canvas: HTMLCanvasElement;
    rect: {width: number; height: number};
    updateRect(): void;
    onMouseMove(event: Event): void;
    onMouseUp(event: Event): void;
    handleDoubleClick(event: Event): void;
    onStartDrag(x: number, y: number): void;
    onStopDrag(x: number, y: number): void;
    cancelMouseDownTimeout(): void;
}

/**
 * Let the stage work in a panel or another window: its `stageInput` prop names the document that window has, and says
 * whether the canvas can move without the window resizing. The project decides which sprites can be chosen or dragged.
 */
export function extendStage (Stage: ContainerClass<StageParts>, {canSelectSprite, canStartDrag}: {
    canSelectSprite(vm: any): boolean; canStartDrag(vm: any): boolean;
}) {
    return class extends Stage {
        detachInput: (() => void) | undefined;
        componentDidMount () {
            super.componentDidMount?.();
            this.attachInput();
        }
        shouldComponentUpdate (next: any, nextState: any) {
            const {stageDisplayWidth, stageInput} = this.props;
            return stageDisplayWidth !== next.stageDisplayWidth ||
                stageInput?.document !== next.stageInput?.document ||
                stageInput?.refreshBounds !== next.stageInput?.refreshBounds ||
                (super.shouldComponentUpdate?.(next, nextState, undefined) ?? true);
        }
        componentDidUpdate (...args: [any, any, any]) {
            if (args[0].stageInput?.document !== this.props.stageInput?.document) {
                this.detachInput?.();
                this.attachInput();
            }
            super.componentDidUpdate?.(...args);
        }
        componentWillUnmount () {
            this.detachInput?.();
            super.componentWillUnmount?.();
        }
        attachInput () {
            const external = this.props.stageInput?.document;
            this.detachInput = external && attachStageInput({
                document: external,
                canvas: this.canvas,
                onMove: this.onMouseMove,
                onUp: this.onMouseUp,
                postIO: (device, data) => this.props.vm.postIOData(device, data),
                releasePointer: () => {
                    if (!this.state.mouseDown) return false;
                    this.cancelMouseDownTimeout();
                    if (this.state.isDragging) this.onStopDrag(-1, -1);
                    this.setState({mouseDown: false, mouseDownPosition: null});
                    return true;
                }
            });
        }
        acceptsPointer (event: Event) {
            // While the stage is in another window, that window's events move the pointer instead.
            if (this.detachInput && event.currentTarget === document) return false;
            if (!this.props.stageInput?.refreshBounds) return true;
            this.updateRect();
            return this.rect.width > 0 && this.rect.height > 0;
        }
        onMouseMove (event: Event) {
            if (this.acceptsPointer(event)) super.onMouseMove(event);
        }
        onMouseUp (event: Event) {
            if (this.acceptsPointer(event)) super.onMouseUp(event);
        }
        handleDoubleClick (event: Event) {
            if (canSelectSprite(this.props.vm)) super.handleDoubleClick(event);
        }
        onStartDrag (x: number, y: number) {
            if (canStartDrag(this.props.vm)) super.onStartDrag(x, y);
        }
        render () {
            // The GUI hands every prop it does not know to the element it draws.
            const {type, key, props: {stageInput, ...props}} = super.render() as React.ReactElement<any>;
            return React.createElement(type, {...props, key});
        }
    };
}

interface ProjectFile {file: File; handle?: FileSystemFileHandle | null}

interface FileUploaderParts {
    expectingFileUploadFinish: boolean;
    handleChange(event: any): void;
    removeFileObjects(): void;
}

/**
 * Open the chosen file in a new tab where the project asks for that. Otherwise the GUI loads it here, and the previous
 * project keeps its file, its title and its place until the new one has loaded.
 */
export function extendFileUploader (Uploader: ContainerClass<FileUploaderParts> & {defaultProps?: any}, {
    fileTypes, openInNewTab, loadedTitle, fileOpened
}: {
    fileTypes: readonly object[];
    openInNewTab(vm: any, request: ProjectFile & {kind: 'file'}): boolean;
    loadedTitle(vm: any): string | undefined;
    fileOpened(vm: any, file: File | null): void;
}) {
    class ChosenFileUploader extends Uploader {
        chosen: ProjectFile | undefined;
        handleChange (event: any) {
            const {files, handle} = event.target;
            const file = files?.[0];
            if (!file) {
                super.handleChange(event);
                return;
            }
            if (openInNewTab(this.props.vm, {kind: 'file', file, handle}) === true) {
                this.expectingFileUploadFinish = false;
                this.removeFileObjects();
                this.props.closeFileMenu();
                return;
            }
            this.chosen = {file, handle};
            // Without the handle, the GUI leaves the previous project's in place.
            super.handleChange({target: {files}});
        }
        removeFileObjects () {
            super.removeFileObjects();
            this.chosen = undefined;
        }
    }
    return class extends React.Component<any> {
        static defaultProps = Uploader.defaultProps;
        uploader: ChosenFileUploader | null = null;
        loading: ProjectFile | undefined;
        recovered = false;
        setUploader = (uploader: ChosenFileUploader | null) => {
            this.uploader = uploader;
        };
        showOpenFilePicker = (options: object) => this.props.showOpenFilePicker({...options, types: fileTypes});
        onLoadingStarted = () => {
            this.loading = this.uploader?.chosen;
            this.recovered = false;
            this.props.onLoadingStarted();
        };
        // The GUI sets the title as soon as the project has loaded.
        onSetProjectTitle = (title: string) => {
            const {vm, onSetFileHandle, onSetProjectTitle} = this.props;
            const {file = null, handle = null} = this.loading ?? {};
            onSetFileHandle(file && /\.sb3$/i.test(file.name) ? handle : null);
            onSetProjectTitle(loadedTitle(vm) ?? title);
            fileOpened(vm, file);
        };
        onLoadingFailed = (error: unknown) => {
            this.recovered = this.props.onLoadingFailed(error) === true;
        };
        onLoadingFinished = (...args: unknown[]) => {
            this.loading = undefined;
            // Whoever recovered from the failure has already left the loading state.
            if (!this.recovered) this.props.onLoadingFinished(...args);
        };
        render () {
            return <ChosenFileUploader {...this.props} ref={this.setUploader}
                showOpenFilePicker={this.props.showOpenFilePicker && this.showOpenFilePicker}
                onLoadingStarted={this.onLoadingStarted} onSetProjectTitle={this.onSetProjectTitle}
                onLoadingFailed={this.onLoadingFailed} onLoadingFinished={this.onLoadingFinished} />;
        }
    };
}
