// SPDX-License-Identifier: MPL-2.0
import {preservePen} from './stage-pen.ts';
import {stageEvents} from './stage-events.ts';
import {createStageLayout} from './stage-layout.ts';
export type {StageLayout, StageArea, Placement} from './stage-layout.ts';
export type {StageRect} from './stage-geometry.ts';
import {defaults, fittedSize, visibleStage, logicalSize, orientation, readSettings, sameSize, validSize, type Settings, type Size} from './stage-geometry.ts';
import {stageBlocks, STAGE_ID} from './stage-blocks.ts';
import {backdropLayer} from './stage-backdrop.ts';
export {STAGE_ID};
import {editorExtensions} from './editor-extensions.ts';
export {editorExtensions};

const registrations = new WeakMap<object, ReturnType<typeof controller>>();
export const stageController = (vm: object) => registrations.get(vm);

type Stored = {settings?: Settings; presentation?: unknown};
const isRecord = (value: unknown): value is Record<string, any> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * What projects saved before 0.111.0, and lessons other tools generate, carry in the comment TurboWarp
 * keeps its advanced settings in. That comment is TurboWarp's: it is read here and never written.
 */
function legacyOptions(runtime): Record<string, any> {
    if (!runtime.getTargetForStage?.()) return {};
    const marker = ' // _twconfig_';
    const text = runtime.findProjectOptionsComment?.()?.text;
    if (typeof text !== 'string') return {};
    const line = text.split('\n').find((s: string) => s.endsWith(marker));
    if (!line) return {};
    try {
        // TurboWarp writes an unlimited number of clones as a bare Infinity, which JSON.parse refuses.
        const value = JSON.parse(line.slice(0, -marker.length)
            .replace(/"(?:[^"\\]|\\.)*"|Infinity/g, (token: string) => token === 'Infinity' ? '1e999' : token));
        if (isRecord(value)) return value;
    } catch {
        // A malformed configuration must not prevent the project from opening.
    }
    return {};
}

/** The stage settings and the chat presentation of the open project, kept in the storage of the stage extension. */
export function storedStage(runtime): Stored {
    const value = runtime.extensionStorage?.[STAGE_ID];
    const stored: Record<string, any> = isRecord(value) ? value : {};
    const legacy = legacyOptions(runtime);
    const settings = readSettings(stored.settings) ?? readSettings(legacy.plusStage);
    const presentation = stored.presentation ?? legacy.plusPresentation;
    return {...stored, ...settings && {settings}, ...presentation !== undefined && {presentation}};
}

/** A person is typing in a field of this page: TurboWarp's advanced settings set the size from one, without naming it. */
function typing(): boolean {
    const {event} = globalThis as {event?: Event};
    return event?.isTrusted === true && (event.target as Element | null)?.localName === 'input';
}

