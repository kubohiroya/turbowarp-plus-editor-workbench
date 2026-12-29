// SPDX-License-Identifier: MPL-2.0
import {withWaitCursor} from './busy-cursor.js';
import {watchEditsSinceSave} from './edits-since-save.js';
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
    _saveProjectZip?(...args: unknown[]): {file(name: string): {async(type: 'string'): Promise<string>} | null};
    on(event: string, listener: () => void): unknown;
    removeListener(event: string, listener: () => void): unknown;
    saveProjectSb3?(): Promise<Blob>;
    saveProjectSb3Stream?(): any;
}

/** The part of the GUI's save component the connection works with. */
export interface ProjectSaveComponent {
    props: {
        vm: ProjectSaveVM;
        canSaveProject: boolean;
        projectFilename: string;
        fileHandle?: FileSystemFileHandle | null;
        /** GUIs before TurboWarp's change hand these over beside the VM; later ones call the VM's own. */
        saveProjectSb3?(): Promise<Blob>;
        saveProjectSb3Stream?(): any;
        showSaveFilePicker?(options: object): Promise<FileSystemFileHandle>;
        onSetFileHandle(handle: FileSystemFileHandle | null): void;
        onSetProjectTitle(title: string): void;
        onShowSaveSuccessAlert(): void;
    };
    startedSaving(): void;
    finishedSaving(): void;
    handleSaveError(error: unknown): void;
    /** The GUI's own stream to a file. It opens the handle, streams the project and calls `finishedSaving`. */
    saveToHandle(handle: {createWritable(): Promise<unknown>}): Promise<void>;
}

export interface ProjectSavePorts {
    document?: Document;
    /** Check the project before its file is opened. The fourth argument names where the project goes. */
    prepare?(vm: any, serialize: SerializeRun, current: () => boolean, target: ProjectSaveTarget):
        Promise<PreparedProjectSave | undefined> | PreparedProjectSave | undefined;
    /** Take over the save shortcut. Without it the GUI's own shortcut stays. */
    saveFromMenu?(vm: any, storage: ProjectFileStorage, promptForTarget: boolean): void;
    /** Called once a file is written or downloaded, with the project JSON it holds. It cannot fail the save. */
    saved?(vm: any, projectJson: Promise<string>): void;
}

/**
 * Runs a save and keeps the project JSON of the ZIP it makes. The VM makes the ZIP synchronously in each save, so this
 * sees the file as every other part of the host left it.
 */
function readProjectJson<T>(vm: ProjectSaveVM, run: () => T, keep: (json: Promise<string>) => void): T {
    const makeZip = vm._saveProjectZip;
    if (!makeZip) return run();
    const own = Object.getOwnPropertyDescriptor(vm, '_saveProjectZip');
    Object.defineProperty(vm, '_saveProjectZip', {configurable: true, writable: true, value: function (...args: unknown[]) {
        const zip = makeZip.apply(this, args);
        try {
            const json = zip.file('project.json')?.async('string');
            // A save that fails later leaves this unread.
            json?.catch(() => {});
            if (json) keep(json);
        } catch { /* The save goes on without it. */ }
        return zip;
    }});
    try {
        return run();
    } finally {
        if (own) Object.defineProperty(vm, '_saveProjectZip', own);
        else Reflect.deleteProperty(vm, '_saveProjectZip');
    }
}

const direct: SerializeRun = run => run();
const assertCurrent = (current: () => boolean) => {
    if (!current()) throw new DOMException('The project changed', 'AbortError');
};

const saveBlob = ({saveProjectSb3, vm}: ProjectSaveComponent['props']) =>
    saveProjectSb3 ? saveProjectSb3() : vm.saveProjectSb3();
const openProjectStream = ({saveProjectSb3Stream, vm}: ProjectSaveComponent['props']) =>
    saveProjectSb3Stream ? saveProjectSb3Stream() : vm.saveProjectSb3Stream();

