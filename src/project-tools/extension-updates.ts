// SPDX-License-Identifier: MPL-2.0
/**
 * Changing the version and the stored form of the extensions an open project uses
 * (turbowarp-plus-editor#901, stage 3).
 *
 * The rules belong to `@kubohiroya/sb3-toolchain`'s `./project-extensions`: which version a
 * request resolves to, what is checked, and how the new SB3 is written. The CLI calls the same
 * functions. The Loader's authoring controller owns the open project: it serializes the change
 * against the VM, loads the result through the Editor's usual project load (so new code is
 * approved there, never inherited from the old digest), marks the project unsaved, and restores
 * the original if anything fails. This module only connects the two and keeps the plan the person
 * saw the one that is applied.
 */
import {applyProjectExtensionUpdate, listProjectExtensions, planProjectExtensionUpdate, planProjectExtensionUpgrades}
    from '@kubohiroya/sb3-toolchain/project-extensions';
import type {LocatePublishedCode, ProjectArchive, ProjectExtension, ProjectExtensionPlan, ProjectExtensionPlanOptions,
    ProjectExtensionPlanStep, ProjectExtensionRequest, ProjectExtensionUpgrade, ProjectExtensionUpgradePlan}
    from '@kubohiroya/sb3-toolchain/project-extensions';
import {listPublishedExtensionVersions, resolvePublishedExtension} from '@kubohiroya/sb3-toolchain/web-distribution';
import {PROJECT_INFO_KEY} from './project-info-key.js';
import {discoverManifest} from '@kubohiroya/turbowarp-extension-loader';
import type {ExtensionMetadata, PreviewCatalog} from '@kubohiroya/turbowarp-extension-security-dialog';
import {matchesDigest, readCachedCode, type CachedCode, type ExtensionFile} from './extension-files.js';
import {codeMetadata, carriedMetadata, catalogMetadata} from './extension-descriptions.js';

export type {ProjectExtension, ProjectExtensionPlan, ProjectExtensionPlanStep, ProjectExtensionRequest,
    ProjectExtensionUpgrade, ProjectExtensionUpgradePlan};

/** An extension of the project, with what its own code says about it. */
export type ListedExtension = ProjectExtension & {readonly metadata?: ExtensionMetadata; readonly bytes?: number};

/** Where the code in use comes from: what the project records, or the release that published the same bytes. */
export function knownSource({source, suggestedReference: found}: ProjectExtension): ProjectExtension['source'] {
    if (source.kind !== 'unknown' || found?.basis !== 'published-code' || !found.version) return source;
    return found.package ? {kind: 'npm', package: found.package, version: found.version} :
        {kind: 'github', repository: found.reference.replace('https://github.com/', ''), tag: found.version};
}

type Resolve = NonNullable<ProjectExtensionPlanOptions['resolve']>;
type ListVersions = NonNullable<ProjectExtensionPlanOptions['listVersions']>;

/** What the person chose on the upgrade screen. */
export interface ExtensionUpgradeChoices {
    /** IDs whose header-suggested source the person confirmed. */
    confirmedSuggestions?: readonly string[];
    /**
     * IDs whose wider execution mode or new capabilities the person confirmed. They are requested,
     * not granted: the Extension Loader still asks before running the new code.
     */
    allowExecutionChange?: readonly string[];
    /** The mode the person chose, by ID, for releases that run both sandboxed and unsandboxed. */
    execution?: Readonly<Record<string, ProjectExtension['execution']>>;
    /** Plan only these IDs; by default every extension the project uses. */
    only?: readonly string[];
}

interface ZipEntry {
    dir: boolean;
    async(type: 'uint8array'): Promise<Uint8Array>;
}
interface ZipArchive {
    files: Record<string, ZipEntry>;
    file(name: string, content: Uint8Array, options?: object): unknown;
    generateAsync(options: {type: 'uint8array'; compression?: 'STORE' | 'DEFLATE'}): Promise<Uint8Array>;
}
/** The JSZip the host bundles. */
export interface ZipConstructor {
    new (): ZipArchive;
    loadAsync(input: ArrayBuffer | Uint8Array): Promise<ZipArchive>;
}

