// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

const script = await build({stdin: {resolveDir: process.cwd(), contents: `
    export {useFastRendererReadback} from './dist/renderer-readback.js';
`}, bundle: true, write: false, format: 'iife', globalName: 'fixture', target: 'es2022'});

const comparePixels = async (first: string) => {
    // The parts of upstream's renderer that read canvases back, written as they are there.
    class Silhouette {
        _lazyData: any = null;
        _colorData = new Uint8ClampedArray();
        static canvas?: HTMLCanvasElement;
        static _updateCanvas() {return this.canvas ??= document.createElement('canvas');}
        update(source: any) {this._lazyData = source;}
        unlazy() {
            const {width, height} = this._lazyData;
            const canvas = Silhouette._updateCanvas();
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d')!;
            ctx.clearRect(0, 0, width, height);
            ctx.drawImage(this._lazyData, 0, 0, width, height);
            this._colorData = ctx.getImageData(0, 0, width, height).data;
            this._lazyData = null;
        }
    }
    class Measurement {
        context: CanvasRenderingContext2D;
        constructor(context: CanvasRenderingContext2D) {this.context = context;}
    }
    const render: any = {
        _allSkins: [],
        createBitmapSkin(bitmap: HTMLCanvasElement) {
            const _silhouette = new Silhouette();
            _silhouette.update(bitmap);
            return this._allSkins.push({_silhouette}) - 1;
        },
        createTextWrapper: (provider: unknown) => ({provider}),
        createTextSkin(...args: unknown[]) {
            const _canvas = document.createElement('canvas');
            const measurementProvider = new Measurement(_canvas.getContext('2d')!);
            return this._allSkins.push({args, _canvas, measurementProvider,
                textWrapper: this.createTextWrapper(measurementProvider),
                _restyleCanvas() {this._canvas.getContext('2d')!.font = '14px Helvetica';}}) - 1;
        },
        destroySkin(id: number) {delete this._allSkins[id];}
    };
    const {useFastRendererReadback} = (globalThis as any).fixture;
    const vm = {renderer: undefined as any, attachRenderer(renderer: any) {this.renderer = renderer;}};
    useFastRendererReadback(vm);
    vm.attachRenderer(render);

    const bitmap = document.createElement('canvas') as HTMLCanvasElement & {reusable?: boolean};
    bitmap.width = 128;
    bitmap.height = 96;
    bitmap.reusable = false;
    const pen = bitmap.getContext('2d')!;
    pen.fillStyle = '#2468ac';
    pen.fillRect(8, 8, 112, 80);
    pen.beginPath();
    pen.arc(64, 48, 96 / 2.2, 0, 2 * Math.PI);
    pen.fillStyle = 'rgba(1,110,232,.33)';
    pen.fill();
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="96">' +
        '<ellipse cx="64" cy="48" rx="52" ry="43" fill="#8e1924" opacity=".64"/>' +
        '<path d="M19 3L60 87L77 33Z" fill="#1587bd"/></svg>'
    )}`;
    await image.decode();
    const empty = document.createElement('canvas');
    empty.width = bitmap.width;
    empty.height = bitmap.height;

    const silhouette = render._allSkins[render.createBitmapSkin(bitmap, 1)]._silhouette;
    let offscreenReads = 0;
    const read = OffscreenCanvasRenderingContext2D.prototype.getImageData;
    OffscreenCanvasRenderingContext2D.prototype.getImageData = function (...args) {
        offscreenReads++;
        return read.apply(this, args);
    };
    const reference = document.createElement('canvas');
    const differences: number[][] = [];
    const inputs = [first === 'svg' ? image : bitmap, image, image, bitmap, empty, bitmap];
    for (const [frame, source] of inputs.entries()) {
        const {width, height} = source;
        // Reproduce the original shared HTML canvas, including its resize on every read.
        reference.width = width;
        reference.height = height;
        const context = reference.getContext('2d')!;
        context.clearRect(0, 0, width, height);
        context.drawImage(source, 0, 0, width, height);
        const expected = context.getImageData(0, 0, width, height).data;
        silhouette.update(source);
        silhouette.unlazy();
        const mismatch = expected.findIndex((value, index) => value !== silhouette._colorData[index]);
        if (mismatch !== -1) differences.push([frame, mismatch]);
    }
    const bubble = render._allSkins[render.createTextSkin('say', 'Hello', true)];
    const context = bubble._canvas.getContext('2d');
    return {differences, offscreenReads, text: bubble.args[1], font: context.font,
        bubbleForReading: context.getContextAttributes().willReadFrequently,
        measuresTheSameCanvas: bubble.textWrapper.provider.context === context};
};

test('silhouettes keep their exact pixels while later reads use the readback canvas', {timeout: 60_000}, async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    for (const first of ['canvas', 'svg']) {
        const page = await browser.newPage();
        await page.addScriptTag({content: script.outputFiles[0]!.text});
        assert.deepEqual(await page.evaluate(comparePixels, first),
            {differences: [], offscreenReads: 5, text: 'Hello', font: '14px Helvetica', bubbleForReading: true,
                measuresTheSameCanvas: true}, `first input is ${first}`);
        await page.close();
    }
});
