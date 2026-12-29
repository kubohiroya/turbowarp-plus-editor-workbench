// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';

// The conversion of the paint editor: the drawing is put on the stage once its image has loaded.
const script = await build({stdin: {resolveDir: process.cwd(), contents: `
    import {extendPaintConversion} from './dist/paint-conversion.js';
    window.convert = (svg, bounds, stage) => new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('the bitmap was not saved')), 5000);
        const calls = [];
        const editor = {
            // Where the drawing tool, and with it paper.js, is found.
            _reactInternalFiber: {child: {stateNode: {tool: {_scope: {view: {}, project: {activeLayer: {drawnBounds: bounds}}}}}}},
            props: {
                ...stage, format: 'VECTOR', fontInlineFn: text => text,
                beginImageConversion: () => ({isCurrent: () => false, saveLater: draw => {
                    const {image, ...center} = draw();
                    const at = (x, y) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];
                    resolve({size: [image.width, image.height], ...center, calls,
                        corners: [at(0, 0), at(image.width - 1, image.height - 1)]});
                }}),
                onUpdateImage: () => calls.push('update'), handleSwitchToBitmap: () => calls.push('switch')
            },
            componentDidUpdate() {
                const drawing = this.props.fontInlineFn(svg);
                const image = new Image();
                image.onload = () => calls.push('the editor drew');
                image.src = 'data:image/svg+xml;utf8,' + encodeURIComponent(drawing);
            },
            onMouseDown() {}, render: () => ({type: 'div', props: {}, key: null, ref: null, $$typeof: Symbol.for('react.element')})
        };
        extendPaintConversion(editor);
        editor.render().props.onSwitchToBitmap();
        // The page has closed the editor by the time the image has loaded.
        editor._reactInternalFiber = null;
    });
`}, bundle: true, write: false, format: 'iife', target: 'es2022', define: {'process.env.NODE_ENV': '"development"'}});

test('a drawing whose editor has closed becomes the bitmap the editor would have made', async () => {
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage();
        await page.setContent('<main></main>');
        await page.addScriptTag({content: script.outputFiles[0].text});
        const convert = (svg: string, bounds: object, stage: object) =>
            page.evaluate(([svg, bounds, stage]) => (window as any).convert(svg, bounds, stage), [svg, bounds, stage]);
        const svg = (width: number, height: number, content: string) =>
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" shape-rendering="crispEdges">${content}</svg>`;
        const red = [255, 0, 0, 255], blue = [0, 0, 255, 255];
        // The empty edges of the drawing are left out, and it keeps its place on the stage.
        const drawing = svg(60, 40, '<rect x="10" y="5" width="20" height="10" fill="red"/><rect x="30" y="15" width="10" height="20" fill="blue"/>');
        assert.deepEqual(await convert(drawing, {x: 100.6, y: 200.2}, {width: 480, height: 360}), {
            size: [30, 30], rotationCenterX: 480 - 110, rotationCenterY: 360 - 205, calls: [], corners: [red, blue]
        });
        // What is outside the stage is cut off.
        assert.deepEqual(await convert(svg(100, 100, '<rect width="100" height="100" fill="red"/>'), {x: -40, y: 170}, {width: 100, height: 100}), {
            size: [60, 30], rotationCenterX: 100, rotationCenterY: 100 - 170, calls: [], corners: [red, red]
        });
        // An empty costume is one pixel in the middle.
        assert.deepEqual(await convert(svg(10, 10, ''), {x: 0, y: 0}, {width: 480, height: 360}), {
            size: [1, 1], rotationCenterX: 0, rotationCenterY: 0, calls: [], corners: [[0, 0, 0, 0], [0, 0, 0, 0]]
        });
    } finally {
        await browser.close();
    }
});
