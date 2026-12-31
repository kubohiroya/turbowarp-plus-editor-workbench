import {paintIcon, stageIcon} from './panel-icons.ts';
import React from 'react';
import {createPortal, render, unmountComponentAtNode} from 'react-dom';
import {createDockview, DefaultTab, themeLight} from 'dockview';
import type {DockviewGroupPanel, GroupPanelPartInitParameters, IDockviewPanel, SerializedDockview} from 'dockview';
import {connectOpenerDocument} from '@kubohiroya/turbowarp-plus-editor-windows/opener-document';
import {dialogAction, dialogActions, type IconMenuItem} from '@kubohiroya/turbowarp-plus-editor-windows';
import {createWorkbenchDialog} from './workbench-dialog.ts';
import {createSpriteLayoutMenu} from './sprite-layout-menu.ts';
import {createPanelDisplay} from './panel-display.ts';
import {showBlockedWindowNotice} from './project-notice.ts';
import {NativeAssetPanel, SpriteAssetPane} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-asset-pane';
import type {NativeAssetPanelRenderer, NativeAssetSelector, SpriteAssetKind, SpriteAssetLayout, SpriteAssetPreviewItem,
    SpriteVariable, SpriteVariablePaneProps} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-asset-pane';
import type {SpritePropertiesPanelProps} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-properties';
import {SpriteEditorToolbar, spriteEditorSections} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-editor-toolbar';
import {mountDockviewUnsaved} from '@kubohiroya/turbowarp-plus-editor-code-views/dockview-unsaved';
import type {SpriteSearchResult} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-editor-toolbar';
import type {DockviewStagePane} from './dockview-stage.ts';
import {documentPanelTitle, getDocumentWorkspace} from './document-workspace.ts';
import type {DocumentPanelRequest} from './document-workspace.ts';
import {projectFolderIconPath} from './drawer-views.ts';
import {dockPopoutGroups, positionOnScreen, readWorkspaceLayout, workspaceWithoutTransientPanels}
    from './workspace-layout.ts';
import type {PanelReference, SavedPopout, SpritePaneState, WorkspaceLayout} from './workspace-layout.ts';
import {createWorkspaceLayoutStore} from './workspace-layout-store.ts';
import type {WorkspaceLayoutSession, WorkspaceLayoutStore, WorkspaceProjectIdentity} from './workspace-layout-store.ts';
import type {ProjectScreenState, SavedScreenState} from './project-screen-state.ts';
import type {SpriteVariableEdit, SpriteVariableEditError} from '@kubohiroya/turbowarp-plus-editor-project-model/sprite-variable-edit';
import {SpriteMessagePane} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-message-pane';
import type {MessageRenameError} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-message-pane';
import {FunctionFlowToggle, FunctionRelationToggles, functionLabel, SpriteFunctionPane} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-function-pane';
import type {CallGraphDirection, FunctionKind, FunctionPaneData, FunctionPaneSettings, FunctionRelationVisibility,
    MountFunctionEditor, OpenScriptOptions, ScriptEndpoint, SpriteFunction, SpriteHatScript} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-function-pane';
import type {MessageUse, ProjectMessage, TargetMessages} from '@kubohiroya/turbowarp-plus-editor-project-model/project-messages';
import {createTargetTabMenuItem, spriteRenameLabel} from './target-tab-menu.ts';
import {createWorkspaceWelcome, type WorkspaceWelcomeBrand} from './workspace-welcome.ts';

export {getDocumentWorkspace} from './document-workspace.ts';
export {createWorkspaceLayoutStore, workspaceLayoutDatabase, workspaceLayoutLimit} from './workspace-layout-store.ts';
export type {WorkspaceLayoutStore, WorkspaceProjectIdentity} from './workspace-layout-store.ts';
export type {SpriteAssetKind, SpriteAssetPreviewItem} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-asset-pane';
export {editSpriteVariable} from '@kubohiroya/turbowarp-plus-editor-project-model/sprite-variable-edit';

export {useDockviewStage} from './dockview-stage.ts';
export {SpriteTargetTabsContext, useTargetTabMenu} from './target-tab-menu.ts';

interface CostumeAsset {
    encodeDataURI(): string;
}

interface Target {
    id: string;
    isOriginal: boolean;
    isStage: boolean;
    getName(): string;
    getCostumes?(): {assetId?: string}[];
    getSounds?(): object[];
    getCurrentCostume?(): {asset?: CostumeAsset} | undefined;
}

interface Project {
    editingTarget?: Target;
    runtime: {targets: Target[]};
    setEditingTarget(id: string): void;
    renameSprite?(id: string, name: string): void;
    on(event: 'targetsUpdate', listener: () => void): void;
    removeListener(event: 'targetsUpdate', listener: () => void): void;
}

export interface SpriteTabView {
    readonly id: string;
    readonly targetId: string;
    readonly isStage: boolean;
    readonly section: number;
    readonly groupId: string;
    readonly active: boolean;
    readonly groupActive: boolean;
}

export interface SpriteTabAdapter<Snapshot = unknown> {
    /** Optional per-pane filters supplied by the code view owner. */
    relations?: {
        getVisibility(paneId: string): FunctionRelationVisibility;
        setVisibility(paneId: string, value: FunctionRelationVisibility): void;
        subscribe(listener: () => void): () => void;
    };
    /** Read the state of the mounted surface; the host's selected target may have changed already. */
    capture(view: SpriteTabView): Snapshot;
    renderInactive(container: HTMLElement, view: SpriteTabView, snapshot: Snapshot | undefined): void | (() => void);
    restore(view: SpriteTabView, snapshot: Snapshot | undefined): void;
    dispose?(view: SpriteTabView, snapshot: Snapshot): void;
    /** Whether a click in an inactive tab belongs to a control that works without activating the tab first. */
    ownsClick?(element: EventTarget | null): boolean;
    /**
     * Describe a snapshot of the code area as a small JSON object for the saved workspace, such as its scroll
     * position and zoom. Without a snapshot, describe the mounted surface as it is now, without changing it.
     */
    serialize?(view: SpriteTabView, snapshot: Snapshot | undefined): Record<string, unknown> | undefined;
    /** Turn a value `serialize` wrote back into a snapshot. The value comes from a file, so check its shape. */
    deserialize?(view: SpriteTabView, value: Record<string, unknown>): Snapshot | undefined;
}

/** Optional bridge used by a native asset editor to restore and report its selection. */
export interface SpriteAssetSelection {
    restore(target: object, assets: readonly object[]): number | undefined;
    remember(target: object, asset: object | undefined, select?: (index: number) => void): void;
    renderPanel?(render: NativeAssetPanelRenderer, previewSelector: NativeAssetSelector,
        panel: React.ComponentProps<typeof NativeAssetPanel>['panel']): React.ReactNode;
    rememberLayout?(render: SpriteAssetLayout): void;
    getScrollTop?(): number;
    rememberScrollTop?(position: number): void;
}

type AssetKind = SpriteAssetKind;

const variableSection = spriteEditorSections.indexOf('variables');
const messageSection = spriteEditorSections.indexOf('messages');
const functionSection = spriteEditorSections.indexOf('functions');
const callSection = spriteEditorSections.indexOf('calls');
// The first three sections are the GUI's own panels; the rest are rendered by this package.
const lastNativeSection = 2;

export interface SpriteAssetPreviewData {
    items: readonly SpriteAssetPreviewItem[];
    defaultAsset?: object;
}
type AssetSelections = Readonly<Record<AssetKind, SpriteAssetSelection>>;

function createAssetSelections(target: Target, locale: string, source?: {
    selected: Map<AssetKind, object>;
    layouts: Map<AssetKind, SpriteAssetLayout>;
    scroll: Map<AssetKind, number>;
}) {
    const selected = new Map(source?.selected);
    const layouts = new Map(source?.layouts);
    const scroll = new Map(source?.scroll);
    const selectors = new Map<AssetKind, (index: number) => void>();
    const forKind = (kind: AssetKind): SpriteAssetSelection => {
        const state = {
            rememberLayout(render: SpriteAssetLayout) {
                layouts.set(kind, render);
            },
            getScrollTop: () => scroll.get(kind) ?? 0,
            rememberScrollTop(position: number) {
                scroll.set(kind, position);
            }
        };
        return {
            ...state,
            renderPanel: (render, previewSelector, panel) =>
                React.createElement(NativeAssetPanel, {render, previewSelector, panel, kind, locale, state}),
            restore(current, assets) {
                if (current !== target) return;
                const index = assets.indexOf(selected.get(kind));
                if (index >= 0) return index;
            },
            remember(current, asset, select) {
                if (current !== target) return;
                if (asset) selected.set(kind, asset);
                else selected.delete(kind);
                if (select) selectors.set(kind, select);
            },
        };
    };
    const ports: AssetSelections = {costumes: forKind('costumes'), sounds: forKind('sounds')};
    return {selected, ports, layouts, selectors, scroll};
}

export type SpriteSplitDirection = 'right' | 'below';

const stagePanelId = 'tw-plus-stage-display';
const documentComponent = 'tw-plus-document';

interface OpenDocument {
    request: DocumentPanelRequest;
    session?: ReturnType<DocumentPanelRequest['mount']>;
    stopCloseWatch?(): void;
    stopUnsaved?(): void;
}

function releaseDocument(item?: OpenDocument) {
    item?.stopCloseWatch?.();
    item?.stopUnsaved?.();
    item?.session?.dispose();
}

type UnsavedProject = Parameters<typeof mountDockviewUnsaved>[0];
type UnsavedTarget = UnsavedProject['runtime']['targets'][number];

/** Runs `activate` for the target, now or after the current view has given way. */
type RunTargetSwitch = (targetId: string, activate: () => void, document: Document) => void;

interface TabOptions<Snapshot = unknown> {
    vm: Project;
    getSection(): number;
    activateSection(section: number): void;
    selectTarget(id: string, assetSelections?: AssetSelections): void;
    resize(): void;
    reopenLabel?: string;
    welcomeBrand?: WorkspaceWelcomeBrand;
    multiView?: boolean;
    /** Keep the workspace of each project and reopen it with the project. */
    workspaceLayout?: {
        /** IndexedDB by default. */
        store?: WorkspaceLayoutStore;
        /** The file, folder or desktop key the loaded project came from. Without one, it is known by its name. */
        identify?(): WorkspaceProjectIdentity | undefined;
        isProjectLoading?(): boolean;
        subscribeProject?(listener: () => void): (() => void) | undefined;
        /**
         * The screen state kept in the project file. Saving writes the workspace into it, and opening uses the one
         * in the file when it is newer than the layout this browser kept for the project.
         */
        screenState?: ProjectScreenState;
    };
    stagePane?: DockviewStagePane;
    variables?: boolean;
    messages?: boolean;
    functions?: boolean;
    locale?: string;
    viewAdapter?: SpriteTabAdapter<Snapshot>;
    popouts?: {url: string; className?: string; openPalette?(view: SpriteTabView): void};
    park?(): void;
    renameLabels?: RenameLabels;
    runTargetSwitch?: RunTargetSwitch;
    onToolbarSlots?(slots: readonly ToolbarSlot[]): void;
    onAssetPreviewSlots?(slots: readonly AssetPreviewSlot[]): void;
}

interface ToolbarActions {
    activate(): void;
    setSection(section: number): void;
    /** Controls for the displayed section, separate from the rail's section tabs. */
    sectionControls?: React.ReactNode;
}

interface ToolbarSlot {
    view: SpriteTabView;
    element: HTMLElement;
}

interface AssetPreviewSlot {
    id: string;
    targetId: string;
    kind: AssetKind | 'variables' | 'messages' | 'functions' | 'calls';
    editable: boolean;
    selected?: object;
    renderLayout?: SpriteAssetLayout;
    scrollTop?: number;
    element: HTMLElement;
}

interface TabSlot {
    body: HTMLElement;
    toolbar?: HTMLElement;
    assetPreview?: HTMLElement;
    clearInactive?: () => void;
    inactiveSection?: number;
}

interface View<Snapshot> {
    id: string;
    target: Target;
    number?: number;
    section: number;
    assets: ReturnType<typeof createAssetSelections>;
    snapshots?: Map<number, {snapshot: Snapshot; view: SpriteTabView}>;
}

