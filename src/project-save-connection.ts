// SPDX-License-Identifier: MPL-2.0
import {withWaitCursor} from './busy-cursor.js';
import type {ProjectFileStorage} from './project-file-dialogs.js';

type SaveRun = () => unknown;
type SerializeRun = (run: SaveRun) => any;

export type ProjectSaveTarget = {kind: 'download'; filename: string} | {kind: 'handle'; handle: FileSystemFileHandle};

/** What a preparation hands back: the project it checked, how to write it, and what to do once it is written. */
export interface PreparedProjectSave {
    assertCurrent(): void;
    serialize?: SerializeRun;
    commit(): void;
}

interface ProjectSaveVM {
    runtime: {getTargetForStage(): unknown};
    on(event: string, listener: () => void): unknown;
    removeListener(event: string, listener: () => void): unknown;
}

/** One write to a file: where the project comes from, and what follows a written file. */
export interface ProjectSaveWrite {
    openStream(): any;
    finish(): void;
}

/** The part of the GUI's save component the connection works with. */
export interface ProjectSaveComponent {
    props: {
        vm: ProjectSaveVM;
        canSaveProject: boolean;
        projectFilename: string;
        fileHandle?: FileSystemFileHandle | null;
        saveProjectSb3(): Promise<Blob>;
        saveProjectSb3Stream(): any;
        showSaveFilePicker?(options: object): Promise<FileSystemFileHandle>;
        onSetFileHandle(handle: FileSystemFileHandle | null): void;
        onSetProjectTitle(title: string): void;
        onShowSaveSuccessAlert(): void;
    };
    startedSaving(): void;
    finishedSaving(): void;
    handleSaveError(error: unknown): void;
    /** The GUI's own stream to a file. It opens the handle, and asks `save` for the project. */
    saveToHandle(handle: {createWritable(): Promise<unknown>}, save: ProjectSaveWrite): Promise<void>;
}

export interface ProjectSavePorts {
    document?: Document;
    /** Check the project before its file is opened. The fourth argument names where the project goes. */
    prepare?(vm: any, serialize: SerializeRun, current: () => boolean, target: ProjectSaveTarget):
        Promise<PreparedProjectSave | undefined> | PreparedProjectSave | undefined;
    /** Take over the save shortcut. Without it the GUI's own shortcut stays. */
    saveFromMenu?(vm: any, storage: ProjectFileStorage, promptForTarget: boolean): void;
}

const direct: SerializeRun = run => run();
const assertCurrent = (current: () => boolean) => {
    if (!current()) throw new DOMException('The project changed', 'AbortError');
};

/**
 * Connect the GUI's project save component to the host. The GUI keeps its file picker and its stream to the file;
 * this prepares each save before a file is opened, stops when the project was replaced meanwhile, leaves the
 * project marked as changed when it was edited while saving, and discards a file that could not be completed.
 */
export function connectProjectSave(component: ProjectSaveComponent, downloadBlob: (filename: string, content: Blob) => void,
    {document = globalThis.document, prepare, saveFromMenu}: ProjectSavePorts = {}) {
    // Save the project that is open now, and mark it saved only if nobody edited it meanwhile.
    const saveOpenProject = async (save: (current: () => boolean, finish: () => void) => Promise<void>) => {
        const {vm} = component.props;
        const stage = vm.runtime.getTargetForStage();
        const current = () => component.props.vm === vm && vm.runtime.getTargetForStage() === stage;
        let edited = false;
        const changed = () => { edited = true; };
        vm.on('PROJECT_CHANGED', changed);
        try {
            await save(current, () => {
                if (!current()) return;
                if (edited) component.props.onShowSaveSuccessAlert();
                else component.finishedSaving();
            });
        } catch (error) {
            component.handleSaveError(error);
        } finally {
            vm.removeListener('PROJECT_CHANGED', changed);
        }
    };

    const download = (filename: string, serialize: SerializeRun, current: () => boolean, useProjectFormat = true) =>
        withWaitCursor([document], async () => {
            const prepared = useProjectFormat ?
                await prepare?.(component.props.vm, serialize, current, {kind: 'download', filename}) : undefined;
            assertCurrent(current);
            component.startedSaving();
            const content = await (prepared?.serialize ?? serialize)(() => component.props.saveProjectSb3());
            prepared?.assertCurrent();
            assertCurrent(current);
            downloadBlob(filename, content);
            prepared?.commit();
        });

    const write = async (handle: FileSystemFileHandle, serialize: SerializeRun = direct,
        finish = () => component.finishedSaving(), current = () => true, useProjectFormat = true) => {
        if (!component.props.canSaveProject) return;
        const prepared = useProjectFormat && prepare ? await withWaitCursor([document], () =>
            prepare(component.props.vm, serialize, current, {kind: 'handle', handle})) : undefined;
        assertCurrent(current);
        prepared?.assertCurrent();
        // Opening the file may ask for permission, so the wait cursor starts with the first write to it.
        const writable = await handle.createWritable();
        const guarded = {
            write: (chunk: FileSystemWriteChunkType) => writable.write(chunk),
            abort: () => writable.abort(),
            async close() {
                assertCurrent(current);
                prepared?.assertCurrent();
                await writable.close();
            }
        };
        try {
            await withWaitCursor([document], () => component.saveToHandle({createWritable: async () => guarded}, {
                openStream: () => (prepared?.serialize ?? serialize)(() => component.props.saveProjectSb3Stream()),
                finish() {
                    prepared?.commit();
                    finish();
                }
            }));
        } catch (error) {
            await writable.abort().catch(() => {});
            throw error;
        }
    };

    const storage = (): ProjectFileStorage => {
        const {canSaveProject, projectFilename, fileHandle, showSaveFilePicker} = component.props;
        return {
            canSave: canSaveProject,
            filename: projectFilename,
            overwrite: fileHandle ? () => saveOpenProject((current, finish) =>
                write(component.props.fileHandle, direct, finish, current)) : undefined,
            pick: showSaveFilePicker ? filename => component.props.showSaveFilePicker({
                suggestedName: filename,
                types: [{description: 'Scratch 3 Project', accept: {'application/octet-stream': '.sb3'}}],
                excludeAcceptAllOption: true
            }) : undefined,
            write: (handle, serialize, current, useProjectFormat) =>
                write(handle, serialize, () => {}, current, useProjectFormat),
            download,
            // Save a Copy leaves the project's file, title and unsaved state alone; only the save indicator ends.
            copied: () => component.props.onShowSaveSuccessAlert(),
            finish(handle, title, unchanged) {
                component.props.onSetFileHandle(handle);
                component.props.onSetProjectTitle(title);
                if (unchanged) component.finishedSaving();
                else component.props.onShowSaveSuccessAlert();
            },
            fail: error => component.handleSaveError(error)
        };
    };

    return {
        downloadProject: () => saveOpenProject(async (current, finish) => {
            await download(component.props.projectFilename, direct, current);
            finish();
        }),
        saveToHandle: (handle: FileSystemFileHandle) => write(handle),
        /** What the component hands to the menus that render it. */
        menuProps() {
            const projectFileStorage = storage();
            return {projectFileStorage, ...(saveFromMenu && {
                smartSave: (event?: unknown) => saveFromMenu(component.props.vm, projectFileStorage, Boolean(event))
            })};
        }
    };
}
