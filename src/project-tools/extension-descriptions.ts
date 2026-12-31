// SPDX-License-Identifier: MPL-2.0
/** What the extensions of a project say about themselves, and what the host's catalog adds to it. */
import {decodeExtensionDataURL, findCatalogEntry, loadExtensionInfo, parseExtensionCatalog}
    from '@kubohiroya/turbowarp-extension-security-dialog';
import type {CatalogEntry, ExtensionMetadata, PreviewCatalog} from '@kubohiroya/turbowarp-extension-security-dialog';
import {discoverManifest} from '@kubohiroya/turbowarp-extension-loader';
import type {ProjectArchive, ProjectExtension} from '@kubohiroya/sb3-toolchain/project-extensions';

/** Enough for the header and, in all but the largest bundles, the icon the code gives its blocks. */
const headerBytes = 4 * 1024 * 1024;

/** The leading text of the code a project carries, or that was read from its ordinary address. */
function leadingCode(archive: ProjectArchive, project: Record<string, unknown>, id: string,
    fetched: ReadonlyMap<string, Uint8Array>): string | undefined {
    const source = discoverManifest(project)?.extensions.find(spec => spec.id === id)?.source;
    if (source?.type === 'embedded-file') {
        const bytes = archive[source.path];
        return bytes && new TextDecoder().decode(bytes.subarray(0, headerBytes));
    }
    const url = (project.extensionURLs as Record<string, unknown> | undefined)?.[id];
    if (typeof url !== 'string') return undefined;
    if (url.startsWith('data:')) return decodeExtensionDataURL(url);
    const bytes = fetched.get(url);
    return bytes && new TextDecoder().decode(bytes.subarray(0, headerBytes));
}

/**
 * The header of the code a project carries, read without running it. A header that names another ID
 * describes something else, and its resource declaration is left to the catalog.
 */
export async function carriedMetadata(archive: ProjectArchive, project: Record<string, unknown>,
    {id, version: pinned, suggestedReference}: ProjectExtension, fetched: ReadonlyMap<string, Uint8Array> = new Map()): Promise<ExtensionMetadata> {
    // The page loads an ordinary address as it is, so the version in it is the one in use; and code
    // identified by its bytes is the release that published them. A header is only the code's claim.
    const version = pinned ?? (suggestedReference?.basis === 'code-header' ? undefined : suggestedReference?.version);
    const recorded = {id, ...(version ? {version} : {})};
    try {
        return {...await codeMetadata(leadingCode(archive, project, id, fetched) ?? '', id), ...recorded};
    } catch {
        // A description is optional; code that cannot be read is reported when it is checked or loaded.
        return recorded;
    }
}

/**
 * What code says about itself, given as the extension `id`, with the icon it gives its blocks;
 * nothing when it describes another one. The code is read as text and never run.
 */
export async function codeMetadata(code: string | Uint8Array, id: string): Promise<ExtensionMetadata> {
    const text = typeof code === 'string' ? code : new TextDecoder().decode(code.subarray(0, headerBytes));
    try {
        const {metadata: {resourceDeclaration: _claim, ...header}} =
            await loadExtensionInfo(`data:text/javascript,${encodeURIComponent(text)}`);
        if (header.id !== undefined && header.id !== id) return {};
        if (header.banner !== undefined && !/^(?:https:|data:image\/)/i.test(header.banner)) delete header.banner;
        return header;
    } catch {
        // A description is optional; code that cannot be read is reported when it is checked or loaded.
        return {};
    }
}

/**
 * The catalog's description of each extension it lists with exactly this code: the same ID and digest.
 * An unavailable catalog describes nothing.
 */
export async function catalogMetadata(catalog: PreviewCatalog, extensions: readonly ProjectExtension[],
    signal: AbortSignal): Promise<ReadonlyMap<string, ExtensionMetadata>> {
    const found = new Map<string, ExtensionMetadata>();
    let entries: readonly CatalogEntry[];
    let icons: Record<string, string>;
    try {
        const read = await catalog.read(signal);
        entries = read.catalog ? parseExtensionCatalog(read.catalog) : [];
        icons = read.icons ?? {};
    } catch {
        return found;
    }
    for (const {id, sha256} of extensions) {
        // Code that could not be read is not known to be the listed one.
        if (!sha256) continue;
        const entry = findCatalogEntry(entries, {key: id, ids: [id], metadata: {}, source: {kind: 'embedded-file', sha256}});
        if (entry) found.set(id, {...entry.metadata, ...(icons[id] ? {banner: icons[id]} : {})});
    }
    return found;
}