function controller(vm, locale: () => string) {
    const r = vm.runtime;
    const size = (): Size => ({width: r.stageWidth, height: r.stageHeight});
    const layout = createStageLayout(size, id => r.getTargetById?.(id));
    const backdrop = backdropLayer(r);
    const listeners = new Set<() => void>();
    let base: Settings;
    let preview: Size | undefined;
    let guide = false;
    let area: Size | undefined;
    let previous = size();
    // The size of the project as the last setStageSize told it.
    let named = size();
    // The size of the project, also while a block has changed the one on the display.
    let own = size();
    let updating = false;
    // The size of the project that the setStageSize under way names. The shared workspace names it too.
    let told: Size | undefined;
    let loading = false;
    let language = locale;
    const store = (value: Stored) => {
        r.extensionStorage = {...r.extensionStorage, [STAGE_ID]: value};
    };
    const settings = () => base ?? {...defaults, ...size()};
    /** What the project keeps. `settings` follows the size a block sets, which belongs to the run. */
    const projectSettings = (): Settings => storedStage(r).settings ?? {...defaults, ...own};
    const notify = () => listeners.forEach(fn => fn());
    const paint = () => {
        if (base && base.backdrop !== 'original') backdrop.update(base.backdrop, size());
        else backdrop.clear();
    };
    const resize = () => {
        if (!base) return;
        const target = logicalSize(base, preview ?? area ?? base);
        const project = {width: base.width, height: base.height};
        // The same size on the display can belong to a project of another size.
        if (!sameSize(target, size()) || !sameSize(project, named)) {
            if (!sameSize(target, size())) preservePen(r.renderer);
            updating = true;
            // The size may only fit this window or a preview. Naming the project's own size lets the shared workspace tell
            // that from an edit, which it would send to the other windows and write the whole project out for.
            named = project;
            try {vm.setStageSize(target.width, target.height, {project});} finally {updating = false;}
        }
        paint();
    };
    const changed = () => {
        const current = size();
        if (sameSize(current, previous)) return;
        const turned = orientation(current) !== orientation(previous);
        previous = current;
        if (!updating) named = current;
        if (loading) return;
        if (!updating && base) {
            // A manual edit in TurboWarp's advanced settings takes precedence, also while scripts run.
            base = {...base, ...current, mode: 'fixed'};
            preview = undefined;
            // A size a block sets is the result of the run, also when it sets it after waiting, outside the step of its
            // script. So only a size that is named as the project's, or that a person types, changes the project.
            const edited = !r.sequencer?.activeThread && (told ? sameSize(told, current) : typing());
            const stored = storedStage(r);
            if (edited && !(stored.settings && sameSize(stored.settings, current))) store({...stored, settings: base});
        }
        if (vm.extensionManager.isExtensionLoaded(STAGE_ID)) {
            r.startHats(STAGE_ID + '_resized');
            if (turned) r.startHats(STAGE_ID + '_turned');
        }
        notify();
    };
    const unload = () => {
        layout.reset();
        loading = true;
        backdrop.clear();
        preview = undefined;
        guide = false;
        if (base) {
            base = undefined;
            const project = {width: defaults.width, height: defaults.height};
            vm.setStageSize(project.width, project.height, {project});
        }
    };
    const load = () => {
        layout.reset();
        loading = true;
        const stored = storedStage(r);
        // Settings read from the comment go to their own place with the next save, so that TurboWarp
        // can write its comment anew without losing them.
        if (Object.keys(stored).length) store(stored);
        base = stored.settings;
        preview = undefined;
        guide = false;
        resize();
        previous = size();
        own = base ? {width: base.width, height: base.height} : size();
        loading = false;
        notify();
    };
    const setStageSize = vm.setStageSize;
    vm.setStageSize = function (width: number, height: number, more?: {project?: Size}, ...rest: unknown[]) {
        const outer = told;
        told = more?.project;
        try {
            return setStageSize.call(this, width, height, more, ...rest);
        } finally {
            if (told) own = told;
            else if (!r.sequencer?.activeThread && typing()) own = size();
            told = outer;
        }
    };
    // The VM leaves out the storage of an extension none of whose blocks are used, which is how most
    // projects use the stage settings.
    const toJSON = vm.toJSON;
    if (toJSON) vm.toJSON = function (target?: string, ...rest: unknown[]) {
        const json = toJSON.call(this, target, ...rest);
        const stored = r.extensionStorage?.[STAGE_ID];
        if (target || !stored) return json;
        const project = JSON.parse(json);
        if (project.extensionStorage?.[STAGE_ID]) return json;
        project.extensionStorage = {...project.extensionStorage, [STAGE_ID]: stored};
        // The Loader keeps the storage of the extensions a project lists.
        project.extensions = [...new Set([...project.extensions ?? [], STAGE_ID])];
        return JSON.stringify(project);
    };
    // A method of the VM like those of TurboWarp's own settings, so that the shared workspace can send the settings to the
    // other windows and to the person editing together, and set them there. A size alone, without the other settings,
    // takes them away: undoing the first ones leaves the project as it was.
    vm.setStageSettings = (value: Settings | Size) => {
        const next = readSettings(value);
        if (!r.getTargetForStage() || !next && (!validSize(value) || 'mode' in value)) return;
        const {settings: _old, ...others} = storedStage(r);
        base = next;
        if (next) {
            resize();
            store({...others, settings: next});
        } else {
            paint();
            vm.setStageSize(value.width, value.height, {project: {width: value.width, height: value.height}});
            const {[STAGE_ID]: _stage, ...rest} = r.extensionStorage ?? {};
            r.extensionStorage = rest;
            if (Object.keys(others).length) store(others);
        }
        r.emitProjectChanged?.();
        notify();
    };
    const apply = (value: Settings) => {
        const next = readSettings(value);
        if (!next) return;
        const stored = storedStage(r).settings;
        if (stored && JSON.stringify(stored) === JSON.stringify(next)) {
            // The project stays as it is, so there is nothing to send. A block may have changed the size of the display.
            base = next;
            resize();
            notify();
        } else {
            vm.setStageSettings(next);
        }
    };
    r.on('RUNTIME_DISPOSED', unload);
    r.on('PROJECT_LOADED', load);
    r.on('STAGE_SIZE_CHANGED', changed);
    r.on('AFTER_EXECUTE', paint);
    r.on('AFTER_EXECUTE', layout.flush);
    r.on('PROJECT_STOP_ALL', layout.clearPins);
    r.on('PROJECT_START', layout.clearPins);
    r.on('targetWasRemoved', target => layout.unpin(target?.id));
    const extensions = editorExtensions(vm);
    const events = stageEvents(vm);
    r.on('AFTER_EXECUTE', events.flush);
    layout.onVisibleChange((current, previous) => {
        events.changed(current, previous);
        if (vm.extensionManager.isExtensionLoaded(STAGE_ID)) r.startHats(STAGE_ID + '_visibleChanged');
    });
    const blocks = stageBlocks(size, () => language(), layout, events);
    if (extensions) extensions.offer(STAGE_ID, blocks);
    else vm.extensionManager.addBuiltinExtension(STAGE_ID, blocks);
    if (r.getTargetForStage?.()) load();
    return {
        layout, settings, projectSettings, size, apply, configured: () => Boolean(base),
        area: () => area, viewport: () => preview, guide: () => guide,
        setPreview(value: Size | undefined, showGuide: boolean) {
            preview = value;
            guide = showGuide;
            resize();
            notify();
        },
        setArea(value: Size | undefined) {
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
            else if (!extensions) await manager.loadExtensionURL(STAGE_ID);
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
        const area = {width: view.innerWidth, height: view.innerHeight - (player?._topControls?.computeHeight() ?? 0)};
        if (area.width < 1 || area.height < 1) return api.layout.measure();
        if (!api.configured()) return api.layout.measure(visibleStage(area, area));
        api.setArea(area);
        api.layout.measure(visibleStage(fittedSize(api.size(), area, api.settings().fit), area));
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
    if (vm.runtime.getTargetForStage?.()) resize();
}