const renameLabels = {
    en: {title: spriteRenameLabel('en'), name: 'Sprite name', cancel: 'Cancel', save: 'Rename'},
    ja: {title: spriteRenameLabel('ja'), name: 'スプライト名', cancel: 'キャンセル', save: '変更'}
};
type RenameLabels = typeof renameLabels.en;
const targetName = (target: Target) => target.isStage ? 'Stage' : target.getName();
const projectSignature = (targets: readonly Target[]) => JSON.stringify(targets
    .map(target => JSON.stringify([target.isStage, targetName(target), target.getCostumes?.()[0]?.assetId ?? '']))
    .sort());

class SpriteTab extends DefaultTab {
    private readonly icon: HTMLImageElement;
    private readonly folderIcon: SVGSVGElement;

    constructor(document: Document, private readonly toggleFullscreen?: (id: string) => void) {
        super();
        this.icon = document.createElement('img');
        this.icon.className = 'tw-plus-sprite-tab-icon';
        this.icon.alt = '';
        this.icon.draggable = false;
        const svg = 'http://www.w3.org/2000/svg';
        this.folderIcon = document.createElementNS(svg, 'svg');
        this.folderIcon.classList.add('tw-plus-sprite-tab-icon', 'tw-plus-folder-tab-icon');
        this.folderIcon.setAttribute('viewBox', '0 0 16 16');
        this.folderIcon.setAttribute('fill', 'none');
        this.folderIcon.setAttribute('stroke', 'currentColor');
        this.folderIcon.setAttribute('stroke-width', '1.3');
        this.folderIcon.setAttribute('stroke-linecap', 'round');
        this.folderIcon.setAttribute('stroke-linejoin', 'round');
        this.folderIcon.setAttribute('aria-hidden', 'true');
        const path = document.createElementNS(svg, 'path');
        path.setAttribute('d', projectFolderIconPath);
        this.folderIcon.append(path);
        this.element.prepend(this.folderIcon);
        this.element.prepend(this.icon);
    }

    init(options: GroupPanelPartInitParameters) {
        super.init(options);
        this.update(options);
        const doubleClick = (event: MouseEvent) => {
            if (event.button !== 0 || (event.target as Element).closest('.dv-default-tab-action')) return;
            this.toggleFullscreen?.(options.api.id);
        };
        this.element.addEventListener('dblclick', doubleClick);
        this.addDisposables({dispose: () => this.element.removeEventListener('dblclick', doubleClick)});
    }

    update({params}: {params: {icon?: string; fixedProjectTab?: boolean; closeProtected?: boolean}}) {
        this.element.toggleAttribute('data-fixed-project-tab', Boolean(params.fixedProjectTab));
        this.element.toggleAttribute('data-close-protected-tab', Boolean(params.closeProtected));
        const close = this.element.querySelector<HTMLElement>('.dv-default-tab-action');
        if (close) close.style.display = params.fixedProjectTab || params.closeProtected ? 'none' : '';
        this.icon.hidden = !params.icon;
        if (params.icon) paintIcon(this.icon, params.icon);
        else this.icon.removeAttribute('src');
    }
}

