// SPDX-License-Identifier: MPL-2.0
// Original Plus Editor workflow coordinator, provided under MPL-2.0 by its rights holder.
import type {ProjectFolderWorkflows} from './project-folder-workflows.ts';
import {publishPagesAssets, inspectPublicationRepository} from '@kubohiroya/turbowarp-plus-editor-git/pages-asset-publication';
export type {ProjectFolderWorkflows} from './project-folder-workflows.ts';
import {withProjectFolderTitle} from './project-tools/properties.ts';
import {isObservedProjectVersion, isProjectVersionEditor, type MergePlanSharePort}
    from '@kubohiroya/turbowarp-plus-editor-git/project-version-preview';
import {chooseBrowserProject, folderNotEmptyMessage, followProjectFolder, mountProjectFolder, openRepositoryProjectQuestion,
    openSavedFolderQuestion, projectFolderActions} from '@kubohiroya/turbowarp-plus-editor-project-folder';
import {createFolderSnapshotWorkflows} from '@kubohiroya/turbowarp-plus-editor-project-folder/snapshot-workflows';
import type {AssetReloadLoaders, FolderHost, FolderVM, ReloadTarget} from '@kubohiroya/turbowarp-plus-editor-project-folder';
import type {EditorHost, EditorTarget} from '@kubohiroya/turbowarp-plus-editor-host';
import {refreshExternalBlockViews} from '@kubohiroya/turbowarp-plus-editor-code-views';
import {createScratchBlocksDiffRenderer, mountGitPanel, openProjectComparison, openRemoteRepositoryDialog, readProjectRemote,
    readBrowserRepositoryInfo}
    from '@kubohiroya/turbowarp-plus-editor-git';
import {createGitConnectionSettings, createGitAccountConnections} from '@kubohiroya/turbowarp-plus-editor-auth';
import type {DesktopGitPreload, DesktopGitAccounts} from '@kubohiroya/turbowarp-plus-editor-auth';
import {createPairProgrammingIntegration, createPairConnectionSettings, openPairPanel} from '@kubohiroya/turbowarp-plus-editor-pair-programming';
import {inspectPairRepository, readOutgoingCommits, hasPairCommit} from '@kubohiroya/turbowarp-plus-editor-git';
import type {GitAuthor, ScratchBlockDiffRendererOptions} from '@kubohiroya/turbowarp-plus-editor-git';
import {createSaveCommitWorkflows, createPullRequestPublication, hasGitDirectory, type SaveCommitWorkflowOptions} from '@kubohiroya/turbowarp-plus-editor-git/save-commit-workflows';
import type {PublicationBridge}
    from '@kubohiroya/turbowarp-plus-editor-git/project-publication';
import {createCloudflarePublicationBridge} from '@kubohiroya/turbowarp-plus-editor-git/cloudflare-publication';
import {readOriginUrl, remoteRepository, renameRemoteRepository, RepositoryRenameError, writeOriginUrl}
    from '@kubohiroya/turbowarp-plus-editor-git/repository-rename';
import type {createProjectTools} from './project-tools/integration.ts';
import {followProjectTitleCommits, reflectProjectTitle, type DeviceFolderRenameOutcome, type ProjectTitleRepository,
    type RepositoryRenameOutcome}
    from './project-title.ts';
import {showNotice} from './project-notice.ts';
import {askConfirmation, showMessage} from './workbench-dialog.ts';
import {bindProjectOpenTabActions, openBrowserProjectInNewTab, openProjectInNewTab} from './project-open-tabs.ts';
import {flushPendingSurfaceEdits} from '@kubohiroya/turbowarp-plus-editor-windows/surfaces';
import {getDocumentWorkspace} from './sprite-tabs.ts';
import {activateTargetView, connectionFor} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import {bindProjectRepositoryCreation} from '@kubohiroya/turbowarp-plus-editor-git/project-repository-host';
import {initializeLocalRepository} from '@kubohiroya/turbowarp-plus-editor-git/local-repository';
import type {BrowserRepositoryFolders, DesktopRepositoryCreation, ProjectRepositoryHostServices}
    from '@kubohiroya/turbowarp-plus-editor-git/project-repository-host';

