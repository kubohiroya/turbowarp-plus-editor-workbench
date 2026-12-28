import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {test} from 'node:test';
import React from 'react';
import ReactDOM from 'react-dom';
import {act} from 'react-dom/test-utils';
import {JSDOM} from 'jsdom';
import {useSpriteTabs} from '../dist/sprite-tabs.js';
import {spriteEditorSections} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-editor-toolbar';

test('relationship controls update their own split view and survive a section change', async t => {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
    const resize = class {observe() {} unobserve() {} disconnect() {}};
    const globals = {window: dom.window, document: dom.window.document, Node: dom.window.Node,
        HTMLElement: dom.window.HTMLElement, Element: dom.window.Element,
        requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
        cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window), ResizeObserver: resize};
    Object.assign(globalThis, globals);
    Object.assign(dom.window, {ResizeObserver: resize});
    const mount = dom.window.document.querySelector('main');
    t.after(() => {
        act(() => {ReactDOM.unmountComponentAtNode(mount);});
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    const target = {id: 'hero', isOriginal: true, isStage: false, getName: () => 'Hero'};
    const vm = Object.assign(new EventEmitter(), {
        editingTarget: target, runtime: {targets: [target]}, setEditingTarget() {}
    });
    let tabs: ReturnType<typeof useSpriteTabs>;
    const getFunctions = () => ({targetId: target.id, isStage: false, functions: [{
        id: 'f', kind: 'procedure' as const, proccode: 'f', argumentNames: [], warp: false,
        x: 0, y: 0, calls: 0, scriptCalls: 0, callees: []
    }]});
    const viewAdapter = {
        capture() {}, restore() {}, renderInactive() {},
        relations: {
            getVisibility: () => ({function: true, message: true}),
            setVisibility() {},
            subscribe() {assert.fail('The background menu owns the code arrow filters');}
        }
    };
    const renderToolbar = (view, actions) => React.createElement('div', {'data-fixture-toolbar': view.id}, actions.sectionControls);
    function Host() {
        tabs = useSpriteTabs({available: true, enabled: true, multiView: true, vm, locale: 'en', activeSection: 0,
            className: 'fixture-tabs', resize() {}, getFunctions, renderToolbar, viewAdapter});
        return tabs.renderEditorTabRow(React.createElement('div', null, 'Native editor'));
    }
    await act(async () => {ReactDOM.render(React.createElement(Host), mount);});
    const controller = tabs.controller.current;
    assert.ok(controller);
    await act(async () => {controller.split('right');});
    const [first, second] = controller.targetTabs(target.id).map(view => view.id);
    assert.ok(first && second);
    const calls = spriteEditorSections.indexOf('calls');
    await act(async () => {
        controller.setViewSection(first, calls);
        controller.setViewSection(second, calls);
    });
    const toolbar = id => [...mount.querySelectorAll<HTMLElement>('[data-fixture-toolbar]')]
        .find(node => node.dataset.fixtureToolbar === id);
    const flow = id => toolbar(id).querySelector<HTMLButtonElement>('.tw-sprite-functions__flow-toggle button[aria-pressed="true"]');
    const graph = id => toolbar(id).closest('.tw-plus-sprite-tab-slot').querySelector('.tw-sprite-functions__graph');
    assert.equal(flow(first).dataset.direction, 'LR');
    assert.equal(flow(second).dataset.direction, 'LR');
    await act(async () => {toolbar(first).querySelector<HTMLButtonElement>('.tw-sprite-functions__flow-toggle button[data-direction="TD"]').click();});
    assert.equal(flow(first).dataset.direction, 'TD');
    assert.equal(graph(first).getAttribute('data-direction'), 'TD');
    assert.equal(flow(second).dataset.direction, 'LR');
    assert.equal(graph(second).getAttribute('data-direction'), 'LR');

    const filter = (id, label) => toolbar(id).querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    await act(async () => {filter(first, 'Messages').click();});
    assert.equal(filter(first, 'Messages').getAttribute('aria-pressed'), 'false');
    assert.equal(filter(second, 'Messages').getAttribute('aria-pressed'), 'true');

    const node = id => graph(id).querySelector<HTMLButtonElement>('.tw-sprite-functions__node[data-function-key="f"]');
    const position = id => {
        const style = node(id).parentElement.style;
        return {x: Number.parseFloat(style.left), y: Number.parseFloat(style.top)};
    };
    const before = position(first);
    const other = position(second);
    const pointer = (type, x, y) => new dom.window.MouseEvent(type, {
        button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true
    });
    await act(async () => {node(first).dispatchEvent(pointer('pointerdown', 10, 10));});
    await act(async () => {dom.window.dispatchEvent(pointer('pointermove', 60, 45));});
    await act(async () => {dom.window.dispatchEvent(pointer('pointerup', 60, 45));});
    const moved = position(first);
    assert.notDeepEqual(moved, before);
    assert.deepEqual(position(second), other, 'moving a node leaves the other split unchanged');

    await act(async () => {controller.setViewSection(first, 0);});
    assert.equal(toolbar(first).querySelector('button'), null, 'code has no relationship section controls');
    await act(async () => {controller.setViewSection(first, calls);});
    assert.deepEqual(position(first), moved, 'manual positions survive the graph being remounted');
    assert.deepEqual(position(second), other);
    assert.equal(flow(first).dataset.direction, 'TD');
    assert.equal(filter(first, 'Messages').getAttribute('aria-pressed'), 'false');
    assert.equal(flow(second).dataset.direction, 'LR');
    assert.equal(filter(second, 'Messages').getAttribute('aria-pressed'), 'true');
});

test('a view set to code keeps it when the views switch before the host has rendered the change', async t => {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
    const resize = class {observe() {} unobserve() {} disconnect() {}};
    const globals = {window: dom.window, document: dom.window.document, Node: dom.window.Node,
        HTMLElement: dom.window.HTMLElement, Element: dom.window.Element,
        requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
        cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window), ResizeObserver: resize};
    Object.assign(globalThis, globals);
    Object.assign(dom.window, {ResizeObserver: resize});
    const mount = dom.window.document.querySelector('main');
    t.after(() => {
        act(() => {ReactDOM.unmountComponentAtNode(mount);});
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    const target = {id: 'hero', isOriginal: true, isStage: false, getName: () => 'Hero'};
    const vm = Object.assign(new EventEmitter(), {
        editingTarget: target, runtime: {targets: [target]}, setEditingTarget() {}
    });
    const getFunctions = () => ({targetId: target.id, isStage: false, functions: []});
    const viewAdapter = {capture() {}, restore() {}, renderInactive() {}};
    const renderToolbar = view => React.createElement('div', {'data-fixture-toolbar': view.id});
    let tabs: ReturnType<typeof useSpriteTabs>;
    let requested: number;
    let render: (section: number) => void;
    function Host() {
        const [activeSection, setActiveSection] = React.useState(1);
        render = setActiveSection;
        tabs = useSpriteTabs({available: true, enabled: true, multiView: true, vm, locale: 'en', activeSection,
            // The host's store takes the change, and its next render brings it back here.
            activateSection: section => {requested = section;},
            className: 'fixture-tabs', resize() {}, getFunctions, renderToolbar, viewAdapter});
        return tabs.renderEditorTabRow(React.createElement('div', null, 'Native editor'));
    }
    await act(async () => {ReactDOM.render(React.createElement(Host), mount);});
    const controller = tabs.controller.current;
    const section = (id: string) => controller.views().find(view => view.id === id).section;
    const list = controller.currentView().id;
    const code = spriteEditorSections.indexOf('code');
    await act(async () => {controller.setViewSection(list, spriteEditorSections.indexOf('functions'));});
    let opened: string;
    await act(async () => {
        opened = controller.split('right', list) as string;
        controller.setViewSection(opened, code);
        controller.activateView(list);
        controller.activateView(opened);
    });
    assert.equal(section(opened), code);
    assert.equal(requested, code);
    await act(async () => {render(requested);});
    assert.equal(section(opened), code);
    // A tab picked in the host itself is still followed.
    await act(async () => {render(2);});
    assert.equal(section(opened), 2);
    await act(async () => {controller.activateView(list);});
    assert.equal(section(opened), 2);
});

test('standard layout labels each portaled section with its native tab', async t => {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
    const resize = class {observe() {} unobserve() {} disconnect() {}};
    const globals = {window: dom.window, document: dom.window.document, Node: dom.window.Node,
        HTMLElement: dom.window.HTMLElement, Element: dom.window.Element,
        requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
        cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window), ResizeObserver: resize};
    Object.assign(globalThis, globals);
    Object.assign(dom.window, {ResizeObserver: resize});
    const mount = dom.window.document.querySelector('main');
    t.after(() => {
        act(() => {ReactDOM.unmountComponentAtNode(mount);});
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    const target = {id: 'hero', isOriginal: true, isStage: false, getName: () => 'Hero'};
    const vm = Object.assign(new EventEmitter(), {editingTarget: target, runtime: {targets: [target]}, setEditingTarget() {}});
    const sections = ['code', 'costumes', 'sounds'];
    function Host({enabled}: {enabled: boolean}) {
        const [activeSection, setActiveSection] = React.useState(1);
        const tabs = useSpriteTabs({available: true, enabled, vm, locale: 'en', activeSection,
            className: 'fixture-tabs', resize() {}});
        const row = React.createElement('div', {role: 'tablist'}, sections.map((section, index) =>
            React.createElement('button', {key: section, id: section, role: 'tab',
                'aria-selected': index === activeSection, onClick: () => setActiveSection(index)}, section)));
        return React.createElement(React.Fragment, null, tabs.renderEditorTabRow(row),
            ...sections.map((section, index) => tabs.renderEditorPanel(index,
                React.createElement('input', {'data-section': section}))));
    }
    const render = (enabled: boolean) => act(async () => {ReactDOM.render(React.createElement(Host, {enabled}), mount);});
    const editor = (section: string) => mount.querySelector<HTMLInputElement>(`[data-section="${section}"]`);
    const panel = (section: string) => editor(section).closest<HTMLElement>('[role="tabpanel"]');
    await render(false);
    for (const section of sections) {
        const tab = document.getElementById(section);
        assert.equal(panel(section)?.getAttribute('aria-labelledby'), tab.id,
            `The ${section} editor resolves its native tab while portaled`);
        await act(async () => {document.getElementById(panel(section).getAttribute('aria-labelledby')).click();});
        assert.equal(panel(section).hidden, false);
        assert.equal(tab.getAttribute('aria-selected'), 'true');
    }
    const code = editor('code');
    code.value = 'Retain the editor element across layout changes';
    await render(true);
    await render(false);
    assert.equal(editor('code'), code);
    assert.equal(code.value, 'Retain the editor element across layout changes');
    assert.equal(panel('code').getAttribute('aria-labelledby'), 'code');
});