export function mountSpriteTabs<Snapshot>(root: HTMLElement, content: HTMLElement, options: TabOptions<Snapshot>) {
    const {vm, multiView = false, locale = 'en'} = options;
    const viewAdapter = multiView ? options.viewAdapter : undefined;
    const stagePane = multiView ? options.stagePane : undefined;
    let stageLayoutItems: IconMenuItem[] | null = null;
    const ownSection = (section: number) => (section === variableSection && Boolean(options.variables)) ||
        (section === messageSection && Boolean(options.messages)) ||
        ((section === functionSection || section === callSection) && Boolean(options.functions));
    const usesNativeSection = (section: number) => !ownSection(section);
    const sectionAvailable = (section: number) => section <= lastNativeSection || ownSection(section);
    const document = root.ownerDocument;
    const japanese = /^ja(?:-|$)/i.test(locale);
    const editLabel = japanese ? 'クリックしてこのビューで編集' : 'Activate this view to edit';
    const stageTitle = japanese ? 'ステージ' : 'Stage';
    const baseTitle = (target: Target) => target.isStage ? stageTitle : target.getName();
    const numberedTitle = (target: Target, number: number) => `${baseTitle(target)}(${number})`;
    const tabTitle = ({target, number}: View<Snapshot>) => number ? numberedTitle(target, number) : baseTitle(target);
    const chipText = japanese ?
        {collapse: 'グループを折りたたむ', expand: 'グループを展開する', close: 'このグループのタブを閉じる', closeAll: 'この分割パネルの文書タブをすべて閉じる'} :
        {collapse: 'Collapse group', expand: 'Expand group', close: 'Close the tabs of this group', closeAll: 'Close all document tabs of this split'};
    const slots = new Map<string, TabSlot>();
    const views = new Map<string, View<Snapshot>>();
    const documents = new Map<string, OpenDocument>();
    const costumeIcons = new WeakMap<CostumeAsset, string>();
    const remembered = new WeakMap<Target, number>();
    const lastUsed = new WeakMap<Target, View<Snapshot>>();
    let closed = new WeakSet<Target>();
    let active: View<Snapshot> | undefined;
    let observed = vm.editingTarget;
    let syncing = false;
    let nextView = 0;
    let renameDialog: HTMLDialogElement | undefined;
    const text = options.renameLabels ?? renameLabels.en;
    const persistence = multiView && options.workspaceLayout;
    const layoutStore = persistence ? persistence.store ?? createWorkspaceLayoutStore() : undefined;
    /** Where the layout of the loaded project is saved, once that project is identified. */
    let layoutSession: WorkspaceLayoutSession | undefined;
    /** The workspace kept in the loaded project file, as the text the store keeps, and when the file was saved. */
    let fileLayout: {layout: string; savedAt: number} | undefined;
    /** Counts project loads, so a lookup that ends after another project opened is dropped. */
    let projectGeneration = 0;
    let openingGeneration: number | undefined;
    let projectLoading = false;
    /** The shape of the layout the project opened with, which is not worth a record of its own. */
    let initialShape: string | undefined;
    let disposed = false;
    const window = document.defaultView;
    const documentWorkspace = multiView ? getDocumentWorkspace(vm) : undefined;
    let pendingRestore = Boolean(persistence);
    let drawerEditedDuringRestore = false;
    let restoreFrame: number | undefined;
    let restoreTimeout: number | undefined;
    let saveFrame: number | undefined;
    /** Layout writes handed to the store that have not finished yet. */
    let layoutWrites = 0;
    /** Whether the tab position chosen for every project is still being read. */
    let readingTabs = Boolean(layoutStore);
    let lastWrite: Promise<unknown> = Promise.resolve();
    const settledWaiters: (() => void)[] = [];
    const openingGroups = new Set<string>();
    /** Panels that were in a separate window when the layout was saved, until the user reopens them. */
    const reopenable = new Map<string, SavedPopout>();
    // Each open panel window, connected to this document while it is open.
    const openerConnections = new Map<Window, () => void>();
    const originalTargets = () => vm.runtime.targets.filter(target => target.isOriginal);
    // Marks the tabs whose sprite or document has unsaved changes. Without the GUI's store there is nothing to mark.
    const unsaved = multiView ? mountDockviewUnsaved(vm as unknown as UnsavedProject, root,
        options.locale ?? 'en') : undefined;
    // Whether tabs stand in a column at the left of each split. It is the user's preference for every project.
    let verticalTabs = false;
    let tabsChosen = false;
    // Whether the section buttons at the left of each sprite tab are hidden. It is also one preference for every project.
    let sectionsHidden = false;
    let sectionsChosen = false;
    // Whether the costume thumbnail at the bottom right of each code area is hidden, for every project.
    let thumbnailHidden = false;
    let thumbnailChosen = false;

    const dockview = createDockview(root, {
        theme: themeLight,
        disableFloatingGroups: true,
        defaultHeaderPosition: verticalTabs ? 'left' : 'top',
        ...(multiView && {createRightHeaderActionComponent: createLayoutMenu}),
        defaultTabComponent: 'sprite',
        createTabComponent: ({id}) => {
            const tab = new SpriteTab(document, multiView ? panelId => panelDisplay.toggleFullscreen(panelId) : undefined);
            const sprite = views.get(id);
            if (sprite) tab.element.dataset.paletteDropTarget = sprite.target.id;
            const stop = unsaved?.tab(tab.element, () => ({
                target: views.get(id)?.target as unknown as UnsavedTarget, document: documents.get(id)?.request.reference
            }));
            if (stop) tab.addDisposables({dispose: stop});
            return tab;
        },
        // A chip stands for several tabs, such as the changed scripts of one sprite, so it closes them together.
        getTabGroupChipContextMenuItems: ({tabGroup, group}) => [
            {label: tabGroup.collapsed ? chipText.expand : chipText.collapse, action: () => tabGroup.toggle()},
            {label: chipText.close, action: () => {
                for (const id of [...tabGroup.panelIds]) if (canCloseDocument(id)) dockview.getPanel(id)?.api.close();
            }},
            {label: chipText.closeAll, action: () => {
                for (const panel of [...group.panels]) if (documents.has(panel.id) && canCloseDocument(panel.id)) panel.api.close();
            }}
        ],
        getTabContextMenuItems: ({panel}) => {
            const utility = documents.get(panel.id)?.request;
            if (utility?.openInNewTab || utility?.renameTab) return [
                ...utility.openInNewTab ? [{component: 'duplicate-document'}] : [],
                ...utility.renameTab ? [{component: 'rename-document'}] : []
            ];
            const view = views.get(panel.id);
            if (!view) return [];
            const items = [];
            if (multiView) items.push({component: 'open-in-new-tab'});
            if (!view.target.isStage && vm.renameSprite) items.push({
                component: 'rename-sprite'
            });
            return items;
        },
        createContextMenuItemComponent: ({component}) => {
            if (component === 'rename-document') {
                return createTargetTabMenuItem(document, japanese ? 'タブの名前を変更' : 'Rename tab', 'rename', openDocumentRenameDialog);
            }
            if (component === 'duplicate-document') {
                const label = japanese ? '新しいタブで開く' : 'Open in new tab';
                return createTargetTabMenuItem(document, label, 'new-tab', id => documents.get(id)?.request.openInNewTab?.());
            }
            if (component === 'open-in-new-tab') {
                const label = japanese ? '新しいタブで開く' : 'Open in new tab';
                return createTargetTabMenuItem(document, label, 'new-tab', openInNewTab);
            }
            if (component === 'rename-sprite') {
                return createTargetTabMenuItem(document, text.title, 'rename', id => {
                    const target = views.get(id)?.target;
                    if (target) openRenameDialog(target);
                });
            }
        },
        createComponent: ({name, id: componentId}) => {
            const element = document.createElement('div');
            if (name === documentComponent) {
                element.className = 'tw-plus-document-slot';
                return {element, init({api}) {
                    const item = documents.get(componentId);
                    element.dataset.providerId = item.request.reference.providerId;
                    element.dataset.documentId = item.request.reference.documentId;
                    item.stopUnsaved = unsaved?.document(element, item.request.reference);
                    item.session = item.request.mount(element, () => {if (canCloseDocument(componentId)) api.close();},
                        documentWorkspace?.notifySave, {tabStrip: Boolean(multiView)});
                    documentWorkspace?.notifySave();
                }};
            }
            if (name === stagePanelId) {
                element.className = 'tw-plus-dockview-stage-slot';
                return {element, init() { stagePane.attach(element); }};
            }
            element.className = 'tw-plus-sprite-tab-slot';
            const body = multiView ? document.createElement('div') : element;
            const toolbar = multiView && options.onToolbarSlots ? document.createElement('div') : undefined;
            const assetPreview = multiView && options.onAssetPreviewSlots ? document.createElement('div') : undefined;
            let id: string;
            let dimensions: {dispose(): void} | undefined;
            if (multiView) {
                element.classList.add('tw-plus-sprite-tab-slot--split');
                body.className = 'tw-plus-sprite-tab-body';
                body.toggleAttribute('data-thumbnail-hidden', thumbnailHidden);
                if (toolbar) {
                    body.setAttribute('role', 'tabpanel');
                    toolbar.className = 'tw-plus-sprite-tab-toolbar';
                    toolbar.toggleAttribute('data-sections-hidden', sectionsHidden);
                    element.append(toolbar);
                }
                if (assetPreview) {
                    assetPreview.className = 'tw-plus-sprite-tab-asset-preview';
                    assetPreview.hidden = true;
                    assetPreview.tabIndex = 0;
                    assetPreview.setAttribute('role', 'group');
                    assetPreview.setAttribute('aria-label', editLabel);
                    assetPreview.addEventListener('keydown', event => {
                        if (event.target !== assetPreview || (event.key !== 'Enter' && event.key !== ' ')) return;
                        event.preventDefault();
                        event.stopPropagation();
                        activateView(id);
                    });
                    body.append(assetPreview);
                }
                element.append(body);
                body.addEventListener('click', event => {
                    // A control of the code view works at once, without activating its tab first.
                    if (active?.id === id || viewAdapter?.ownsClick?.(event.target)) return;
                    event.preventDefault();
                    event.stopPropagation();
                    activateView(id);
                }, {capture: true});
            }
            const slot: TabSlot = {body, toolbar, assetPreview};
            return {
                element,
                init(params) {
                    id = params.api.id;
                    slots.set(id, slot);
                    if (toolbar) body.id = id + '-content';
                    if (multiView) {
                        dimensions = params.api.onDidDimensionsChange(() => {
                            if (active?.id === id && body.contains(content)) options.resize();
                        });
                    }
                },
                dispose() {
                    dimensions?.dispose();
                    clearInactive(slot);
                    if (slots.get(id) === slot) slots.delete(id);
                }
            };
        },
        createWatermarkComponent: () => createWorkspaceWelcome(document, {
            vm, locale, brand: options.welcomeBrand, reopenLabel: options.reopenLabel, select
        })
    });
    const preventSplit = (event: {kind: string; position: string; preventDefault(): void}) => {
        if (event.kind === 'edge' || event.kind === 'content' && event.position !== 'center') event.preventDefault();
    };
    const overlay = !multiView && dockview.onWillShowOverlay(preventSplit);
    const drop = dockview.onWillDrop(event => {
        if (!multiView) {
            preventSplit(event);
            return;
        }
        const transfer = event.getData();
        const ids = transfer?.panelId ? [transfer.panelId] :
            dockview.groups.find(group => group.id === transfer?.groupId)?.panels.map(panel => panel.id) ?? [];
        if (ids.some(fixedProjectTab) ||
            event.group?.api.location.type === 'popout' && ids.some(id => documents.has(id))) event.preventDefault();
    });
    const dragFixedTab = dockview.onWillDragPanel(({panel, nativeEvent}) => {
        if (fixedProjectTab(panel.id)) nativeEvent.preventDefault();
    });

    const panelDisplay = createPanelDisplay(root, dockview, options.resize);

    function createLayoutMenu(group: DockviewGroupPanel) {
        const popouts = options.popouts;
        const canOpenPanel = () => group.api.location.type === 'grid' &&
            !openingGroups.has(group.id) && views.has(group.activePanel?.id);
        const codeView = () => {
            const view = views.get(group.activePanel?.id);
            return view?.section === 0 ? view : undefined;
        };
        const menu = createSpriteLayoutMenu(document, locale, {
            panelItems() {
                const id = group.activePanel?.id;
                return (id === stagePanelId ? stageLayoutItems : documents.get(id)?.request.layoutItems?.()) ?? [];
            },
            renderIcon(icon, element) {
                render(React.createElement('span', null, icon), element);
                return () => unmountComponentAtNode(element);
            },
            splitRight: () => { if (group.activePanel) split('right', group.activePanel.id); },
            splitBelow: () => { if (group.activePanel) split('below', group.activePanel.id); },
            close: () => { if (group.activePanel) closeSplit(group.activePanel.id); },
            canClose: () => canCloseGroup(group),
            canSplit: () => views.has(group.activePanel?.id),
            maximized: () => panelDisplay.maximized(group),
            canMaximize: () => panelDisplay.canMaximize(group),
            toggleMaximize: () => { if (group.activePanel) panelDisplay.toggleMaximize(group.activePanel.id); },
            fullscreen: panelDisplay.fullscreen,
            canFullscreen: () => panelDisplay.canFullscreen(group),
            toggleFullscreen: () => { if (group.activePanel) panelDisplay.toggleFullscreen(group.activePanel.id); },
            verticalTabs: () => verticalTabs,
            setVerticalTabs,
            ...(options.onToolbarSlots && {sectionsHidden: () => sectionsHidden, setSectionsHidden}),
            thumbnailHidden: () => thumbnailHidden,
            setThumbnailHidden,
            ...(popouts && {
                canOpenPanel,
                openPanel() {
                    const panel = group.activePanel;
                    if (!panel || !canOpenPanel()) return;
                    openingGroups.add(group.id);
                    const saved = reopenable.get(panel.id)?.position;
                    void dockview.addPopoutGroup(panel, {
                        popoutUrl: popouts.url,
                        ...(saved && {position: positionOnScreen(saved, window.screen)}),
                        onDidOpen({window: child}) {
                            child.addEventListener('load', () => {
                                const doc = child.document;
                                doc.title = panel.title;
                                doc.documentElement.dir = document.documentElement.dir;
                                doc.documentElement.lang = document.documentElement.lang;
                                doc.documentElement.style.cssText = document.documentElement.style.cssText;
                                doc.body.className = `${document.body.className} ${popouts.className ?? ''}`;
                                // Dockview copied the styles present now; views opened later bring their own.
                                openerConnections.set(child, connectOpenerDocument(doc, {opener: document, mirrorNewStyles: true}));
                            }, {once: true});
                        },
                        onWillClose({window: child}) {
                            openerConnections.get(child)?.();
                            openerConnections.delete(child);
                        }
                    })
                        .then(opened => { if (opened) reopenable.delete(panel.id); })
                        .finally(() => openingGroups.delete(group.id));
                },
                canOpenPalette: () => Boolean(codeView()),
                openPalette: popouts.openPalette && (() => {
                    const view = codeView();
                    if (view && activateView(view.id)) popouts.openPalette(describe(view));
                })
            })
        });
        return {...menu, init() {}};
    }

    function setVerticalTabs(vertical: boolean, chosen = true) {
        verticalTabs = vertical;
        const position = vertical ? 'left' : 'top';
        dockview.updateOptions({defaultHeaderPosition: position});
        for (const group of dockview.groups) group.api.setHeaderPosition(position);
        if (chosen) {
            tabsChosen = true;
            layoutStore?.writeTabsPosition(position).catch(() => undefined);
        }
        refreshSurfaces();
    }

    function setSectionsHidden(hidden: boolean, chosen = true) {
        sectionsHidden = hidden;
        for (const {toolbar} of slots.values()) toolbar?.toggleAttribute('data-sections-hidden', hidden);
        if (chosen) {
            sectionsChosen = true;
            layoutStore?.writeSectionsHidden?.(hidden).catch(() => undefined);
        }
        // The code area is wider or narrower now, though the panel itself kept its size.
        if (active) options.resize();
    }

    function setThumbnailHidden(hidden: boolean, chosen = true) {
        thumbnailHidden = hidden;
        for (const {body} of slots.values()) body.toggleAttribute('data-thumbnail-hidden', hidden);
        if (chosen) {
            thumbnailChosen = true;
            layoutStore?.writeThumbnailHidden?.(hidden).catch(() => undefined);
        }
    }

    const canRename = (target: Target) =>
        target.isOriginal && !target.isStage && Boolean(vm.renameSprite) && vm.runtime.targets.includes(target);

    function openRenameDialog(target: Target) {
        if (renameDialog || !canRename(target)) return;
        const frame = createWorkbenchDialog(document, japanese ? 'ja' : 'en', {title: text.title, size: 'small',
            className: 'tw-plus-sprite-rename'});
        const {dialog} = frame;
        const form = document.createElement('form');
        form.method = 'dialog';
        const input = document.createElement('input');
        input.type = 'text';
        input.setAttribute('aria-label', text.name);
        input.value = target.getName();
        const save = dialogAction(document.createElement('button'), 'confirm');
        save.value = 'save';
        save.textContent = text.save;
        // Enter submits with the form's first submit button, so Cancel, though first in the row, is a plain button.
        const cancel = dialogAction(document.createElement('button'), 'cancel');
        cancel.type = 'button';
        cancel.addEventListener('click', () => frame.close());
        cancel.textContent = text.cancel;
        form.append(input, dialogActions(document, cancel, save));
        frame.body.append(form);
        dialog.addEventListener('close', () => {
            dialog.remove();
            if (renameDialog !== dialog) return;
            renameDialog = undefined;
            if (dialog.returnValue === 'save' && input.value.trim() && canRename(target) &&
                input.value !== target.getName()) vm.renameSprite?.(target.id, input.value);
        }, {once: true});
        renameDialog = dialog;
        root.append(dialog);
        dialog.showModal();
        input.select();
    }

    function openDocumentRenameDialog(id: string) {
        const item = documents.get(id);
        const panel = dockview.getPanel(id);
        if (renameDialog || !item?.request.renameTab || !panel) return;
        const title = japanese ? 'タブの名前を変更' : 'Rename tab';
        const frame = createWorkbenchDialog(document, japanese ? 'ja' : 'en', {title, size: 'small',
            className: 'tw-plus-sprite-rename'});
        const {dialog} = frame;
        const form = document.createElement('form');
        form.method = 'dialog';
        const input = document.createElement('input');
        input.type = 'text';
        input.required = true;
        input.setAttribute('aria-label', japanese ? 'タブの名前' : 'Tab name');
        input.value = panel.title;
        const save = dialogAction(document.createElement('button'), 'confirm');
        save.value = 'save';
        save.textContent = japanese ? '変更' : 'Rename';
        input.addEventListener('input', () => {save.disabled = !input.value.trim();});
        // Enter submits with the form's first submit button, so Cancel, though first in the row, is a plain button.
        const cancel = dialogAction(document.createElement('button'), 'cancel');
        cancel.type = 'button';
        cancel.addEventListener('click', () => frame.close());
        cancel.textContent = japanese ? 'キャンセル' : 'Cancel';
        form.append(input, dialogActions(document, cancel, save));
        form.addEventListener('submit', event => {
            if (!input.value.trim()) event.preventDefault();
        });
        frame.body.append(form);
        dialog.addEventListener('close', () => {
            dialog.remove();
            if (renameDialog !== dialog) return;
            renameDialog = undefined;
            const name = input.value.trim();
            if (dialog.returnValue === 'save' && name && documents.get(id) === item && dockview.getPanel(id) === panel) {
                item.request.renameTab?.(name);
                item.request.title = name;
                panel.api.setTitle(name);
            }
        }, {once: true});
        renameDialog = dialog;
        root.append(dialog);
        dialog.showModal();
        input.select();
    }

    function getIcon(target: Target) {
        const asset = target.getCurrentCostume?.()?.asset;
        if (!asset) return '';
        if (!costumeIcons.has(asset)) costumeIcons.set(asset, asset.encodeDataURI());
        return costumeIcons.get(asset);
    }

    function describe(view: View<Snapshot>, panel = dockview.getPanel(view.id)): SpriteTabView {
        return {
            id: view.id, targetId: view.target.id, isStage: view.target.isStage,
            section: view.section, groupId: panel?.api.group.id ?? '',
            active: active === view, groupActive: panel?.api.isGroupActive ?? false
        };
    }

    function clearInactive(slot: TabSlot) {
        if (slot.assetPreview) slot.assetPreview.hidden = true;
        if (slot.inactiveSection === undefined) return;
        slot.clearInactive?.();
        slot.clearInactive = undefined;
        slot.inactiveSection = undefined;
        // Keep the React portal host mounted while its children reconcile.
        slot.body.replaceChildren(...(slot.assetPreview ? [slot.assetPreview] : []));
    }

    function refreshSurfaces() {
        if (!multiView) return;
        // Layout changes can arrive before the editing target has switched.
        const selected = views.get(dockview.activePanel?.id);
        if (options.runTargetSwitch && selected && selected !== active) return;
        const toolbars: ToolbarSlot[] = [];
        const assetPreviews: AssetPreviewSlot[] = [];
        for (const [id, slot] of slots) {
            const view = views.get(id);
            const panel = dockview.getPanel(id);
            if (!view || !panel || panel.api.group.activePanel !== panel) {
                clearInactive(slot);
                continue;
            }
            const descriptor = describe(view, panel);
            if (slot.toolbar) {
                toolbars.push({view: descriptor, element: slot.toolbar});
                slot.body.setAttribute('aria-labelledby', id + '-section-' + (spriteEditorSections[view.section] ?? 'code'));
            }
            if (ownSection(view.section) && slot.assetPreview) {
                slot.assetPreview.hidden = false;
                assetPreviews.push({id, targetId: descriptor.targetId,
                    kind: view.section === messageSection ? 'messages' : view.section === functionSection ? 'functions' :
                        view.section === callSection ? 'calls' : 'variables',
                    editable: active === view,
                    element: slot.assetPreview});
                continue;
            }
            if (active === view) {
                // The active view shows its native editor here; a variables or messages pane left
                // visible from the previous section would sit above it and push it out of view.
                if (slot.assetPreview) slot.assetPreview.hidden = true;
                continue;
            }
            const kind = view.section === 1 ? 'costumes' : view.section === 2 ? 'sounds' : undefined;
            if (kind && slot.assetPreview) {
                clearInactive(slot);
                slot.assetPreview.hidden = false;
                assetPreviews.push({id, targetId: descriptor.targetId, kind, element: slot.assetPreview,
                    selected: view.assets.selected.get(kind), editable: false, renderLayout: view.assets.layouts.get(kind), scrollTop: view.assets.scroll.get(kind)});
                continue;
            }
            if (slot.inactiveSection === view.section) continue;
            clearInactive(slot);
            slot.inactiveSection = view.section;
            if (viewAdapter) {
                const cleanup = viewAdapter.renderInactive(slot.body, descriptor, view.snapshots?.get(view.section)?.snapshot);
                if (cleanup) slot.clearInactive = cleanup;
            } else {
                const button = slot.body.ownerDocument.createElement('button');
                button.type = 'button';
                button.textContent = editLabel;
                slot.body.append(button);
            }
        }
        options.onToolbarSlots?.(toolbars);
        options.onAssetPreviewSlots?.(assetPreviews);
    }

    function remember(view: View<Snapshot>) {
        if (usesNativeSection(view.section)) view.section = options.getSection();
        remembered.set(view.target, view.section);
        if (!viewAdapter || !usesNativeSection(view.section) || !slots.get(view.id)?.body.contains(content)) return;
        const descriptor = describe(view);
        const snapshot = viewAdapter.capture(descriptor);
        view.snapshots ??= new Map();
        const previous = view.snapshots.get(view.section);
        if (previous && snapshot !== previous.snapshot) viewAdapter.dispose?.(previous.view, previous.snapshot);
        view.snapshots.set(view.section, {snapshot, view: descriptor});
    }

    function show(panel: IDockviewPanel | undefined) {
        if (panel?.id === stagePanelId || documents.has(panel?.id)) {
            // Utility panels do not change the VM editing target.
            refreshSurfaces();
            return;
        }
        const next = views.get(panel?.id);
        if (active === next) {
            refreshSurfaces();
            return;
        }
        if (active && views.get(active.id) === active) remember(active);
        active = next;
        if (!next) {
            if (options.park) options.park();
            else content.remove();
            options.selectTarget('');
        } else {
            if (!multiView) next.section = remembered.get(next.target) ?? options.getSection();
            const slot = slots.get(next.id);
            clearInactive(slot);
            slot.body.appendChild(content);
            if (vm.editingTarget !== next.target) vm.setEditingTarget(next.target.id);
            observed = vm.editingTarget;
            options.selectTarget(next.target.id, multiView ? next.assets.ports : undefined);
            content.hidden = !usesNativeSection(next.section);
            if (usesNativeSection(next.section)) options.activateSection(next.section);
            viewAdapter?.restore(describe(next, panel), next.snapshots?.get(next.section)?.snapshot);
            options.resize();
        }
        refreshSurfaces();
    }

    function nextTabNumber(target: Target, titles: ReadonlySet<string>) {
        let number = 2;
        while (titles.has(numberedTitle(target, number))) number++;
        return number;
    }

    function reservedTitles() {
        return new Set([...originalTargets().map(baseTitle),
            ...dockview.panels.filter(panel => !views.has(panel.id)).map(panel => panel.title)]);
    }

    function assignTabNumbers(items: Iterable<View<Snapshot>>, titles = reservedTitles()) {
        const originals = new Set<Target>();
        for (const view of items) {
            if (!view.number && !originals.has(view.target)) {
                originals.add(view.target);
                continue;
            }
            if (!view.number || titles.has(tabTitle(view))) view.number = nextTabNumber(view.target, titles);
            titles.add(tabTitle(view));
        }
    }

    function add(target: Target, position?: {referencePanel: string; direction: SpriteSplitDirection | 'within'}, section?: number) {
        let id = target.id;
        if (position || views.has(id) || id === stagePanelId || documents.has(id)) {
            do {
                id = 'sprite-view-' + ++nextView;
            } while (views.has(id) || documents.has(id) || vm.runtime.targets.some(item => item.id === id));
        }
        const source = position && views.get(position.referencePanel);
        // An inactive panel leaves dockview without an active group, and dockview then opens each later
        // panel in a new group; keep sprites added without a split as tabs of an existing sprite group.
        const spriteGroup = !position && !dockview.activeGroup &&
            dockview.groups.find(group => group.panels.some(panel => views.has(panel.id)));
        const view = {id, target, section: section ?? remembered.get(target) ?? options.getSection(),
            number: source && nextTabNumber(target, new Set([...reservedTitles(), ...[...views.values()].map(tabTitle)])),
            assets: createAssetSelections(target, locale, source?.assets)};
        views.set(id, view);
        try {
            return dockview.addPanel({id, title: tabTitle(view), component: 'sprite', inactive: !position,
                position: position ?? codeGroupPosition(spriteGroup),
                params: {icon: getIcon(target)}});
        } catch (error) {
            views.delete(id);
            throw error;
        }
    }

    function activateView(id: string) {
        const view = views.get(id);
        if (!view) return false;
        lastUsed.set(view.target, view);
        dockview.getPanel(id)?.api.setActive();
        return true;
    }

    function select(id: string) {
        const target = vm.runtime.targets.find(item => item.id === id && item.isOriginal);
        if (!target) return;
        closed.delete(target);
        if (active?.target === target && views.get(active.id) === active) {
            activateView(active.id);
            return;
        }
        const recent = lastUsed.get(target);
        const view = recent && views.get(recent.id) === recent ? recent :
            [...views.values()].find(item => item.target === target);
        activateView(view?.id ?? add(target).id);
    }

    function targetTabs(id?: string) {
        return dockview.groups.map(group => ({group, rect: group.element.getBoundingClientRect()}))
            .sort((a, b) => Number(a.group.api.location.type !== 'grid') - Number(b.group.api.location.type !== 'grid') ||
                a.rect.left - b.rect.left || a.rect.top - b.rect.top)
            .flatMap(({group}) => group.panels.flatMap(panel => {
                const target = views.get(panel.id)?.target;
                return target && (id === undefined ? target.isStage : target.id === id) ?
                    [{id: panel.id, title: panel.title}] : [];
            }));
    }

    function selectFromList(id?: string) {
        const first = targetTabs(id)[0];
        if (first) activateView(first.id);
        else {
            const target = originalTargets().find(item => id === undefined ? item.isStage : item.id === id);
            if (target) select(target.id);
        }
    }

    function fixedProjectTab(id: string) {
        return documentWorkspace?.saveScope === 'tab' && documents.get(id)?.request.pinWithProjectFolder === true;
    }

    function canCloseDocument(id: string) {
        return !fixedProjectTab(id) && documents.get(id)?.request.canClose?.() !== false;
    }

    function leftmostGroup() {
        return dockview.groups.filter(group => group.api.location.type === 'grid')
            .map(group => ({group, rect: group.element.getBoundingClientRect()}))
            .sort((a, b) => a.rect.left - b.rect.left || a.rect.top - b.rect.top)[0]?.group;
    }

    function syncFixedProjectTab() {
        if (disposed || syncing) return;
        for (const [id, {request}] of documents) {
            if (!request.pinWithProjectFolder && !request.canClose) continue;
            const panel = dockview.getPanel(id);
            if (!panel) continue;
            const fixed = fixedProjectTab(id);
            const closeProtected = !canCloseDocument(id);
            if (panel.api.getParameters().fixedProjectTab !== fixed || panel.api.getParameters().closeProtected !== closeProtected) {
                panel.api.updateParameters({fixedProjectTab: fixed, closeProtected, ...(request.icon && {icon: request.icon})});
            }
            const group = fixed && leftmostGroup();
            if (group && group.panels[0]?.id !== id) panel.api.moveTo({group, index: 0, skipSetActive: !panel.api.isActive});
        }
    }

    function openDocument(request: DocumentPanelRequest) {
        // An automatically opened utility must not interrupt a project's saved layout restoration.
        if (pendingRestore && request.inactive && (request.pinWithProjectFolder || request.canClose)) {
            void layoutSettled().then(() => {
                if (!disposed && (request.canClose?.() === false || documentWorkspace?.saveScope === 'tab')) openDocument(request);
            });
            return;
        }
        if (pendingRestore) finishRestore();
        const {providerId, documentId} = request.reference;
        for (const [id, {request: opened}] of documents) {
            if (opened.reference.providerId === providerId && opened.reference.documentId === documentId) {
                if (!request.inactive) dockview.getPanel(id)?.api.setActive();
                return;
            }
        }
        let id: string;
        do {
            id = 'document-view-' + ++nextView;
        } while (views.has(id) || documents.has(id) || vm.runtime.targets.some(target => target.id === id));
        const title = documentPanelTitle(request);
        const fixed = request.pinWithProjectFolder && documentWorkspace?.saveScope === 'tab';
        const group = fixed && leftmostGroup();
        const position = group ? {referenceGroup: group, index: 0} : documentPosition(request);
        const item: OpenDocument = {request};
        documents.set(id, item);
        item.stopCloseWatch = request.subscribeCloseState?.(() => syncFixedProjectTab());
        try {
            dockview.addPanel({id, title, component: documentComponent, renderer: 'always',
                inactive: request.inactive, params: {fixedProjectTab: Boolean(fixed), closeProtected: !canCloseDocument(id), ...(request.icon && {icon: request.icon})},
                ...(position && {position})});
        } catch (error) {
            releaseDocument(documents.get(id));
            documents.delete(id);
            throw error;
        }
        syncFixedProjectTab();
        if (request.tabGroup) joinTabGroup(id, request.tabGroup);
    }

    /** Where a sprite opens: with the code in use, rather than over a panel such as the variable list that is active. */
    function codeGroupPosition(preferred?: DockviewGroupPanel | false) {
        const panel = active && dockview.getPanel(active.id);
        const beside = dockview.activePanel && documents.get(dockview.activePanel.id)?.request.area;
        const group = preferred || (beside && panel?.group.api.location.type === 'grid' ? panel.group : undefined);
        return group && {referenceGroup: group};
    }

    /** Where a document of an area opens: in the split that already shows its area, or in a new split beside the editor. */
    function documentPosition({area}: DocumentPanelRequest) {
        if (!area) return;
        for (const [id, {request}] of documents) {
            const panel = request.area === area && dockview.getPanel(id);
            if (panel && panel.group.api.location.type === 'grid') return {referenceGroup: panel.group};
        }
        const reference = dockview.activePanel;
        return reference && reference.group.api.location.type === 'grid' ?
            {referencePanel: reference.id, direction: 'right' as const} : undefined;
    }

    function joinTabGroup(id: string, {id: key, label, color, collapsed}: NonNullable<DocumentPanelRequest['tabGroup']>) {
        const panel = dockview.getPanel(id);
        if (!panel) return;
        const groupId = panel.group.id;
        const existing = dockview.getTabGroups({groupId}).find(item => item.componentParams?.key === key);
        const tabGroup = existing ?? dockview.createTabGroup({groupId, label, color, componentParams: {key}});
        dockview.addPanelToTabGroup({groupId, tabGroupId: tabGroup.id, panelId: id});
        if (!existing && collapsed) tabGroup.collapse();
    }

    function guardDocumentClose(event: MouseEvent | KeyboardEvent) {
        const element = event.target as HTMLElement;
        const tab = element.closest<HTMLElement>('[data-tab-panel-id]');
        const id = tab?.dataset.tabPanelId;
        if (!id) return;
        const item = documents.get(id);
        if (!item) return;
        const close = event.type === 'click' ? Boolean(element.closest('.dv-default-tab-action')) :
            event.target === tab && ['Delete', 'Backspace'].includes((event as KeyboardEvent).key);
        if (!close) return;
        event.preventDefault();
        event.stopPropagation();
        if (canCloseDocument(id)) item.session?.requestClose();
    }

    function canCloseGroup(group: DockviewGroupPanel) {
        return dockview.groups.length > 1 && group.panels.every(panel => !documents.has(panel.id));
    }

    function openStage() {
        if (!stagePane) return;
        if (pendingRestore) finishRestore();
        const existing = dockview.getPanel(stagePanelId);
        if (existing) {
            existing.api.setActive();
            return;
        }
        const reference = dockview.activePanel;
        dockview.addPanel({id: stagePanelId, title: stagePane.title, component: stagePanelId, renderer: 'always', params: {icon: stageIcon},
            position: reference ? {referencePanel: reference.id, direction: 'right'} : undefined});
    }

    function closeStage() {
        dockview.getPanel(stagePanelId)?.api.close();
    }

    function addView(direction: SpriteSplitDirection | 'within', id = active?.id) {
        const reference = views.get(id);
        if (!multiView || !reference) return;
        const section = reference === active && usesNativeSection(reference.section) ? options.getSection() : reference.section;
        const panel = add(reference.target, {referencePanel: id, direction}, section);
        activateView(panel.id);
        return panel.id;
    }

    const split = (direction: SpriteSplitDirection, id?: string) => addView(direction, id);
    const openInNewTab = (id: string) => addView('within', id);

    function closeSplit(id = active?.id) {
        const panel = dockview.getPanel(id);
        if (!multiView || !panel || !canCloseGroup(panel.api.group)) return false;
        syncing = true;
        try {
            dockview.removeGroup(panel.api.group);
            show(dockview.activePanel);
        } finally {
            syncing = false;
        }
        return true;
    }

    function setViewSection(id: string, section: number) {
        const view = views.get(id);
        if (!view || !Number.isInteger(section) || section < 0 || !sectionAvailable(section) ||
            view.section === section) return false;
        if (view === active && viewAdapter) remember(view);
        view.section = section;
        if (view === active) {
            content.hidden = !usesNativeSection(section);
            if (usesNativeSection(section)) {
                options.activateSection(section);
                options.resize();
            }
            viewAdapter?.restore(describe(view), view.snapshots?.get(section)?.snapshot);
        }
        refreshSurfaces();
        scheduleSave();
        return true;
    }

    function syncActiveSection(section: number) {
        if (!active || !usesNativeSection(active.section) || active.section === section) return;
        active.section = section;
        refreshSurfaces();
        scheduleSave();
    }

    /** The selected costume and sound of a tab, and its code area, as the workspace saves them. */
    function capturePane(view: View<Snapshot>, live: boolean): SpritePaneState | undefined {
        const pane: SpritePaneState = {};
        const lists = {costumes: view.target.getCostumes?.(), sounds: view.target.getSounds?.()};
        for (const [kind, field] of [['costumes', 'costume'], ['sounds', 'sound']] as const) {
            const index = lists[kind]?.indexOf(view.assets.selected.get(kind) as never) ?? -1;
            if (index >= 0) pane[field] = index;
        }
        if (viewAdapter?.serialize) {
            const stored = view.snapshots?.get(0);
            // The tab on screen keeps its code area in the shared editor, which only a save reads.
            const showing = view === active && view.section === 0 && Boolean(slots.get(view.id)?.body.contains(content));
            try {
                const code = showing ? (live ? viewAdapter.serialize(describe(view), undefined) : undefined) :
                    stored && viewAdapter.serialize(stored.view, stored.snapshot);
                if (code) pane.code = code;
            } catch { /* The code area is left as the tab opens by default. */ }
        }
        return Object.keys(pane).length ? pane : undefined;
    }

    /** The asset selections and code snapshot a restored tab opens with. */
    function restorePane(id: string, target: Target, pane: SpritePaneState | undefined) {
        const selected = new Map<AssetKind, object>();
        const costume = pane?.costume === undefined ? undefined : target.getCostumes?.()[pane.costume];
        const sound = pane?.sound === undefined ? undefined : target.getSounds?.()[pane.sound];
        if (costume) selected.set('costumes', costume);
        if (sound) selected.set('sounds', sound);
        const assets = createAssetSelections(target, locale, {selected, layouts: new Map(), scroll: new Map()});
        let snapshots: View<Snapshot>['snapshots'];
        if (pane?.code && viewAdapter?.deserialize && pane.code !== null && typeof pane.code === 'object') {
            const view: SpriteTabView = {id, targetId: target.id, isStage: target.isStage, section: 0, groupId: '',
                active: false, groupActive: false};
            try {
                const snapshot = viewAdapter.deserialize(view, pane.code as Record<string, unknown>);
                if (snapshot !== undefined) snapshots = new Map([[0, {snapshot, view}]]);
            } catch { /* The code area opens as it does by default. */ }
        }
        return {assets, snapshots};
    }

    /**
     * The current workspace as it is saved, or nothing while it cannot be described yet. `live` also reads the code
     * area on screen, which only a save of the project file does.
     */
    function captureLayout(live = false): WorkspaceLayout | undefined {
        const targets = originalTargets();
        if (!targets.length) return;
        const serialized = dockview.toJSON();
        if (serialized.grid.width <= 0 || serialized.grid.height <= 0) return;
        const docked = dockPopoutGroups(serialized.grid, serialized.activeGroup, serialized.popoutGroups);
        if (!docked) return;
        const panels: Record<string, PanelReference> = Object.create(null);
        for (const [id, view] of views) {
            const pane = capturePane(view, live);
            panels[id] = {kind: 'sprite', name: targetName(view.target), stage: view.target.isStage, section: view.section,
                number: view.number, ...(pane && {pane})};
        }
        if (dockview.getPanel(stagePanelId)) panels[stagePanelId] = {kind: 'stage'};
        const transient = new Set<string>();
        for (const [id, {request}] of documents) {
            if (request.transient) transient.add(id);
            else panels[id] = {kind: 'document', ...request.reference};
        }
        const saved = workspaceWithoutTransientPanels(docked.grid, docked.activeGroup, transient, active?.id);
        if (!saved) return;
        // A window can close before the last save, for example when the page unloads, so each window is kept
        // with its last position until the user opens that panel in a window again.
        for (const popout of docked.popouts) for (const id of popout.panels) reopenable.set(id, popout);
        const popouts = [...new Set(reopenable.values())]
            .map(popout => ({...popout, panels: popout.panels.filter(id =>
                reopenable.get(id) === popout && views.has(id) && panels[id]?.kind === 'sprite')}))
            .filter(popout => popout.panels.length);
        const stageDrawer = stagePane?.drawer?.read();
        return {version: 1, project: projectSignature(targets), ...saved,
            editingView: active?.id, panels, ...(stageDrawer && {stageDrawer}), ...(popouts.length && {popouts})};
    }

    function writeLayout() {
        saveFrame = undefined;
        try {
            if (!persistence || !layoutSession || pendingRestore || syncing || persistence.isProjectLoading?.()) return;
            const snapshot = captureLayout();
            if (!snapshot) return;
            // Opening a project and leaving its tabs as they were is not worth a record that pushes out another project.
            if (!layoutSession.saved && initialShape !== undefined && layoutShape(snapshot) === initialShape) return;
            layoutWrites++;
            lastWrite = layoutSession.write(JSON.stringify(snapshot), snapshot.project).catch(() => undefined).finally(() => {
                layoutWrites--;
                updateLayoutState();
            });
        } finally {
            updateLayoutState();
        }
    }

    function scheduleSave() {
        if (persistence && layoutSession && !pendingRestore && saveFrame === undefined) {
            saveFrame = window.requestAnimationFrame(writeLayout);
            updateLayoutState();
        }
    }

    const layoutBusy = () => !disposed && (pendingRestore || readingTabs || saveFrame !== undefined || layoutWrites > 0);

    /**
     * Tell the host and its tests when the layout of the loaded project is restored and every change is saved.
     * Dockview reports a layout change in a microtask after the change, so being idle is confirmed only after
     * that report had its chance to schedule a save.
     */
    function updateLayoutState() {
        if (!persistence) return;
        if (layoutBusy()) {
            root.dataset.workspaceLayout = 'pending';
            return;
        }
        queueMicrotask(() => {
            if (layoutBusy()) return;
            root.dataset.workspaceLayout = 'settled';
            for (const resolve of settledWaiters.splice(0)) resolve();
        });
    }

    /** Resolves once the loaded project's layout is restored and its changes are written to the store. */
    function layoutSettled() {
        if (!persistence) return Promise.resolve();
        if (saveFrame !== undefined) {
            window.cancelAnimationFrame(saveFrame);
            writeLayout();
        }
        return new Promise<void>(resolve => {
            settledWaiters.push(resolve);
            updateLayoutState();
        }).then(() => lastWrite).then(() => undefined);
    }

    function flushLayout() {
        const pending = saveFrame !== undefined;
        if (pending) window.cancelAnimationFrame(saveFrame!);
        // Moving or resizing a separate window does not change the docked layout, so record it on the way out.
        if (pending || dockview.groups.some(group => group.api.location.type === 'popout')) writeLayout();
    }

    function finishRestore() {
        pendingRestore = false;
        window.clearTimeout(restoreTimeout);
        restoreTimeout = undefined;
        if (drawerEditedDuringRestore) {
            drawerEditedDuringRestore = false;
            scheduleSave();
        }
        updateLayoutState();
    }

    /** The tab arrangement and drawer state used to detect a change from the initial layout. */
    function layoutShape(layout: WorkspaceLayout) {
        type Node = WorkspaceLayout['grid']['root'];
        // What a tab shows inside its panes is not a change of the arrangement.
        const reference = (id: string) => layout.panels[id] ? {...layout.panels[id], pane: undefined} : null;
        const shape = (node: Node): unknown => Array.isArray(node.data) ? node.data.map(shape) :
            node.data.views.map(reference);
        return JSON.stringify([layout.grid.orientation, shape(layout.grid.root),
            (layout.popouts ?? []).map(popout => popout.panels.map(reference)), layout.stageDrawer]);
    }

    function identifyProject(): WorkspaceProjectIdentity {
        try {
            const identity = persistence && persistence.identify?.();
            if (identity) return identity;
        } catch { /* The project is still known by its name and sprites. */ }
        return {kind: 'anonymous', name: ''};
    }

    /** Find where the loaded project keeps its layout. It runs once for each project load. */
    function openLayoutSession(signature: string) {
        if (!layoutStore || openingGeneration === projectGeneration) return;
        const generation = openingGeneration = projectGeneration;
        const fileState = persistence && persistence.screenState ?
            persistence.screenState.whenLoaded().catch(() => undefined) : Promise.resolve(undefined);
        Promise.all([layoutStore.open(identifyProject(), signature), fileState]).then(([session, state]) => {
            if (disposed || generation !== projectGeneration) return;
            layoutSession = session;
            fileLayout = fileWorkspace(state);
            scheduleRestore();
        }, () => {
            // Without IndexedDB, the project opens with the default layout and nothing is saved.
            if (!disposed && generation === projectGeneration) finishRestore();
        });
    }

    /** The workspace slice of a project file's screen state, if it has one in a supported shape. */
    function fileWorkspace(state: SavedScreenState | undefined) {
        const value = state?.slices.workspace;
        if (value === null || typeof value !== 'object') return;
        const layout = JSON.stringify(value);
        return readWorkspaceLayout(layout) ? {layout, savedAt: state!.savedAt} : undefined;
    }

    /** The workspace a save writes into the project file. */
    function captureFileWorkspace(): WorkspaceLayout | undefined {
        // Until the opened project's layout is restored, the tabs on screen are not that project's.
        if (pendingRestore || !layoutSession) return fileLayout ? JSON.parse(fileLayout.layout) : undefined;
        return captureLayout(true);
    }

    /** Keep the layout the project opened with, so leaving it unchanged adds no record. */
    function keepInitialLayout() {
        const layout = captureLayout();
        initialShape = layout && layoutShape({...layout, stageDrawer: undefined});
        finishRestore();
        documentWorkspace?.notifySave();
    }

    function restoreLayout() {
        restoreFrame = undefined;
        if (!persistence || persistence.isProjectLoading?.()) return;
        const targets = originalTargets();
        if (!targets.length || !vm.editingTarget) return;
        const signature = projectSignature(targets);
        if (!layoutSession) return openLayoutSession(signature);
        if (!pendingRestore) {
            if (drawerEditedDuringRestore) {
                drawerEditedDuringRestore = false;
                scheduleSave();
            }
            return;
        }
        reopenable.clear();
        // The layout saved in the project file wins when the file is newer than the layout kept in this browser.
        // It belongs to this very project, so like a project found by its file, folder or desktop key, its tabs are
        // kept even after its sprites were renamed.
        const fromFile = Boolean(fileLayout && (layoutSession.layout === undefined ||
            fileLayout.savedAt > (layoutSession.savedAt ?? 0)));
        const exact = fromFile || layoutSession.exact;
        const raw = fromFile ? fileLayout!.layout : layoutSession.layout;
        const stored = raw ? readWorkspaceLayout(raw, exact ? undefined : signature) : undefined;
        if (!stored) return keepInitialLayout();
        const resolvedSprites = new Map<string, View<Snapshot>>();
        const resolvedDocuments = new Map<string, DocumentPanelRequest>();
        const panels: SerializedDockview['panels'] = Object.create(null);
        const dropped = new Set<string>();
        for (const [id, reference] of Object.entries(stored.panels)) {
            if (reference.kind === 'sprite') {
                const target = targets.find(item => item.isStage === reference.stage && targetName(item) === reference.name);
                if (id === stagePanelId) return keepInitialLayout();
                if (!target || !sectionAvailable(reference.section)) {
                    if (!exact) return keepInitialLayout();
                    dropped.add(id);
                    continue;
                }
                resolvedSprites.set(id, {id, target, section: reference.section, number: reference.number,
                    ...restorePane(id, target, reference.pane)});
                panels[id] = {id, contentComponent: 'sprite', params: {icon: getIcon(target)}};
            } else if (reference.kind === 'stage') {
                if (id !== stagePanelId) return keepInitialLayout();
                if (!stagePane) {
                    if (!exact) return keepInitialLayout();
                    dropped.add(id);
                    continue;
                }
                panels[id] = {id, title: stagePane.title, contentComponent: stagePanelId, renderer: 'always', params: {icon: stageIcon}};
            } else {
                if (id === stagePanelId) return keepInitialLayout();
                const request = documentWorkspace && documentWorkspace.resolve(reference);
                if (!request) {
                    // The project can finish loading before the Blockly host publishes its document catalog.
                    restoreTimeout ??= window.setTimeout(keepInitialLayout, 2000);
                    return;
                }
                resolvedDocuments.set(id, request);
                panels[id] = {id, title: documentPanelTitle(request), contentComponent: documentComponent, renderer: 'always'};
            }
        }
        const kept = workspaceWithoutTransientPanels(stored.grid, stored.activeGroup, dropped, stored.editingView);
        if (!kept) return keepInitialLayout();
        const editingView = stored.editingView && !dropped.has(stored.editingView) ? stored.editingView : undefined;
        assignTabNumbers(resolvedSprites.values(), new Set([...targets.map(baseTitle),
            ...Object.values(panels).map(panel => panel.title)]));
        for (const [id, view] of resolvedSprites) panels[id].title = tabTitle(view);
        const restoreDrawer = !drawerEditedDuringRestore;
        finishRestore();
        syncing = true;
        try {
            dockview.clear();
            active = undefined;
            const represented = new Set([...resolvedSprites.values()].map(view => view.target));
            closed = new WeakSet(targets.filter(target => !represented.has(target)));
            for (const [id, view] of resolvedSprites) views.set(id, view);
            for (const [id, request] of resolvedDocuments) documents.set(id, {request});
            dockview.fromJSON({grid: kept.grid, activeGroup: kept.activeGroup, panels});
            if (restoreDrawer) {
                const drawer = stored.stageDrawer;
                stagePane?.drawer?.restore(drawer && dockview.getPanel(stagePanelId) ?
                    {...drawer, open: false, selected: false} : drawer);
            }
            for (const popout of stored.popouts ?? []) {
                for (const id of popout.panels) if (views.has(id)) reopenable.set(id, popout);
            }
            const selected = dockview.activePanel;
            show(views.has(selected?.id) ? selected : (editingView && dockview.getPanel(editingView)) ?? selected);
        } catch {
            dockview.clear();
            for (const view of views.values()) disposeView(view);
            for (const item of documents.values()) releaseDocument(item);
            documents.clear();
            closed = new WeakSet();
            active = undefined;
        } finally {
            syncing = false;
        }
        refresh();
        documentWorkspace?.notifySave();
    }

    function scheduleRestore() {
        if (persistence && (pendingRestore || !layoutSession) && restoreFrame === undefined) {
            restoreFrame = window.requestAnimationFrame(restoreLayout);
        }
    }

    /** Each loaded project has its own layout, so a new load reopens the tabs that project was left with. */
    function projectChanged() {
        const loading = Boolean(persistence && persistence.isProjectLoading?.());
        if (loading && !projectLoading) {
            projectGeneration++;
            layoutSession = undefined;
            fileLayout = undefined;
            initialShape = undefined;
            pendingRestore = true;
            drawerEditedDuringRestore = false;
            stagePane?.drawer?.restore();
            if (saveFrame !== undefined) window.cancelAnimationFrame(saveFrame);
            saveFrame = undefined;
            window.clearTimeout(restoreTimeout);
            restoreTimeout = undefined;
            updateLayoutState();
        }
        projectLoading = loading;
        scheduleRestore();
    }

    function refresh() {
        if (syncing) return;
        syncing = true;
        try {
            const available = new Set(vm.runtime.targets.filter(target => target.isOriginal));
            const editing = vm.editingTarget;
            for (const [id, view] of views) {
                if (!available.has(view.target)) dockview.getPanel(id)?.api.close();
            }
            const represented = new Set<Target>();
            assignTabNumbers(views.values());
            for (const [id, view] of views) {
                represented.add(view.target);
                const panel = dockview.getPanel(id);
                const title = tabTitle(view);
                if (panel && panel.title !== title) panel.api.setTitle(title);
                const icon = getIcon(view.target);
                if (panel && panel.api.getParameters().icon !== icon) panel.api.updateParameters({icon});
            }
            for (const target of available) {
                if (!represented.has(target) && (!target.isStage || target === editing) && !closed.has(target)) {
                    add(target);
                }
            }
            if (editing && (observed !== editing || !active && !closed.has(editing))) {
                observed = editing;
                select(editing.id);
            }
            show(dockview.activePanel);
        } finally {
            syncing = false;
        }
        scheduleRestore();
    }

    function disposeView(view: View<Snapshot>) {
        for (const stored of view.snapshots?.values() ?? []) viewAdapter?.dispose?.(stored.view, stored.snapshot);
        const slot = slots.get(view.id);
        if (slot) clearInactive(slot);
        slots.delete(view.id);
        views.delete(view.id);
    }

    const selection = dockview.onDidActivePanelChange(({panel}) => {
        documentWorkspace?.notifySave();
        if (syncing) return;
        const activate = () => {
            // The switch may run later, after another tab was chosen or the workspace was closed.
            if (disposed || !root.isConnected || dockview.activePanel !== panel) return;
            syncing = true;
            try {
                show(panel);
            } finally {
                syncing = false;
            }
            scheduleSave();
        };
        const target = views.get(panel?.id)?.target;
        if (target && options.runTargetSwitch) options.runTargetSwitch(target.id, activate, document);
        else activate();
    });
    // Scratch Blocks keeps a press from moving the focus, so a press in the code beside an active panel, such as the
    // variable list, would leave that panel active and the code without its own palette.
    const activateCode = (event: Event) => {
        const panel = active && dockview.getPanel(active.id);
        if (panel && dockview.activeGroup !== panel.group && panel.group.activePanel === panel &&
            panel.group.element.contains(event.target as Node)) panel.api.setActive();
    };
    root.addEventListener('pointerdown', activateCode, true);
    // The component and its events go away with the dockview.
    dockview.onDidOpenPopoutWindowFail(({reason}) => {
        if (reason === 'blocked') showBlockedWindowNotice(document, locale);
    });
    const removal = dockview.onDidRemovePanel(panel => {
        const item = documents.get(panel.id);
        if (item) {
            documents.delete(panel.id);
            releaseDocument(item);
            syncFixedProjectTab();
            documentWorkspace?.notifySave();
            return;
        }
        if (panel.id === stagePanelId) {
            stagePane?.attach(null);
            return;
        }
        const view = views.get(panel.id);
        if (!view) return;
        if (view === active) remembered.set(view.target, usesNativeSection(view.section) ? options.getSection() : view.section);
        disposeView(view);
        if (![...views.values()].some(item => item.target === view.target)) closed.add(view.target);
    });
    const layout = multiView && dockview.onDidLayoutChange(() => {
        syncFixedProjectTab();
        refreshSurfaces();
        scheduleSave();
    });
    const disconnectDocuments = documentWorkspace && documentWorkspace.connect(openDocument,
        () => documents.get(dockview.activePanel?.id)?.session,
        function* () {for (const item of documents.values()) yield item.session;},
        () => !syncing && !pendingRestore && views.size > 0);
    let previousScope = documentWorkspace?.saveScope;
    const unsubscribeFixedProjectTab = documentWorkspace?.subscribeSave(() => {
        const scope = documentWorkspace.saveScope;
        if (scope === previousScope) return;
        previousScope = scope;
        syncFixedProjectTab();
    });
    const unsubscribeDocuments = persistence && documentWorkspace && documentWorkspace.subscribe(scheduleRestore);
    projectLoading = Boolean(persistence && persistence.isProjectLoading?.());
    const unsubscribeProject = persistence && persistence.subscribeProject?.(projectChanged);
    const unsubscribeDrawer = persistence && stagePane?.drawer?.subscribe(() => {
        if (pendingRestore || !layoutSession) drawerEditedDuringRestore = true;
        scheduleSave();
    });
    layoutStore?.readTabsPosition().then(position => {
        if (!disposed && !tabsChosen && position === 'left') setVerticalTabs(true, false);
    }, () => undefined).finally(() => {
        readingTabs = false;
        updateLayoutState();
    });
    layoutStore?.readSectionsHidden?.().then(hidden => {
        if (!disposed && !sectionsChosen && hidden) setSectionsHidden(true, false);
    }, () => undefined);
    layoutStore?.readThumbnailHidden?.().then(hidden => {
        if (!disposed && !thumbnailChosen && hidden) setThumbnailHidden(true, false);
    }, () => undefined);
    if (persistence) window.addEventListener('pagehide', flushLayout);
    const unregisterScreenState = persistence ? persistence.screenState?.register('workspace', {
        capture: captureFileWorkspace
    }) : undefined;
    updateLayoutState();
    root.addEventListener('click', guardDocumentClose, true);
    root.addEventListener('keydown', guardDocumentClose, true);
    vm.on('targetsUpdate', refresh);
    refresh();
    return {
        select, selectFromList, targetTabs, openStage, closeStage,
        setStageLayoutItems(items: IconMenuItem[] | null) {stageLayoutItems = items;}, split, closeSplit, activateView,
        setViewSection, syncActiveSection, refreshSurfaces, layoutSettled,
        rename(id: string) {
            const target = vm.runtime.targets.find(item => item.id === id);
            if (target) openRenameDialog(target);
        },
        selectAsset(id: string, kind: AssetKind, index: number) {
            if (active?.id === id && active.section === (kind === 'costumes' ? 1 : 2)) {
                active.assets.selectors.get(kind)?.(index);
            }
        },
        currentView: () => active && describe(active),
        views: () => [...views.values()].map(view => describe(view)),
        dispose() {
            flushLayout();
            unsaved?.dispose();
            disposed = true;
            for (const resolve of settledWaiters.splice(0)) resolve();
            window.cancelAnimationFrame(restoreFrame);
            window.clearTimeout(restoreTimeout);
            if (persistence) window.removeEventListener('pagehide', flushLayout);
            unregisterScreenState?.();
            if (unsubscribeDocuments) unsubscribeDocuments();
            unsubscribeFixedProjectTab?.();
            if (unsubscribeProject) unsubscribeProject();
            if (unsubscribeDrawer) unsubscribeDrawer();
            if (disconnectDocuments) disconnectDocuments();
            root.removeEventListener('click', guardDocumentClose, true);
            root.removeEventListener('keydown', guardDocumentClose, true);
            for (const item of documents.values()) releaseDocument(item);
            documents.clear();
            stagePane?.attach(null);
            renameDialog?.remove();
            renameDialog = undefined;
            vm.removeListener('targetsUpdate', refresh);
            selection.dispose();
            root.removeEventListener('pointerdown', activateCode, true);
            removal.dispose();
            if (overlay) overlay.dispose();
            drop.dispose();
            dragFixedTab.dispose();
            panelDisplay.dispose();
            if (layout) layout.dispose();
            for (const view of views.values()) disposeView(view);
            content.remove();
            dockview.dispose();
            for (const disconnect of openerConnections.values()) disconnect();
            openerConnections.clear();
        }
    };
}

