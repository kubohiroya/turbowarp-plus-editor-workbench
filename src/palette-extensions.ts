// SPDX-License-Identifier: MPL-2.0
import {parseExtensionCatalog} from '@kubohiroya/turbowarp-extension-security-dialog';
import {editorExtensions} from './editor-extensions.ts';
import {STAGE_ID} from './stage-blocks.ts';

interface CatalogPorts {
    plusCatalog: {read(signal: AbortSignal): Promise<{catalog: unknown}>};
    loadPlusExtensions: Function;
    beginPlusReview: Function;
    canLoadPlusExtension: Function;
}

/** Load only entries in the host's catalog, in dependency order, through the library's permission checks. */
export async function loadCatalogGroups(vm, ids: readonly string[],
    {plusCatalog, loadPlusExtensions, beginPlusReview, canLoadPlusExtension}: CatalogPorts) {
    const {catalog} = await plusCatalog.read(AbortSignal.timeout(15000));
    const entries = new Map(parseExtensionCatalog(catalog).map(entry => [entry.id, entry]));
    const order = [];
    const seen = new Set<string>();
    const visit = (id: string) => {
        if (seen.has(id) || vm.extensionManager.isExtensionLoaded(id)) return;
        const entry = entries.get(id);
        if (!entry) throw new Error(`Unknown catalog extension: ${id}`);
        seen.add(id);
        entry.dependencies.forEach(visit);
        order.push(entry);
    };
    ids.forEach(visit);
    await loadPlusExtensions(vm, order, new Map(order.map(entry => [entry.url, 'unsandboxed'])),
        {beginReview: beginPlusReview, canLoad: canLoadPlusExtension});
}

export function createPaletteExtensionLoader(ports: CatalogPorts) {
    const pending = new WeakMap<object, Promise<void>>();
    return async (vm, ids: readonly string[]) => {
        const missing = ids.filter(id => !vm.extensionManager.isExtensionLoaded(id));
        if (missing.includes(STAGE_ID)) editorExtensions(vm)?.activate(STAGE_ID);
        const variables = missing.filter(id => id !== STAGE_ID);
        if (!variables.length) return;
        if (pending.has(vm)) return pending.get(vm);
        const load = async () => {
            // Use the same VM security manager as the TurboWarp gallery for Temporary Variables.
            if (variables.includes('lmsTempVars2')) {
                await vm.extensionManager.loadExtensionURL('https://extensions.turbowarp.org/Lily/TempVariables2.js');
            }
            const named = variables.filter(id => id !== 'lmsTempVars2');
            if (named.length) await loadCatalogGroups(vm, named, ports);
        };
        const result = load().finally(() => pending.delete(vm));
        pending.set(vm, result);
        return result;
    };
}
