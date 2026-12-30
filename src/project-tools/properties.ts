// SPDX-License-Identifier: MPL-2.0
import JSZip from '@turbowarp/jszip';
import {beginProjectLoad} from '../project-load-progress.js';
import {isValidSaveName} from '../project-file-dialogs.js';
import {readProjectSb3Format} from './format.js';
import type {ProjectSb3Format} from './format.js';
import {PROJECT_INFO_KEY} from './project-info-key.js';

export interface ProjectArchive {
    readonly project: Record<string, unknown>;
    readonly projectBytes: number;
}
export interface ProjectPropertiesPorts {
    beginProjectArchiveRead(vm: object, input: unknown): {read: {original?: ProjectArchive}; invoke<T>(run: () => T): T} | undefined;
    withProjectSerialization?<T>(vm: object, options: {includeUnusedExtensions: boolean}, run: () => T): T;
    projectSerializationOptions(vm: object): {preview?: boolean; title?: string; deferCommit?(commit: () => void): void} | undefined;
}
export {PROJECT_INFO_KEY};
// `saveName` names the project's folder or repository where the title cannot (#679); empty means none yet.
const fields = ['title', 'description', 'author', 'contact', 'saveName'];
// Keep the original layout's opt-out flags separate from explicit new-layout grants.
const stageFlags = ['lockSpriteDragWhileRunning', 'lockSpriteSelectionWhileRunning',
    'allowSpriteDragWhileRunning', 'allowSpriteSelectionWhileRunning'] as const;
const empty = () => ({schemaVersion: 1, title: '', description: '', author: '', contact: '', saveName: '',
    createdAt: null, updatedAt: null});
const clone = value => JSON.parse(JSON.stringify(value));
const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
const maxInfoBytes = 32 * 1024 * 1024;
const projectInfo = project => {
    const value = project?.[PROJECT_INFO_KEY];
    return value && typeof value === 'object' && !Array.isArray(value) ? clone(value) : null;
};
const archiveProject = (archive?: ProjectArchive) =>
    archive && archive.projectBytes <= maxInfoBytes ? archive.project : null;
const normalize = value => ({...empty(), ...value,
    ...Object.fromEntries(fields.map(key => [key, typeof value?.[key] === 'string' ? value[key] : ''])),
    createdAt: validDate(value?.createdAt), updatedAt: validDate(value?.updatedAt)});

/** Keep a new repository's chosen title in the saved project, including projects from ordinary SB3s. */
export function withProjectFolderTitle(files: ReadonlyMap<string, Uint8Array>, title: string) {
    const path = 'project.source.json';
    const project = JSON.parse(new TextDecoder().decode(files.get(path)));
    const existing = projectInfo(project);
    if (existing && existing.schemaVersion !== 1) return files;
    if (existing?.title === title) return files;
    project[PROJECT_INFO_KEY] = {...normalize(existing), title};
    return new Map(files).set(path, new TextEncoder().encode(JSON.stringify(project, null, 2) + '\n'));
}

/** Read the original metadata snapshot; the VM and Loader still own admission. */
export async function readPropertiesProject(input) {
    try {
        let project;
        if (typeof input === 'string') project = JSON.parse(input);
        else if (input && typeof input === 'object' && !ArrayBuffer.isView(input) &&
            !(input instanceof ArrayBuffer) && !(typeof Blob !== 'undefined' && input instanceof Blob)) project = input;
        else {
            const bytes = typeof Blob !== 'undefined' && input instanceof Blob ? await input.arrayBuffer() : input;
            const array = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) :
                new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const prefix = new TextDecoder().decode(array.subarray(0, 64)).trimStart();
            if (prefix.startsWith('{')) return readPropertiesProject(JSON.parse(new TextDecoder().decode(array)));
            // Old .sb/.sb2 inputs are left entirely to the VM.
            const zip = await JSZip.loadAsync(bytes);
            const file = zip.file('project.json');
            if (!file || (file as typeof file & {_data?: {uncompressedSize?: number}})._data?.uncompressedSize > maxInfoBytes) return null;
            project = JSON.parse(await file.async('string'));
        }
        return project;
    } catch (error) { return null; }
}

