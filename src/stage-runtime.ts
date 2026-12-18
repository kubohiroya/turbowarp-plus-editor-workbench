// SPDX-License-Identifier: MPL-2.0
import {preservePen} from './stage-pen.ts';
import {defaults, fittedSize, logicalSize, orientation, readSettings, sameSize, type Settings, type Size} from './stage-geometry.ts';
import {stageBlocks, STAGE_ID} from './stage-blocks.ts';
import {backdropLayer} from './stage-backdrop.ts';
export {STAGE_ID};

const registrations = new WeakMap<object, ReturnType<typeof controller>>();
export const stageController = (vm: object) => registrations.get(vm);

function savedOptions(runtime) {
    if (!runtime.getTargetForStage?.()) return {};
    const marker = ' // _twconfig_';
    const line = runtime.findProjectOptionsComment?.()?.text.split('\n').find((s: string) => s.endsWith(marker));
    if (!line) return {};
    try {
        const value = JSON.parse(line.slice(0, -marker.length));
        if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {
        // A malformed configuration must not prevent the project from opening.
    }
    return {};
}

function controller(vm, locale: () => string) {
    const r = vm.runtime;
    const size = (): Size => ({width: r.stageWidth, height: r.stageHeight});
    const backdrop = backdropLayer(r);
    const listeners = new Set<() => void>();
    let base: Settings;
    let automatic = false;
    let preview: Size | undefined;
    let guide = false;
    let area: Size | undefined;
    let previous = size();
    let updating = false;
    let loading = false;
    let saving = false;
    let language = locale;
    const settings = () => base ?? {...defaults, ...size()};
    const notify = () => listeners.forEach(fn => fn());
    const paint = () => {
        if (base && base.backdrop !== 'original') backdrop.update(base.backdrop, size());
        else backdrop.clear();
    };
    const resize = () => {
        if (!base) return;
        const target = logicalSize(base, preview ?? area ?? base);
        if (!sameSize(target, size())) {
            preservePen(r.renderer);
            updating = true;
            try {vm.setStageSize(target.width, target.height);} finally {updating = false;}
        }
        paint();
    };
    const changed = () => {
        const current = size();
        if (sameSize(current, previous)) return;
        const turned = orientation(current) !== orientation(previous);
        previous = current;
        if (loading) return;
        if (!updating && base) {
            // A manual edit in TurboWarp's advanced settings takes precedence.
            automatic = false;
            base = {...base, ...current, mode: 'fixed'};
            preview = undefined;
        }
        if (vm.extensionManager.isExtensionLoaded(STAGE_ID)) {
            r.startHats(STAGE_ID + '_resized');
            if (turned) r.startHats(STAGE_ID + '_turned');
        }
        notify();
    };
    const unload = () => {
        loading = true;
        automatic = false;
        backdrop.clear();
        preview = undefined;
        guide = false;
        if (base) {
            base = undefined;
            vm.setStageSize(defaults.width, defaults.height);
        }
    };
    const load = () => {
        loading = true;
        automatic = false;
        base = readSettings(savedOptions(r).plusStage);
        preview = undefined;
        guide = false;
        resize();
        previous = size();
        loading = false;
        notify();
    };
    // TurboWarp calls this hook both from its advanced settings and from storeProjectOptions.
    // Only stage settings are changed on Apply. Preserve the other options already in the SB3.
    const generate = r.generateDifferingProjectOptions;
    if (generate) r.generateDifferingProjectOptions = function () {
        const options = saving ? savedOptions(r) : generate.call(this);
        if (automatic) {
            // A tutorial's view is transient. Keep the original project dimensions on unrelated saves.
            const {width, height, ...other} = options;
            const saved = savedOptions(r);
            if (saved.width !== undefined) other.width = saved.width;
            if (saved.height !== undefined) other.height = saved.height;
            return other;
        }
        return base ? {...options, width: base.width, height: base.height, plusStage: base} : options;
    };
    const apply = (value: Settings) => {
        const next = readSettings(value);
        if (!next || !r.getTargetForStage()) return;
        automatic = false;
        base = next;
        resize();
        saving = true;
        try {vm.storeProjectOptions();} finally {saving = false;}
        if (vm.editingTarget?.isStage) vm.emitWorkspaceUpdate?.();
        notify();
    };
    r.on('RUNTIME_DISPOSED', unload);
    r.on('PROJECT_LOADED', load);
    r.on('STAGE_SIZE_CHANGED', changed);
    r.on('AFTER_EXECUTE', paint);
    vm.extensionManager.addBuiltinExtension(STAGE_ID, stageBlocks(size, () => language()));
    if (r.getTargetForStage?.()) load();
    return {
        settings, size, apply, configured: () => Boolean(base) && !automatic,
        area: () => area, viewport: () => preview, guide: () => guide,
        setPreview(value: Size | undefined, showGuide: boolean) {
            preview = value;
            guide = showGuide;
            resize();
            notify();
        },
        setArea(value: Size | undefined, tutorial = false) {
            const enable = tutorial && !!value && (automatic || (!base && sameSize(size(), defaults)));
            if (enable !== automatic) {
                automatic = enable;
                base = {...defaults, mode: enable ? 'short' : 'fixed'};
                area = value;
                resize();
                if (!enable) base = undefined;
                return;
            }
            if ((!area && !value) || (area && value && sameSize(area, value))) return;
            area = value;
            resize();
        },
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => {listeners.delete(listener);};
        },
        async attach(locale: string) {
            language = () => locale;
            const manager = vm.extensionManager;
            if (manager.isExtensionLoaded(STAGE_ID)) await manager.refreshBlocks?.(STAGE_ID);
            else await manager.loadExtensionURL(STAGE_ID);
        }
    };
}

