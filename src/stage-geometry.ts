// SPDX-License-Identifier: MPL-2.0
export type Size = {width: number; height: number};
export type Settings = Size & {
    mode: 'fixed' | 'short' | 'height' | 'width' | 'expand';
    fit: 'contain' | 'cover' | 'stretch';
    backdrop: 'original' | 'contain' | 'cover' | 'repeat';
};
export const presets = [[480, 360], [640, 360], [576, 360], [360, 360], [360, 480], [360, 640]];
export const defaults: Settings = {width: 480, height: 360, mode: 'fixed', fit: 'contain', backdrop: 'original'};
export const orientation = ({width, height}: Size) => width === height ? 'square' : width > height ? 'landscape' : 'portrait';
export const sameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height;
export const validSize = (s: Size) => s && [s.width, s.height].every(n => Number.isInteger(n) && n >= 1 && n <= 4096);
export function readSettings(value: unknown): Settings | undefined {
    const s = value as Settings;
    if (!validSize(s) || !['fixed', 'short', 'height', 'width', 'expand'].includes(s.mode) ||
        !['contain', 'cover', 'stretch'].includes(s.fit) ||
        !['original', 'contain', 'cover', 'repeat'].includes(s.backdrop)) return;
    return {width: s.width, height: s.height, mode: s.mode, fit: s.fit, backdrop: s.backdrop};
}

export function logicalSize(base: Settings, view: Size): Size {
    const {width, height, mode} = base;
    if (mode === 'fixed' || !(view.width > 0 && view.height > 0)) return {width, height};
    const scale = mode === 'height' ? height / view.height : mode === 'width' ? width / view.width :
        mode === 'short' ? Math.min(width, height) / Math.min(view.width, view.height) :
            Math.max(width / view.width, height / view.height);
    // Bound native textures even for an almost closed window. Keep the base region in expand mode.
    const pixels = (n: number) => Math.max(1, Math.min(4096, Math.round(n * scale)));
    return {width: pixels(view.width), height: pixels(view.height)};
}

export function fittedSize(source: Size, area: Size, fit: Settings['fit']): Size {
    if (fit === 'stretch') return area;
    const ratio = (fit === 'cover' ? Math.max : Math.min)(area.width / source.width, area.height / source.height);
    return {width: source.width * ratio, height: source.height * ratio};
}

export function anchorPoint(size: Size, anchor: string, x: number, y: number) {
    const index = Math.max(0, anchors.indexOf(anchor));
    return {x: (index % 3 - 1) * size.width / 2 + x, y: (1 - Math.floor(index / 3)) * size.height / 2 + y};
}
export const anchors = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

/** Intersection of the centred drawing and its clipping frame, in fractions from the top left. */
export function visibleStage(display: Size, frame: Size) {
    if (![display.width, display.height, frame.width, frame.height].every(n => n > 0 && Number.isFinite(n))) return;
    return intersectStage({...display, x: (frame.width - display.width) / 2, y: (frame.height - display.height) / 2},
        {...frame, x: 0, y: 0});
}

export type StageRect = Readonly<{left: number; right: number; top: number; bottom: number}>;
export type Clip = Size & {x: number; y: number};

/** CSS rectangles in one coordinate system, measured from the top left. */
export function intersectStage(drawing: Clip, frame: Clip): Clip | undefined {
    if (![drawing, frame].every(box => box.width > 0 && box.height > 0 &&
        [box.x, box.y, box.width, box.height].every(Number.isFinite))) return;
    const x = Math.max(drawing.x, frame.x), y = Math.max(drawing.y, frame.y);
    const w = Math.min(drawing.x + drawing.width, frame.x + frame.width) - x;
    const h = Math.min(drawing.y + drawing.height, frame.y + frame.height) - y;
    if (w <= 0 || h <= 0) return;
    return {x: (x - drawing.x) / drawing.width, y: (y - drawing.y) / drawing.height,
        width: w / drawing.width, height: h / drawing.height};
}

/** Convert the same normalized clip as the overlay to Scratch coordinates. */
export function stageRect(size: Size, clip: Clip = {x: 0, y: 0, width: 1, height: 1}): StageRect | undefined {
    if (!validSize(size) || ![clip.x, clip.y, clip.width, clip.height].every(Number.isFinite) ||
        clip.width <= 0 || clip.height <= 0) return;
    const left = Math.max(0, clip.x), right = Math.min(1, clip.x + clip.width);
    const top = Math.max(0, clip.y), bottom = Math.min(1, clip.y + clip.height);
    if (right <= left || bottom <= top) return;
    return {left: size.width * (left - .5), right: size.width * (right - .5),
        top: size.height * (.5 - top), bottom: size.height * (.5 - bottom)};
}

export function percentPoint(rect: StageRect, horizontal: number, vertical: number) {
    if (![horizontal, vertical].every(value => Number.isFinite(value) && value >= 0 && value <= 100)) return;
    return {x: rect.left + (rect.right - rect.left) * horizontal / 100,
        y: rect.top - (rect.top - rect.bottom) * vertical / 100};
}