/** Longer projects are serialized every time instead of being kept in memory. */
const maxRememberedJson = 16_000_000;
/**
 * Install after the extension persistence bridge and release before it. Serialization reads the
 * latest native title; only completed whole-project exports advance the modification date.
 */
interface ProjectState {
    isNew?(): boolean;
    getTitle?(): string;
    setTitle?(title: string): void;
}
interface LoadState {
    phase: string;
    sequence: number;
    title?: string;
    code?: string;
    message?: string;
}
export function createProjectProperties({beginProjectArchiveRead, projectSerializationOptions, withProjectSerialization}: ProjectPropertiesPorts) {
return function installProjectProperties(vm, {
    projectState = {}, now = () => new Date().toISOString(), metadataEnabled = true, runProjectLoad, shareArchives = false
}: {projectState?: ProjectState; now?: () => string; metadataEnabled?: boolean;
    runProjectLoad?: <T>(run: () => Promise<T>) => Promise<T>; shareArchives?: boolean} = {}) {
    // Diagnostics observes loads even when metadata editing and serialization are disabled.
    const names = ['loadProject', ...(metadataEnabled ?
        ['toJSON', 'saveProjectSb3', 'saveProjectSb3Stream', 'saveProjectSb3DontZip'] : [])];
    const originals = Object.fromEntries(names.filter(name => typeof vm[name] === 'function').map(name => [name, vm[name]]));
    const descriptors = Object.fromEntries(Object.keys(originals).map(name => [name, Object.getOwnPropertyDescriptor(vm, name)]));
    let info = null;
    let baseline = null;
    let format = readProjectSb3Format(null);
    let loading = 0;
    let generation = 0;
    let transaction = null;
    let serialized: {raw: string; properties: string; result: string} | null = null;
    let saveSerial = 0;
    let lastCommittedSave = 0;
    let disposed = false;
    let loadQueue = Promise.resolve();
    let loadState: LoadState = {phase: 'idle', sequence: 0};
    const listeners = new Set<() => void>();
    const notify = () => {
        // Presentation subscribers cannot change the result of loading or saving a project.
        for (const listener of listeners) { try { listener(); } catch (error) { /* Keep the project lifecycle intact. */ } }
    };
    const current = () => {
        const value = normalize(info);
        value.title = projectSerializationOptions(vm)?.title ?? projectState.getTitle?.() ?? value.title;
        return value;
    };
    const enabled = (key: typeof stageFlags[number]) => info?.schemaVersion === 1 && info[key] === true;
    const serialize = (value, args = []) => {
        const run = () => originals.toJSON.apply(vm, args);
        return withProjectSerialization && value?.schemaVersion === 1 && typeof value.includeUnusedExtensions === 'boolean' ?
            withProjectSerialization(vm, {includeUnusedExtensions: value.includeUnusedExtensions}, run) : run();
    };
    const fingerprint = () => {
        const json = JSON.parse(serialize(info));
        delete json[PROJECT_INFO_KEY];
        delete json.meta;
        const value = current();
        return JSON.stringify([json, fields.map(key => value[key]), value.sb3Format, value.includeUnusedExtensions, stageFlags.map(enabled)]);
    };
    const commit = receipt => {
        if (disposed || receipt.generation !== generation || receipt.serial < lastCommittedSave) return;
        lastCommittedSave = receipt.serial;
        // Applying properties or editing blocks during compression must remain unsaved.
        if (JSON.stringify(info) === receipt.previous || receipt.fingerprint === fingerprint()) info = receipt.info;
        baseline = receipt.fingerprint;
        notify();
    };
    const save = (original, args, stream = false) => {
        if (loading) throw new Error('Wait for project loading to finish before saving');
        const options = projectSerializationOptions(vm);
        if (options?.preview) return original.apply(vm, args);
        const print = fingerprint();
        const value = info?.schemaVersion === 1 ? current() : info;
        const receipt = {generation, serial: ++saveSerial, fingerprint: print, previous: JSON.stringify(info),
            info: value ? {...value} : null};
        if (receipt.info?.schemaVersion === 1 && print !== baseline) receipt.info.updatedAt = now();
        transaction = receipt;
        let result;
        try { result = original.apply(vm, args); } finally { transaction = null; }
        if (options?.deferCommit) {
            options.deferCommit(() => commit(receipt));
        } else if (stream) {
            result.on('end', () => commit(receipt));
        } else if (result && typeof result.then === 'function') {
            return result.then(output => { commit(receipt); return output; });
        } else commit(receipt);
        return result;
    };
    const wrappers = {
        loadProject(input, ...args) {
            if (disposed) return Promise.reject(new Error('Project properties were disposed'));
            loading++;
            const progress = beginProjectLoad(vm, input);
            const archive = shareArchives ? beginProjectArchiveRead(vm, input) : undefined;
            const isNew = projectState.isNew?.() === true;
            // The authoring controller identifies its own load in the synchronous start callback.
            // Metadata reading must not defer that callback beyond the caller's ownership scope.
            let nativeLoad;
            const load = () => originals.loadProject.call(vm, input, ...args);
            const invoke = () => archive ? archive.invoke(load) : load();
            try { nativeLoad = progress ? progress.invoke(invoke) : invoke(); }
            catch (error) { nativeLoad = Promise.reject(error); }
            const settled = Promise.resolve(nativeLoad).then(value => ({value}), error => ({error, failed: true}));
            const run = async () => {
                if (disposed) throw new Error('Project properties were disposed');
                const sequence = ++generation;
                loadState = {phase: 'loading', sequence};
                notify();
                let loaded = !archive ? await readPropertiesProject(input) : null;
                try {
                    if (disposed) throw new Error('Project properties were disposed');
                    const outcome = await settled;
                    if (archive) {
                        if (archive.read.original) loaded = archiveProject(archive.read.original);
                        else if (!('failed' in outcome)) loaded = await readPropertiesProject(input);
                    }
                    if ('failed' in outcome) throw outcome.error;
                    const result = outcome.value;
                    if (disposed) return result;
                    if (metadataEnabled) {
                        info = projectInfo(loaded) || (isNew ? {...empty(), createdAt: now()} : null);
                        if (isNew && info?.schemaVersion === 1 && typeof info.includeUnusedExtensions !== 'boolean') {
                            info.includeUnusedExtensions = false;
                        }
                        if (info?.schemaVersion === 1 && info.title) projectState.setTitle?.(info.title);
                        baseline = fingerprint();
                    }
                    format = readProjectSb3Format(loaded);
                    loadState = {phase: 'loaded', sequence};
                    notify();
                    return result;
                } catch (error) {
                    loadState = {phase: 'failed', sequence, title: projectInfo(loaded)?.title,
                        code: error.code, message: error.message || String(error)};
                    notify();
                    throw error;
                }
            };
            const result = loadQueue.then(() => runProjectLoad ? runProjectLoad(run) : run());
            loadQueue = result.catch(() => {});
            return result.finally(() => {
                loading--;
                progress?.finish();
            });
        },
        toJSON(...args) {
            if (args[0]) return originals.toJSON.apply(vm, args);
            const value = transaction ? transaction.info : info?.schemaVersion === 1 ? current() : info;
            const raw = serialize(value, args);
            if (!value) return raw;
            // Converting a document serializes an unchanged project many times in a row.
            const properties = JSON.stringify(value);
            if (serialized?.raw === raw && serialized.properties === properties) return serialized.result;
            const result = JSON.stringify({...JSON.parse(raw), [PROJECT_INFO_KEY]: value});
            serialized = raw.length <= maxRememberedJson ? {raw, properties, result} : null;
            return result;
        },
        saveProjectSb3(...args) { return save(originals.saveProjectSb3, args); },
        saveProjectSb3Stream(...args) { return save(originals.saveProjectSb3Stream, args, true); },
        saveProjectSb3DontZip(...args) { return save(originals.saveProjectSb3DontZip, args); }
    };
    for (const name of Object.keys(originals)) vm[name] = wrappers[name];
    const apply = (draft, sb3Format?: ProjectSb3Format) => {
        if (!metadataEnabled || disposed || loading || (info && info.schemaVersion !== 1)) {
            throw new Error('Project properties are not editable');
        }
        const previous = current();
        const next = {...previous, ...Object.fromEntries(fields.map(key =>
            [key, String(draft[key] ?? previous[key])]))};
        next.title = next.title.slice(0, 100);
        next.author = next.author.trim(); next.contact = next.contact.trim(); next.saveName = next.saveName.trim();
        if (next.saveName && !isValidSaveName(next.saveName)) {
            throw Object.assign(new Error('The save name is not valid'), {code: 'INVALID_SAVE_NAME'});
        }
        const formatChanged = sb3Format !== undefined && sb3Format !== previous.sb3Format;
        const metadataChanged = fields.some(key => next[key] !== previous[key]);
        const changedFlags = stageFlags.filter(key => typeof draft[key] === 'boolean' && draft[key] !== enabled(key));
        const inclusionChanged = typeof draft.includeUnusedExtensions === 'boolean' &&
            draft.includeUnusedExtensions !== previous.includeUnusedExtensions;
        if (!formatChanged && !metadataChanged && !changedFlags.length && !inclusionChanged) return false;
        if (inclusionChanged) next.includeUnusedExtensions = draft.includeUnusedExtensions;
        for (const key of changedFlags) {
            if (draft[key]) next[key] = true;
            else delete next[key];
        }
        if (formatChanged) {
            next.sb3Format = sb3Format;
            format = {...format, format: sb3Format, source: 'explicit'};
        }
        info = next;
        if (metadataChanged) projectState.setTitle?.(next.title);
        vm.runtime?.emitProjectChanged?.();
        notify();
        return true;
    };
    return {
        snapshot: () => ({...current(), ...Object.fromEntries(stageFlags.map(key => [key, enabled(key)])),
            readOnly: Boolean(info && info.schemaVersion !== 1), loading: loading > 0}),
        spriteDragLocked: (newLayout = false) => newLayout ?
            !enabled('allowSpriteDragWhileRunning') : enabled('lockSpriteDragWhileRunning'),
        spriteSelectionLocked: (newLayout = false) => newLayout ?
            !enabled('allowSpriteSelectionWhileRunning') : enabled('lockSpriteSelectionWhileRunning'),
        projectFormat: () => format.format,
        projectFormatStatus: () => format,
        explicitProjectFormat(): ProjectSb3Format | undefined {
            const value = info?.schemaVersion === 1 ? info.sb3Format : undefined;
            return value === 'standard' || value === 'plus' ? value : undefined;
        },
        captureFileSave<T>(createArchive: () => T): T { return save(createArchive, []); },
        setNewProjectFormat: (sb3Format: ProjectSb3Format) => { apply({}, sb3Format); },
        loadState: () => ({...loadState}),
        subscribe (listener) { listeners.add(listener); return () => listeners.delete(listener); },
        loadedTitle: () => info?.schemaVersion === 1 && typeof info.title === 'string' && info.title ? info.title : undefined,
        restoreTitle () { const title = this.loadedTitle(); if (title !== undefined) projectState.setTitle?.(title); },
        apply,
        dispose () {
            disposed = true;
            generation++;
            listeners.clear();
            for (const [name, original] of Object.entries(originals)) {
                if (vm[name] !== wrappers[name]) continue;
                if (descriptors[name]) Object.defineProperty(vm, name, {...descriptors[name], value: original});
                else delete vm[name];
            }
        }
    };
}

}