type SpriteTabsController<Snapshot> = ReturnType<typeof mountSpriteTabs<Snapshot>>;

type SpriteTabsProps<Snapshot> = Omit<TabOptions<Snapshot>, 'activateSection' | 'getSection' | 'park' | 'onToolbarSlots' | 'onAssetPreviewSlots'> & {
    children: React.ReactNode;
    activateSection?(section: number): void;
    slots: HTMLElement[];
    onAttach(): void;
    enabled: boolean;
    activeSection: number;
    className: string;
    connect(controller: SpriteTabsController<Snapshot> | null): void;
    activeTools?: React.ReactNode;
    renderToolbar?(view: SpriteTabView, actions: ToolbarActions): React.ReactNode;
    getAssetPreview?(targetId: string, kind: SpriteAssetKind): SpriteAssetPreviewData;
    getVariables?(targetId: string): readonly SpriteVariable[];
    getProperties?(targetId: string): SpritePropertiesPanelProps['values'];
    writeProperties?: SpritePropertiesPanelProps['onChange'];
    writeVariable?(targetId: string, id: string, value: SpriteVariable['value']): void;
    editVariable?(targetId: string, edit: SpriteVariableEdit): SpriteVariableEditError | void;
    /** Wrap a variables pane while receiving its docked view and original target identities. */
    wrapVariablePane?(viewId: string, targetId: string, editable: boolean,
        pane: React.ReactElement<SpriteVariablePaneProps>): React.ReactNode;
    /** What this target sends and receives. `scanTargetMessages` builds it from the runtime. */
    getMessages?(targetId: string): TargetMessages;
    /** Open the block that sends or receives a message. */
    openMessage?(use: MessageUse): void;
    /** Open a sprite or the stage picked in the stage's relationship diagram. */
    openMessageTarget?(targetId: string): void;
    /** Rename a message everywhere in the project. The stage owns broadcast_msg variables. */
    renameMessage?(message: ProjectMessage, name: string): MessageRenameError | void;
    /**
     * The custom block definitions of this target, with its other hat scripts in `hats` for the list.
     * `readTargetFunctions` reads the definitions from the runtime.
     */
    getFunctions?(targetId: string): FunctionPaneData;
    /** Mount an editor of one definition script in an open item of the functions pane. */
    mountFunctionEditor?: MountFunctionEditor;
    /**
     * Open one function picked in the list or the call graph of the functions section, such as in a tab
     * split beside the sprite. Without it the function opens in a dialog.
     */
    openFunction?(targetId: string, fn: SpriteFunction, options?: OpenScriptOptions): void;
    /**
     * Open a hat script picked in the list of hats and functions, as `openFunction` opens a function.
     * `options.block` asks to show one block, such as a call picked in the list of a function's uses.
     */
    openScript?(targetId: string, hat: SpriteHatScript, options?: OpenScriptOptions): void;
    /** Open a script chosen in the relationship graph, including one on another target. */
    openRelationScript?(endpoint: ScriptEndpoint): void;
    /** The function or hat script shown beside the sprite, which the list of hats and functions highlights. */
    selectedScript?: {targetId: string; id: string; focusRequest?: number};
    /**
     * Make a new function of this name in the target: a standard custom block, whose block text is the name,
     * or a TurboWarp Plus named function. Resolves with the id of the new hat, or with nothing when nothing
     * was made; a rejection may carry a `code` the pane explains. Without it, the functions sections have
     * no add button.
     */
    createFunction?(targetId: string, kind: FunctionKind, name: string): Promise<string | void>;
    getCodeSearchItems?(targetId: string): readonly SpriteSearchResult[];
    openCodeSearchResult?(targetId: string, id: string): void;
};

