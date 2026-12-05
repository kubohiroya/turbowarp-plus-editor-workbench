// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {installProjectFocus, projectFocusBlockClass, type ProjectFocusPorts} from '../dist/project-focus.js';
import {connectProjectSearchNavigation} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';

type Block = {id: string; opcode: string; topLevel?: boolean; x?: number; y?: number; next?: string};

function target(id: string, name: string, blocks: Block[], isStage = false) {
    return {id, isStage, isOriginal: true, getName: () => name, getCostumes: () => [], getSounds: () => [], variables: {},
        blocks: {getScripts: () => blocks.filter(block => block.topLevel).map(block => block.id),
            getBlock: (blockId: string | undefined) => blocks.find(block => block.id === blockId)}};
}

function setup(search: string) {
    const dom = new JSDOM('<!doctype html><head></head><body></body>', {url: 'https://workbench.test'});
    const document = dom.window.document;
    const project = {targets: [
        target('stage', 'Stage', [{id: 'backdrop', opcode: 'event_whenbackdropswitchesto', topLevel: true}], true),
        target('cat', 'Cat', [
            {id: 'flag', opcode: 'event_whenflagclicked', topLevel: true, x: 0, y: 0, next: 'move'},
            {id: 'move', opcode: 'motion_movesteps'}
        ])
    ]};
    let state = {phase: 'idle', sequence: 0};
    const listeners = new Set<() => void>();
    let editing = 'stage';
    const centred: string[] = [];
    const selected: string[] = [];
    const notices: string[] = [];
    const svg = new Map<string, Element>();
    const frames: Array<() => void> = [];
    const workspace = {
        getBlockById(id: string) {
            const owner = project.targets.find(item => item.id === editing);
            if (!owner?.blocks.getBlock(id)) return null;
            if (!svg.has(id)) svg.set(id, document.createElementNS('http://www.w3.org/2000/svg', 'g'));
            return {getSvgRoot: () => svg.get(id)!, select: () => { selected.push(id); }};
        },
        centerOnBlock(id: string) { centred.push(id); }
    };
    const ports: ProjectFocusPorts = {
        search, project, document,
        loadState: () => state,
        subscribeLoad(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        setEditingTarget(id) { editing = id; },
        editingTargetId: () => editing,
        workspace: () => workspace,
        notify: text => notices.push(text),
        locale: () => 'ja',
        nextFrame(callback) { frames.push(callback); return () => frames.splice(frames.indexOf(callback) >>> 0, 1); },
        frames: 30
    };
    return {
        dom, document, project, ports, centred, selected, notices, svg,
        load(phase: string) { state = {phase, sequence: state.sequence + 1}; listeners.forEach(listener => listener()); },
        flush() { for (let i = 0; i < 100 && frames.length; i++) frames.shift()!(); },
        setEditing(id: string) { editing = id; }
    };
}

test('without focus parameters nothing is installed', () => {
    const page = setup('?project_url=https://example.com/a.sb3');
    installProjectFocus(page.ports);
    page.load('loaded');
    page.flush();
    assert.deepEqual([page.centred, page.notices], [[], []]);
});

test('the first loaded project opens the named sprite with the block centred, selected and outlined', () => {
    const page = setup('?project_url=https://example.com/a.sb3&focus=project.json&focus_target=Cat&focus_script=1&focus_index=2');
    installProjectFocus(page.ports);
    page.flush();
    assert.deepEqual(page.centred, [], 'waits for the project');
    page.load('loading');
    page.load('loaded');
    page.flush();
    assert.deepEqual([page.centred, page.selected], [['move'], ['move']]);
    const root = page.svg.get('move')!;
    assert.ok(root.classList.contains(projectFocusBlockClass));
    assert.ok(page.document.getElementById('twpe-project-focus-style'));
    page.document.dispatchEvent(new page.dom.window.Event('pointerdown'));
    assert.ok(!root.classList.contains(projectFocusBlockClass), 'the outline goes at the next click');
    page.load('loaded');
    page.flush();
    assert.deepEqual(page.centred, ['move'], 'a later project is not focused');
});

test('the GUI switching back to another sprite while it shows the project is undone', () => {
    const page = setup('?focus_target=Cat&focus_block=move');
    page.ports.setEditingTarget = () => {};
    installProjectFocus(page.ports);
    page.load('loaded');
    page.setEditing('stage');
    page.ports.setEditingTarget = id => page.setEditing(id);
    page.flush();
    assert.deepEqual(page.centred, ['move']);
});

test('sprite tabs open the target through the project search navigation', () => {
    const page = setup('?focus_target=Cat&focus_block=move');
    const activated: string[] = [];
    let current = {id: 'view-stage', groupId: 'g', targetId: 'stage', section: 0};
    connectProjectSearchNavigation(page.project as never, {
        getViews: () => ({
            views: () => [current],
            currentView: () => current,
            activateView: () => true,
            select(id) { activated.push(id); current = {...current, id: `view-${id}`, targetId: id}; page.setEditing(id); },
            setViewSection: () => true,
            selectAsset() {}
        }),
        getTarget: () => undefined, getEditingTarget: () => undefined, centerBlock() {}, centerComment() {}
    });
    page.ports.setEditingTarget = () => assert.fail('the tabs open the target');
    installProjectFocus(page.ports);
    page.load('loaded');
    page.flush();
    assert.deepEqual([activated, page.centred], [['cat'], ['move']]);
});

test('a link that does not match the project shows a notice and leaves the project as it opened', () => {
    const page = setup('?focus_target=Dog&focus_block=move');
    installProjectFocus(page.ports);
    page.load('loaded');
    page.flush();
    assert.deepEqual([page.centred, page.notices], [[], ['リンクが指すスプライトが作品にありません（Dog）']]);
});

test('a failed load and stopping end the request quietly', () => {
    const failed = setup('?focus_target=Cat&focus_block=move');
    installProjectFocus(failed.ports);
    failed.load('failed');
    failed.load('loaded');
    failed.flush();
    assert.deepEqual([failed.centred, failed.notices], [[], []]);

    const stopped = setup('?focus_target=Cat&focus_block=move');
    const stop = installProjectFocus(stopped.ports);
    stopped.load('loaded');
    stop();
    stopped.flush();
    assert.deepEqual(stopped.centred, []);
});

test('a block the code area never shows is reported after the wait', () => {
    const page = setup('?focus_target=Cat&focus_block=move');
    page.ports.workspace = () => ({getBlockById: () => null, centerOnBlock: () => assert.fail()});
    installProjectFocus(page.ports);
    page.load('loaded');
    page.flush();
    assert.deepEqual(page.notices, ['リンクが指すブロックが作品にありません（move）']);
});
