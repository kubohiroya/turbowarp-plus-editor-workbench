// SPDX-License-Identifier: MPL-2.0
/** Host-provided extension services. Only the VM that requested a service owns it. */
type Provider = new () => {getInfo(): {id: string; name: string; color1: string}};
export type OfferExtension = (id: string, provider: Provider) => void;
const registries = new WeakMap<object, ReturnType<typeof createRegistry>>();

function createRegistry(vm) {
    const manager = vm.extensionManager;
    const providers = new Map<string, Provider>();
    const offer: OfferExtension = (id, provider) => {providers.set(id, provider);};
    function activate(id: string) {
        const Provider = providers.get(id);
        if (!Provider || manager.isExtensionLoaded(id)) return;
        const instance = new Provider();
        if (instance.getInfo().id !== id) throw new Error('Unexpected editor extension ID');
        const port = manager.getExtensionServicePort();
        const service = `unsandboxed.${manager.nextExtensionWorker++}.${id}`;
        port.set(service, instance);
        try {
            manager._loadedExtensions.set(id, service);
            manager.registerExtensionServiceSync(service);
            vm.runtime.compilerRegisterExtension?.(id, instance);
        } catch (error) {
            manager._loadedExtensions.delete(id);
            port.remove(service, instance);
            throw error;
        }
    }
    // Older SB3 files reference the same IDs without URLs. Leave explicitly sourced
    // extensions and all unknown IDs to the VM and its normal permission checks.
    const load = vm._loadExtensions;
    vm._loadExtensions = async function(ids: Iterable<string>, urls?: Map<string, string>, ...args) {
        const requested = Array.from(ids);
        for (const id of requested) if (!urls?.has(id)) activate(id);
        return load.call(this, requested, urls, ...args);
    };
    return {offer, activate, providers};
}

/** Install before the manifest loader takes its snapshot of the VM's project methods. */
export function editorExtensions(vm) {
    if (!vm?.extensionManager?.getExtensionServicePort || !vm._loadExtensions) return undefined;
    if (!registries.has(vm)) registries.set(vm, createRegistry(vm));
    return registries.get(vm);
}

/** Whether the editor supplies the extension itself, so that a project cannot take it to another environment. */
export const isEditorExtension = (vm: object, id: string) => registries.get(vm)?.providers.has(id) ?? false;

let requestedCategory: string | undefined;
export function requestCatalogCategory(category?: string) {
    requestedCategory = category;
}
export function currentCatalogCategory() {
    return requestedCategory;
}

export function editorLibraryItems(vm, locale: string) {
    const registry = registries.get(vm);
    if (!registry) return [];
    const ja = /^ja\b/i.test(locale);
    const descriptions = {
        kubohiroyaeditorguide: ja ? 'ブロックで操作を案内します。' : 'Guide someone through the editor with blocks.',
        plusstage: ja ? 'ステージの幅や高さ、向きの変化を調べます。' : 'Read stage dimensions and detect orientation changes.',
        twplusactorstate: ja ? 'アクターの状態を保存して呼び戻します。' : 'Save and restore actor state.'
    };
    // Told before the extension is added: no way of storing the project takes these elsewhere.
    const only = ja ? '標準のTurboWarpと、標準のPackagerで作ったHTMLでは動きません。' :
        ' Does not work in standard TurboWarp or in HTML from its Packager.';
    return Array.from(registry.providers, ([extensionId, Provider]) => {
        const {name, color1} = new Provider().getInfo();
        const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="${color1}"/><path stroke="white" stroke-width="8" d="M60 45h40M80 25v40"/></svg>`;
        return {extensionId, name, description: (descriptions[extensionId] ?? '') + only, tags: ['tw'],
            // The GUI's library draws the description of a featured item only.
            featured: true, incompatibleWithScratch: true,
            rawURL: 'data:image/svg+xml,' + encodeURIComponent(icon), activate: () => registry.activate(extensionId)};
    });
}
