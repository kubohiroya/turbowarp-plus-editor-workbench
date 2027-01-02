// SPDX-License-Identifier: MPL-2.0
import {fittedSize, visibleStage, type Size} from './stage-geometry.ts';
import {variablePanel} from './variable-panel.ts';
import {mountTutorialChat} from './tutorial-chat.ts';
import {stageController} from './stage-runtime.ts';

// Measure the outer frame, never a transformed canvas or a pane whose size follows the project.
export function observeStage(vm: {runtime?: any}, node: HTMLElement, header: HTMLElement | null, floating: boolean,
    fullscreen: boolean, workspace = false, locale = 'ja', player = false) {
    const controller = stageController(vm);
    const stage = node.querySelector<HTMLElement>('[data-gui-stage]');
    const wrapper = stage?.parentElement;
    const surface = wrapper?.parentElement;
    const view = node.ownerDocument.defaultView;
    // The document of a closed window has no view.
    if (!controller || !surface || !wrapper || !view) return;
    const canvas = stage.querySelector('canvas');
    const guide = node.ownerDocument.createElement('div');
    guide.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;' +
        'border:1px dashed #006dcc;box-shadow:0 0 0 1px white;z-index:4;box-sizing:border-box';
    guide.dataset.stageGuide = '';
    let transformed = false;
    // The GUI measured the stage before this file scaled it. Overlays follow the renderer's size, and
    // pointer positions the rectangle the GUI reads again when the page scrolls.
    let shown = '';
    const resizeRenderer = (sx = 1, sy = 1) => {
        const width = Math.round(stage.clientWidth * sx);
        const height = Math.round(stage.clientHeight * sy);
        vm.runtime.renderer?.resize?.(width, height);
        if (shown === width + 'x' + height) return;
        shown = width + 'x' + height;
        view.dispatchEvent(new view.Event('scroll'));
    };
    // Renderer overlays use their own logical dimensions. Only share fractions of the drawing.
    const clip = (rect?: ReturnType<typeof visibleStage>) => {
        controller.layout.measure(rect);
        if (!rect || (rect.width === 1 && rect.height === 1)) {
            delete stage.dataset.plusStageClip;
            return;
        }
        const value = [rect.x, rect.y, rect.width, rect.height].join(' ');
        if (stage.dataset.plusStageClip !== value) stage.dataset.plusStageClip = value;
    };
    const reset = (visible = false) => {
        const size = {width: stage.offsetWidth, height: stage.offsetHeight};
        clip(visible ? visibleStage(size, size) : undefined);
        if (!transformed) return;
        for (const name of ['width', 'height', 'overflow', 'background', 'margin-inline']) surface.style.removeProperty(name);
        for (const name of ['position', 'left', 'top', 'transform', 'transform-origin']) wrapper.style.removeProperty(name);
        if (canvas) delete canvas.dataset.plusStageScaled;
        for (const key of ['width', 'height', 'inverse']) wrapper.style.removeProperty('--plus-stage-' + key);
        guide.remove();
        transformed = false;
        resizeRenderer();
    };
    // The GUI reflects live VM dimensions in ?size=. Keep links independent of the preview device.
    const syncLink = () => {
        const base = controller.settings();
        if (base.mode === 'fixed' || !globalThis.window) return;
        const {location, history} = globalThis.window;
        const url = new URL(location.href);
        const value = base.width === 480 && base.height === 360 ? null : base.width + 'x' + base.height;
        if (url.searchParams.get('size') === value) return;
        if (value) url.searchParams.set('size', value);
        else url.searchParams.delete('size');
        history.replaceState(history.state, '', url);
    };
    let chat: ReturnType<typeof mountTutorialChat>;
    const toolbarHost = (floating || workspace || player) && !fullscreen && header ? header : undefined;
    // A lesson's speech bubbles and actors share the stage with the practice, so its variables would cover them.
    // Put the variables under the stage while the lesson shows it and the panel has room there.
    const frame = stage.closest('[data-plus-stage-frame]');
    const placeMonitors = () => {
        const scene = workspace && !fullscreen && chat && !chat.active();
        const room = scene ? node.clientHeight - (header?.offsetHeight ?? 0) - stage.offsetHeight - 24 : 0;
        const below = room >= 72;
        stage.toggleAttribute('data-plus-monitors-below', below);
        frame?.toggleAttribute('data-plus-monitor-room', below);
        if (below) stage.style.setProperty('--plus-monitor-room', room + 'px');
        else stage.style.removeProperty('--plus-monitor-room');
    };
    // The stylesheet reads the marks on the page and on the frame. A `:has()` rule there would make the browser check every
    // block of the editor whenever anything is added.
    let page: Element | null = null;
    const markPage = () => {
        const before = page;
        page = stage.closest('[class*="gui_page-wrapper_"]');
        for (const box of new Set([before, page])) {
            box?.toggleAttribute('data-plus-responsive-page', Boolean(box.querySelector('[data-plus-responsive-tab]')));
        }
    };
    const refresh = () => {
        placeMonitors();
        // The stage switch shows the authored scene at its base size during practice.
        const responsive = controller.settings().mode !== 'fixed';
        const fitTab = responsive && (workspace ? !chat || chat.active() : player && !!chat?.active());
        // A narrow player keeps the authored size of the scene and only shows it smaller.
        const shrink = player && !fitTab;
        stage.toggleAttribute('data-plus-responsive-tab', fitTab);
        markPage();
        const area: Size = fullscreen ? {width: view.innerWidth, height: view.innerHeight - 52} :
            floating || fitTab || shrink ? {width: node.clientWidth - 12, height: node.clientHeight - (header?.offsetHeight ?? 0) - 8} : undefined;
        if (area && (area.width < 1 || area.height < 1)) return clip({x: 0, y: 0, width: 0, height: 0});
        controller.setArea(shrink ? undefined : area);
        if (controller.settings().mode !== 'fixed') queueMicrotask(syncLink);
        const preview = controller.viewport();
        const settings = controller.settings();
        const showGuide = controller.guide() && !fullscreen;
        if (!preview && !showGuide && (!area || settings.fit === 'contain' && !shrink)) return reset(true);
        const source = {width: stage.offsetWidth, height: stage.offsetHeight};
        if (!source.width || !source.height) return clip();
        const space = area ?? source;
        const box = preview ? fittedSize(preview, space, 'contain') : space;
        const display = fittedSize(source, box, settings.fit);
        const px = (n: number) => n + 'px';
        const frame = shrink ? display : box;
        clip(visibleStage(display, frame));
        transformed = true;
        Object.assign(surface.style, {width: px(frame.width), height: px(frame.height), overflow: 'hidden',
            background: '#20242c', marginInline: 'auto'});
        Object.assign(wrapper.style, {position: 'absolute', left: '50%', top: '50%', transformOrigin: '0 0',
            transform: 'scale(' + display.width / source.width + ',' + display.height / source.height +
                ') translate(' + px(-source.width / 2) + ',' + px(-source.height / 2) + ')'});
        if (canvas) {
            // Overlays scale with the wrapper, but renderer.pick uses the canvas's untransformed client size.
            // The canvas inherits these. A project may rewrite the canvas's own style attribute when it starts.
            const sx = display.width / source.width;
            const sy = display.height / source.height;
            wrapper.style.setProperty('--plus-stage-width', px(stage.clientWidth * sx));
            wrapper.style.setProperty('--plus-stage-height', px(stage.clientHeight * sy));
            wrapper.style.setProperty('--plus-stage-inverse', 'scale(' + 1 / sx + ',' + 1 / sy + ')');
            canvas.dataset.plusStageScaled = '';
            resizeRenderer(sx, sy);
        }
        if (showGuide) {
            guide.style.width = px(settings.width / controller.size().width * display.width);
            guide.style.height = px(settings.height / controller.size().height * display.height);
            surface.append(guide);
        } else guide.remove();
    };
    const observer = new view.ResizeObserver(refresh);
    observer.observe(stage);
    if (floating || workspace || player) {
        observer.observe(node);
        if (header) observer.observe(header);
    }
    const unsubscribe = controller.subscribe(refresh);
    view.addEventListener('resize', refresh);
    const unload = () => {
        chat?.dispose();
        chat = undefined;
    };
    const load = () => {
        unload();
        chat = mountTutorialChat(vm.runtime, stage, locale, refresh, undefined, toolbarHost, variablePanel(vm));
        refresh();
    };
    vm.runtime.on('PROJECT_LOADED', load);
    vm.runtime.on('RUNTIME_DISPOSED', unload);
    load();
    return () => {
        vm.runtime.off('PROJECT_LOADED', load);
        vm.runtime.off('RUNTIME_DISPOSED', unload);
        unload();
        stage.removeAttribute('data-plus-responsive-tab');
        markPage();
        stage.removeAttribute('data-plus-monitors-below');
        frame?.removeAttribute('data-plus-monitor-room');
        stage.style.removeProperty('--plus-monitor-room');
        unsubscribe();
        observer.disconnect();
        view.removeEventListener('resize', refresh);
        reset();
    };
}
