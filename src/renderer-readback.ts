// SPDX-License-Identifier: MPL-2.0

/** The parts of scratch-render this uses. It publishes no types. */
interface Renderer {
    _allSkins: Record<number, any>;
    createBitmapSkin(bitmap: HTMLCanvasElement, resolution: number): number;
    createTextSkin(...args: unknown[]): number;
    createTextWrapper(provider: unknown): unknown;
    destroySkin(id: number): void;
}
interface RendererHost {renderer?: Renderer; attachRenderer(renderer: Renderer): void}

const patched = new WeakSet<object>();

/** A 2D context that is known to be meant for reading, or null where the browser cannot tell. */
const createReadbackContext = () => {
    if (typeof OffscreenCanvas !== 'function') return null;
    try {
        const context: any = new OffscreenCanvas(1, 1).getContext('2d', {willReadFrequently: true});
        return context?.getContextAttributes?.().willReadFrequently ? context as OffscreenCanvasRenderingContext2D : null;
    } catch {
        return null;
    }
};

/** Reads an image's pixels as the renderer's own HTML canvas does, on a canvas kept for reading. */
const createPixelReader = () => {
    let rasterCanvas: HTMLCanvasElement | null = null;
    let firstRead = true;
    let context: OffscreenCanvasRenderingContext2D | null | undefined;
    return (source: CanvasImageSource, width: number, height: number) => {
        if (context === undefined) context = createReadbackContext();
        if (!context || firstRead || rasterCanvas) {
            // Chromium can round the first read differently. Its second draw still
            // rasterizes SVG on the original surface before switching readback mode.
            rasterCanvas ??= document.createElement('canvas');
            rasterCanvas.width = width;
            rasterCanvas.height = height;
            const original = rasterCanvas.getContext('2d')!;
            original.clearRect(0, 0, width, height);
            original.drawImage(source, 0, 0, width, height);
            if (!context || firstRead) {
                const pixels = original.getImageData(0, 0, width, height);
                firstRead = false;
                return pixels;
            }
            source = rasterCanvas;
            rasterCanvas = null;
        }
        const {canvas} = context;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;
        // An image or video without a frame can make drawImage a no-op.
        if (!(source instanceof HTMLCanvasElement)) context.clearRect(0, 0, width, height);
        context.globalCompositeOperation = 'copy';
        try {
            context.drawImage(source, 0, 0, width, height);
            return context.getImageData(0, 0, width, height);
        } catch (error) {
            // A failed cross-origin read must not taint subsequent skins.
            canvas.width = width;
            throw error;
        }
    };
};

function patchSilhouettes (renderer: Renderer) {
    // The renderer exports no Silhouette class, so take it from a skin made for this.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const id = renderer.createBitmapSkin(canvas, 1);
    const Silhouette = renderer._allSkins[id]._silhouette.constructor;
    renderer.destroySkin(id);
    if (typeof Silhouette._updateCanvas !== 'function' || patched.has(Silhouette)) return;
    patched.add(Silhouette);
    const read = createPixelReader();
    // The renderer sizes this canvas, draws one image on it and reads it back, all in one go.
    Silhouette._updateCanvas = () => {
        let source: CanvasImageSource;
        return {
            width: 0,
            height: 0,
            getContext: () => ({
                clearRect() {},
                drawImage(image: CanvasImageSource) {source = image;},
                getImageData: (_x: number, _y: number, width: number, height: number) => read(source, width, height)
            })
        };
    };
}

function patchTextBubbles (renderer: Renderer) {
    const createTextSkin = renderer.createTextSkin;
    renderer.createTextSkin = function (...args) {
        const id = createTextSkin.apply(this, args);
        const skin = this._allSkins[id];
        // Nothing is drawn yet: a bubble is laid out when its texture is first needed.
        skin._canvas = document.createElement('canvas');
        const context = skin._canvas.getContext('2d', {willReadFrequently: true});
        skin.measurementProvider = new skin.measurementProvider.constructor(context);
        skin.textWrapper = this.createTextWrapper(skin.measurementProvider);
        skin._restyleCanvas();
        return id;
    };
}

/** Make the renderer of this VM read its canvases back without stalling the GPU. The pixels stay the same. */
export function useFastRendererReadback (vm: RendererHost) {
    const patch = (renderer: Renderer) => {
        if (patched.has(renderer)) return;
        patched.add(renderer);
        patchSilhouettes(renderer);
        patchTextBubbles(renderer);
    };
    if (vm.renderer) {
        patch(vm.renderer);
        return;
    }
    const attachRenderer = vm.attachRenderer;
    vm.attachRenderer = function (renderer) {
        attachRenderer.call(this, renderer);
        patch(renderer);
    };
}
