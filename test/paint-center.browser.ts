// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {build} from 'esbuild';
import {chromium, type Page} from '@playwright/test';

// paper.js itself, in an editor that limits its view as the paint editor does: a view larger than the workspace is centred.
const script = await build({stdin: {resolveDir: process.cwd(), contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import paper from '@turbowarp/paper';
    import {extendPaintEditor} from './dist/gui-asset-edits.js';
    const workspace = new paper.Rectangle(-240, -180, 1440, 1080);
    class Canvas extends React.Component {
        canvas = React.createRef();
        setCanvas = canvas => { this.canvas.current = canvas; if (canvas) this.props.setCanvas(canvas); };
        componentDidMount() {
            paper.setup(this.canvas.current);
            this.limit = () => {
                const {view} = paper;
                const place = side => {
                    const half = view.bounds[side ? 'height' : 'width'] / 2;
                    const [from, to] = side ? [workspace.top, workspace.bottom] : [workspace.left, workspace.right];
                    const at = side ? view.center.y : view.center.x;
                    return half * 2 >= to - from ? (from + to) / 2 : Math.min(Math.max(at, from + half), to - half);
                };
                view.center = new paper.Point(place(0), place(1));
                window.scrolledTo = [view.center.x, view.center.y];
            };
            paper.view.on('resize', this.limit);
            paper.view.center = new paper.Point(480, 360);
        }
        componentWillUnmount() { paper.view.remove(); }
        render() { return React.createElement('canvas', {ref: this.setCanvas, resize: 'true', style: {width: '100%', height: '100%'}}); }
    }
    class Tool extends React.Component {
        componentDidMount() { this.tool = new paper.Tool(); }
        render() { return null; }
    }
    // The paint editor adds its tools only after it has its canvas, without drawing the wrapper again.
    class PaintEditor extends React.Component {
        state = {canvas: null};
        setCanvas = canvas => this.setState({canvas});
        render() {
            return React.createElement('div', null, React.createElement(Canvas, {setCanvas: this.setCanvas}),
                React.createElement('p'), this.state.canvas && React.createElement(Tool));
        }
    }
    class PaintEditorWrapper extends React.Component {
        shouldComponentUpdate() { return true; }
        componentWillUnmount() {}
        render() { return React.createElement(PaintEditor); }
    }
    const Editor = extendPaintEditor(PaintEditorWrapper, {
        createSession: () => ({select() {}, begin: () => () => true, cancelPending() {}, close() {}}),
        renderToolbar: () => null
    });
    const root = createRoot(document.querySelector('main'));
    window.paper = paper;
    window.show = sprite => root.render(React.createElement(Editor, {vm: {}, selectedCostumeIndex: 0, zoomLevelId: sprite}));
    window.close = () => root.unmount();
    window.show('cat');
`}, bundle: true, write: false, format: 'iife', target: 'es2022', define: {'process.env.NODE_ENV': '"development"'}});

const withEditor = async (run: (page: Page, center: () => Promise<number[]>, resize: (width: number, height: number) => Promise<void>) => Promise<void>) => {
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({viewport: {width: 800, height: 600}});
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.setContent('<style>body {margin: 0} main, main > div {width: 100%; height: 100%} html, body {height: 100%} canvas {display: block}</style><main></main>');
        await page.addScriptTag({content: script.outputFiles[0].text});
        await page.waitForFunction(() => (window as any).paper.view);
        const center = () => page.evaluate(() => {
            const {center} = (window as any).paper.view;
            return [Math.round(center.x), Math.round(center.y)];
        });
        const resize = async (width: number, height: number) => {
            await page.setViewportSize({width, height});
            await page.waitForFunction(size => {
                const {viewSize} = (window as any).paper.view;
                return viewSize.width === size[0] && viewSize.height === size[1];
            }, [width, height]);
        };
        await run(page, center, resize);
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
};
const look = (page: Page, x: number, y: number, zoom = 1) => page.evaluate(([x, y, zoom]) => {
    const {paper} = window as any;
    paper.view.zoom = zoom;
    paper.view.center = new paper.Point(x, y);
}, [x, y, zoom]);

test('the paint editor shows the same place again after its window was large', () => withEditor(async (page, center, resize) => {
    await resize(3000, 2000);
    assert.deepEqual(await center(), [480, 360]);
    await resize(800, 600);
    assert.deepEqual(await center(), [480, 360]);
    // Also a place away from the middle, zoomed in, and over several steps.
    await look(page, 300, 200, 2);
    for (const [width, height] of [[1200, 900], [2000, 1500], [3200, 2400], [1700, 1300]]) await resize(width, height);
    await resize(800, 600);
    assert.deepEqual(await center(), [300, 200]);
    assert.deepEqual(await page.evaluate(() => (window as any).scrolledTo.map(Math.round)), [300, 200]);
}));

test('a place chosen while the window is large is kept instead of the earlier one', () => withEditor(async (page, center, resize) => {
    await look(page, 300, 200);
    await resize(1100, 800);
    await look(page, 600, 420);
    await resize(800, 600);
    assert.deepEqual(await center(), [600, 420]);
}));

test('another sprite does not take the place of the one before, and a closed editor stops', () => withEditor(async (page, center, resize) => {
    await look(page, 300, 200);
    await resize(3000, 2000);
    await page.evaluate(() => (window as any).show('dog'));
    await page.waitForTimeout(50);
    await resize(800, 600);
    assert.deepEqual(await center(), [480, 360]);
    await page.evaluate(() => (window as any).close());
    await page.setViewportSize({width: 1000, height: 700});
}));

test('the drawing follows a panel that changes its size without the window', () => withEditor(async (page, center) => {
    await look(page, 300, 200);
    const size = async (width: string) => {
        await page.evaluate(width => { document.querySelector('main')!.style.width = width; }, width);
        await page.waitForFunction(width => (window as any).paper.view.viewSize.width === parseInt(width), width);
        return page.evaluate(() => {
            const {width, height, clientWidth, clientHeight} = (window as any).paper.view.element;
            return [width, height, clientWidth, clientHeight];
        });
    };
    assert.deepEqual(await size('2000px'), [2000, 600, 2000, 600]);
    assert.deepEqual(await size('500px'), [500, 600, 500, 600]);
    assert.deepEqual(await center(), [300, 200]);
}));

test('the drawing stays sharp on a display with another pixel ratio', () => withEditor(async (page, center) => {
    await look(page, 300, 200);
    await page.evaluate(() => {
        const {paper} = window as any;
        new paper.Path.Rectangle({point: [300, 200], size: [100, 100], fillColor: '#ff0000'});
        paper.view.update();
    });
    const display = await page.context().newCDPSession(page);
    // Chromium tells the page of an emulated ratio only when the window changes its size too. The canvas keeps its own.
    await page.evaluate(() => Object.assign(document.querySelector('main')!.style, {width: '800px', height: '600px'}));
    const move = async (deviceScaleFactor: number) => {
        await display.send('Emulation.setDeviceMetricsOverride',
            {width: 900 + deviceScaleFactor, height: 700, deviceScaleFactor, mobile: false});
        await page.waitForFunction(ratio => (window as any).paper.view.element.width === 800 * ratio, deviceScaleFactor, {timeout: 5000});
        return page.evaluate(ratio => {
            const {element, viewSize} = (window as any).paper.view;
            const red = (x: number, y: number) => element.getContext('2d').getImageData(x * ratio, y * ratio, 1, 1).data[0] === 255;
            // The square starts in the middle of the view and is 100 wide.
            return {size: [element.width, element.height], shown: [element.clientWidth, element.clientHeight],
                view: [viewSize.width, viewSize.height], square: [red(395, 295), red(405, 305), red(495, 395), red(505, 405)]};
        }, deviceScaleFactor);
    };
    const square = [false, true, true, false];
    // Twice, as a window goes from one display to the other and back.
    for (const ratio of [2, 1, 2, 1]) {
        assert.deepEqual(await move(ratio), {size: [800 * ratio, 600 * ratio], shown: [800, 600], view: [800, 600], square});
        assert.deepEqual(await center(), [300, 200]);
    }
}));