/** The part of the Loader's authoring controller this module uses. */
export interface ExtensionUpdateAuthoring {
    apply(request: unknown, options: {signal?: AbortSignal},
        prepare: (original: ArrayBuffer | Uint8Array) => Promise<{projectBytes: Uint8Array; manifest: unknown}>,
        snapshot: () => Promise<ArrayBuffer | Uint8Array>): Promise<unknown>;
}

export interface ExtensionUpdateHost {
    authoring: ExtensionUpdateAuthoring;
    /** The open project as an SB3, serialized without counting as a save. */
    snapshot(): Promise<ArrayBuffer | Uint8Array>;
    collectPendingEdits?(): Promise<void>;
    zip: ZipConstructor;
    /** Identifies the open project; a different value means another project replaced it. */
    projectKey(): unknown;
    resolve?: Resolve;
    /** Lists the stable versions a reference publishes, for `latest-compatible`. */
    listVersions?: ListVersions;
    /**
     * The address an official release published exactly this code at, for code that names no version.
     * The host compares the published bytes itself.
     */
    locatePublished?: LocatePublishedCode;
    fetch?: typeof fetch;
    /** The host's extension catalog, for the names and pictures of the extensions it lists. */
    catalog?: PreviewCatalog;
    /** What this browser keeps a copy of, by SHA-256; by default the Extension Loader's own cache. */
    cachedCode?(digests: readonly string[]): Promise<ReadonlyMap<string, CachedCode>>;
    /** IDs of the extensions this page has loaded. TurboWarp cannot unload one or load other code under its ID. */
    loadedExtensions?(): Iterable<string>;
    /**
     * Open an SB3 in a new page, leaving this one as it is. Returns false when it could not start.
     * Needed when the plan changes the code of an extension this page has loaded.
     */
    openInNewPage?(file: File): boolean;
    /** The file name, without extension, an SB3 opened in a new page is given. */
    fileName?(): string;
}

/** How `apply` delivered the change. */
export type ExtensionUpdateApplied = 'reloaded' | 'new-page';

export class ExtensionUpdateError extends Error {
    readonly code: string;
    constructor(message: string, code: string) {
        super(message);
        this.name = 'ExtensionUpdateError';
        this.code = code;
    }
}

async function readSb3(Zip: ZipConstructor, bytes: ArrayBuffer | Uint8Array) {
    const zip = await Zip.loadAsync(bytes);
    const archive: Record<string, Uint8Array> = {};
    for (const [name, entry] of Object.entries(zip.files)) {
        if (!entry.dir) archive[name] = await entry.async('uint8array');
    }
    const json = archive['project.json'];
    if (!json) throw new ExtensionUpdateError('The project has no project.json.', 'INVALID_PROJECT');
    delete archive['project.json'];
    const project = JSON.parse(new TextDecoder().decode(json)) as Record<string, unknown>;
    return {archive: archive as ProjectArchive, project};
}

async function writeSb3(Zip: ZipConstructor, archive: ProjectArchive, project: Record<string, unknown>) {
    const zip = new Zip();
    zip.file('project.json', new TextEncoder().encode(JSON.stringify(project)));
    for (const [name, content] of Object.entries(archive)) zip.file(name, content, {createFolders: false});
    return zip.generateAsync({type: 'uint8array', compression: 'DEFLATE'});
}

/** The size of the code a project holds, or that was read from its ordinary address. */
function codeSize({byteLength, url}: ProjectExtension, fetched: ReadonlyMap<string, Uint8Array>): {bytes?: number} {
    const bytes = byteLength ?? (url === undefined ? undefined : fetched.get(url)?.byteLength);
    return bytes === undefined ? {} : {bytes};
}

const sourceKey = (source: ProjectExtensionPlanStep['to']['source']) => JSON.stringify(source);
type RuntimeEndpoint = ProjectExtensionPlanStep['from'] & {
    readonly execution?: ProjectExtensionPlanStep['to']['execution'];
    readonly capabilities?: readonly string[];
    readonly dependencies?: readonly string[];
};

