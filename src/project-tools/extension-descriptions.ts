// SPDX-License-Identifier: MPL-2.0
/** What the extensions of a project say about themselves, and what the host's catalog adds to it. */
import {decodeExtensionDataURL, findCatalogEntry, parseExtensionCatalog, parseExtensionMetadata}
    from '@kubohiroya/turbowarp-extension-security-dialog';
import type {CatalogEntry, ExtensionMetadata, PreviewCatalog} from '@kubohiroya/turbowarp-extension-security-dialog';
import {discoverManifest} from '@kubohiroya/turbowarp-extension-loader';
import type {ProjectArchive, ProjectExtension} from '@kubohiroya/sb3-toolchain/project-extensions';

const headerBytes = 64 * 1024;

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
export function carriedMetadata(archive: ProjectArchive, project: Record<string, unknown>,
    {id, version: pinned, suggestedReference}: ProjectExtension, fetched: ReadonlyMap<string, Uint8Array> = new Map()): ExtensionMetadata {
    // The page loads an ordinary address as it is, so the version in it is the one in use.
    const version = pinned ?? (suggestedReference?.basis === 'address' ? suggestedReference.version : undefined);
    const recorded = {id, ...(version ? {version} : {})};
    try {
        const {resourceDeclaration: _claim, ...header} = parseExtensionMetadata(leadingCode(archive, project, id, fetched) ?? '');
        if (header.id !== undefined && header.id !== id) return recorded;
        if (header.banner !== undefined && !/^(?:https:|data:image\/)/i.test(header.banner)) delete header.banner;
        return {...header, ...recorded};
    } catch {
        // A description is optional; code that cannot be read is reported when it is checked or loaded.
        return recorded;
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
