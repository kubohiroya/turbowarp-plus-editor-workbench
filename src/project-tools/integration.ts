// SPDX-License-Identifier: MPL-2.0
import React from 'react';
import {watchEditsSinceSave} from '../edits-since-save.js';
import {hasProjectViews, projectMode} from '../project-view-mode.js';
import {withWaitCursor, withoutWaitCursor} from '../busy-cursor.js';
import {captureProjectLoad, duringProjectLoadApproval, reportProjectAssets, reportProjectFinishing}
    from '../project-load-progress.js';
import type {createProjectProperties} from './properties.js';
import {gateTutorialLoad} from './tutorial-load.js';
import {createProjectFormatSource} from './format-source.js';
import type {ProjectSb3Format} from './format.js';
import {applyProjectFormatToArchive} from './save-format.js';
import {createAuthorHistory} from './history.js';
import type {createProjectDialogService} from './dialog.js';
import {editProjectURI, getExtensionAuthoringHost, projectSerializationOptions, withProjectSerialization}
    from '@kubohiroya/turbowarp-extension-loader/scratch-vm';
import {createProjectDiagnostics} from './diagnostics.js';
import {projectInfoTitle} from './project-info-key.js';
import {createExtensionUpdates} from './extension-updates.js';
import {renderExtensionUpdateForm} from './extension-update-form.js';
import {renderExtensionUpgradeForm} from './extension-upgrade-form.js';
import {flushPendingSurfaceEdits} from '@kubohiroya/turbowarp-plus-editor-windows/surfaces';
import {isValidSaveName, projectFileDialogTitle, renderExportView, renderExtensionsForm, renderSaveAsForm, saveProjectAs,
    suggestSaveName} from '../project-file-dialogs.js';
import type {NewProjectChoices, NewProjectRequest, NewProjectResult, ProjectFileStorage, ExtensionStorage, Serialize}
    from '../project-file-dialogs.js';
import {chooseSavedCopy, openSavedCopy, type SavedCopy} from '../saved-copy.js';
import {getDocumentWorkspace} from '../sprite-tabs.ts';
import {createNewProjectHandler} from '../new-project.js';
import {showNotice} from '../project-notice.js';
import {extensionName, refreshEnvironmentNotes, runsUnsandboxed, showEnvironmentNotes, shownEnvironment} from '../environment-notes.js';
import {openNoteSearch} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import {blockedEnvironments, createOpenabilityMemory, inspectProjectOpenability, renderOpenabilityView,
    showOpenabilityNotice, type ProjectOpenability} from '../project-openability.js';
import getStageControls from '../stage-controls.ts';
import {openProjectInNewTab} from '../project-open-tabs.js';
import {installProjectFocus} from '../project-focus.js';
import {prepareLayoutChange, requestTutorialLayout, type LayoutPreference} from '../layout-preference.js';
import {installTutorialSession} from '../tutorial-session.ts';
import {installNextWorkTabs} from '../next-work.ts';
import {isEditorExtension} from '../editor-extensions.js';
import {holdEmbeddedAutoplay, installProjectStartup, outsideProjectHost, startupPage, isTutorialProject, type StartupScreenMode} from '../project-startup.js';
import {renderProjectCommitDialog} from '@kubohiroya/turbowarp-plus-editor-git/project-commit-dialog';
import {renderProjectPublicationDialog} from '@kubohiroya/turbowarp-plus-editor-git/project-publication-dialog';
import type {PublicationCommit} from '@kubohiroya/turbowarp-plus-editor-git/project-publication';
import type {ProjectFolderWorkflows} from '../project-folder-workflows.js';
import {renderAssetPublicationForm} from '../asset-publication.js';
import type {PagesAssetPublicationPort} from '@kubohiroya/turbowarp-plus-editor-git/pages-asset-publication';
import {projectFolderOverwriteWarning} from '@kubohiroya/turbowarp-plus-editor-project-folder';
import type {PreviewCatalog} from '@kubohiroya/turbowarp-extension-security-dialog';
import type {LocatePublishedCode} from '@kubohiroya/sb3-toolchain/project-extensions';
import type {ExtensionSpec} from '@kubohiroya/turbowarp-extension-loader';
import JSZip from '@turbowarp/jszip';
import {installProjectScreenState} from '../project-screen-state.js';
import type {ProjectScreenState} from '../project-screen-state.js';
import {createProjectCatalogRuntime} from '../project-catalog-host.js';
import type {CatalogFolderPorts} from '../project-catalog-host.js';

