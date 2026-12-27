// SPDX-License-Identifier: MPL-2.0
/** What the extensions of a project say about themselves, and what the host's catalog adds to it. */
import {decodeExtensionDataURL, findCatalogEntry, parseExtensionCatalog, parseExtensionMetadata}
    from '@kubohiroya/turbowarp-extension-security-dialog';
import type {CatalogEntry, ExtensionMetadata, PreviewCatalog} from '@kubohiroya/turbowarp-extension-security-dialog';
import {discoverManifest} from '@kubohiroya/turbowarp-extension-loader';
import type {ProjectArchive, ProjectExtension} from '@kubohiroya/sb3-toolchain/project-extensions';

const headerBytes = 64 * 1024;

/** The leading text of the code a project carries; nothing for an extension it only refers to. */
function leadingCode(archive: ProjectArchive, project: Record<string, unknown>, id: string): string | undefined {
    const source = discoverManifest(project)?.extensions.find(spec => spec.id === id)?.source;
    if (source?.type === 'embedded-file') {
        const bytes = archive[source.path];
        return bytes && new TextDecoder().decode(bytes.subarray(0, headerBytes));
    }
    const url = (project.extensionURLs as Record<string, unknown> | undefined)?.[id];
    return typeof url === 'string' && url.startsWith('data:') ? decodeExtensionDataURL(url) : undefined;
}

/**
 * The header of the code a project carries, read without running it. A header that names another ID
 * describes something else, and its resource declaration is left to the catalog.
 */
export function carriedMetadata(archive: ProjectArchive, project: Record<string, unknown>,
    {id, version}: ProjectExtension): ExtensionMetadata {
    const recorded = {id, ...(version ? {version} : {})};
    try {
        const {resourceDeclaration: _claim, ...header} = parseExtensionMetadata(leadingCode(archive, project, id) ?? '');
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
        const entry = findCatalogEntry(entries, {key: id, ids: [id], metadata: {}, source: {kind: 'embedded-file', sha256}});
        if (entry) found.set(id, {...entry.metadata, ...(icons[id] ? {banner: icons[id]} : {})});
    }
    return found;
}