/**
 * The component as the GUI's own `saveToHandle` sees it for one write: the project comes from `openStream`, and
 * `finish` follows a written file. The GUI's method needs no change for this. It reads the stream from its props
 * or from its VM, and its `hostSave` is hidden so that it writes the file instead of asking the host again.
 */
const componentForWrite = (component: ProjectSaveComponent, openStream: () => any, finish: () => void): ProjectSaveComponent =>
    Object.create(component, {
        props: {value: {...component.props, saveProjectSb3Stream: openStream,
            vm: Object.create(component.props.vm ?? null, {saveProjectSb3Stream: {value: openStream}})}},
        hostSave: {value: undefined},
        finishedSaving: {value: finish}
    });

/**
 * Connect the GUI's project save component to the host. The GUI keeps its file picker and its stream to the file;
 * this prepares each save before a file is opened, stops when the project was replaced meanwhile, leaves the
 * project marked as changed when it was edited after it was read for the file, and discards a file that could not be completed.
 */
export function connectProjectSave(component: ProjectSaveComponent, downloadBlob: (filename: string, content: Blob) => void,
    {document = globalThis.document, prepare, saveFromMenu, saved}: ProjectSavePorts = {}) {
    /** One save's project JSON: `read` runs the save, `written` hands the JSON on once the file is complete. */
    const reportSaved = () => {
        const {vm} = component.props;
        let json: Promise<string> | undefined;
        return {
            read: <T>(run: () => T): T => saved ? readProjectJson(vm, run, value => { json = value; }) : run(),
            written() {
                if (!json) return;
                try { saved!(vm, json); } catch (error) { console.warn('Could not report the saved project', error); }
            }
        };
    };
    // Save the project that is open now, and mark it saved only if nobody edited it after it was read.
    const saveOpenProject = async (save: (current: () => boolean, finish: () => void, reading: () => void) => Promise<void>) => {
        const {vm} = component.props;
        const stage = vm.runtime.getTargetForStage();
        const current = () => component.props.vm === vm && vm.runtime.getTargetForStage() === stage;
        const edits = watchEditsSinceSave(vm);
        try {
            await save(current, () => {
                if (!current()) return;
                if (edits.edited) component.props.onShowSaveSuccessAlert();
                else component.finishedSaving();
            }, edits.reading);
        } catch (error) {
            component.handleSaveError(error);
        } finally {
            edits.stop();
        }
    };

    const download = (filename: string, serialize: SerializeRun, current: () => boolean, useProjectFormat = true,
        reading = () => {}) =>
        withWaitCursor([document], async () => {
            const prepared = useProjectFormat ?
                await prepare?.(component.props.vm, serialize, current, {kind: 'download', filename}) : undefined;
            assertCurrent(current);
            component.startedSaving();
            const report = reportSaved();
            const content = await (prepared?.serialize ?? serialize)(() => {
                reading();
                return report.read(() => saveBlob(component.props));
            });
            prepared?.assertCurrent();
            assertCurrent(current);
            downloadBlob(filename, content);
            prepared?.commit();
            report.written();
        });

    const write = async (handle: FileSystemFileHandle, serialize: SerializeRun = direct,
        finish = () => component.finishedSaving(), current = () => true, useProjectFormat = true, reading = () => {}) => {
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
            const report = reportSaved();
            const target = componentForWrite(component,
                () => (prepared?.serialize ?? serialize)(() => {
                    reading();
                    return report.read(() => openProjectStream(component.props));
                }),
                () => {
                    prepared?.commit();
                    finish();
                    report.written();
                });
            await withWaitCursor([document], () => target.saveToHandle({createWritable: async () => guarded}));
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
            overwrite: fileHandle ? () => saveOpenProject((current, finish, reading) =>
                write(component.props.fileHandle, direct, finish, current, true, reading)) : undefined,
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
        downloadProject: () => saveOpenProject(async (current, finish, reading) => {
            await download(component.props.projectFilename, direct, current, true, reading);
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