function AssetPreview({locale, data, kind, selected, renderLayout, scrollTop}: {
    locale: string;
    data: SpriteAssetPreviewData;
    kind: SpriteAssetKind;
    selected?: object;
    renderLayout?: SpriteAssetLayout;
    scrollTop?: number;
}) {
    const chosen = data.items.find(item => item.asset === selected) ??
        data.items.find(item => item.asset === data.defaultAsset) ?? data.items[0];
    const peaks = React.useMemo(() => {
        if (!chosen?.buffer?.length) return undefined;
        const samples = chosen.buffer.getChannelData(0);
        const chunk = Math.ceil(samples.length / 192);
        const levels: number[] = [];
        for (let offset = 0; offset < samples.length; offset += chunk) {
            let peak = 0;
            for (let i = offset; i < Math.min(offset + chunk, samples.length); i++) {
                peak = Math.max(peak, Math.abs(samples[i]));
            }
            levels.push(peak);
        }
        return levels;
    }, [chosen?.buffer]);
    const index = chosen ? data.items.indexOf(chosen) : -1;
    const pane = React.createElement(SpriteAssetPane, {
        locale, kind, editable: false, onSelect() {},
        detailOnly: Boolean(renderLayout),
        selectedId: chosen ? String(index) : null,
        items: data.items.map((item, position) => ({
            id: String(position), name: item.name, imageUrl: item.imageUrl,
            duration: item.duration ?? item.buffer?.duration, peaks: item === chosen ? peaks : undefined
        }))
    });
    return renderLayout ? renderLayout(data.items, index, pane, scrollTop ?? 0) : pane;
}

