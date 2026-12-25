// SPDX-License-Identifier: MPL-2.0
import React from 'react';
import {variablePanel} from './variable-panel.js';
import {createAssetTransferPanel, type ProjectAssetTransferPort} from '@kubohiroya/turbowarp-plus-editor-script-transfer';
import {createSurface} from '@kubohiroya/turbowarp-plus-editor-windows/surfaces';
import {DockablePanel, OpenWindowButton, useWindowHost} from '@kubohiroya/turbowarp-plus-editor-windows';
import {SpriteTargetTabsContext, useSpriteTabs} from './sprite-tabs.js';
import {editSpriteVariable, readSpriteVariable, showSpriteVariableOnStage, writeSpriteVariableValue} from '@kubohiroya/turbowarp-plus-editor-project-model/sprite-variable-edit';
import {SpriteEditorToolbar, spriteEditorSections} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-editor-toolbar';
import {editClonedSpriteVariable, SpriteCloneInspector, SpriteClonePagination, SpriteCloneVariables}
    from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-clone-inspector';
import {assetImage} from './costume-image.js';
import {centerProjectComment, type WorkspaceSearchNavigation} from './project-search-box.js';
import {DuplicateCodeHost} from './duplicate-code.js';
import {activateTargetView, connectProjectSearchNavigation, openVariableSearch,
    type SearchNavigation} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import {countVariableAccesses} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search';
