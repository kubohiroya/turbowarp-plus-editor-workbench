import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {cancelProjectLoad, extendVMManager, reduceProjectState} from '../dist/gui-project-load.js';

test('a stopped load keeps which project it was, and leaves every other action to the GUI', () => {
    const state = {loadingState: 'LOADING_VM_WITH_ID', projectId: '123', projectData: 'old', error: new Error('old')};
    assert.deepEqual(reduceProjectState(state, cancelProjectLoad()),
        {loadingState: 'NOT_LOADED', projectId: '123', projectData: null, error: null});
    assert.equal(state.projectData, 'old');
    assert.equal(reduceProjectState(state, {type: 'scratch-gui/modals/OPEN_MODAL'}), state);
});

test('the VM manager reports a loaded project after the GUI, and only passes on the failures nobody took', async t => {
    const dom = new JSDOM('<main></main>');
    const globals = {window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true};
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    const React = await import('react');
    const {createRoot} = await import('react-dom/client');
    const root = createRoot(dom.window.document.querySelector('main')!);
    t.after(() => {
        React.act(() => root.unmount());
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    const log: any[] = [];
    let given: any;
    const VMManager = (props: any) => {given = props; return null;};
    const vm = {};
    const Host = extendVMManager(VMManager, {loaded: of => log.push(['loaded', of === vm]),
        recoverLoad: error => {log.push(['asked', error]); return error === 'refused';}});
    React.act(() => root.render(React.createElement(Host, {vm, canSave: true,
        onLoadedProject: (...args) => log.push(['gui', ...args]), onError: error => log.push(['error', error])})));
    assert.equal(given.canSave, true);
    given.onLoadedProject('LOADING', false);
    given.onError('refused');
    given.onError('broken');
    assert.deepEqual(log, [['gui', 'LOADING', false], ['loaded', true], ['asked', 'refused'], ['asked', 'broken'], ['error', 'broken']]);
});