export function registerStage(vm, locale: () => string) {
    if (!vm?.extensionManager?.addBuiltinExtension || !vm.runtime?.on) return;
    if (!registrations.has(vm)) registrations.set(vm, controller(vm, locale));
    return stageController(vm);
}

// A project using only the settings has no extension opcodes. Mark the Packager copy so
// the handoff selects the Plus runtime even in this case. Ordinary SB3 exports are unchanged.
export async function stagePackage(vm: object, input: ArrayBuffer | Promise<ArrayBuffer>, zip): Promise<ArrayBuffer> {
    const data = await input;
    if (!stageController(vm)?.configured()) return data;
    const archive = await zip.loadAsync(data);
    const project = JSON.parse(await archive.file('project.json').async('string'));
    project.extensions ??= [];
    if (project.extensions.includes(STAGE_ID)) return data;
    project.extensions.push(STAGE_ID);
    archive.file('project.json', JSON.stringify(project));
    return archive.generateAsync({type: 'arraybuffer', compression: 'DEFLATE'});
}

// The Packager synchronizes its layer size and pointer coordinates on STAGE_SIZE_CHANGED.
export function registerStagePlayer(vm, locale: string, view: Window & {scaffolding?: any}) {
    const api = registerStage(vm, () => locale);
    if (!api || !view) return;
    const player = view.scaffolding;
    const resize = () => {
        if (!api.configured()) return;
        const area = {width: view.innerWidth, height: view.innerHeight - (player?._topControls?.computeHeight() ?? 0)};
        if (area.width < 1 || area.height < 1) return;
        api.setArea(area);
        if (!player) return;
        const fit = api.settings().fit;
        player.resizeMode = fit === 'stretch' ? 'stretch' : 'preserve-ratio';
        player.relayout();
        if (fit === 'cover') {
            const box = fittedSize(api.size(), area, 'cover');
            // Keep the real CSS dimensions for the renderer's clientWidth-based picking.
            player._layers.style.width = box.width + 'px';
            player._layers.style.height = box.height + 'px';
            player._overlays.style.transform = 'scale(' + box.width / player.width + ',' + box.height / player.height + ')';
            player.renderer.resize(box.width, box.height);
            player.layersRect = player._layers.getBoundingClientRect();
        }
    };
    vm.runtime.on('PROJECT_LOADED', resize);
    view.addEventListener('resize', resize);
}