function SpriteTabs<Snapshot>(props: SpriteTabsProps<Snapshot>) {
    const root = React.useRef<HTMLDivElement>(null);
    const sections = React.useRef<HTMLDivElement>(null);
    const parking = React.useRef<HTMLDivElement>(null);
    const latest = React.useRef(props);
    latest.current = props;
    // A section the host was asked to show, until its next render brings it back as `activeSection`. Views can
    // switch in between, and would otherwise remember the section shown before.
    const requestedSection = React.useRef<number>();
    const [content] = React.useState(() => {
        const node = document.createElement('div');
        node.className = 'tw-plus-sprite-tab-editor';
        return node;
    });
    const [toolbarSlots, setToolbarSlots] = React.useState<readonly ToolbarSlot[]>([]);
    const [assetPreviewSlots, setAssetPreviewSlots] = React.useState<readonly AssetPreviewSlot[]>([]);
    // The functions pane remounts when its view switches sections; keep the view, order and flow each view chose.
    const [functionSettings, setFunctionSettings] = React.useState(() => new Map<string, Partial<FunctionPaneSettings>>());
    const changeFunctionSettings = (id: string, patch: Partial<FunctionPaneSettings>) => setFunctionSettings(previous => {
        const current = previous.get(id) ?? {};
        const next = {...current, ...patch};
        if (Object.keys(next).every(key => current[key] === next[key])) return previous;
        return new Map(previous).set(id, next);
    });
    const controller = React.useRef<SpriteTabsController<Snapshot>>(null);
    const hasVariables = Boolean(props.getVariables);
    const hasMessages = Boolean(props.getMessages);
    const hasFunctions = Boolean(props.getFunctions);
    const hasToolbar = Boolean(props.renderToolbar) || hasVariables;
    const hasAssetPreview = Boolean(props.getAssetPreview) || hasVariables || hasMessages || hasFunctions;
    React.useLayoutEffect(() => {
        // Style the menu bar without watching for descendants across the whole editor.
        const page = root.current?.closest('[class*="gui_page-wrapper_"]');
        if (!page) return;
        page.setAttribute('data-plus-sprite-tabs', '');
        return () => page.removeAttribute('data-plus-sprite-tabs');
    }, []);
    const multiView = Boolean(props.enabled && props.multiView);
    React.useLayoutEffect(() => {
        const page = root.current?.closest('[class*="gui_page-wrapper_"]');
        if (!page || !multiView) return;
        page.setAttribute('data-plus-multi-view', '');
        return () => page.removeAttribute('data-plus-multi-view');
    }, [multiView]);
    React.useLayoutEffect(() => {
        sections.current.append(...props.slots);
        parking.current.appendChild(content);
        latest.current.onAttach();
        const observer = new content.ownerDocument.defaultView.ResizeObserver(() => latest.current.resize());
        observer.observe(sections.current);
        return () => observer.disconnect();
    }, [content, props.slots]);
    React.useLayoutEffect(() => {
        if (props.enabled) return;
        // The native tab panels are empty shells while their editors live in the portal slots.
        // Keep the tab label on the actual panel so extensions can return to a hidden section.
        const tabs = content.querySelector('[role="tablist"]')?.querySelectorAll<HTMLElement>(':scope > [role="tab"]');
        props.slots.forEach((slot, index) => {
            const label = tabs?.[index]?.id;
            if (!label) return;
            slot.setAttribute('role', 'tabpanel');
            slot.setAttribute('aria-labelledby', label);
        });
        return () => {
            props.slots.forEach(slot => {
                slot.removeAttribute('role');
                slot.removeAttribute('aria-labelledby');
            });
        };
    }, [content, props.children, props.enabled, props.slots]);
    React.useLayoutEffect(() => {
        if (!props.enabled) {
            setToolbarSlots([]);
            setAssetPreviewSlots([]);
            content.hidden = false;
            root.current.appendChild(content);
            latest.current.resize();
            return () => content.remove();
        }
        const frame = content.ownerDocument.defaultView;
        let restoreFrame: number;
        const park = () => parking.current?.appendChild(content);
        park();
        const instance = mountSpriteTabs(root.current, content, {
            vm: props.vm,
            getSection: () => requestedSection.current ?? latest.current.activeSection,
            activateSection(section) {
                frame.cancelAnimationFrame(restoreFrame);
                if (latest.current.activateSection) {
                    requestedSection.current = section === latest.current.activeSection ? undefined : section;
                    latest.current.activateSection(section);
                    return;
                }
                // Dockview attaches the active panel after dispatching the selection event.
                restoreFrame = frame.requestAnimationFrame(() => {
                    if (content.isConnected && section !== latest.current.activeSection) {
                        content.querySelectorAll<HTMLElement>('[role="tablist"] [role="tab"]')[section]?.click();
                    }
                });
            },
            park,
            renameLabels: props.renameLabels,
            selectTarget: (id, assets) => latest.current.selectTarget(id, assets),
            resize: () => latest.current.resize(),
            reopenLabel: props.reopenLabel,
            welcomeBrand: props.welcomeBrand,
            multiView: props.multiView,
            workspaceLayout: props.workspaceLayout,
            stagePane: props.stagePane,
            variables: hasVariables,
            messages: hasMessages,
            functions: hasFunctions,
            locale: props.locale,
            viewAdapter: props.viewAdapter,
            popouts: props.popouts && {...props.popouts, className: props.className},
            runTargetSwitch: props.runTargetSwitch,
            onToolbarSlots: hasToolbar ? setToolbarSlots : undefined,
            onAssetPreviewSlots: hasAssetPreview ? setAssetPreviewSlots : undefined
        });
        controller.current = instance;
        latest.current.connect(instance);
        if (props.multiView) props.stagePane?.connect({open: instance.openStage, close: instance.closeStage,
            setLayoutItems: instance.setStageLayoutItems});
        return () => {
            frame.cancelAnimationFrame(restoreFrame);
            controller.current = null;
            latest.current.connect(null);
            props.stagePane?.connect(null);
            instance.dispose();
        };
    }, [content, props.enabled, props.vm, props.reopenLabel, props.welcomeBrand, props.multiView, props.locale,
        props.viewAdapter, props.stagePane, props.workspaceLayout, props.renameLabels, props.popouts, props.className,
        hasVariables, hasMessages, hasFunctions, hasToolbar, hasAssetPreview]);
    React.useLayoutEffect(() => {
        requestedSection.current = undefined;
        controller.current?.syncActiveSection(props.activeSection);
    }, [props.activeSection]);
    const workspace = controller.current;
    // The native tab controller also reacts to bubbled events from elements with role="tab".
    const isolateDockviewTabs = (event: React.SyntheticEvent) => {
        if (!content.contains(event.target as Node)) event.stopPropagation();
    };
    return React.createElement('div', {className: props.className,
        'data-multi-view': multiView || undefined},
        React.createElement('div', {ref: root, onClick: isolateDockviewTabs, onKeyDown: isolateDockviewTabs}),
        React.createElement('div', {ref: parking, hidden: true}),
        createPortal(React.createElement(React.Fragment, null,
            props.multiView && props.getVariables ? React.createElement('div', {hidden: true}, props.children) : props.children,
            React.createElement('div', {ref: sections, className: 'tw-plus-sprite-tab-sections'})), content), toolbarSlots.map(({view, element}) => {
            const currentSection = spriteEditorSections[view.section] ?? 'code';
            const sectionControls = currentSection === 'calls' && props.getFunctions ? React.createElement(React.Fragment, null,
                React.createElement(FunctionFlowToggle, {
                    locale: props.locale,
                    value: functionSettings.get(view.id)?.direction ?? 'LR',
                    onChange: (direction: CallGraphDirection) => {
                        workspace?.activateView(view.id);
                        changeFunctionSettings(view.id, {direction});
                    }
                }),
                React.createElement(FunctionRelationToggles, {
                    locale: props.locale,
                    value: functionSettings.get(view.id)?.relationVisibility ?? {function: true, message: true},
                    onChange: (relationVisibility: FunctionRelationVisibility) => {
                        workspace?.activateView(view.id);
                        changeFunctionSettings(view.id, {relationVisibility});
                    }
                })) : undefined;
            const actions = {
                activate: () => { workspace?.activateView(view.id); },
                setSection: (section: number) => {
                    workspace?.setViewSection(view.id, section);
                    workspace?.activateView(view.id);
                },
                sectionControls
            };
            const toolbar = props.renderToolbar?.(view, actions) ?? (props.getVariables &&
                React.createElement(SpriteEditorToolbar, {
                    viewId: view.id, locale: props.locale, section: currentSection, isStage: view.isStage,
                    activeGroup: view.groupActive, propertiesInVariables: Boolean(props.getProperties),
                    // A section with no port behind it would open an empty panel.
                    availableSections: spriteEditorSections.filter(section =>
                        (section !== 'messages' || Boolean(props.getMessages)) &&
                        (section !== 'functions' && section !== 'calls' || Boolean(props.getFunctions))),
                    actions: view.active && currentSection !== 'variables' ? props.activeTools : undefined,
                    sectionControls,
                    onSectionChange: section => actions.setSection(spriteEditorSections.indexOf(section)),
                    search: {
                        onFocus: actions.activate,
                        find(query, section) {
                            let items: readonly SpriteSearchResult[] = [];
                            if (section === 'code') items = props.getCodeSearchItems?.(view.targetId) ?? [];
                            else if (section === 'variables') {
                                items = props.getVariables(view.targetId).map(variable => ({id: variable.id, label: variable.name}));
                            } else if (section === 'messages') {
                                items = (props.getMessages?.(view.targetId).messages ?? [])
                                    .map(message => ({id: message.key, label: message.name}));
                            } else if (section === 'functions' || section === 'calls') {
                                const data = props.getFunctions?.(view.targetId);
                                items = [...(section === 'functions' ? data?.hats ?? [] : []).map(hat => ({id: hat.id, label: hat.label})),
                                    ...(data?.functions ?? []).map(fn => ({id: fn.id, label: functionLabel(fn)}))];
                            } else {
                                items = props.getAssetPreview?.(view.targetId, section).items.map((item, index) =>
                                    ({id: String(index), label: item.name})) ?? [];
                            }
                            const text = query.toLocaleLowerCase();
                            return items.filter(item => item.label.toLocaleLowerCase().includes(text));
                        },
                        select(result, section) {
                            actions.activate();
                            if (section === 'code') props.openCodeSearchResult?.(view.targetId, result.id);
                            else if (section === 'variables') {
                                const field = assetPreviewSlots.find(slot => slot.id === view.id)?.element;
                                [...(field?.querySelectorAll<HTMLElement>('[data-variable-id]') ?? [])]
                                    .find(input => input.dataset.variableId === result.id)?.focus();
                            } else if (section === 'messages') {
                                const pane = assetPreviewSlots.find(slot => slot.id === view.id)?.element;
                                [...(pane?.querySelectorAll<HTMLElement>('[data-message-key]') ?? [])]
                                    .find(node => node.dataset.messageKey === result.id)?.focus();
                            } else if (section === 'functions' || section === 'calls') {
                                const pane = assetPreviewSlots.find(slot => slot.id === view.id)?.element;
                                [...(pane?.querySelectorAll<HTMLElement>('[data-function-key], [data-hat-key]') ?? [])]
                                    .find(node => (node.dataset.functionKey ?? node.dataset.hatKey) === result.id)?.focus();
                            } else workspace?.selectAsset(view.id, section, Number(result.id));
                        }
                    }
                }));
            return createPortal(toolbar, element, view.id);
        }), assetPreviewSlots.map(({id, targetId, kind, element, editable, selected, renderLayout, scrollTop}) =>
            createPortal(kind === 'messages' ? React.createElement(SpriteMessagePane, {
                kind, locale: props.locale, editable, data: props.getMessages!(targetId),
                onOpen: props.openMessage,
                onOpenTarget: props.openMessageTarget,
                onRename: props.renameMessage && ((message: ProjectMessage, name: string) => {
                    const result = props.renameMessage!(message, name);
                    if (!result) workspace?.refreshSurfaces();
                    return result;
                })
            }) : kind === 'functions' || kind === 'calls' ? React.createElement(SpriteFunctionPane, {
                // The list and the call graph are sections of their own.
                kind: 'functions', view: kind === 'calls' ? 'graph' : 'list',
                locale: props.locale, editable, data: props.getFunctions!(targetId),
                defaultSettings: functionSettings.get(id),
                direction: functionSettings.get(id)?.direction ?? 'LR',
                relationVisibility: functionSettings.get(id)?.relationVisibility,
                onSettingsChange: (settings: FunctionPaneSettings) => changeFunctionSettings(id, settings),
                mountEditor: props.mountFunctionEditor,
                onOpenFunction: props.openFunction &&
                    ((fn: SpriteFunction, options?: OpenScriptOptions) => props.openFunction!(targetId, fn, options)),
                onOpenScript: props.openScript &&
                    ((hat: SpriteHatScript, options?: OpenScriptOptions) => props.openScript!(targetId, hat, options)),
                onOpenRelationScript: props.openRelationScript,
                selectedId: props.selectedScript?.targetId === targetId ? props.selectedScript.id : undefined,
                focusRequest: props.selectedScript?.targetId === targetId ? props.selectedScript.focusRequest : undefined,
                onCreate: props.createFunction && (async (functionKind: FunctionKind, name: string) => {
                    const created = await props.createFunction!(targetId, functionKind, name);
                    // Show the new function now rather than at the next project change.
                    if (created) workspace?.refreshSurfaces();
                    return created;
                })
            }) : kind === 'variables' ? renderVariablePane(id, targetId, editable) :
                props.getAssetPreview && React.createElement(AssetPreview, {
                    locale: props.locale, kind, selected, renderLayout, scrollTop, data: props.getAssetPreview(targetId, kind)
                }), element, id)));

    function renderVariablePane(id: string, targetId: string, editable: boolean) {
        const pane = React.createElement<SpriteVariablePaneProps>(SpriteAssetPane, {
            kind: 'variables', locale: props.locale, editable, variables: props.getVariables?.(targetId) ?? [],
            properties: props.getProperties?.(targetId),
            targetId,
            onWriteProperties(id: string, patch: Parameters<SpritePropertiesPanelProps['onChange']>[1]) {
                props.writeProperties?.(id, patch);
                workspace?.refreshSurfaces();
            },
            onWrite(variableId, value) {
                props.writeVariable?.(targetId, variableId, value);
                workspace?.refreshSurfaces();
            },
            onEdit: props.editVariable && (edit => props.editVariable!(targetId, edit))
        });
        return props.wrapVariablePane?.(id, targetId, editable, pane) ?? pane;
    }
}

