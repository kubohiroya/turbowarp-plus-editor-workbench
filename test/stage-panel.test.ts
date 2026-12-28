import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {after, test} from 'node:test';
import {JSDOM} from 'jsdom';

const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
const {window} = dom;
const {document} = window;
class Observer {observe() {} unobserve() {} disconnect() {}}
Object.assign(window, {ResizeObserver: Observer});
Object.assign(globalThis, {window, document, IS_REACT_ACT_ENVIRONMENT: true, ResizeObserver: Observer});
const React = (await import('react')).default;
const {createPortal} = await import('react-dom');
const {createRoot} = await import('react-dom/client');
const {createStagePanel} = await import('../dist/stage-panel.js');
const {registerStage} = await import('../dist/stage-runtime.js');
after(() => window.close());
const h = React.createElement as any;

test('a separate window that closes before the stage is drawn does not take the editor down', async t => {
    const runtime = Object.assign(new EventEmitter(), {stageWidth: 480, stageHeight: 360, getTargetForStage: () => null, threads: []});
    const vm = {runtime, extensionManager: {addBuiltinExtension() {}}};
    assert.ok(registerStage(vm, () => 'en'));
    const Layout = React.createContext<any>({locale: 'en'});
    const Menu = React.createContext<any>({vm});
    const {StagePanel} = createStagePanel({WindowLayoutContext: Layout, StageDisplayMenuContext: Menu,
        layoutFlags: {standardLayout: true, stageDisplayMenu: false}, stageCanUndock: false, styles: {}} as any);
    // As a closed window's document, one that was never shown has no view.
    const child = document.implementation.createHTMLDocument();
    const mount = child.body;
    assert.equal(child.defaultView, null);
    const draw = (inputDocument?: Document) => h(StagePanel, {aspect: 4 / 3, defaultWidth: 480, floating: true, inputDocument,
        render: () => h('div', null, h('div', null, h('div', {'data-gui-stage': ''})))});
    const root = createRoot(document.querySelector('main')!);
    t.after(() => React.act(() => root.unmount()));
    await React.act(() => root.render(createPortal(draw(child), mount)));
    assert.ok(mount.querySelector('[data-gui-stage]'));
    // The stage then goes back into the editor.
    await React.act(() => root.render(draw()));
    assert.ok(document.querySelector('main [data-gui-stage]'));
});