/** Older Toolchains omit runtime fields from parts of the plan. */
export const stepRuntime = ({execution, capabilities, dependencies}: RuntimeEndpoint) => ({execution, capabilities, dependencies});

/** What a step promises: the code, its record, stored form and execution conditions before and after. */
const stepKey = (step: ProjectExtensionPlanStep) => JSON.stringify([step.id, step.change,
    step.from.sha256, step.from.format, step.from.version ?? null, sourceKey(step.from.source), stepRuntime(step.from),
    step.to.sha256, step.to.format, step.to.version ?? null, step.to.url ?? null, sourceKey(step.to.source), stepRuntime(step.to)]);

/** Whether applying a step loads code the project did not run before, so the Loader asks again. */
export const changesCode = (step: ProjectExtensionPlanStep) => step.to.sha256 !== step.from.sha256;

/**
 * One session of the extensions screen: the open project when it was shown, and the published
 * versions it resolved. A resolved reference is kept for the session, so the candidate that is
 * applied is the one that was shown.
 */
export function createExtensionUpdates(host: ExtensionUpdateHost) {
    const key = host.projectKey();
    const resolved = new Map<string, ReturnType<Resolve>>();
    /** Sizes of the published code resolved so far, by SHA-256. */
    const published = new Map<string, number>();
    const resolve: Resolve = host.resolve ?? ((reference, options) =>
        resolvePublishedExtension(reference, {...options, ...(host.fetch ? {fetchImpl: host.fetch} : {})}));
    const cachedResolve: Resolve = (reference, options) => {
        let pending = resolved.get(reference);
        if (!pending) {
            pending = resolve(reference, options);
            resolved.set(reference, pending);
            pending.then(({distribution: {bundle}}) => { published.set(bundle.sha256, bundle.size); }, () => {});
            // A failed or cancelled resolution may be tried again.
            pending.catch(() => { if (resolved.get(reference) === pending) resolved.delete(reference); });
        }
        return pending;
    };
    // Listed versions are kept for the session too, so the release an upgrade picks stays the one shown.
    const listed = new Map<string, ReturnType<ListVersions>>();
    const listVersions: ListVersions = host.listVersions ?? ((reference, options) =>
        listPublishedExtensionVersions(reference, {...options, ...(host.fetch ? {fetchImpl: host.fetch} : {})}));
    const cachedListVersions: ListVersions = (reference, options) => {
        let pending = listed.get(reference);
        if (!pending) {
            pending = listVersions(reference, options);
            listed.set(reference, pending);
            pending.catch(() => { if (listed.get(reference) === pending) listed.delete(reference); });
        }
        return pending;
    };
    // Kept for the session too, so applying sees the release the screen showed.
    const located = new Map<string, ReturnType<LocatePublishedCode>>();
    const {locatePublished} = host;
    const locate = locatePublished ? {locatePublished: (code => {
        const name = `${code.id}#${code.sha256}`;
        let pending = located.get(name);
        if (!pending) {
            pending = locatePublished(code);
            located.set(name, pending);
            // A lookup that found nothing may only have been unable to reach the published lists.
            const forget = () => { if (located.get(name) === pending) located.delete(name); };
            pending.then(url => { if (url === undefined) forget(); }, forget);
        }
        return pending;
    }) satisfies LocatePublishedCode} : {};
    const planOptions = (signal?: AbortSignal): ProjectExtensionPlanOptions => ({
        resolve: cachedResolve, listVersions: cachedListVersions, ...locate, ...(host.fetch ? {fetch: host.fetch} : {}), ...(signal ? {signal} : {})});
    const assertSameProject = () => {
        if (host.projectKey() !== key) {
            throw new ExtensionUpdateError('Another project was opened; open this screen again.', 'PROJECT_REPLACED');
        }
    };
    let planned: {plan: ProjectExtensionPlan; requests: Record<string, ProjectExtensionRequest>} | undefined;
    // An extension this page has loaded keeps its code and its registrations (block editors,
    // previews) until the page goes away, so new code under the same ID cannot load here.
    const opensInNewPage = (steps: readonly ProjectExtensionPlanStep[]) => {
        const loaded = new Set(host.loadedExtensions?.() ?? []);
        return steps.some(step => changesCode(step) && loaded.has(step.id));
    };

    return {
        /**
         * Whether applying these steps opens the changed project in a new page, leaving this one
         * as it is, rather than reloading it here.
         */
        opensInNewPage,
        /** Every extension the project uses, as its own records describe it. */
        async list(signal?: AbortSignal): Promise<readonly ListedExtension[]> {
            assertSameProject();
            const {archive, project} = await readSb3(host.zip, await host.snapshot());
            // Extensions loaded from an ordinary address: their code is read from there, and kept to describe them.
            const fetched = new Map<string, Uint8Array>();
            const fetchBytes = host.fetch ?? globalThis.fetch;
            const extensions = await listProjectExtensions(archive, project, {...(signal ? {signal} : {}), ...locate,
                fetch: async (input, init) => {
                    const response = await fetchBytes(input, init);
                    if (response.ok) fetched.set(String(input), new Uint8Array(await response.clone().arrayBuffer()));
                    return response;
                }});
            assertSameProject();
            return Promise.all(extensions.map(async extension => ({...extension,
                metadata: await carriedMetadata(archive, project, extension, fetched), ...codeSize(extension, fetched)})));
        },
        /** What the host's catalog says about the extensions it lists with exactly this code. */
        async describe(extensions: readonly ProjectExtension[], signal: AbortSignal) {
            return host.catalog ? catalogMetadata(host.catalog, extensions, signal) : new Map<string, ExtensionMetadata>();
        },
        /**
         * The size of each extension's code, when its copy was stored for a form that may be cached,
         * and what referenced code says about itself: the project holds nothing to read that from.
         */
        async files(extensions: readonly ListedExtension[], signal: AbortSignal): Promise<ReadonlyMap<string, ExtensionFile>> {
            // An ordinary address is the page's to load, so the Loader keeps no copy of it.
            const cacheable = (extension: ListedExtension) => extension.format === 'remote-cacheable' &&
                !extension.diagnostics.some(note => note.code === 'UNPINNED_URL');
            const digests = extensions.filter(cacheable).flatMap(({sha256}) => sha256 ? [sha256] : []);
            const cached = digests.length ? await (host.cachedCode ?? readCachedCode)(digests).catch(() => undefined) : undefined;
            const fetchBytes = host.fetch ?? globalThis.fetch;
            return new Map(await Promise.all(extensions.map(async ({id, sha256, url, bytes, ...extension}) => {
                const copy = sha256 ? cached?.get(sha256) : undefined;
                const stored = cached && sha256 && digests.includes(sha256) ? {storedAt: copy?.storedAt ?? null} : {};
                if (bytes !== undefined || !url) return [id, {...(bytes === undefined ? {} : {bytes}), ...stored}] as const;
                const code = copy?.code ?? await fetchBytes(url, {signal, credentials: 'omit'})
                    .then(async response => response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined)
                    .catch(() => undefined);
                // Other bytes than the project names say nothing about the extension it uses.
                if (!code || !sha256 || !await matchesDigest(code, sha256)) return [id, {...(copy ? {bytes: copy.bytes} : {}), ...stored}] as const;
                return [id, {bytes: code.byteLength, ...stored, metadata: {...await codeMetadata(code, id), id,
                    ...(extension.version ? {version: extension.version} : {})}}] as const;
            })));
        },
        /** The size of code a plan installs, once its release was resolved. */
        publishedBytes: (sha256: string | undefined) => sha256 === undefined ? undefined : published.get(sha256),
        /** Resolve and check a change without touching the project. */
        async plan(requests: Record<string, ProjectExtensionRequest>, signal?: AbortSignal) {
            assertSameProject();
            planned = undefined;
            const {archive, project} = await readSb3(host.zip, await host.snapshot());
            const plan = await planProjectExtensionUpdate(archive, project, requests, planOptions(signal));
            assertSameProject();
            planned = {plan, requests: structuredClone(requests)};
            return plan;
        },
        /**
         * Plan the newest compatible release of each extension, stored as `remote-cacheable`.
         * The plan is kept like `plan`'s, so `apply` takes it when nothing in it is blocked; a host
         * plans again with `only` set to the extensions it will apply.
         */
        async planUpgrades(choices: ExtensionUpgradeChoices = {}, signal?: AbortSignal): Promise<ProjectExtensionUpgradePlan> {
            assertSameProject();
            planned = undefined;
            const {archive, project} = await readSb3(host.zip, await host.snapshot());
            const result = await planProjectExtensionUpgrades(archive, project, {...planOptions(signal),
                format: 'remote-cacheable',
                ...(choices.confirmedSuggestions ? {confirmedSuggestions: [...choices.confirmedSuggestions]} : {}),
                ...(choices.allowExecutionChange ? {allowExecutionChange: [...choices.allowExecutionChange]} : {}),
                ...(choices.execution ? {execution: {...choices.execution}} : {}),
                ...(choices.only ? {only: [...choices.only]} : {})});
            assertSameProject();
            planned = {plan: result.plan,
                requests: structuredClone(Object.fromEntries(result.upgrades.map(item => [item.id, item.request])))};
            return result;
        },
        /**
         * Apply the plan last made. The project is planned again as it is now, with the versions
         * already resolved, and must promise exactly the same steps; otherwise nothing changes.
         */
        async apply(plan: ProjectExtensionPlan, signal?: AbortSignal, includeUnusedExtensions?: boolean) {
            if (!planned || planned.plan !== plan) {
                throw new ExtensionUpdateError('Check the changes again before applying them.', 'PLAN_STALE');
            }
            if (plan.blocked) throw new ExtensionUpdateError('The plan has blocked steps.', 'PLAN_BLOCKED');
            assertSameProject();
            const {requests} = planned;
            if (host.collectPendingEdits) {
                // Collect before the Loader starts tracking changes to its rollback snapshot.
                await host.collectPendingEdits();
                assertSameProject();
                if (planned?.plan !== plan) {
                    throw new ExtensionUpdateError('Check the changes again before applying them.', 'PLAN_STALE');
                }
            }
            const expected = plan.steps.map(stepKey).join('\n');
            const prepare = async (original: ArrayBuffer | Uint8Array) => {
                assertSameProject();
                const {archive, project} = await readSb3(host.zip, original);
                const now = await planProjectExtensionUpdate(archive, project, requests, planOptions(signal));
                if (now.blocked || now.steps.map(stepKey).join('\n') !== expected) {
                    throw new ExtensionUpdateError('The project or a published version changed; check the changes again.',
                        'PLAN_CHANGED');
                }
                const result = await applyProjectExtensionUpdate(archive, project, now,
                    {...(host.fetch ? {fetch: host.fetch} : {}), ...(signal ? {signal} : {})});
                // Only change the candidate. The original is the rollback snapshot and may remain open.
                const output = includeUnusedExtensions === undefined ? result.project : {...result.project,
                    [PROJECT_INFO_KEY]: {schemaVersion: 1, ...result.project[PROJECT_INFO_KEY] as object, includeUnusedExtensions}};
                return {projectBytes: await writeSb3(host.zip, result.archive, output),
                    manifest: discoverManifest(result.project)};
            };
            // The changed project opens in a new page instead, and this one keeps the original.
            if (opensInNewPage(plan.steps)) {
                if (!host.openInNewPage) {
                    throw new ExtensionUpdateError('New code for a loaded extension needs a new page.', 'NEW_PAGE_REQUIRED');
                }
                const {projectBytes} = await prepare(await host.snapshot());
                assertSameProject();
                const name = `${host.fileName?.() || 'Project'}.sb3`;
                const file = new File([projectBytes as Uint8Array<ArrayBuffer>], name, {type: 'application/x.scratch.sb3'});
                if (!host.openInNewPage(file)) {
                    throw new ExtensionUpdateError('A new page could not be opened.', 'NEW_PAGE_UNAVAILABLE');
                }
                planned = undefined;
                return 'new-page' satisfies ExtensionUpdateApplied;
            }
            await host.authoring.apply(requests, signal ? {signal} : {}, prepare, host.snapshot);
            planned = undefined;
            return 'reloaded' satisfies ExtensionUpdateApplied;
        }
    };
}