type RuntimeThread = {updateMonitor?: boolean};
export type ProjectFolderVM = FolderVM & EditorHost['vm'] & {
    runtime: {threads: RuntimeThread[]; isActiveThread(thread: RuntimeThread): boolean};
    setEditingTarget(id: string): void;
};
type LocalFolderMount = NonNullable<ReturnType<typeof mountProjectFolder>> & {
    save?(): Promise<unknown>;
};
type GitCommitMount = NonNullable<ReturnType<typeof mountGitPanel>> & {
    getCommitRepository?(): {root: FileSystemDirectoryHandle; current(): boolean} | null;
    selectRepository?(root: FileSystemDirectoryHandle, project: FileSystemDirectoryHandle): Promise<boolean>;
    clearRepository?(): void;
};
export interface ProjectFolderEnvironment {
    isCurrent(): boolean;
    isProjectDirty(): boolean;
    isRunning(): boolean;
    subscribe(listener: () => void): () => void;
    markSaved(): void;
    clearFileHandle(): void;
    setTitle(title: string): void;
    getTitle(): string;
    assetLoaders?: AssetReloadLoaders;
    desktop?: {auth?: DesktopGitPreload | null; accounts?: DesktopGitAccounts | null; creation?: DesktopRepositoryCreation | null;
        publication?: PublicationBridge | null; author?(): Promise<GitAuthor | null>; mergePlanShare?: MergePlanSharePort;
        /** Desktop's rename of the open device folder (#681); the person picks the folder in an OS dialog. */
        projectFolderRename?: DesktopProjectFolderRename | null};
    captureHost?(host: EditorHost): void;
}
/** `EditorPreload.projectFolderRename` of Desktop. */
export interface DesktopProjectFolderRename {
    rename(currentName: string, newName: string): Promise<{renamed: true; name: string} |
        {renamed: false; reason: 'canceled' | 'mismatch' | 'exists' | 'invalid'}>;
}
export interface ProjectFolderIntegrationServices {
    environment(vm: ProjectFolderVM, document: Document): ProjectFolderEnvironment | null;
    cloudflare?: {bffOrigin: string; proxyOrigin: string} | null;
    repository: ProjectRepositoryHostServices;
    tools: Pick<ReturnType<typeof createProjectTools>, 'bindProjectCatalogFolder' | 'loadedProjectTitle' |
        'projectSaveName' | 'projectScreenState' | 'setProjectSaveName'> &
        Partial<Pick<ReturnType<typeof createProjectTools>, 'bindAssetPublication'>>;
    unpackProject?(data: Uint8Array): {files: ReadonlyMap<string, Uint8Array>; warnings: readonly {path: string}[]};
    createCommitQueue?: SaveCommitWorkflowOptions['createCommitQueue'];
    createCommitJournal?: SaveCommitWorkflowOptions['createCommitJournal'];
    saveWithLock?: SaveCommitWorkflowOptions['saveWithLock'];
    versions: {
        available(): boolean;
        validate(files: ReadonlyMap<string, Uint8Array>): void;
        pack(files: ReadonlyMap<string, Uint8Array>): Promise<ArrayBuffer>;
        preview(document: Document, oid: string, archive: ArrayBuffer, locale: string, title?: string,
            playtest?: import('@kubohiroya/turbowarp-plus-editor-git/project-version-preview').MergePlaytestRequest,
            observe?: import('@kubohiroya/turbowarp-plus-editor-git/project-version-preview').PlaytestObserver): unknown;
        edit(document: Document, archive: ArrayBuffer, locale: string, title: string,
            save: (edit: import('@kubohiroya/turbowarp-plus-editor-git/project-version-preview').MergePlanCodeEdit) => Promise<string>): Promise<string | undefined>;
    };
    runSavedGenerationTests(document: Document, archive: ArrayBuffer, signal: AbortSignal):
        ReturnType<NonNullable<import('@kubohiroya/turbowarp-plus-editor-git').GitHost['runMergePlanTests']>>;
}
type PickerWindow = Window & {showDirectoryPicker?(options: {id: string; mode: 'readwrite'}): Promise<FileSystemDirectoryHandle>};