export interface ProjectToolsPorts {
    /** The catalog the extensions screen takes names and pictures from; without it, each extension's own header. */
    extensionCatalog?: PreviewCatalog;
    /**
     * The exact address an official release published this code at, so embedded code that names no
     * version can be upgraded; the host compares the published bytes. Without it such code cannot be.
     */
    locatePublishedExtension?: LocatePublishedCode;
    layoutPreference?: LayoutPreference;
    installEditorExtensionHost(vm: any, settings: any): any;
    installProjectProperties: ReturnType<typeof createProjectProperties>;
    createProjectDialogs: ReturnType<typeof createProjectDialogService>['createProjectDialogs'];
    editorProjectArchives: unknown;
    projectToolsEnabled: boolean;
    manualProjectURIEnabled: boolean;
    readStartupFlags(search?: string): {saveWorkspace: boolean; newProjectSb3Format?: boolean};
    projectLoadState(document: Document | undefined): {
        current(): string; isShown(): boolean; subscribe(listener: () => void): () => void;
        setScreenMode?(mode: StartupScreenMode): void;
        tutorialPlayer?: string;
        isEmbedded?(): boolean;
        isRunning?(): boolean;
    } | undefined;
    catalogEnvironment?(document: Document): {
        readFile(): FileSystemFileHandle | null;
        isDirty(): boolean;
        subscribeLocation(listener: () => void): () => void;
    } | undefined;
}
/** Feature state and workflows are local to one host integration. */
export function createProjectTools({installEditorExtensionHost, installProjectProperties, createProjectDialogs,
    editorProjectArchives, projectToolsEnabled: PROJECT_TOOLS_ENABLED, manualProjectURIEnabled: MANUAL_PROJECT_URI_ENABLED,
    readStartupFlags: readWebStartupFeatureFlags, projectLoadState, catalogEnvironment, layoutPreference, extensionCatalog,
    locatePublishedExtension}: ProjectToolsPorts) {
    const projects = new WeakMap();
    const assetPublications = new WeakMap<object, () => PagesAssetPublicationPort | undefined>();
    const bindAssetPublication = (vm: object, read: () => PagesAssetPublicationPort | undefined) => {
        assetPublications.set(vm, read);
        return () => { if (assetPublications.get(vm) === read) assetPublications.delete(vm); };
    };
    const openPayloadFormats = (vm, tools, locale: string, workflows?: ProjectFolderWorkflows) => {
        const publisher = workflows?.assetPublication ?? assetPublications.get(vm)?.();
        const publish = publisher && tools.payloads.publication ? () => tools.dialogs.showView(
            locale.startsWith('ja') ? 'データを公開してリモート参照にする' : 'Publish Data and Reference Remotely', locale,
            (document, close) => renderAssetPublicationForm(document, tools.payloads.publication(), publisher, locale, close)) : undefined;
        tools.dialogs.showPayloadFormats(tools.payloads.edit(), locale, tools.payloads.canConvert ? () => {
            const conversion = tools.payloads.convert();
            if (conversion) tools.dialogs.showBundleAssetConversion(conversion, locale);
        } : undefined, publish);
    };
    const fileSaves = new WeakMap<object, AbortController>();
    const formatSources = new WeakMap<object, ReturnType<typeof createProjectFormatSource>>();
    const formatSourceFor = (vm: object) => {
        let format = formatSources.get(vm);
        if (!format) {
            format = createProjectFormatSource();
            formatSources.set(vm, format);
        }
        return format;
    };
    // The menu may mount before the VM host is installed. Keep its subscription stable across setup.
    const projectFormatSource = (vm: object) => formatSourceFor(vm).source;
    const screenStates = new WeakMap<object, ProjectScreenState>();
    const storageFor = document => {
        try { return document.defaultView?.localStorage; } catch (error) { return undefined; }
    };

    /** Compose this host's project tools with its existing extension host. */
    const installProjectToolsHost = (vm, settings: Parameters<typeof installEditorExtensionHost>[1] & Parameters<typeof installProjectProperties>[1] = {}, enabled = PROJECT_TOOLS_ENABLED) => {
        const diagnostics = createProjectDiagnostics();
        const document = settings.document || globalThis.document;
        const startupView = projectLoadState(document);
        const search = settings.search ?? globalThis.location?.search ?? '';
        const viewer = hasProjectViews() && projectMode(search);
        let disposed = false;
        const waitForUser = document ? <T>(ask: () => Promise<T>) =>
            duringProjectLoadApproval(vm, () => withoutWaitCursor(document, ask)) : undefined;
        const gateTutorialProject = !viewer && document && layoutPreference && waitForUser ?
            (io: Parameters<typeof gateTutorialLoad>[0]) => gateTutorialLoad(io,
                () => !startupView?.isEmbedded?.() && !layoutPreference.read(), signal => {
                    const locale = settings.getLocale?.() ?? settings.locale ?? 'en';
                    return waitForUser(() => requestTutorialLayout(layoutPreference, document, locale,
                        enabled => prepareLayoutChange(vm, enabled, locale, document),
                        () => !disposed && !signal?.aborted));
                }) : undefined;
        const runProjectLoad = document ? <T>(run: () => Promise<T>) =>
            withWaitCursor([document], run, {releaseAfterPaint: true}) : undefined;
        // The URI the cache files this project's claims under, as the extension host reports it.
        let projectURI: string | undefined;
        // Cached project data is named after the project being opened: its title is read from the
        // decoded project, since the properties only learn it after the load finishes.
        const host = installEditorExtensionHost(vm, {projectName: projectInfoTitle, ...settings, showDiagnostics: false, runProjectLoad,
            onProjectURI: (uri: string | undefined) => { projectURI = uri; settings.onProjectURI?.(uri); },
            projectArchives: editorProjectArchives,
            captureProjectProgress: () => captureProjectLoad(vm),
            waitForUser, gateTutorialProject,
            diagnostics: event => { diagnostics.record(event); settings.diagnostics?.(event); },
            onProjectManifest: manifest => { diagnostics.describe(manifest); settings.onProjectManifest?.(manifest); }});
        // After the extension loader's bridge, so a save replaces the screen state the loaded file carried.
        const startup = readWebStartupFeatureFlags(settings.search ?? globalThis.location?.search);
        const screenState = installProjectScreenState(vm, {Zip: JSZip, save: startup.saveWorkspace});
        screenStates.set(vm, screenState);
        const shareArchives = 'projectIO' in host && 'supportsSharedArchive' in host.projectIO && host.projectIO.supportsSharedArchive === true;
        const properties = installProjectProperties(vm, {...settings, metadataEnabled: enabled, runProjectLoad, shareArchives});
        const reportAssets = (finished: number, total: number) => reportProjectAssets(vm, finished, total);
        const finishProject = () => {
            reportProjectFinishing(vm);
            // The marks are about the extensions of the project that was open.
            showEnvironmentNotes(vm.runtime);
        };
        vm.on?.('ASSET_PROGRESS', reportAssets);
        vm.runtime?.on?.('PROJECT_LOADED', finishProject);
        const history = enabled ? createAuthorHistory(document ? storageFor(document) : undefined) : null;
        const newLayout = () => layoutPreference?.read() === true;
        const dialogs = document?.body ? createProjectDialogs(document, properties, history, diagnostics,
            {locale: settings.locale, getLocale: settings.getLocale, newLayout}) : null;
        const tools = {dialogs, payloads: 'payloads' in host ? host.payloads : undefined, propertiesEnabled: enabled,
            canStartSpriteDrag: () => !startupView?.isRunning?.() || !properties.spriteDragLocked(newLayout()),
            canSelectStageSprite: () => !startupView?.isRunning?.() || !properties.spriteSelectionLocked(newLayout()),
            offerSb3Formats: enabled && startup.newProjectSb3Format === true,
            projectURIEnabled: MANUAL_PROJECT_URI_ENABLED && host.enabled, properties, projectState: settings.projectState,
            fetchImpl: settings.fetchImpl, loaderOptions: settings.loaderOptions,
            reportSaveFailure(error: unknown) {
                if (!document?.body) return;
                const locale = settings.getLocale?.() ?? settings.locale ?? 'en';
                const message = error instanceof Error ? error.message : String(error);
                const prefix = locale.startsWith('ja') ?
                    '選択した形式でプロジェクトを保存できませんでした。' : 'The project could not be saved in its selected format.';
                showNotice(document, `${prefix} ${message}`, {locale});
            },
            openabilityMemory: createOpenabilityMemory(document ? storageFor(document) : undefined),
            getLocale: (): string => settings.getLocale?.() ?? settings.locale ?? 'en',
            catalog: undefined as ReturnType<typeof createProjectCatalogRuntime> | undefined,
            projectURI: () => projectURI};
        const environment = document && catalogEnvironment?.(document);
        if (environment) tools.catalog = createProjectCatalogRuntime({document, vm, properties, ...environment,
            report: error => showNotice(document, (settings.getLocale?.() ?? settings.locale ?? 'en').startsWith('ja') ?
                'プロジェクト履歴を保存できませんでした。' : 'The project history could not be saved.',
            {locale: settings.getLocale?.() ?? settings.locale ?? 'en'})});
        const format = formatSourceFor(vm);
        const syncFormat = () => format.update(properties.projectFormat());
        const unsubscribeFormat = properties.subscribe(syncFormat);
        let lastPhase;
        const unsubscribe = properties.subscribe(() => {
            const state = properties.loadState();
            const key = `${state.sequence}:${state.phase}`;
            if (lastPhase === key) return;
            lastPhase = key;
            if (state.phase === 'loading') diagnostics.begin();
            else if (state.phase === 'loaded' || state.phase === 'failed') {
                diagnostics.finish(state, state.phase === 'failed' ? state.title || '' : properties.loadedTitle() || '');
            }
        });
        // A link may name a block of the project it opens (`focus_*` in the query); show it once the project loads.
        const focusLocale = () => settings.getLocale?.() ?? settings.locale ?? 'en';
        const stopFocus = !viewer && vm.runtime ? installProjectFocus({
            search, project: vm.runtime, document,
            loadState: () => properties.loadState(), subscribeLoad: listener => properties.subscribe(listener),
            setEditingTarget: id => vm.setEditingTarget?.(id), editingTargetId: () => vm.editingTarget?.id,
            workspace: () => (document?.defaultView as (Window & {ScratchBlocks?: {getMainWorkspace?(): any}}) | undefined)
                ?.ScratchBlocks?.getMainWorkspace?.() ?? undefined,
            locale: focusLocale,
            notify: text => { if (document?.body) showNotice(document, text, {locale: focusLocale()}); }
        }) : undefined;
        let tutorialSequence: number | undefined;
        let decision: Promise<boolean> | undefined;
        const checkLayout = () => {
            const {phase, sequence} = properties.loadState();
            if (viewer || phase !== 'loaded' || !layoutPreference || !document || startupView?.isEmbedded?.()) return;
            if (sequence === tutorialSequence) return decision;
            tutorialSequence = sequence;
            decision = undefined;
            if (layoutPreference.read() || !isTutorialProject(vm.runtime)) return;
            const locale = focusLocale();
            decision = requestTutorialLayout(layoutPreference, document, locale,
                enabled => prepareLayoutChange(vm, enabled, locale, document),
                () => !disposed && properties.loadState().sequence === sequence).catch(() => false);
            return decision;
        };
        const stopLayout = layoutPreference && properties.subscribe(checkLayout);
        checkLayout();
        const page = document?.defaultView?.location ?? globalThis.location;
        const embedded = startupView?.isEmbedded?.();
        // The embed page reads the address as the editor does, whatever `mode` its link asks for.
        const outside = page && outsideProjectHost(startupPage(search, page), !!viewer && !embedded);
        if (outside && embedded) holdEmbeddedAutoplay(search, vm);
        // Older hosts do not distinguish the embed entry, which already owns autoplay.
        const stopStartup = startupView?.setScreenMode && startupView.isEmbedded && installProjectStartup({
            search, vm,
            loadState: () => properties.loadState(), subscribeLoad: listener => properties.subscribe(listener),
            viewState: startupView.current, subscribeView: startupView.subscribe,
            setScreenMode: viewer ? undefined : startupView.setScreenMode, embedded: startupView.isEmbedded?.(), beforePresentation: checkLayout,
            refuseAutoplay: outside ? () => {
                if (document?.body) showNotice(document, focusLocale().startsWith('ja') ?
                    `この作品は別のサイト（${outside}）にあるため、自動では開始しません。動かすときは、実行画面の緑の旗を押してください。` :
                    `This project comes from another site (${outside}), so it does not start by itself. To run it, click the green flag in the run view.`,
                {locale: focusLocale(), timeout: 30000});
            } : undefined
        });
        const stopTutorial = !viewer && startupView?.tutorialPlayer && document?.defaultView &&
            installTutorialSession(document, startupView.tutorialPlayer, properties, vm, focusLocale(), startupView);
        // A play-mode tab or the standalone player hands a finished work on to the next one.
        const stopNextWork = document?.defaultView && vm.runtime?.on &&
            installNextWorkTabs(document, properties, vm, focusLocale, Boolean(startupView?.isEmbedded?.()));
        projects.set(vm, tools);
        syncFormat();
        let disposal;
        return {...host, dispose () {
            disposal ??= (async () => {
                vm.off?.('ASSET_PROGRESS', reportAssets);
                vm.runtime?.off?.('PROJECT_LOADED', finishProject);
                tools.catalog?.dispose();
                disposed = true;
                stopTutorial?.(); stopNextWork?.(); stopLayout?.(); stopStartup?.(); stopFocus?.(); unsubscribeFormat(); unsubscribe(); dialogs?.dispose(); properties.dispose(); diagnostics.dispose();
                if (projects.get(vm) === tools) {
                    projects.delete(vm);
                    fileSaves.get(vm)?.abort();
                    fileSaves.delete(vm);
                    format.update('unknown');
                }
                screenStates.delete(vm);
                screenState.dispose();
                await host.dispose();
            })();
            return disposal;
        }};
    };

    /** The screen state the project files keep for `vm`, once the project tools are installed. */
    const projectScreenState = (vm): ProjectScreenState | undefined => screenStates.get(vm);

    const canStartSpriteDrag = (vm: object): boolean => projects.get(vm)?.canStartSpriteDrag() ?? true;
    const canSelectStageSprite = (vm: object): boolean => projects.get(vm)?.canSelectStageSprite() ?? true;
    const loadedProjectTitle = vm => projects.get(vm)?.properties.loadedTitle();
    const restoreProjectTitle = vm => projects.get(vm)?.properties.restoreTitle();
    const isProjectLoading = vm => Boolean(projects.get(vm)?.properties.snapshot().loading);
    const subscribeProjectLoad = (vm, listener: () => void) => projects.get(vm)?.properties.subscribe(listener);
    /** The name the project is saved under as a folder or repository, from Project Properties; `''` when it has none. */
    const projectSaveName = (vm): string => projects.get(vm)?.properties.snapshot().saveName ?? '';
    const setProjectSaveName = (vm, saveName: string) => {
        try {
            projects.get(vm)?.properties.apply({saveName});
        } catch {
            // Properties that cannot be edited (an unsupported version, loading) keep their save name.
        }
    };
    /** The default name of a folder or repository made from the project: its save name, or a usable title, or a slug of it. */
    const defaultSaveName = (properties): string => {
        const {saveName, title} = properties.snapshot();
        if (saveName) return saveName;
        const trimmed = (title ?? '').trim();
        return isValidSaveName(trimmed) ? trimmed : suggestSaveName(trimmed);
    };

    const serializeProjectFolder = (vm, payloads, title?: string) =>
        withProjectSerialization(vm, {title, preview: true}, () => {
            const save = () => vm.saveProjectSb3('uint8array');
            return payloads?.withEmbedded(save) ?? save();
        });

    async function prepareProjectSb3Save(vm: {_saveProjectZip(): JSZip}, serialize: Serialize, current: () => boolean) {
        const tools = projects.get(vm);
        if (!tools?.offerSb3Formats) return;
        const properties: ReturnType<ReturnType<typeof createProjectProperties>> = tools.properties;
        const format = properties.explicitProjectFormat();
        if (!format) return;
        const sequence = properties.loadState().sequence;
        const controller = new AbortController();
        fileSaves.get(vm)?.abort();
        fileSaves.set(vm, controller);
        const isCurrent = () => current() && !controller.signal.aborted &&
            projects.get(vm) === tools && properties.loadState().sequence === sequence;
        const assertCurrent = () => {
            if (!isCurrent()) throw new DOMException('The project changed or a newer save started', 'AbortError');
        };
        let commitMetadata: (() => void) | undefined;
        let outerDeferCommit: ((commit: () => void) => void) | undefined;
        const unsubscribe = properties.subscribe(() => { if (!isCurrent()) controller.abort(); });
        let archive: JSZip;
        try {
            assertCurrent();
            archive = serialize(() => {
                outerDeferCommit = projectSerializationOptions(vm)?.deferCommit;
                return withProjectSerialization(vm, {deferCommit: commit => { commitMetadata = commit; }}, () =>
                    properties.captureFileSave(() => withProjectSerialization(vm, {preview: true}, () => vm._saveProjectZip())));
            });
            await applyProjectFormatToArchive(archive, format, {fetchImpl: tools.fetchImpl, loaderOptions: tools.loaderOptions,
                signal: controller.signal});
            assertCurrent();
        } catch (error) {
            assertCurrent();
            tools.reportSaveFailure(error);
            throw error;
        } finally {
            unsubscribe();
        }
        if (commitMetadata) outerDeferCommit?.(commitMetadata);
        return {
            assertCurrent,
            serialize<T>(run: () => T): T {
                assertCurrent();
                // The native zip and stream methods take the archive synchronously, before compression starts.
                const original = vm._saveProjectZip;
                try {
                    vm._saveProjectZip = () => archive;
                    return withProjectSerialization(vm, {preview: true}, run);
                } finally { vm._saveProjectZip = original; }
            },
            commit() {
                if (!outerDeferCommit && isCurrent()) commitMetadata?.();
            }
        };
    }

    /** `location` is where the user chose to make the folder; without it the folder follows `folderLocation`. */
    async function createFolderFromCurrentProject(vm, createFolder: ProjectFolderWorkflows['createFolder'],
        location?: 'browser' | 'device') {
        const tools = projects.get(vm);
        if (!tools || !createFolder || tools.saving || !vm.runtime.getTargetForStage() || isProjectLoading(vm)) return false;
        const sequence = tools.properties.loadState().sequence;
        const current = () => projects.get(vm) === tools && tools.properties.loadState().sequence === sequence;
        tools.saving = true;
        try {
            return await createFolder(() => serializeProjectFolder(vm, tools.payloads), current,
                location === 'browser' ? defaultSaveName(tools.properties) : undefined, undefined, location);
        } finally {
            tools.saving = false;
        }
    }

    function extensionInclusion(tools) {
        if (!tools.propertiesEnabled) return;
        const properties = tools.properties;
        const value = properties.snapshot();
        if (value.readOnly || value.loading) return;
        const sequence = properties.loadState().sequence;
        return {
            current: value.includeUnusedExtensions,
            apply(includeUnusedExtensions: boolean) {
                if (properties.loadState().sequence !== sequence) return;
                properties.apply({includeUnusedExtensions});
            }
        };
    }

    /** One opening of the extensions screen, over the project open now. */
    function extensionUpdates(vm, tools, authoring) {
        return createExtensionUpdates({
            authoring,
            snapshot: () => withProjectSerialization(vm, {preview: true, extensionSnapshot: true}, () => vm.saveProjectSb3('arraybuffer')),
            collectPendingEdits: flushPendingSurfaceEdits,
            zip: JSZip,
            catalog: extensionCatalog,
            ...(locatePublishedExtension ? {locatePublished: locatePublishedExtension} : {}),
            projectKey: () => tools.properties.loadState().sequence,
            ...(tools.fetchImpl ? {fetch: tools.fetchImpl} : {}),
            loadedExtensions: () => vm.extensionManager?._loadedExtensions?.keys() ?? [],
            openInNewPage: file => openProjectInNewTab(vm, {kind: 'file', file}),
            fileName: () => defaultSaveName(tools.properties)
        });
    }

    const showOpenability = (vm, tools, locale: string, openability: ProjectOpenability, add?: () => void) => {
        const authoring = getExtensionAuthoringHost(vm);
        const {runtime} = vm;
        refreshEnvironmentNotes(runtime, openability);
        const ja = locale.startsWith('ja');
        tools.dialogs.showView(ja ? 'この作品を開ける環境' : 'Where This Project Opens', locale, (document, close) =>
            renderOpenabilityView(document, locale, openability, close, {
                nameOf: id => extensionName(runtime, id),
                runsUnsandboxed: id => runsUnsandboxed(runtime, id),
                isIncluded: id => isEditorExtension(vm, id),
                marks: runtime?.emit ? {shown: shownEnvironment(runtime), hide: () => showEnvironmentNotes(runtime), show(environment) {
                    showEnvironmentNotes(runtime, environment, openability);
                    openNoteSearch(runtime, 'environment');
                }} : undefined,
                changeFormats: authoring ? () => tools.dialogs.showView(ja ? '機能拡張' : 'Extensions', locale,
                    (document, close) => renderExtensionUpdateForm(document, locale, close, extensionUpdates(vm, tools, authoring),
                        {add, inclusion: extensionInclusion(tools), settings: getStageControls(vm).extensionSettings()})) : undefined
            }));
    };

    /**
     * After an SB3 is written (`ProjectSavePorts.saved`): tells once where the project does not open
     * (turbowarp-plus-editor#1360). A project that cannot be read is left alone; the save has already worked.
     */
    async function projectSb3Saved(vm, projectJson: Promise<string>) {
        const tools = projects.get(vm);
        if (!tools?.dialogs) return;
        const {properties, openabilityMemory: memory} = tools;
        const sequence = properties.loadState().sequence;
        const {createdAt, title} = properties.snapshot();
        try {
            const openability = inspectProjectOpenability(JSON.parse(await projectJson));
            if (projects.get(vm) !== tools || properties.loadState().sequence !== sequence) return;
            refreshEnvironmentNotes(vm.runtime, openability);
            const environments = blockedEnvironments(openability);
            if (!environments.length) return;
            // A project made before the editor recorded dates is told apart by its title and extensions.
            const key = createdAt ?? JSON.stringify([title, openability.blocked.scratch.map(({id}) => id)]);
            if (!memory.shouldTell(key, environments)) return;
            const locale = tools.getLocale();
            showOpenabilityNotice(globalThis.document, locale, environments, {
                details: () => { if (projects.get(vm) === tools) showOpenability(vm, tools, locale, openability); },
                silence: () => memory.silence(key)
            });
        } catch (error) {
            console.warn('Could not tell where the project opens', error);
        }
    }

    /** Reads the project as the next save would write it, and shows where that file opens. */
    async function openOpenability(vm, tools, locale: string, add?: () => void) {
        const sequence = tools.properties.loadState().sequence;
        const current = () => projects.get(vm) === tools && tools.properties.loadState().sequence === sequence;
        try {
            await flushPendingSurfaceEdits();
            if (!current()) return;
            const archive: JSZip = withProjectSerialization(vm, {preview: true}, () => vm._saveProjectZip());
            const format = tools.offerSb3Formats ? tools.properties.explicitProjectFormat() : undefined;
            if (format) await applyProjectFormatToArchive(archive, format,
                {fetchImpl: tools.fetchImpl, loaderOptions: tools.loaderOptions});
            const openability = inspectProjectOpenability(JSON.parse(await archive.file('project.json')!.async('string')));
            if (current()) showOpenability(vm, tools, locale, openability, add);
        } catch (error) {
            if (!current()) return;
            const message = error instanceof Error ? error.message : String(error);
            showNotice(globalThis.document, locale.startsWith('ja') ? `この作品を開ける環境を調べられませんでした。${message}` :
                `Could not check where this project opens. ${message}`, {locale});
        }
    }

    function projectFileActions(vm, locale: string, storage: ProjectFileStorage, detachFolder: () => void, add?: () => void,
        folderWorkflows?: ProjectFolderWorkflows) {
        const tools = projects.get(vm);
        if (!tools?.dialogs) return {};
        const {dialogs, properties, payloads} = tools;
        const ja = locale.startsWith('ja');
        const label = (jp: string, en: string) => ja ? jp : en;
        const publication = folderWorkflows?.publication;
        const showPublication = publication ? (commit: PublicationCommit) =>
            dialogs.showView(label('PR の作成・進捗', 'Pull Request'), locale,
                (document, close) => renderProjectPublicationDialog(document, locale, publication, commit, close, () => showCommit?.())) :
            undefined;
        const showCommit: (() => void) | undefined = storage.canSave && folderWorkflows?.commit ? () =>
            dialogs.showView(label('保存してコミット', 'Save and Commit'), locale,
                (document, close) => renderProjectCommitDialog(document, locale, folderWorkflows.commit, close, showPublication)) : undefined;
        // Save a Copy (`copy`) writes a copy and leaves the project, its file, folder and unsaved changes as they are; Save
        // Project without a save target (`save`) makes the new file, folder or repository the project's target (#679).
        // `forGit` saves a copy only where Git works, and goes on in that copy.
        const showSaveForm = (mode: 'copy' | 'save', forGit = false) => dialogs.showView(projectFileDialogTitle(mode === 'copy' ? 'save-as' : 'save', locale),
            locale, (document, close) => {
                const form = renderSaveAsForm(document, locale, storage, async (request, open, signal) => {
                    const {name, format} = request;
                    if (tools.saving) return false;
                    tools.saving = true;
                    const sequence = properties.loadState().sequence;
                    const sameProject = () => projects.get(vm) === tools && properties.loadState().sequence === sequence;
                    const current = () => open() && sameProject();
                    const dirty = () => Boolean(catalogEnvironment?.(document)?.isDirty() ||
                        getDocumentWorkspace(vm).fileEdits().some(file => file.isDirty()));
                    let copy: SavedCopy | undefined;
                    const edits = watchEditsSinceSave(vm);
                    try {
                        if (format === 'folder') {
                            const serialize = () => serializeProjectFolder(vm, payloads, name);
                            // A new repository is opened only when the person chooses to open it at the end of the setup.
                            if (request.git) {
                                // A working copy on the device is picked first, while the click still allows the picker.
                                const target = request.workingCopy === 'device' ?
                                    await folderWorkflows?.pickEmptyFolder?.(locale) : request.workingCopy;
                                if (target === null) return false;
                                return await folderWorkflows?.repositoryCreation?.start(request.git, serialize, current, signal,
                                    target);
                            }
                            const {location, initializeGit} = request;
                            if (mode === 'copy') return await folderWorkflows?.copyFolder?.(serialize, current, name, {
                                location, initializeGit, onCopied: result => {copy = result;}
                            });
                            // A folder on the device is picked by createFolder itself, which asks before overwriting.
                            const created = await folderWorkflows?.createFolder?.(serialize, current, name,
                                location === 'browser' ? 'browser' : undefined);
                            if (created && initializeGit) {
                                try {
                                    await folderWorkflows.initializeRepository?.(signal);
                                } catch (error) {
                                    showNotice(document, label(
                                        `プロジェクトフォルダは保存しましたが、Git を有効にできませんでした：${(error as Error)?.message ?? error}`,
                                        `The project folder was saved, but Git could not be enabled: ${(error as Error)?.message ?? error}`), {locale});
                                }
                            }
                            return created;
                        }
                        let embed: (() => void) | undefined;
                        let commitMetadata: (() => void) | undefined;
                        return await saveProjectAs(storage, name, {
                            mode,
                            useProjectFormat: format === 'current',
                            current,
                            collect: () => flushPendingSurfaceEdits(),
                            unchanged: () => !edits.edited,
                            onCopied(handle, title) {
                                copy = handle ? {title, location: 'file', async open(newTab) {
                                    const file = await handle.getFile();
                                    if (!sameProject()) return false;
                                    if (newTab || dirty()) return openProjectInNewTab(vm, {kind: 'file', file, handle});
                                    const data = await file.arrayBuffer();
                                    if (!sameProject() || dirty()) return false;
                                    vm.quit();
                                    await vm.loadProject(data, {replaceLegacyExtensions: true});
                                    detachFolder();
                                    storage.finish(handle, title, true);
                                    vm.renderer?.draw();
                                    return true;
                                }} : {title, location: 'download'};
                            },
                            serialize(title, run) {
                                embed = format === 'embedded' ? payloads?.embedOnSave() : undefined;
                                return withProjectSerialization(vm, {title, deferCommit: commit => {commitMetadata = commit;}},
                                    () => {
                                        edits.reading();
                                        return embed ? payloads.withEmbedded(run) : run();
                                    });
                            },
                            committed() {
                                // A copy is not a save of the project: its properties and data formats stay unsaved.
                                if (mode === 'copy') return;
                                embed?.();
                                commitMetadata?.();
                                detachFolder();
                            }
                        });
                    } finally {
                        edits.stop();
                        tools.saving = false;
                        if (copy && current()) {
                            close();
                            if (forGit) await openSavedCopy(document, locale, copy, sameProject, () => edits.edited ||
                                getDocumentWorkspace(vm).fileEdits().some(file => file.isDirty()));
                            else await chooseSavedCopy(document, locale, copy, sameProject, () => edits.edited || dirty());
                        }
                    }
                }, close, {
                    folder: folderWorkflows?.createFolder ? {
                        location: folderWorkflows.folderLocation,
                        ...folderWorkflows.locations && {locations: folderWorkflows.locations},
                        ...folderWorkflows.initializeRepository && {gitFolders: true},
                        overwriteWarning: projectFolderOverwriteWarning(locale),
                        github: folderWorkflows.repositoryCreation && {
                            connectForCreation: folderWorkflows.repositoryCreation.connect,
                            licenses: folderWorkflows.repositoryCreation.licenses,
                            publication: folderWorkflows.repositoryCreation
                        }
                    } : undefined,
                    openCommit: forGit ? undefined : showCommit, gitOnly: forGit
                });
                // The repository name starts from the save name, as a new project's does.
                const repository = form.querySelector<HTMLInputElement>('input[name="github-name"]');
                if (repository && !repository.value) repository.value = defaultSaveName(properties);
                return form;
            });
        if (storage.canSave && folderWorkflows?.initializeRepository) folderWorkflows.offerGitCopy?.(() => showSaveForm('copy', true));
        const openPayloads = () => openPayloadFormats(vm, tools, locale, folderWorkflows);
        const authoring = getExtensionAuthoringHost(vm);
        const extensionSettings = () => getStageControls(vm).extensionSettings();
        const openExtensions = () => dialogs.showView(label('機能拡張', 'Extensions'), locale, (document, close) => {
            // Versions and stored forms follow the rules the sb3-toolchain CLI uses (#901).
            if (authoring) return renderExtensionUpdateForm(document, locale, close, extensionUpdates(vm, tools, authoring),
                {add, inclusion: extensionInclusion(tools), settings: extensionSettings()});
            let saved = new Map<string, ExtensionSpec>();
            return renderExtensionsForm(document, locale, close, add, {
                settings: extensionSettings(),
                async list() {
                    const manifest = await authoring?.inspect();
                    saved = new Map((manifest?.extensions || []).map(spec => [spec.id, spec]));
                    const ids = new Set<string>([...saved.keys(), ...(vm.extensionManager?._loadedExtensions?.keys() || [])]);
                    return [...ids].sort().map(id => {
                        const spec = saved.get(id);
                        return {id, format: spec?.source.type, editable: Boolean(spec?.source.url)};
                    });
                },
                async change(changes: Map<string, ExtensionStorage>) {
                    await authoring.configure([...changes].map(([id, distribution]) => {
                        const spec = saved.get(id);
                        return {id, distribution, url: spec.source.url, execution: spec.execution,
                            version: spec.version, dependencies: [...spec.dependencies]};
                    }), {});
                }
            });
        });
        const hasProperties = tools.propertiesEnabled || tools.projectURIEnabled;
        const formatOptions = {offerSb3Formats: tools.offerSb3Formats};
        return {
            saveAs: () => showSaveForm('copy'),
            saveNew: () => showSaveForm('save'),
            saveCommit: showCommit,
            properties: hasProperties ?
                () => dialogs.showProperties(locale, tools.projectURIEnabled ? editProjectURI(vm) : undefined,
                    {...formatOptions, openExtensions: authoring ? openExtensions : undefined}) : undefined,
            diagnostics: hasProperties ? undefined : () => dialogs.showDiagnostics(locale),
            payloads: payloads?.canEdit ? openPayloads : undefined,
            extensions: add || authoring ? openExtensions : undefined,
            openability: typeof vm._saveProjectZip === 'function' ? () => openOpenability(vm, tools, locale, add) : undefined,
            // The newest compatible releases, loaded from their published source (#901).
            upgradeExtensions: authoring ? () => dialogs.showView(label('機能拡張をアップグレード', 'Upgrade Extensions'), locale,
                (document, close) => renderExtensionUpgradeForm(document, locale, close, extensionUpdates(vm, tools, authoring))) :
                undefined,
            exportProject: (run: () => void) => dialogs.showView(label('書き出し', 'Export'), locale,
                (document, close) => renderExportView(document, locale, close, run))
        };
    }

    /**
     * Create New Project… (#679): the new project dialog's choices and its `createIn`, from the workbench's handler. This
     * host supplies only what depends on the GUI and its storage.
     */
    function projectCreation(vm, locale: string, create: () => void, folderWorkflows?: ProjectFolderWorkflows,
        defaultTitle?: string): {createIn?: (request: NewProjectRequest, signal: AbortSignal) => Promise<NewProjectResult>;
            newProject?: NewProjectChoices} {
        const tools = projects.get(vm);
        const document = globalThis.document;
        const store = tools?.dialogs && projectLoadState(document);
        const createFolder = folderWorkflows?.createFolder;
        if (!tools || !store || (!createFolder && !tools.offerSb3Formats)) return {};
        const {properties, payloads, offerSb3Formats} = tools;
        const locations = folderWorkflows?.locations ?? {browser: folderWorkflows?.folderLocation === 'browser', device: false};
        // Replaces the project with the GUI's default project, as Create New Project does, and waits until it is shown.
        // `false` when the person kept the current project at the unsaved-changes question.
        const openDefaultProject = async (signal: AbortSignal, format?: ProjectSb3Format) => {
            if (format) signal.throwIfAborted();
            const loadingState = () => store.current();
            const before = loadingState();
            const sequence = properties.loadState().sequence;
            create();
            if (loadingState() === before) return false;
            const loadedSequence = await new Promise<number>((resolve, reject) => {
                let done = false;
                const check = () => {
                    if (done) return;
                    const load = properties.loadState();
                    const failed = load.sequence > sequence && load.phase === 'failed';
                    const shown = load.sequence > sequence && load.phase === 'loaded' && store.isShown();
                    if (!signal.aborted && !failed && !shown) return;
                    done = true;
                    stopStore(); stopLoad?.(); signal.removeEventListener('abort', check);
                    if (signal.aborted) reject(signal.reason);
                    else if (failed) reject(new Error(locale.startsWith('ja') ? '新しい作品を開けませんでした。' : 'Could not open the new project.'));
                    else resolve(load.sequence);
                };
                const stopStore = store.subscribe(check);
                const stopLoad = properties.subscribe(check);
                signal.addEventListener('abort', check);
                check();
            });
            // The GUI resets a new project's title right after showing it; name the project after that.
            await new Promise(resolve => globalThis.setTimeout(resolve, 0));
            if (format) {
                if (signal.aborted || properties.loadState().sequence !== loadedSequence || !store.isShown()) return false;
                properties.setNewProjectFormat(format);
            }
            return true;
        };
        return createNewProjectHandler({
            locale, defaultTitle, create, openDefaultProject, offerSb3Formats,
            browserFolders: Boolean(createFolder && locations.browser),
            deviceFolders: createFolder ? locations.device : undefined,
            nameProject(title, saveName) {
                try {
                    properties.apply({title, saveName});
                } catch {
                    tools.projectState?.setTitle?.(title);
                }
            },
            pickDeviceFolder: folderWorkflows?.pickEmptyFolder && (() => folderWorkflows.pickEmptyFolder(locale)),
            createFolder: async (destination, title) => Boolean(createFolder && await createFolderFromCurrentProject(vm,
                (serialize, current) => createFolder(serialize, current, title, destination))),
            initializeRepository: folderWorkflows?.initializeRepository &&
                (signal => folderWorkflows.initializeRepository!(signal)),
            repositoryCreation: folderWorkflows?.repositoryCreation,
            serialize: title => serializeProjectFolder(vm, payloads, title),
            trackProject() {
                const sequence = properties.loadState().sequence;
                return () => projects.get(vm) === tools && properties.loadState().sequence === sequence;
            },
            markSaved: folderWorkflows?.markSaved,
            notify: text => showNotice(document, text, {locale})
        });
    }

    /** The GUI supplies its native menu components; this host owns the added entries and dialogs. */
    const renderFileMenu = ({vm, locale = 'en', MenuSection, MenuItem, onRequestClose}) => {
        const tools = projects.get(vm);
        if (!tools?.dialogs) return null;
        const open = type => {
            onRequestClose();
            if (type === 'properties') {
                const authoring = getExtensionAuthoringHost(vm);
                tools.dialogs.showProperties(locale, tools.projectURIEnabled ? editProjectURI(vm) : undefined,
                    {offerSb3Formats: tools.offerSb3Formats, openExtensions: authoring ? () => tools.dialogs.showView(
                        locale.startsWith('ja') ? '機能拡張' : 'Extensions', locale, (document, close) =>
                            renderExtensionUpdateForm(document, locale, close, extensionUpdates(vm, tools, authoring),
                                {inclusion: extensionInclusion(tools), settings: getStageControls(vm).extensionSettings()})) : undefined});
            } else if (type === 'openability') {
                void openOpenability(vm, tools, locale);
            } else if (type === 'payloads') {
                openPayloadFormats(vm, tools, locale);
            } else if (type === 'bundle-assets') {
                const conversion = tools.payloads.convert();
                if (conversion) tools.dialogs.showBundleAssetConversion(conversion, locale);
            } else tools.dialogs.showDiagnostics(locale);
        };
        const entries = [
            ['properties', '作品のプロパティ…', 'Project Properties…', tools.propertiesEnabled || tools.projectURIEnabled],
            ['payloads', '作品データの形式…', 'Project Data Formats…', tools.payloads?.canEdit],
            ['bundle-assets', 'バンドル素材を作品に追加…', 'Add Bundle Material to Project…', tools.payloads?.canConvert],
            ['openability', 'この作品を開ける環境…', 'Where This Project Opens…', typeof vm._saveProjectZip === 'function'],
            ['diagnostics', '作品の診断…', 'Project Diagnostics…', true]
        ].filter(([, , , enabled]) => enabled);
        return React.createElement(MenuSection, null, ...entries.map(([type, ja, en]) =>
            React.createElement(MenuItem, {key: type, command: type, onClick: () => open(type)},
            React.createElement('span', {role: 'button', tabIndex: 0, onKeyDown: event => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault(); event.stopPropagation(); open(type);
                }
            }}, locale.startsWith('ja') ? ja : en))));
    };

    const projectToolsOwnKeyEvent = event => Boolean(event.target?.closest?.('[data-project-tools]'));

    const bindProjectCatalogFolder = (vm: object, ports: CatalogFolderPorts) => projects.get(vm)?.catalog?.bindFolder(ports);
    const projectCatalog = (vm: object, locale: string, storage: ProjectFileStorage, createProject?: () => void) =>
        projects.get(vm)?.catalog?.show(locale, storage, createProject);
    const projectFileOpened = (vm: object, file: File | null) => projects.get(vm)?.catalog?.fileOpened(file);
    /**
     * The open project as the cache manager embeds into it (turbowarp-plus-editor#902): its cache
     * bucket, title and payload host, and when the Editor reports it saved. "Saved" is the Editor's
     * own unsaved-changes flag turning clear after it was set, within the same load; another load
     * first settles false. Undefined before the project tools are installed.
     */
    const cacheManagerProject = (vm: object, document: Document | undefined = globalThis.document) => {
        const tools = projects.get(vm);
        if (!tools) return undefined;
        const environment = document ? catalogEnvironment?.(document) : undefined;
        const sequence = tools.properties.loadState().sequence;
        const current = () => projects.get(vm) === tools && tools.properties.loadState().sequence === sequence;
        return {
            bucket: (): string | undefined => current() ? tools.projectURI() : undefined,
            title: (): string | undefined => current() ? tools.projectState?.getTitle?.() ?? tools.properties.loadedTitle?.() : undefined,
            payloads: tools.payloads,
            whenSaved: () => new Promise<boolean>(resolve => {
                if (!current()) { resolve(false); return; }
                if (!environment) return;
                let dirty = environment.isDirty();
                let unsubscribe: (() => void) | undefined;
                const check = () => {
                    if (!current()) {
                        unsubscribe?.();
                        resolve(false);
                    } else if (environment.isDirty()) dirty = true;
                    else if (dirty) {
                        unsubscribe?.();
                        resolve(true);
                    }
                };
                unsubscribe = environment.subscribeLocation(check);
                check();
            })
        };
    };
    return {installProjectToolsHost, canStartSpriteDrag, canSelectStageSprite, cacheManagerProject, projectFormatSource,
        prepareProjectSb3Save, projectSb3Saved, projectScreenState, loadedProjectTitle, restoreProjectTitle, isProjectLoading, subscribeProjectLoad,
        projectSaveName, setProjectSaveName, createFolderFromCurrentProject, projectFileActions, projectCreation, renderFileMenu, projectToolsOwnKeyEvent,
        bindProjectCatalogFolder, projectCatalog, projectFileOpened, bindAssetPublication};
}
