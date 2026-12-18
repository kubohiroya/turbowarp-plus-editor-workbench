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