/** Coordinates folder, repository and workspace lifetimes through native host ports. */
export function createProjectFolderIntegration(services: ProjectFolderIntegrationServices) {
    const {bindProjectCatalogFolder, loadedProjectTitle, projectSaveName, projectScreenState, setProjectSaveName} = services.tools;
    const {available: hasProjectVersionValidator, validate: validateProjectVersion, pack: packProjectVersion,
        preview: openProjectVersionPreview, edit: openProjectVersionEditor} = services.versions;
    const {runSavedGenerationTests} = services;
    const folders = new WeakMap<FolderVM, {folder: LocalFolderMount; workflows(): ProjectFolderWorkflows;
        openRemote?(locale: string, remote?: string): Promise<boolean>}>();

    const projectFolderWorkflows = (vm: FolderVM) => folders.get(vm)?.workflows();
    /** Opens a remote Git repository: clones it, then opens the project at its root (#676). */
    const projectFolderOpenRemote = (vm: FolderVM) => folders.get(vm)?.openRemote;

    /** The folder the loaded project came from, so its Dockview layout is kept apart from other projects. */
    const projectFolderDirectory = (vm: FolderVM) => folders.get(vm)?.folder.directory ?? null;

    function attachProjectFolder(vm: ProjectFolderVM, document: Document, localGit: boolean, gitRestoreVersion: boolean, locale: string,
        getBlockly: ScratchBlockDiffRendererOptions['getBlockly'],
        blocks: Pick<EditorHost, 'deserializeBlocks' | 'createBlockContainer'>,
        attachNavigation?: ScratchBlockDiffRendererOptions['attachNavigation']) {
        const view = document?.defaultView as PickerWindow;
        const environment = services.environment(vm, document);
        if (!view || !environment || isProjectVersionEditor(view) || isObservedProjectVersion(view)) return null;
        const cloudflare = services.cloudflare;
        let pair: ReturnType<typeof createPairProgrammingIntegration>;
        const baseConnectionSettings = localGit ? createGitConnectionSettings({
            desktop: environment.desktop?.auth,
            cloudflare
        }) : undefined;
        const accountConnections = localGit ? createGitAccountConnections({desktop: environment.desktop?.accounts, cloudflare,
            primary: baseConnectionSettings}) : undefined;
        const connectionSettings = baseConnectionSettings && createPairConnectionSettings(baseConnectionSettings, () => pair?.controller, accountConnections!,
            language => {if (pair) void openPairPanel(document, pair.controller, language, undefined, true);});
        const desktopBridge = environment.desktop?.publication;
        const cloudflareBridge = cloudflare && connectionSettings && createCloudflarePublicationBridge({
            ...cloudflare, view, getSession: connectionSettings.getSession
        });
        const desktopPublication = createPullRequestPublication(connectionSettings, desktopBridge ?? undefined);
        const cloudflarePublication = createPullRequestPublication(connectionSettings, cloudflareBridge || undefined, cloudflareBridge ? cloudflareBridge.bindPushSession : undefined);
        if (!environment.isCurrent()) return null;
        const {runtime} = vm;
        const host = {
            vm,
            locale,
            getBlockly,
            ...blocks,
            markSaved: environment.markSaved,
            isProjectDirty: environment.isProjectDirty,
            isRunning: () => environment.isRunning() ||
                runtime.threads.some(thread => !thread.updateMonitor && runtime.isActiveThread(thread)),
            subscribe: listener => environment.subscribe(listener),
            refreshBlockViews: (targets: readonly (EditorTarget | ReloadTarget)[]) => refreshExternalBlockViews(vm, targets)
        } satisfies EditorHost;
        // A local browser test observes the same host object this attachment uses.
        environment.captureHost?.(host);
        let gitPanel: GitCommitMount | null = null;
        const saveWithLock = services.saveWithLock;
        const readAuthor = async () => {
            try {
                return await environment.desktop?.author?.() ?? undefined;
            } catch {
                return undefined;
            }
        };
        const renderReviewBlock = createScratchBlocksDiffRenderer({
            getBlockly: host.getBlockly,
            deserializeBlocks: host.deserializeBlocks,
            createBlockContainer: host.createBlockContainer,
            showUnregisteredBlocks: true,
            locale: host.locale,
            attachNavigation
        });
        // In place of window.confirm: asks only while the project has unsaved changes.
        const confirmReplace = async (language: string, message: string) => !host.isProjectDirty() ||
            askConfirmation(document, language, {title: language.startsWith('ja') ? '作品を開く' : 'Open Project', message,
                confirmLabel: language.startsWith('ja') ? '開く' : 'Open'});
        const folderHost: FolderHost & {saveWithLock?: typeof saveWithLock} = {
            describeBrowserRepository: readBrowserRepositoryInfo,
            blockReload: {
                isRunning: host.isRunning,
                subscribe: host.subscribe,
                onApplied(targets) {
                    host.refreshBlockViews(targets);
                    host.markSaved();
                },
                deserializeBlocks: host.deserializeBlocks,
                assetLoaders: environment.assetLoaders,
                compareChanges: request => openProjectComparison(document, {...request, renderBlock: renderReviewBlock, locale: host.locale})
            },
            isProjectDirty: host.isProjectDirty,
            saveWithLock,
            // A project folder is not an SB3, so it keeps the screen state the project tools installed for this VM.
            screenState: {
                serialize: () => projectScreenState(vm)?.serialize(),
                prepareLoad: text => projectScreenState(vm)?.prepareLoad(text),
                applyFolderUpdate: (previous, text) => projectScreenState(vm)?.applyFolderUpdate(previous, text) ?? false,
                register: (key, slice) => projectScreenState(vm)?.register(key, slice) ?? (() => {})
            },
            beforeLoad: environment.clearFileHandle,
            onOpened(title) {
                environment.setTitle(loadedProjectTitle(vm) ?? title);
                host.markSaved();
            },
            onSaved() {
                host.markSaved();
                void gitPanel?.refresh();
            }
        };
        // Folders saved in the browser are offered in every browser, beside the device's folders where the browser has them.
        const folder = mountProjectFolder({vm: host.vm, document, locale: host.locale, host: folderHost,
            browserStorage: 'always'}) as LocalFolderMount | null;
        if (!folder) return null;
        const {unpackProject, createFolder, folderLocation, locations, pickEmptyFolder} =
            createFolderSnapshotWorkflows({folder, view, locale, unpackProject: services.unpackProject, flushEdits: flushPendingSurfaceEdits});
        const browserStorage = folder.browserProjects;
        // Without the folder picker, repositories live in the browser's storage, with the project folder inside (#660).
        const browserProjects = folderLocation === 'browser' ? browserStorage : null;
        const createBrowserFolder = browserStorage ? async (title: string) => {
            // One repository holds one project at its root; the initial commit is written into the empty folder.
            const entry = await browserStorage.create(title, {projectPath: ''});
            return {directory: entry.root, browserProjectId: entry.id};
        } : undefined;
        const browserFolders: BrowserRepositoryFolders | undefined = browserProjects && createBrowserFolder ? {
            create: createBrowserFolder,
            async choose() {
                const choice = await chooseBrowserProject({document, projects: browserProjects, locale, purpose: 'open',
                    describeRepository: readBrowserRepositoryInfo});
                return choice && browserProjects.root(choice.project.id);
            }
        } : undefined;
        const repositoryCreation = localGit && createFolder ? bindProjectRepositoryCreation({
            view, locale, desktop: environment.desktop?.creation, services: services.repository,
            cloudflare,
            browserFolders,
            createBrowserFolder,
            author: readAuthor,
            async prepareSource(serialize, current, title) {
                await flushPendingSurfaceEdits();
                if (!current()) return null;
                let edited = false;
                const stage = vm.runtime.getTargetForStage();
                const changed = () => {edited = true;};
                vm.on('PROJECT_CHANGED', changed);
                try {
                    const files = await unpackProject(serialize, () => current() && !edited && stage === vm.runtime.getTargetForStage());
                    return withProjectFolderTitle(files, title);
                } finally {
                    vm.off('PROJECT_CHANGED', changed);
                }
            },
            async openProject(project, root, browserProjectId) {
                if (typeof browserProjectId === 'string') {
                    if (!await browserStorage?.lookup(browserProjectId)) throw new DOMException('Unknown browser project', 'NotFoundError');
                    return openBrowserProjectInNewTab(vm, browserProjectId);
                }
                if (openProjectInNewTab(vm, {kind: 'folder', directory: project, root})) return false;
                // The folder asks synchronously and only while the project is dirty; ask first in the shared dialog.
                const replace = await confirmReplace(locale, openSavedFolderQuestion(locale));
                if (!replace) return false;
                if (await folder.openDirectory(project, () => replace) !== 'opened') return false;
                await gitPanel?.selectRepository?.(root, project);
                return true;
            },
            async openLegacyProject() {
                // Older journals lack destination provenance. Ask explicitly without inspecting or transferring their handle.
                const command = browserStorage ? 'browser-folder' : 'folder';
                if (!openProjectInNewTab(vm, {kind: 'command', command})) {
                    const actions = projectFolderActions(vm, locale);
                    if (browserStorage) actions?.openBrowser?.();
                    else actions?.open();
                }
                return false;
            }
        }) : undefined;
        const saveCommitWorkflows = createSaveCommitWorkflows({
            view, folder, getRepository: () => gitPanel?.getCommitRepository?.(), isCurrent: environment.isCurrent,
            connectionSettings, cloudflare, publicationBridge: environment.desktop?.publication,
            collaboration: {
                prepareCommit: (root, message) => pair?.collaboration.prepareCommit(root, message) ?? Promise.resolve(undefined),
                committed: async (root, oid, record) => {await pair?.collaboration.committed(root, oid, record);},
                runPush: async (root, execute) => pair ? pair.collaboration.runPush(root, execute) : execute(connectionSettings!.getSession)
            },
            createCommitQueue: services.createCommitQueue, createCommitJournal: services.createCommitJournal,
            saveWithLock, flushEdits: flushPendingSurfaceEdits, readAuthor, refresh: () => {void gitPanel?.refresh();}
        });
        // The same account a local commit is made with, for commits built outside the local branch.
        const accountAuthor = () => pair?.controller.soloCommit('')?.author;
        const assetPublication = (): ProjectFolderWorkflows['assetPublication'] => {
            const repository = gitPanel?.getCommitRepository?.();
            if (!repository || !connectionSettings) return undefined;
            const guard = () => { if (!environment.isCurrent() || !repository.current()) throw new Error('The project repository changed.'); };
            return {
                inspect: signal => inspectPublicationRepository({root: repository.root, getSession: connectionSettings.getSession, signal, guard}),
                publish: request => {
                    const check = () => {guard();request.guard?.();};
                    // The pair work is restored before `execute` runs, so the account is read there.
                    const execute = async getSession => publishPagesAssets({...request, root: repository.root, getSession, guard: check,
                        author: accountAuthor(), localAuthor: await readAuthor()});
                    return pair ? pair.collaboration.runPush(repository.root, execute) : execute(connectionSettings.getSession);
                }
            };
        };
        const stopAssetPublication = services.tools.bindAssetPublication?.(vm, assetPublication);
        // Save a Copy: only open the copy on explicit request; with Git it becomes its own repository.
        const copyFolder: ProjectFolderWorkflows['copyFolder'] = unpackProject ? async (serialize, current, title, options = {}) => {
            try {
                const destination = (options.location ?? folderLocation) === 'browser' ? 'browser' as const :
                    await view.showDirectoryPicker!({id: 'turbowarp-plus-project-folder', mode: 'readwrite'});
                const written = await folder.copyToFolder({destination, title, current, collectEdits: flushPendingSurfaceEdits,
                    prepareFiles: () => unpackProject(serialize, current)});
                if (!written) return false;
                if (options.initializeGit && localGit) {
                    try {
                        await initializeLocalRepository(written);
                    } catch (error) {
                        throw new Error(locale.startsWith('ja') ?
                            `コピーは保存しましたが、Git を有効にできませんでした：${(error as Error)?.message ?? error}` :
                            `The copy was saved, but Git could not be enabled: ${(error as Error)?.message ?? error}`);
                    }
                }
                options.onCopied?.({
                    title: title || written.name, location: destination === 'browser' ? 'browser' : 'device',
                    git: Boolean(options.initializeGit && localGit),
                    async open(newTab, replaceUnsaved = false) {
                        if (!newTab) return await folder.openDirectory(written, () => replaceUnsaved) === 'opened';
                        if (destination !== 'browser') return openProjectInNewTab(vm, {kind: 'folder', directory: written});
                        const project = await folder.browserProjects?.find(written);
                        return !!project && openBrowserProjectInNewTab(vm, project.id);
                    }
                });
                return true;
            } catch (error) {
                if ((error as DOMException).name === 'AbortError') return false;
                throw error;
            }
        } : undefined;
        // A new project folder created with Git enabled: the folder is its own repository root.
        const initializeRepository = localGit ? async (signal?: AbortSignal) => {
            const root = folder.directory;
            if (!root) throw new Error(locale.startsWith('ja') ? 'プロジェクトフォルダが開いていません。' : 'No project folder is open.');
            await initializeLocalRepository(root, {signal});
            if (folder.directory === root) await gitPanel?.selectRepository?.(root, root);
        } : undefined;
        // Git starts where the project is saved: the chosen folder becomes the repository, which may hold the project in
        // `project/`. A project outside a folder has no place for `.git`, so a copy with Git is saved and opened instead.
        let openGitCopy: (() => void) | undefined;
        const gitSetup = {
            target: () => folder.directory ? 'folder' as const : openGitCopy && copyFolder ? 'copy' as const : null,
            async start(language: string) {
                const directory = folder.directory;
                if (!directory) {
                    openGitCopy?.();
                    return;
                }
                const root = folder.root ?? directory;
                try {
                    await initializeLocalRepository(root);
                } catch (error) {
                    if ((error as {code?: string})?.code !== 'exists') throw new Error(language.startsWith('ja') ?
                        `このフォルダでは Git を始められませんでした：${(error as Error)?.message ?? error}` :
                        `Git could not be started in this folder: ${(error as Error)?.message ?? error}`);
                }
                if (disposed || folder.directory !== directory) return;
                gitProject = true;
                gitPanel?.open(language);
                await gitPanel?.selectRepository?.(root, directory);
            }
        };
        const workflows = (): ProjectFolderWorkflows => ({
            ...localGit && {offerGitCopy: (open: () => void) => {
                const known = !!openGitCopy;
                openGitCopy = open;
                // The Git side panel offers it from now on.
                if (!known) void gitPanel?.refresh();
            }},
            createFolder, copyFolder, pickEmptyFolder, locations, markSaved: host.markSaved, folderLocation, repositoryCreation,
            initializeRepository,
            ...saveCommitWorkflows(), assetPublication: assetPublication()
        });
        // Open Remote Git Repository…: a read session clones the repository into an empty folder on the device or in the
        // browser, then the root opens as the project folder and the Git panel binds to it.
        const openRemote = connectionSettings ? (language: string, initialRemote?: string) => {
            const projects = folder.browserProjects;
            const created = new Map<FileSystemDirectoryHandle, string>();
            return openRemoteRepositoryDialog({
                document, locale: language, connectionSettings, initialRemote,
                deviceFolders: typeof view.showDirectoryPicker === 'function',
                ...typeof view.showDirectoryPicker === 'function' && {async pickDeviceFolder() {
                    let directory: FileSystemDirectoryHandle;
                    try {
                        directory = await view.showDirectoryPicker!({id: 'turbowarp-plus-remote-repository', mode: 'readwrite'});
                    } catch (error) {
                        if ((error as DOMException).name === 'AbortError') return null;
                        throw error;
                    }
                    for await (const _entry of (directory as unknown as {values(): AsyncIterable<unknown>}).values()) {
                        await showMessage(document, language, {
                            title: language.startsWith('ja') ? 'フォルダを選び直してください' : 'Choose Another Folder',
                            message: folderNotEmptyMessage(language)});
                        return null;
                    }
                    return directory;
                }},
                ...projects && {
                    async createBrowserFolder(name: string) {
                        const project = await projects.create(name, {projectPath: ''});
                        created.set(project.root, project.id);
                        return project.root;
                    },
                    async removeBrowserFolder(handle: FileSystemDirectoryHandle) {
                        const id = created.get(handle);
                        if (id) await projects.remove(id);
                    }
                },
                openProject: async (root: FileSystemDirectoryHandle) => {
                    const replace = await confirmReplace(language, openRepositoryProjectQuestion(language));
                    return replace ? folder.openDirectory(root, () => replace, root, {locale: language}) : 'cancelled';
                }
            });
        } : undefined;
        folders.set(vm, {folder, workflows, openRemote});
        bindProjectCatalogFolder(vm, {folder, openRemote, readRemote: readProjectRemote});
        bindProjectOpenTabActions(vm, {
            openDirectory: (directory, root) => folder.openDirectory(directory, () => true, root),
            openBrowserProject: async id =>
                await folder.openBrowserProject(id, () => true, {notProjectDialog: false}) === 'opened'
        });
        /**
         * The folder's GitHub repository, renamed by the person on GitHub's settings page (#681). Following the rename
         * moves the connection's session to the new name, then `origin` and the connection.
         */
        const projectRepository = async (root: FileSystemDirectoryHandle): Promise<ProjectTitleRepository | null> => {
            if (!connectionSettings) return null;
            const origin = await readOriginUrl(root).catch(() => undefined);
            let current: ReturnType<typeof remoteRepository>;
            try {
                if (!origin) return null;
                current = remoteRepository(origin);
            } catch {
                return null;
            }
            return {name: current.repo, settingsUrl: `https://github.com/${current.owner}/${current.repo}/settings`,
                follow: name => followRepositoryRename(root, origin, name)};
        };
        const followRepositoryRename = async (root: FileSystemDirectoryHandle, origin: string, name: string):
            Promise<RepositoryRenameOutcome> => {
            if (!connectionSettings) return 'unavailable';
            let renamed: Awaited<ReturnType<typeof renameRemoteRepository>>;
            try {
                // The proxy finds the repository under the new name by its ID and binds the session to it. While GitHub
                // still has the old name, the proxy's own rename is refused for want of the Administration permission.
                renamed = await renameRemoteRepository({remote: origin, name,
                    getSession: (remote, write) => connectionSettings.getSession(remote, write)});
            } catch (error) {
                if (!(error instanceof RepositoryRenameError)) return 'failed';
                if (error.unknown) return 'not-renamed';
                switch (error.code) {
                case 'ADMINISTRATION_PERMISSION_REQUIRED': case 'REPOSITORY_NAME_UNAVAILABLE': case 'REDIRECT_REJECTED':
                    return 'not-renamed';
                case 'FORBIDDEN': return 'forbidden';
                case 'SESSION_REQUIRED': case 'SESSION_EXPIRED': case 'REAUTH_REQUIRED': case 'SESSION_UNAVAILABLE':
                    return 'not-connected';
                case 'GITHUB_API_UNAVAILABLE': case 'INVALID_CONNECTION': return 'unavailable';
                default: return 'failed';
                }
            }
            try {
                await writeOriginUrl(root, {from: origin, to: renamed.remote});
            } catch {
                return 'origin-failed';
            }
            // The proxy already serves the new name; the connection follows without a new login.
            await accountConnections?.renameRemote(origin, renamed.remote).catch(() => false);
            await baseConnectionSettings?.renameRemote(origin, renamed.remote).catch(() => false);
            void gitPanel?.refresh();
            return 'renamed';
        };
        /** Renames the open folder on the device with Desktop's OS dialog (#681). */
        const renameDeviceFolder = async (rename: DesktopProjectFolderRename, name: string): Promise<DeviceFolderRenameOutcome> => {
            const directory = folder.directory;
            if (!directory) return 'failed';
            if (directory.name === name) return 'unchanged';
            // Saving after the rename would write to the old folder, which no longer resolves.
            if (environment.isProjectDirty() || getDocumentWorkspace(vm).fileEdits().some(file => file.directory === directory))
                return 'unsaved';
            const result = await rename.rename(directory.name, name);
            if (!('reason' in result)) return 'renamed';
            return result.reason === 'invalid' ? 'failed' : result.reason;
        };
        // A title the person committed in the menu bar renames the folder and the GitHub repository where it can, and
        // says what it cannot (#679, #681).
        const stopTitleWatch = followProjectTitleCommits(document, {
            readTitle: environment.getTitle,
            onCommit(title) {
                const directory = folder.directory;
                const language = document.documentElement.lang || locale;
                const repository = gitPanel?.getCommitRepository?.();
                const deviceRename = environment.desktop?.projectFolderRename;
                void reflectProjectTitle({document, locale: language, title, saveName: projectSaveName(vm),
                    location: folder.location ?? 'none',
                    gitBound: Boolean(repository),
                    renameBrowserFolder: async name => {await folder.renameCurrentBrowserFolder(name);},
                    ...repository && connectionSettings && {repository: () => projectRepository(repository.root)},
                    openUrl: url => {view.open(url, '_blank', 'noopener,noreferrer');},
                    ...deviceRename && {
                        renameDeviceFolder: (name: string) => renameDeviceFolder(deviceRename, name),
                        reopenDeviceFolder: () => {void projectFolderActions(vm, language)?.open();}
                    },
                    setSaveName: name => setProjectSaveName(vm, name),
                    notify: (text, action, onDismiss) => showNotice(document, text, {locale: language, action, onDismiss}),
                    current: () => folder.directory === directory}).catch(() => {});
            }
        });
        let author: GitAuthor | undefined;
        if (localGit) void readAuthor().then(value => {author = value;});
        if (!localGit) return {...folder, dispose() {
            stopAssetPublication?.();
            stopTitleWatch();
            if (folders.get(vm)?.folder === folder) folders.delete(vm);
            folder.dispose();
        }};
        const workspace = getDocumentWorkspace(vm);
        const dirtyFiles = () => workspace.fileEdits().filter(file => file.directory === folder.directory);
        pair = connectionSettings && createPairProgrammingIntegration({
            vm, document, locale,
            accounts: accountConnections!,
            getRepository: () => gitPanel?.getCommitRepository?.(),
            inspect: inspectPairRepository, outgoing: readOutgoingCommits, hasCommit: hasPairCommit,
            showCommit: oid => gitPanel?.showCommit(oid, document.documentElement.lang || locale),
            getSession: connectionSettings.getSession,
            async commitForHandoff(attribution) {
                const port = saveCommitWorkflows().commit;
                if (!port) throw new Error('GIT_UNAVAILABLE');
                const prepared = await port.prepare(environment.isCurrent, attribution);
                if (!prepared) throw new Error('cancelled');
                const job = await prepared.enqueue(attribution.message), result = await port.run(job.id);
                if (result.status !== 'completed') throw new Error(result.error ?? 'commit');
            },
            async switchBranch(name) {
                const repository = gitPanel?.getCommitRepository?.();
                if (!repository || host.isProjectDirty() || host.isRunning() || dirtyFiles().length) throw new Error('changed');
                const guard = () => {if (!repository.current()) throw new Error('changed');};
                guard();
                const result = await gitPanel?.switchBranch(name);
                if (!result?.done) throw new Error('changed');
            }
        });
        const reloadProject: import('@kubohiroya/turbowarp-plus-editor-git').GitHost['openProject'] = async (directory, confirmReplace) => {
            const active = folder.directory;
            if (!active || !await active.isSameEntry(directory) || folder.directory !== active) return 'cancelled';
            return await folder.openDirectory(active, confirmReplace, folder.root) === 'opened' ? 'opened' : 'cancelled';
        };
        gitPanel = mountGitPanel({vm: host.vm, document, host: {
            connectionSettings,
            collaboration: pair && {...pair.collaboration, accountAuthor},
            pullRequestPublication: () => connectionSettings?.getView().mode === 'desktop' ?
                desktopPublication : cloudflarePublication,
            // Stage and commit with the repository's own Git identity (#318).
            localWrite: {author: () => author},
            ...browserFolders && {chooseRoot: browserFolders.choose},
            // Git is set up by opening a folder, with the File menu's own commands; the panel no longer chooses a repository.
            openFolder: language => (!environment.desktop && openProjectInNewTab(vm, {kind: 'command', command: 'folder'})) ||
                projectFolderActions(vm, language)?.open(),
            ...folder.browserProjects && {openBrowserFolder: (language: string) =>
                openProjectInNewTab(vm, {kind: 'command', command: 'browser-folder'}) || projectFolderActions(vm, language)?.openBrowser?.()},
            deviceFolders: typeof view.showDirectoryPicker === 'function',
            ...{gitSetup},
            renderReviewBlock,
            // A folder that is not a project shows project-folder's own dialog; the panel hears that nothing opened.
            openProject: async (directory, confirmReplace) =>
                !environment.desktop && openProjectInNewTab(vm, {kind: 'folder', directory}) ? 'cancelled' :
                    await folder.openDirectory(directory, confirmReplace) === 'opened' ? 'opened' : 'cancelled',
            ...{reloadProject},
            projectDirectory: () => folder.directory,
            repositoryName: async root => (await folder.browserProjects?.find(root))?.title,
            ...hasProjectVersionValidator() && {
                restoreProjectVersions: gitRestoreVersion,
                shareMergePlans: environment.desktop?.mergePlanShare,
                validateProjectVersion,
                async runMergePlanTests(files, signal) {
                    return runSavedGenerationTests(document, await packProjectVersion(files), signal);
                },
                async previewProjectVersion({oid, files, title, guard, playtest, observe}) {
                    const archive = playtest?.blocking.length ? new ArrayBuffer(0) : await packProjectVersion(files);
                    guard?.();
                    openProjectVersionPreview(document, oid, archive, locale, title, playtest, observe);
                },
                async editProjectVersion({title, files, guard, save}) {
                    const archive = await packProjectVersion(files);
                    guard();
                    return openProjectVersionEditor(document, archive, locale, title, edits => {
                        guard();
                        return save(edits);
                    });
                }
            },
            unsavedProjectPaths() {
                const paths = host.isProjectDirty() ? folder.unsavedPaths() : new Set<string>();
                return paths && new Set([...paths, ...dirtyFiles().map(file => file.path)]);
            },
            readUnsavedProjectFile(path) {
                const edit = dirtyFiles().find(file => file.path === path);
                return edit ? edit.readUnsaved?.() : host.isProjectDirty() ? folder.readUnsavedFile(path) : undefined;
            },
            subscribeProjectEdits(listener) {
                const stopProject = folder.subscribeEdits(listener);
                const stopFiles = workspace.subscribeSave(listener);
                return () => {stopProject(); stopFiles();};
            },
            async saveProjectFiles() {
                const directory = folder.directory;
                await flushPendingSurfaceEdits();
                if (directory !== folder.directory) throw new Error('Project folder changed');
                if (host.isProjectDirty()) await folder.save();
                for (const file of dirtyFiles()) {
                    if (directory !== folder.directory) throw new Error('Project folder changed');
                    await file.save();
                    if (file.isDirty()) throw new Error('A file still has unsaved changes');
                }
            },
            // A transient tab beside the code, as the YAML documents open; the folder handle cannot outlive a reload.
            openPanel: request => workspace.open({...request, transient: true}),
            // The same route as project search, so the code opens where people already work.
            openTargetCode(targetId) {
                const navigation = connectionFor(vm.runtime as unknown as Parameters<typeof connectionFor>[0]).navigation;
                if (!navigation || !activateTargetView(navigation, targetId, 0)) vm.setEditingTarget(targetId);
            },
            getWorkspace: async () => (await host.getBlockly()).getMainWorkspace() as never,
            isProjectDirty: () => host.isProjectDirty() || dirtyFiles().length > 0,
            isProjectRunning: host.isRunning,
            subscribe(listener) {
                const loaded = () => listener('loaded');
                const unsubscribe = host.subscribe(() => listener('changed'));
                const stopFiles = workspace.subscribeSave(() => listener('changed'));
                let directory = folder.directory;
                const unfollow = followProjectFolder(vm, (_folder, next) => {
                    if (next === directory) return;
                    directory = next;
                    listener('folder');
                });
                vm.runtime.on('PROJECT_LOADED', loaded);
                return () => {unfollow(); unsubscribe(); stopFiles(); vm.runtime.off('PROJECT_LOADED', loaded);};
            }
        }});
        const stopPairWatch = pair?.controller.subscribe(() => {void gitPanel?.refresh();});
        // One repository holds one project: an opened folder with `.git` binds the Git panel to that repository, any other
        // folder unbinds it. `root` is the folder the user chose, which may hold the project in `project/`.
        let gitProject = false;
        let boundDirectory: FileSystemDirectoryHandle | null | undefined;
        const unfollowBinding = followProjectFolder(vm, (_folder, directory, root) => {
            if (directory === boundDirectory) return;
            boundDirectory = directory;
            const candidate = root ?? directory;
            void (async () => {
                const savedProject = candidate && await folder.browserProjects?.find(candidate).catch(() => null);
                if (!environment.isCurrent() || boundDirectory !== directory) return;
                if (savedProject) environment.setTitle(savedProject.title);
                const repository = candidate && await hasGitDirectory(candidate) ? candidate : null;
                if (boundDirectory !== directory) return;
                gitProject = !!repository && !!directory;
                if (repository && directory) {
                    gitPanel?.open(locale, true);
                    const accepted = await gitPanel?.selectRepository?.(repository, directory);
                    if (!disposed && boundDirectory === directory && accepted) ensureProjectTab();
                } else gitPanel?.clearRepository?.();
                // Also without a repository, so that the pair panel leaves the folder that was closed.
                // Another Git command may still be changing the folder. The pair panel, a commit and a push read it again.
                await pair?.restore().catch(error => {console.warn('Could not restore the pair work', error);});
            })();
        });
        let disposed = false;
        let scheduled = false;
        const ensureProjectTab = () => {
            if (scheduled || !gitProject) return;
            scheduled = true;
            queueMicrotask(() => {
                scheduled = false;
                if (!disposed && gitProject) gitPanel?.open(locale, true);
            });
        };
        const stopProjectTab = workspace.subscribeSave(ensureProjectTab);
        ensureProjectTab();
        return {...folder, dispose() {
            stopAssetPublication?.();
            disposed = true;
            stopTitleWatch();
            stopProjectTab();
            if (folders.get(vm)?.folder === folder) folders.delete(vm);
            unfollowBinding();
            gitPanel?.dispose();
            stopPairWatch?.();
            pair?.dispose();
            folder.dispose();
        }};
    }


    return {attachProjectFolder, projectFolderWorkflows, projectFolderOpenRemote, projectFolderDirectory};
}