import {renameProjectMessage} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-replace';
import {scanTargetMessages} from '@kubohiroya/turbowarp-plus-editor-project-model/project-messages';
import type {SpriteVariable} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-asset-pane';
import {readTemporaryVariables, watchTemporaryVariables} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/temporary-variables';
import {createBlockImageRenderer} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/block-image';
import {describeScriptStart} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/script-start';
import type {MessagePaneData} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-message-pane';
import {readTargetFunctions} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-function-pane';
import type {SpriteAssetKind, SpriteAssetPreviewData, SpriteAssetSelection} from './sprite-tabs.js';
import type {WorkspaceProjectIdentity} from './sprite-tabs.js';
import type {WorkspaceWelcomeBrand} from './workspace-welcome.js';
import {parseExtensionCatalog} from '@kubohiroya/turbowarp-extension-security-dialog';
import {attachFunctionCallMenu, BackCodeWindows, CodePaneCostumeThumbnail, createCodePaneAdapter, createFunction, mountProcedureEditor, readHatScripts, readScriptRelationGraph, SpriteCodeProvider, useCodeWindows} from '@kubohiroya/turbowarp-plus-editor-code-views/sprite-code-windows';
export interface EditorTabPorts {
    welcomeBrand?: WorkspaceWelcomeBrand;
    WindowLayoutContext: React.Context<any>; StageDisplayMenuContext: React.Context<any>; TargetSwitchContext: React.Context<any>;
    desktopCodeEnabled: any;
    openDesktopCode: any;
    styles: any;
    desktopProjectKey: any;
    desktopWorkspaceLayoutStore: any;
    dockviewMultiViewEnabled: any;
    dockviewSpriteTabsEnabled: any;
    layoutFlags: any;
    isProjectLoading: any;
    loadedProjectTitle: any;
    projectScreenState: any;
    subscribeProjectLoad: any;
    projectFolderDirectory: any;
    openDetachedBlockPalette: any;
    categoryArtwork: any;
    decorateSurface: any;
    plusCatalog: any;
    loadPlusExtensions: any;
    beginPlusReview: any;
    canLoadPlusExtension: any;
    attachBackpackDrop: any;
    attachCodePreviewMinimap: any;
    attachCodeNavigation: any;
    getScratchBlocks: any;
    assetTransferPort: any;
    readOpenedFile: any;
    popupURL: any;
    connectEditorTabs: any;
}
export function createEditorTabLayout({welcomeBrand, desktopCodeEnabled, openDesktopCode, styles, desktopProjectKey, desktopWorkspaceLayoutStore, dockviewMultiViewEnabled, dockviewSpriteTabsEnabled, layoutFlags, WindowLayoutContext, isProjectLoading, loadedProjectTitle, projectScreenState, subscribeProjectLoad, projectFolderDirectory, StageDisplayMenuContext, TargetSwitchContext, openDetachedBlockPalette, categoryArtwork, decorateSurface, plusCatalog, loadPlusExtensions, beginPlusReview, canLoadPlusExtension, attachBackpackDrop, attachCodePreviewMinimap, attachCodeNavigation, getScratchBlocks, assetTransferPort, readOpenedFile, popupURL, connectEditorTabs}: EditorTabPorts) {
    const codeTab = 0;

    /**
     * Add named-functions from this distribution's catalog, dependencies first. A listed URL is what this
     * distribution trusts, so it loads unsandboxed as it does from the extension library. The mode has to
     * be given through the same review bookkeeping: the GUI's own `getSandboxMode` sandboxes any URL it
     * is not told about, and named-functions refuses to run sandboxed.
     */
    async function loadNamedFunctions(vm) {
        const {catalog} = await plusCatalog.read(AbortSignal.timeout(15000));
        const entries = new Map(parseExtensionCatalog(catalog).map(entry => [entry.id, entry]));
        const order = [];
        const visit = id => {
            const entry = entries.get(id);
            if (!entry || order.includes(entry)) return;
            entry.dependencies.forEach(visit);
            order.push(entry);
        };
        visit('kubohiroyanamedfunctions');
        await loadPlusExtensions(vm, order, new Map(order.map(entry => [entry.url, 'unsandboxed'])),
            {beginReview: beginPlusReview, canLoad: canLoadPlusExtension});
    }
    const soundsTab = 2;
    const categoryIcons = {
        motion: categoryArtwork['icons/motion_icon.svg'],
        looks: categoryArtwork['icons/looks_icon.svg'],
        sound: categoryArtwork['icons/sound_icon.svg'],
        events: categoryArtwork['icons/events_icon.svg'],
        control: categoryArtwork['icons/control_icon.svg'],
        sensing: categoryArtwork['icons/sensing_icon.svg'],
        operators: categoryArtwork['icons/operators_icon.svg'],
        variables: categoryArtwork['icons/variables_icon.svg'],
        lists: categoryArtwork['icons/list_icon.svg'],
        myBlocks: categoryArtwork['icons/block_icon.svg']
    };

    function AttachedCodePanel({children}: {children: React.ReactNode}) {
        const [attached, setAttached] = React.useState(false);
        // Blockly injects synchronously once cached. DockablePanel attaches its portal during commit.
        React.useLayoutEffect(() => setAttached(true), []);
        return attached ? children : null;
    }

    function readSpriteAssets(vm, targetId: string, kind: SpriteAssetKind): SpriteAssetPreviewData {
        const target = vm.runtime.getTargetById(targetId);
        if (!target) return {items: []};
        if (kind === 'costumes') {
            return {
                defaultAsset: target.getCurrentCostume(),
                items: target.getCostumes().map(costume => ({
                    asset: costume, name: costume.name, imageUrl: assetImage(costume.asset)
                }))
            };
        }
        const bank = target.sprite.soundBank;
        return {items: target.getSounds().map(sound => ({
            asset: sound, name: sound.name,
            buffer: sound.soundId ? bank?.getSoundPlayer(sound.soundId)?.buffer : undefined,
            duration: sound.rate ? sound.sampleCount / sound.rate : undefined
        }))};
    }

    function readSpriteVariables(vm, id: string): SpriteVariable[] {
        const target = vm.runtime.getTargetById(id);
        const variables = Object.values<Parameters<typeof readSpriteVariable>[0]>(target?.variables ?? {})
            .flatMap(variable => readSpriteVariable(variable) ?? []);
        if (!variables.length) return variables;
        const counts = countVariableAccesses(vm.runtime, id);
        const monitors = vm.runtime.getMonitorState();
        const panel = variablePanel(vm);
        return variables.map(variable => ({
            ...variable,
            monitor: {
                visible: Boolean(monitors.get(variable.id)?.visible),
                setVisible: visible => showSpriteVariableOnStage(vm.runtime, id, variable.id, visible)
            },
            ...(panel && {panel: {
                visible: panel.isShown(id, variable.id),
                setVisible: (visible: boolean) => panel.setShown(id, variable.id, visible)
            }}),
            accesses: {
                ...counts.get(variable.id) ?? {read: 0, write: 0},
                open: access => openVariableSearch(vm.runtime, {ownerId: id, variableId: variable.id, access})
            }
        }));
    }
    const resizeCode = () => {
        const blocks = getScratchBlocks();
        const workspace = blocks?.getMainWorkspace();
        if (workspace?.getInjectionDiv()?.clientWidth) blocks.svgResize(workspace);
    };

    type TransferKind = 'costume' | 'sound';
    function DesktopAssetPanel({vm, kind, locale, port, selection, child}: {
        vm: Parameters<typeof createAssetTransferPanel>[0];
        kind: TransferKind;
        locale: string;
        port: ProjectAssetTransferPort;
        selection?: SpriteAssetSelection;
        child: React.ReactElement<{assetSelection?: SpriteAssetSelection}>;
    }) {
        const container = React.useRef<HTMLDivElement>(null);
        const toolbar = React.useRef<HTMLDivElement>(null);
        const controller = React.useMemo(() => createAssetTransferPanel(vm, kind, locale, port), [vm, kind, locale, port]);
        React.useLayoutEffect(() => controller.mount(toolbar.current, container.current), [controller]);
        const bridge = React.useMemo<SpriteAssetSelection>(() => ({
            ...selection,
            restore: selection?.restore ?? (() => undefined),
            remember(target, asset, select) {
                selection?.remember(target, asset, select);
                controller.remember(target, asset);
            }
        }), [controller, selection]);
        return <div ref={container} style={{display: 'flex', flex: 1, flexDirection: 'column', minWidth: 0, minHeight: 0}}>
            <div ref={toolbar} />
            {React.cloneElement(child, {assetSelection: bridge})}
        </div>;
    }

    type OpenedFile = {id?: string; name?: string; isSameEntry?: unknown};

    /** Tell the loaded project apart by the folder or file it came from, so each one keeps its own Dockview layout. */
    function identifyProject(vm): WorkspaceProjectIdentity {
        const name = loadedProjectTitle(vm) ?? '';
        const directory = projectFolderDirectory(vm);
        if (directory) return {kind: 'directory', name: directory.name, handle: directory};
        const file = readOpenedFile();
        if (file && typeof file.isSameEntry === 'function') {
            return {kind: 'file', name: file.name ?? name, handle: file as unknown as FileSystemFileHandle};
        }
        // The desktop app gives its own handles; it keys each SB3 by its path.
        const key = file?.id && desktopProjectKey ? desktopProjectKey(file.id) : null;
        if (key) return {kind: 'desktop', name: file.name ?? name, key};
        return {kind: 'anonymous', name};
    }

    function EditorTabs({vm, activeEditorTab, onActivateEditorTab, editorTargetIsStage, showUndock, locale, layout, render,
        soundRecorderVisible}) {
        const host = useWindowHost();
        const {plusLayout} = React.useContext(WindowLayoutContext);
        const stage = React.useContext(StageDisplayMenuContext)?.stage;
        const targetSwitch = React.useContext(TargetSwitchContext);
        // The stage uses the native fullscreen surface while Dockview keeps its panel and layout.
        const workspaceEnabled = plusLayout || Boolean(stage && stage.active !== false);
        const multiView = workspaceEnabled && dockviewMultiViewEnabled && typeof onActivateEditorTab === 'function';
        const workspaceLayout = React.useMemo(() => multiView ? {
            store: desktopWorkspaceLayoutStore,
            identify: () => identifyProject(vm),
            isProjectLoading: () => isProjectLoading(vm), subscribeProject: listener => subscribeProjectLoad(vm, listener),
            // Read when the tabs mount and each project opens, after the project tools installed it.
            get screenState() { return projectScreenState(vm); }
        } : undefined, [multiView, vm]);
        // The script shown beside the sprite, which the list of hats and functions highlights.
        const [selectedScript, setSelectedScript] = React.useState<{targetId: string; id: string; focusRequest?: number}>();
        // The code view beside the sprite that shows one script at a time: the code area itself, without the other
        // scripts and without the section buttons.
        const [scriptView, setScriptView] = React.useState<{viewId: string; targetId: string}>();
        const scriptViewRef = React.useRef(scriptView);
        scriptViewRef.current = scriptView;
        // A function or hat script picked in the functions sections shows there. `block` asks to show one of its blocks.
        const openScriptView = (targetId: string, id: string, block?: string, centerInCalls = false) => {
            const views = spriteTabs.controller.current;
            if (!views) return;
            let viewId = scriptViewRef.current?.targetId === targetId &&
                views.views().some(view => view.id === scriptViewRef.current.viewId) ? scriptViewRef.current.viewId : undefined;
            if (!viewId) {
                const current = views.currentView();
                let from = current?.targetId === targetId ? current.id : views.views().find(view => view.targetId === targetId)?.id;
                if (!from && navigation.current) {
                    from = activateTargetView(navigation.current, targetId, codeTab)?.viewId;
                    if (current) views.activateView(current.id);
                }
                viewId = from && views.split('right', from);
                if (!viewId) return;
                const opened = {viewId, targetId};
                scriptViewRef.current = opened;
                setScriptView(opened);
            }
            const shown = viewId;
            codePaneAdapter.focusPane(shown, id, () => requestAnimationFrame(() => {
                // The script was deleted, so its view goes too.
                codePaneAdapter.forgetPane(shown);
                spriteTabs.controller.current?.closeSplit(shown);
                if (scriptViewRef.current?.viewId === shown) {
                    scriptViewRef.current = undefined;
                    setScriptView(undefined);
                }
                setSelectedScript(current => current?.targetId === targetId && current.id === id ? undefined : current);
            }));
            views.setViewSection(shown, codeTab);
            views.activateView(shown);
            setSelectedScript(current => !centerInCalls && current?.targetId === targetId && current.id === id ? current :
                {targetId, id, ...(centerInCalls && {focusRequest: (current?.focusRequest ?? 0) + 1})});
            if (block) {
                requestAnimationFrame(() => {
                    const workspace = getScratchBlocks()?.getMainWorkspace();
                    const found = workspace?.getBlockById(block);
                    if (!found) return;
                    found.select();
                });
            }
        };
        const codePaneAdapter = React.useMemo(() =>
            createCodePaneAdapter(vm, locale, layoutFlags.workspaceMinimap ? attachCodePreviewMinimap : undefined), [vm, locale]);
        const popouts = React.useMemo(() => ({
            url: popupURL,
            openPalette: () => openDetachedBlockPalette({locale, categoryIcons, decorate: decorateSurface})
        }), [locale]);
        const code = useCodeWindows({vm, host, locale,
            enabled: !multiView && (layoutFlags.spriteCodeWindows || plusLayout) && !desktopCodeEnabled});
        const [states, setStates] = React.useState([]);
        const action = React.useRef(null);
        const previousActive = React.useRef(null);
        const surfaces = React.useMemo(() => [0, 1, 2].map(index => createSurface(host, state => {
            setStates(previous => {
                const next = [...previous];
                next[index] = state;
                return next;
            });
        })), [host]);
        React.useLayoutEffect(() => () => surfaces.forEach(surface => surface.dock()), [surfaces]);

        const japanese = /^ja(?:-|$)/i.test(locale);
        const openLabel = japanese ? '別画面で開く' : 'Open in another window';
        const dockLabel = japanese ? 'ここに戻す' : 'Return here';
        const titles = japanese ? ['コード', editorTargetIsStage ? '背景' : 'コスチューム', '音'] :
            ['Code', editorTargetIsStage ? 'Backdrops' : 'Costumes', 'Sounds'];
        const title = titles[activeEditorTab];
        const activeState = states[activeEditorTab];
        React.useLayoutEffect(() => {
            const previous = previousActive.current;
            previousActive.current = {index: activeEditorTab, kind: activeState?.kind};
            if (showUndock && previous?.index === activeEditorTab && previous.kind === 'external' &&
                    activeState?.kind === 'docked') {
                action.current?.querySelector('button')?.focus();
            }
        }, [activeEditorTab, activeState, showUndock]);
        React.useLayoutEffect(() => {
            const tabs = action.current?.parentElement?.parentElement;
            if (!tabs) return;
            const enableCodeFocus = event => {
                // Blockly focuses its SVG on mouse down, so make it programmatically focusable first.
                const svg = event.target.closest('.blocklySvg');
                if (svg && !svg.hasAttribute('tabindex')) svg.setAttribute('tabindex', '-1');
            };
            const focusPanel = event => {
                const panel = event.target.closest('[role="tabpanel"]');
                if (!panel || panel.contains(panel.ownerDocument.activeElement)) return;
                if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
                panel.focus({preventScroll: true});
            };
            tabs.addEventListener('pointerdown', enableCodeFocus, true);
            tabs.addEventListener('click', focusPanel);
            return () => {
                tabs.removeEventListener('pointerdown', enableCodeFocus, true);
                tabs.removeEventListener('click', focusPanel);
            };
        }, [showUndock, title]);
        const getMount = index => {
            if (index === codeTab && code?.front) return code.front.mount;
            return states[index]?.kind === 'external' ? states[index].target.mount : undefined;
        };

        function open() {
            if (activeEditorTab === codeTab && desktopCodeEnabled) {
                openDesktopCode();
                return;
            }
            if (code && activeEditorTab === codeTab && !editorTargetIsStage) {
                code.openCurrent();
                return;
            }
            surfaces[activeEditorTab].undock({id: `basic-editor-tab-${activeEditorTab}`, title, rememberPlacement: true});
        }

        const tabAction = showUndock && title && (!multiView || activeEditorTab !== codeTab) && (
            <div className={`${styles.tabAction} ${styles.openWindowAction}`} ref={action}>
                <OpenWindowButton label={openLabel} onOpen={open} disabled={Boolean(activeState && activeState.kind !== 'docked')} />
            </div>
        );
        const renderEditorTabRow = tabs => layout.renderEditorTabRow ? layout.renderEditorTabRow(tabs, tabAction) :
            <div className={styles.tabRow}>{tabs}{tabAction}</div>;
        // The message section and the temporary variable tables open blocks through the same navigation
        // the project search uses: the target's code, with the block centered.
        const navigation = React.useRef<SearchNavigation | null>(null);
        // The variable and message panes draw the hats of scripts in any target as Scratch shows them.
        const blockImages = React.useMemo(() => createBlockImageRenderer(() => getScratchBlocks(), vm.runtime), [vm]);
        React.useEffect(() => () => blockImages.dispose(), [blockImages]);
        const openBlock = (targetId: string, blockId: string) => {
            const search = navigation.current;
            if (!search || !activateTargetView(search, targetId, codeTab)) return;
            requestAnimationFrame(() => search.centerBlock(blockId));
        };
        const spriteTabs = useSpriteTabs({
            welcomeBrand,
            available: dockviewSpriteTabsEnabled, enabled: workspaceEnabled && dockviewSpriteTabsEnabled,
            vm, locale, className: styles.spriteTabs, activeSection: activeEditorTab,
            activateSection: onActivateEditorTab,
            ...{runTargetSwitch: targetSwitch?.select},
            resize: () => requestAnimationFrame(resizeCode),
            ...(multiView && {
                multiView, workspaceLayout, stagePane: stage?.pane, viewAdapter: codePaneAdapter, popouts,
                renderToolbar(view, actions) {
                    // The view that shows one script keeps to the code: no section buttons.
                    if (view.id === scriptView?.viewId && view.section === codeTab) return <></>;
                    const section = spriteEditorSections[view.section] ?? 'code';
                    return <SpriteEditorToolbar viewId={view.id} locale={locale} section={section} isStage={view.isStage}
                        activeGroup={view.groupActive} propertiesInVariables
                        sectionControls={actions.sectionControls}
                        onSectionChange={next => actions.setSection(spriteEditorSections.indexOf(next))}
                        actions={section === 'variables' && !view.isStage ?
                            <SpriteClonePagination viewId={view.id} targetId={view.targetId} locale={locale} /> :
                            view.active && section !== 'variables' && section !== 'messages' && section !== 'functions' ?
                            renderEditorTabRow(null) : undefined} />;
                },
                wrapVariablePane(viewId, targetId, editable, pane) {
                    pane = React.cloneElement(pane, {temporaryVariables: readTemporaryVariables(vm.runtime, targetId),
                        onOpenFunction: openBlock, getBlockImage: blockImages.render});
                    return vm.runtime.getTargetById(targetId)?.isStage ?
                        React.cloneElement(pane, {global: {canAddCloudVariable: vm.runtime.canAddCloudVariable()}}) :
                        <SpriteCloneVariables {...{viewId, targetId, locale, editable}}>{pane}</SpriteCloneVariables>;
                },
                getAssetPreview: (id, kind) => readSpriteAssets(vm, id, kind),
                getVariables: id => readSpriteVariables(vm, id),
                editVariable: (id, edit) => editClonedSpriteVariable(vm, id, edit, () => editSpriteVariable(vm, id, edit)),
                getProperties(id) {
                    const target = vm.runtime.getTargetById(id);
                    if (!target || target.isStage) return;
                    const {x, y, size, direction, visible, rotationStyle} = target;
                    return {name: target.getName(), x, y, size, direction, visible, rotationStyle};
                },
                writeProperties(id, {name, ...patch}) {
                    const target = vm.runtime.getTargetById(id);
                    if (!target || target !== vm.editingTarget || target.isStage || (vm._dragTarget && vm._dragTarget !== target)) return;
                    if (name !== undefined) {
                        const trimmed = name.trim();
                        if (trimmed && trimmed !== target.getName()) vm.renameSprite(id, trimmed);
                    } else vm.postSpriteInfo(patch);
                },
                writeVariable(id, variableId, value) {
                    if (writeSpriteVariableValue(vm, id, variableId, value)) {
                        vm.runtime.emitProjectChanged();
                    }
                },
                getMessages: (id): MessagePaneData => ({
                    ...scanTargetMessages(vm.runtime, id),
                    getThumbnailUrl: targetId => assetImage(vm.runtime.getTargetById(targetId)?.getCurrentCostume()?.asset),
                    getBlockImage: blockImages.render,
                    describeScript: (targetId, blockId) => describeScriptStart(vm.runtime, targetId, blockId)
                }),
                openMessage: use => openBlock(use.targetId, use.blockId),
                openMessageTarget(id) {
                    if (navigation.current) activateTargetView(navigation.current, id, codeTab);
                },
                getFunctions(id) {
                    const target = vm.runtime.getTargetById(id);
                    if (!target) return {targetId: id, isStage: false, functions: []};
                    const hats = new Map<string, ReturnType<typeof readHatScripts>>();
                    const targetHats = targetId => {
                        if (!hats.has(targetId)) {
                            const owner = vm.runtime.getTargetById(targetId);
                            hats.set(targetId, owner ? readHatScripts(owner, getScratchBlocks()) : []);
                        }
                        return hats.get(targetId)!;
                    };
                    const data = readTargetFunctions(target, {
                        others: vm.runtime.targets.filter(other => other.isOriginal),
                        getTargetThumbnail: targetId => assetImage(vm.runtime.getTargetById(targetId)?.getCurrentCostume()?.asset),
                        describeScript: (targetId, scriptId) => targetHats(targetId).find(hat => hat.id === scriptId)?.label
                    });
                    const definitions = new Set(data.functions.map(fn => fn.id));
                    return {...data, hats: targetHats(id).filter(hat => !definitions.has(hat.id)),
                        ...readScriptRelationGraph(vm.runtime.targets, getScratchBlocks())};
                },
                createFunction: (targetId, kind, name) =>
                    createFunction(vm, targetId, kind, name, {loadNamedFunctions: () => loadNamedFunctions(vm)}),
                mountFunctionEditor: (element, targetId, functionId, options) =>
                    mountProcedureEditor(vm, locale, element, targetId, functionId, {...options, attachNavigation: attachCodeNavigation}),
                openFunction: (targetId, fn, options) =>
                    openScriptView(fn.owner?.targetId ?? targetId, fn.owner?.functionId ?? fn.id, options?.block),
                openScript: (targetId, hat, options) => openScriptView(hat.targetId ?? targetId, hat.id, options?.block),
                openRelationScript: endpoint => openScriptView(endpoint.targetId, endpoint.scriptId, endpoint.blockId),
                selectedScript,
                renameMessage(message, name) {
                    const workspace = getScratchBlocks()?.getMainWorkspace();
                    if (!workspace || !message.id) return 'unavailable';
                    const outcome = renameProjectMessage(vm.runtime, workspace, message.id, name);
                    return outcome === 'applied' ? undefined : outcome === 'conflict' ? 'duplicateName' : 'unavailable';
                }
            })
        });
        // “Show this function” on a block that calls one opens it in the list of hats and functions beside the sprite.
        const openScriptViewRef = React.useRef(openScriptView);
        openScriptViewRef.current = openScriptView;
        React.useEffect(() => {
            if (!multiView) return undefined;
            const callee = (blockId: string) => {
                const target = vm.editingTarget;
                return target && readTargetFunctions(target).functions.find(fn => fn.uses?.some(use => use.block === blockId));
            };
            let detach: (() => void) | undefined;
            // ScratchBlocks loads with the code area, which says so with its first workspace update.
            const attach = () => {
                const blocks = getScratchBlocks();
                if (detach || !blocks?.BlockSvg) return;
                detach = attachFunctionCallMenu(blocks, {
                    label: () => (/^ja(?:-|$)/i.test(locale) ? 'この関数を表示' : 'Show this function'),
                    find: blockId => callee(blockId)?.id,
                    open(functionId) {
                        const target = vm.editingTarget;
                        const fn = target && readTargetFunctions(target).functions.find(item => item.id === functionId);
                        if (!fn) return;
                        openScriptViewRef.current(target.id, fn.id);
                    },
                    scriptEditor: {
                        vm, locale,
                        open(scriptId, blockId, section) {
                            const views = spriteTabs.controller.current;
                            const current = views?.currentView();
                            if (!current || !vm.editingTarget) return;
                            views.setViewSection(current.id, spriteEditorSections.indexOf(section));
                            openScriptViewRef.current(vm.editingTarget.id, scriptId, blockId, section === 'calls');
                        }
                    }
                });
            };
            attach();
            vm.on('workspaceUpdate', attach);
            return () => {
                vm.removeListener('workspaceUpdate', attach);
                detach?.();
            };
        }, [vm, locale, multiView]);
        React.useLayoutEffect(() => {
            if (!multiView) return;
            const current: WorkspaceSearchNavigation = {
                subscribeWorkspaceUpdates(listener) {
                    vm.on('workspaceUpdate', listener);
                    return () => vm.removeListener('workspaceUpdate', listener);
                },
                getViews: () => spriteTabs.controller.current,
                getTarget: id => vm.runtime.getTargetById(id),
                getEditingTarget: () => vm.editingTarget,
                centerBlock(id) {
                    const workspace = getScratchBlocks()?.getMainWorkspace();
                    if (workspace?.getBlockById(id)) workspace.centerOnBlock(id);
                },
                centerComment(id, blockId) {
                    centerProjectComment(getScratchBlocks()?.getMainWorkspace(), id, blockId);
                },
                replacementContext() {
                    const Blockly = getScratchBlocks();
                    const workspace = Blockly?.getMainWorkspace();
                    return workspace?.isVisible() ? {workspace, Blockly} : undefined;
                }
            };
            navigation.current = current;
            const disconnect = connectProjectSearchNavigation(vm.runtime, current);
            let refreshFrame: number | undefined;
            const refreshVariables = () => {
                const views = spriteTabs.controller.current;
                // Variables show values, and functions list definitions, that change with the project.
                if (refreshFrame !== undefined || !views?.views().some(view =>
                    view.section === spriteEditorSections.indexOf('variables') ||
                    view.section === spriteEditorSections.indexOf('functions'))) return;
                refreshFrame = requestAnimationFrame(() => {
                    refreshFrame = undefined;
                    spriteTabs.controller.current?.refreshSurfaces();
                });
            };
            let visibleMonitors = new Set<string>();
            const refreshMonitorVisibility = monitors => {
                const next = new Set<string>();
                for (const monitor of monitors.values()) {
                    if (monitor.visible && (monitor.opcode === 'data_variable' || monitor.opcode === 'data_listcontents')) next.add(monitor.id);
                }
                if (next.size === visibleMonitors.size && [...next].every(id => visibleMonitors.has(id))) return;
                visibleMonitors = next;
                refreshVariables();
            };
            vm.on('PROJECT_CHANGED', refreshVariables);
            vm.on('MONITORS_UPDATE', refreshMonitorVisibility);
            refreshMonitorVisibility(vm.runtime.getMonitorState());
            const stopVariablePanel = variablePanel(vm)?.subscribe(refreshVariables);
            const stopTemporaryVariables = watchTemporaryVariables(vm.runtime, refreshVariables);
            return () => {
                stopTemporaryVariables();
                stopVariablePanel?.();
                vm.removeListener('PROJECT_CHANGED', refreshVariables);
                vm.removeListener('MONITORS_UPDATE', refreshMonitorVisibility);
                if (refreshFrame !== undefined) cancelAnimationFrame(refreshFrame);
                if (navigation.current === current) navigation.current = null;
                disconnect();
            };
        }, [multiView, vm, spriteTabs.controller]);
        const connectAssetSelection = (index: number, child: React.ReactNode) => {
            const assetSelection = index === 1 ? spriteTabs.assetSelections?.costumes : index === 2 ? spriteTabs.assetSelections?.sounds : undefined;
            if (!React.isValidElement<{assetSelection?: SpriteAssetSelection}>(child)) return child;
            const kind = index === 1 ? 'costume' : index === 2 ? 'sound' : undefined;
            const port = kind && assetTransferPort();
            if (port) return <DesktopAssetPanel {...{vm, kind, locale, port, selection: assetSelection, child}} />;
            return assetSelection ? React.cloneElement(child, {assetSelection}) : child;
        };

        const content = render({...layout,
            renderEditorTabRow: tabs => {
                const row = multiView ? tabs : renderEditorTabRow(tabs);
                return spriteTabs.renderEditorTabRow ? spriteTabs.renderEditorTabRow(row) : row;
            },
            // The recorder is hosted by the sound panel and must survive editor tab switches.
            isEditorPanelOpen: index => Boolean(getMount(index)) || (index === soundsTab && soundRecorderVisible),
            renderEditorPanel: (index, children) => {
                const panel = <DockablePanel
                    dockLabel={dockLabel}
                    mount={getMount(index)}
                    onDock={() => index === codeTab && code?.front ? code.front.connection.close() : surfaces[index].dock()}
                    onResize={index === codeTab ? resizeCode : undefined}
                >{index === codeTab ? <AttachedCodePanel>
                    {children}
                    {multiView && <CodePaneCostumeThumbnail adapter={codePaneAdapter} />}
                </AttachedCodePanel> :
                    connectAssetSelection(index, children)}</DockablePanel>;
                return spriteTabs.renderEditorPanel ? spriteTabs.renderEditorPanel(index, panel) : panel;
            }
        });
        const selection = spriteTabs.context;
        const editorCommands = selection && code ? {...selection, open: code.context.open} : selection ?? code?.context ?? null;
        return <SpriteTargetTabsContext.Provider value={spriteTabs.listTabs}><SpriteCodeProvider value={editorCommands}>
            <SpriteCloneInspector vm={vm}>{content}</SpriteCloneInspector>
            {multiView && <DuplicateCodeHost vm={vm} locale={locale} getScratchBlocks={getScratchBlocks} />}
            {code && <BackCodeWindows vm={vm} windows={code.windows} front={code.front}
                attachBackpackDrop={attachBackpackDrop} />}
        </SpriteCodeProvider></SpriteTargetTabsContext.Provider>;
    }

    const EditorTabLayout = connectEditorTabs(EditorTabs);

    return {EditorTabLayout};
}
