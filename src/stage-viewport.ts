// SPDX-License-Identifier: MPL-2.0
import {fittedSize, type Size} from './stage-geometry.ts';
import {mountTutorialChat} from './tutorial-chat.ts';
import {stageController} from './stage-runtime.ts';

// Measure the outer frame, never a transformed canvas or a pane whose size follows the project.
export function observeStage(vm: {runtime?: any}, node: HTMLElement, header: HTMLElement | null, floating: boolean,
    fullscreen: boolean, workspace = false, locale = 'ja') {
    const controller = stageController(vm);
    const stage = node.querySelector<HTMLElement>('[data-gui-stage]');
    const wrapper = stage?.parentElement;
    const surface = wrapper?.parentElement;
    if (!controller || !surface || !wrapper) return;
    const view = node.ownerDocument.defaultView;
    const canvas = stage.querySelector('canvas');
    const guide = node.ownerDocument.createElement('div');
    guide.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);pointer-events:none;' +
        'border:1px dashed #006dcc;box-shadow:0 0 0 1px white;z-index:4;box-sizing:border-box';
    guide.dataset.stageGuide = '';
    let transformed = false;
    const reset = () => {
        if (!transformed) return;
        for (const name of ['width', 'height', 'overflow', 'background', 'margin-inline']) surface.style.removeProperty(name);
        for (const name of ['position', 'left', 'top', 'transform', 'transform-origin']) wrapper.style.removeProperty(name);
        if (canvas) {
            delete canvas.dataset.plusStageScaled;
            for (const key of ['width','height','inverse']) canvas.style.removeProperty('--plus-stage-' + key);
        }
        guide.remove();
        transformed = false;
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
    const toolbarHost = (floating || workspace) && !fullscreen && header ? header : undefined;
    const refresh = () => {
        // The stage switch shows the authored scene at its base size during practice.
        const responsive = controller.settings().mode !== 'fixed';
        const fitTab = workspace && responsive && (!chat || chat.active());
        stage.toggleAttribute('data-plus-responsive-tab', fitTab);
        const area: Size = fullscreen ? {width: view.innerWidth, height: view.innerHeight - 52} :
            floating || fitTab ? {width: node.clientWidth - 12, height: node.clientHeight - (header?.offsetHeight ?? 0) - 8} : undefined;
        if (area && (area.width < 1 || area.height < 1)) return;
        controller.setArea(area);
        if (controller.settings().mode !== 'fixed') queueMicrotask(syncLink);
        const preview = controller.viewport();
        const settings = controller.settings();
        const showGuide = controller.guide() && !fullscreen;
        if (!preview && !showGuide && (!area || settings.fit === 'contain')) return reset();
        const source = {width: stage.offsetWidth, height: stage.offsetHeight};
        if (!source.width || !source.height) return;
        const space = area ?? source;
        const box = preview ? fittedSize(preview, space, 'contain') : space;
        const display = fittedSize(source, box, settings.fit);
        const px = (n: number) => n + 'px';
        transformed = true;
        Object.assign(surface.style, {width: px(box.width), height: px(box.height), overflow: 'hidden',
            background: '#20242c', marginInline: 'auto'});
        Object.assign(wrapper.style, {position: 'absolute', left: '50%', top: '50%', transformOrigin: '0 0',
            transform: 'scale(' + display.width / source.width + ',' + display.height / source.height +
                ') translate(' + px(-source.width / 2) + ',' + px(-source.height / 2) + ')'});
        if (canvas) {
            // Overlays scale with the wrapper, but renderer.pick uses the canvas's untransformed client size.
            const sx = display.width / source.width;
            const sy = display.height / source.height;
            canvas.style.setProperty('--plus-stage-width', px(stage.clientWidth * sx));
            canvas.style.setProperty('--plus-stage-height', px(stage.clientHeight * sy));
            canvas.style.setProperty('--plus-stage-inverse', 'scale(' + 1 / sx + ',' + 1 / sy + ')');
            canvas.dataset.plusStageScaled = '';
        }
        if (showGuide) {
            guide.style.width = px(settings.width / controller.size().width * display.width);
            guide.style.height = px(settings.height / controller.size().height * display.height);
            surface.append(guide);
        } else guide.remove();
    };
    const observer = new view.ResizeObserver(refresh);
    observer.observe(stage);
    if (floating || workspace) {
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
        chat = mountTutorialChat(vm.runtime, stage, locale, refresh, undefined, toolbarHost);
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
        unsubscribe();
        observer.disconnect();
        view.removeEventListener('resize', refresh);
        reset();
    };
}
