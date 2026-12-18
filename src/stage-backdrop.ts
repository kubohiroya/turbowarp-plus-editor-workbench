// SPDX-License-Identifier: MPL-2.0
import {fittedSize, type Settings, type Size} from './stage-geometry.ts';

// Keep costume assets and the stage target untouched. Copies share the original renderer skin.
export function backdropLayer(runtime) {
    let previous: {id: number; skin: number; key: string} | undefined;
    let copies: number[] = [];
    function clear() {
        if (!previous) return;
        const renderer = runtime.renderer;
        for (const id of copies) renderer.destroyDrawable(id, 'background');
        if (runtime.getTargetForStage()?.drawableID === previous.id) renderer.updateDrawableScale(previous.id, [100, 100]);
        copies = [];
        previous = undefined;
        runtime.requestRedraw();
    }
    function update(mode: Settings['backdrop'], size: Size) {
        if (mode === 'original') return clear();
        const stage = runtime.getTargetForStage();
        const renderer = runtime.renderer;
        const skin = stage?.getCostumes?.()[stage.currentCostume]?.skinId;
        if (skin == null || !renderer || stage.drawableID == null) return clear();
        const id = stage.drawableID;
        const [width, height] = renderer.getSkinSize(skin);
        if (!(width > 0 && height > 0)) return clear();
        const key = [mode, size.width, size.height, width, height].join('/');
        if (previous?.id === id && previous.skin === skin && previous.key === key) return;
        clear();
        previous = {id, skin, key};
        if (mode === 'repeat') {
            // Bound the number of drawables for tiny imported costumes.
            const scale = Math.max(1, size.width / (width * 15), size.height / (height * 15));
            const cols = Math.ceil((size.width / (width * scale) - 1) / 2);
            const rows = Math.ceil((size.height / (height * scale) - 1) / 2);
            renderer.updateDrawableScale(id, [scale * 100, scale * 100]);
            for (let x = -cols; x <= cols; x++) for (let y = -rows; y <= rows; y++) {
                if (!x && !y) continue;
                const copy = renderer.createDrawable('background');
                copies.push(copy);
                renderer.updateDrawableSkinId(copy, skin);
                renderer.updateDrawableScale(copy, [scale * 100, scale * 100]);
                renderer.updateDrawablePosition(copy, [x * width * scale, y * height * scale]);
            }
        } else {
            const fit = fittedSize({width, height}, size, mode);
            renderer.updateDrawableScale(id, [100 * fit.width / width, 100 * fit.height / height]);
        }
        runtime.requestRedraw();
    }
    return {update, clear};
}
