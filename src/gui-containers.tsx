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
    onMouseDown(event: Event): void;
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
        onMouseDown (event: Event) {
            const {ownerDocument} = this.canvas;
            if (event.type !== 'touchstart' || ownerDocument === document) {
                super.onMouseDown(event);
                return;
            }
            // Another window's touches are not of this window's class, and the input to leave is in that window.
            const {touches, changedTouches} = event as TouchEvent;
            super.onMouseDown(Object.create(TouchEvent.prototype, Object.fromEntries(
                Object.entries({touches, changedTouches, button: undefined, preventDefault: undefined})
                    .map(([name, value]) => [name, {value}]))));
            if (this.props.isColorPicking) return;
            event.preventDefault();
            (ownerDocument.activeElement as HTMLElement | null)?.blur?.();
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
    fileTypes, openInNewTab, loadedTitle, fileOpened, recoverLoad
}: {
    fileTypes: readonly object[];
    openInNewTab(vm: any, request: ProjectFile & {kind: 'file'}): boolean;
    loadedTitle(vm: any): string | undefined;
    fileOpened(vm: any, file: File | null): void;
    /** True when the host has ended the failed load itself, the GUI's loading screen included. */
    recoverLoad?(error: unknown): boolean;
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
            this.recovered = recoverLoad?.(error) === true;
            if (this.recovered) this.props.closeFileMenu();
            // A GUI that still recovers by itself says so.
            else this.recovered = this.props.onLoadingFailed(error) === true;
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

interface BlocksParts {
    workspace: any;
    ScratchBlocks: any;
    attachVM(): void;
    detachVM(): void;
    onWorkspaceUpdate(data: {xml: string}): void;
}

interface Disposable {dispose(): void}

/** What the code area needs from the code views while the GUI loads another sprite into it. */
export interface CodeWorkspace extends Disposable {
    blockListener(event: any): void;
    beforeReload(): void;
    load(action: () => void): void;
    afterReload(): void;
}

/**
 * Attach the code views and the script tools to the code area, and report when its workspace is ready and about to
 * be disposed. `layoutWidth`, `onWorkspaceReady` and `onWorkspaceWillDispose` stay here: the GUI hands every prop it
 * does not know to the element it draws.
 */
export function extendBlocks (Blocks: ContainerClass<BlocksParts> & {defaultOptions?: any}, {
    attachCodeWorkspace, attachScriptTools, startupReady, onError
}: {
    attachCodeWorkspace?(context: any): CodeWorkspace;
    attachScriptTools?(context: any): Disposable | null;
    startupReady(): Promise<unknown>;
    onError(error: unknown): void;
}) {
    const Owner = React.createContext<{
        ready(workspace: any, blocks: any): void; willDispose(): void;
    }>({ready () {}, willDispose () {}});

    class AttachedBlocks extends Blocks {
        static contextType = Owner;
        declare context: React.ContextType<typeof Owner>;
        code: CodeWorkspace | undefined;
        tools: Disposable | null | undefined;
        // The GUI calls this once its workspace exists, and detachVM just before it disposes of the workspace.
        attachVM () {
            const {props: {vm, options, isRtl, theme, locale}, workspace, ScratchBlocks} = this;
            const colours = theme.getBlockColors();
            const defaults = Blocks.defaultOptions;
            this.code = attachCodeWorkspace?.({vm, ScratchBlocks, workspace, onError, options: {
                ...defaults, ...options, rtl: isRtl, colours,
                zoom: {...defaults?.zoom, ...options?.zoom},
                grid: {...defaults?.grid, colour: colours.gridColor, ...options?.grid}
            }});
            super.attachVM();
            this.listenThroughCode();
            this.tools = attachScriptTools?.({vm, ScratchBlocks, workspace, document, locale, onError,
                canUse: () => this.props.isVisible && !this.props.anyModalVisible});
            this.context.ready(workspace, ScratchBlocks);
        }
        detachVM () {
            super.detachVM();
            this.code?.dispose();
            this.tools?.dispose();
            this.context.willDispose();
        }
        // The GUI adds the VM's own listener. The code views pass on only the edits of the sprite shown.
        listenThroughCode () {
            if (!this.code) return;
            this.workspace.removeChangeListener(this.props.vm.blockListener);
            this.workspace.addChangeListener(this.code.blockListener);
        }
        onWorkspaceUpdate (data: {xml: string}) {
            const {code} = this;
            if (!code) {
                super.onWorkspaceUpdate(data);
                return;
            }
            code.beforeReload();
            this.workspace.removeChangeListener(code.blockListener);
            try {
                code.load(() => super.onWorkspaceUpdate(data));
            } finally {
                this.listenThroughCode();
            }
            code.afterReload();
        }
    }

    return class extends React.Component<any> {
        attached: {workspace: any; blocks: any} | undefined;
        owner = {
            ready: (workspace: any, blocks: any) => {
                this.attached = {workspace, blocks};
                this.props.onWorkspaceReady?.(workspace, blocks, startupReady());
            },
            willDispose: () => {
                this.attached = undefined;
                this.props.onWorkspaceWillDispose?.();
            }
        };
        componentDidUpdate (previous: any) {
            const {isVisible, layoutWidth, stageSize, customStageSize} = this.props;
            // The GUI measures again by itself when the code area appears or the stage changes its size.
            if (this.attached && isVisible && previous.isVisible && layoutWidth !== previous.layoutWidth &&
                stageSize === previous.stageSize && customStageSize === previous.customStageSize) {
                this.attached.blocks.svgResize(this.attached.workspace);
            }
        }
        render () {
            const {layoutWidth, onWorkspaceReady, onWorkspaceWillDispose, ...props} = this.props;
            return <Owner.Provider value={this.owner}><AttachedBlocks {...props} /></Owner.Provider>;
        }
    };
}

export {extendMenuBar, type MenuBarHost, type MenuBarPorts} from './gui-menu-bar.js';
export {extendGUI, type EditorPageLayout, type GUILayoutHost, type GUILayoutPorts} from './gui-layout.js';
export {
    extendSpriteList, extendSpriteSelector, extendSpriteSelectorItem, extendStageHeader, extendStageSelector, extendStageWrapper,
    extendTargetPaneComponent, type StageTargetsHost
} from './gui-stage-targets.js';
export {extendExtensionLibrary, extendLibrary} from './gui-library.js';
export {extendAssetPanel, extendAssetSelector} from './gui-asset-panel.js';
export {extendSoundEditor} from './gui-sound-editor.js';