export function useSpriteTabs<Snapshot>({available, enabled, locale, ...props}:
    Omit<SpriteTabsProps<Snapshot>, 'children' | 'connect' | 'selectTarget' | 'reopenLabel' | 'renameLabels' |
        'slots' | 'onAttach' | 'activateSection'> & {
        available: boolean;
        locale: string;
        activateSection?(section: number): void;
    }) {
    const controller = React.useRef<SpriteTabsController<Snapshot>>(null);
    const [selection, setSelection] = React.useState<{id: string; assets?: AssetSelections}>({id: ''});
    const defaultAssets = React.useMemo<AssetSelections>(() => {
        const forKind = (kind: AssetKind): SpriteAssetSelection => ({
            restore: () => undefined,
            remember() {},
            renderPanel: (render, previewSelector, panel) =>
                React.createElement(NativeAssetPanel, {render, previewSelector, panel, kind, locale})
        });
        return {costumes: forKind('costumes'), sounds: forKind('sounds')};
    }, [locale]);
    const [ready, setReady] = React.useState(false);
    const [slots] = React.useState(() => available ? Array.from({length: 3}, () => {
        const slot = document.createElement('div');
        slot.className = 'tw-plus-sprite-tab-section';
        return slot;
    }) : []);
    const resize = React.useRef(props.resize);
    resize.current = props.resize;
    React.useLayoutEffect(() => {
        slots.forEach((slot, index) => { slot.hidden = index !== props.activeSection; });
        if (slots.length) resize.current();
    }, [slots, props.activeSection]);
    const japanese = /^ja(?:-|$)/i.test(locale);
    const select = (id: string) => controller.current?.select(id);
    const listTabs = enabled && props.multiView ? {
        locale,
        list: (id?: string) => controller.current?.targetTabs(id) ?? [],
        select: (id?: string) => controller.current?.selectFromList(id),
        activate: (id: string) => controller.current?.activateView(id)
    } : null;
    return {
        controller,
        listTabs,
        assetSelections: (enabled ? selection.assets : undefined) ?? defaultAssets,
        context: enabled ? {
            selectedId: selection.id, openLabel: japanese ? '開く' : 'Open', select, open: select,
            rename: props.multiView && props.getProperties ? (id: string) => controller.current?.rename(id) : undefined
        } : null,
        renderEditorTabRow: available ? (children: React.ReactNode) => React.createElement(SpriteTabs<Snapshot>, {
            ...props, enabled, locale, children, slots, onAttach: () => setReady(true),
            selectTarget: (id, assets) => setSelection({id, assets}),
            connect: next => { controller.current = next; },
            renameLabels: japanese ? renameLabels.ja : renameLabels.en
        }) : undefined,
        renderEditorPanel: available ? (index: number, children: React.ReactNode) =>
            ready ? createPortal(children, slots[index]) : null :
            undefined
    };
}
