import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test, {type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {getDocumentWorkspace, mountSpriteTabs} from '../dist/sprite-tabs.js';

function setupDom(t: TestContext) {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
    const globals = {
        window: dom.window,
        document: dom.window.document,
        Node: dom.window.Node,
        // Panels that stay rendered while hidden are placed by dockview on animation frames.
        requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
        cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
        ResizeObserver: class {
            observe() {}
            unobserve() {}
            disconnect() {}
        }
    };
    Object.assign(globalThis, globals);
    t.after(() => {
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    return dom.window.document;
}

for (const isStage of [false, true]) {
    test(`closing all tabs offers to reopen the selected ${isStage ? 'stage' : 'sprite'}`, t => {
        const document = setupDom(t);
        const target = {id: 'selected', isOriginal: true, isStage, getName: () => 'Selected'};
        const vm = Object.assign(new EventEmitter(), {
            runtime: {targets: [target]}, editingTarget: target,
            setEditingTarget() { this.emit('targetsUpdate'); }
        });
        const root = document.querySelector('main');
        let selected: string;
        const controller = mountSpriteTabs(root, document.createElement('div'), {
            vm, locale: 'ja', getSection: () => 0, activateSection() {}, resize() {},
            selectTarget: id => { selected = id; }, welcomeBrand: {logo: '/logo.svg', version: '0.4.1'}
        });
        assert.equal(root.querySelector<HTMLElement>('[data-palette-drop-target]')?.dataset.paletteDropTarget, target.id);
        root.querySelector<HTMLElement>('.dv-default-tab-action').click();
        assert.equal(root.querySelectorAll('.dv-tab').length, 0);
        const button = root.querySelector<HTMLButtonElement>('.tw-plus-workspace-welcome__open');
        assert.equal(button.textContent, isStage ? 'ステージを開く' : 'スプライトを開く');
        button.click();
        assert.equal(selected, target.id);
        assert.equal(root.querySelectorAll('.dv-tab').length, 1);
        assert.equal(root.querySelector('.tw-plus-workspace-welcome'), null);
        controller.dispose();
        assert.equal(vm.listenerCount('targetsUpdate'), 0);
    });
}

test('sprite tabs reuse the native editor, preserve its selected section, and follow the project', t => {
    const document = setupDom(t);
    const sprite = (id: string, name: string) => ({
        id, name, isOriginal: true, isStage: false, getName() { return this.name; }
    });
    const first = sprite('first', 'First');
    const second = sprite('second', 'Second');
    const vm = Object.assign(new EventEmitter(), {
        runtime: {targets: [first, second]},
        editingTarget: first,
        setEditingTarget(id: string) {
            this.editingTarget = this.runtime.targets.find(target => target.id === id);
            this.emit('targetsUpdate');
        }
    });
    const root = document.querySelector('main');
    const content = document.createElement('div');
    let section = 0;
    let selected = '';
    const controller = mountSpriteTabs(root, content, {vm, getSection: () => section,
        activateSection: next => { section = next; }, selectTarget: id => { selected = id; }, resize() {},
        reopenLabel: 'Reopen selected sprite'});
    try {
        const tab = (title: string) => [...root.querySelectorAll<HTMLElement>('.dv-tab')]
            .find(node => node.textContent.includes(title));
        assert.ok(tab('First'));
        assert.ok(tab('Second'));
        const firstSlot = content.parentElement;
        section = 1;
        controller.select(second.id);
        assert.equal(vm.editingTarget, second);
        assert.equal(selected, second.id);
        assert.equal(section, 1);
        assert.notEqual(content.parentElement, firstSlot);
        section = 2;
        vm.setEditingTarget(first.id);
        assert.equal(content.parentElement, firstSlot);
        assert.equal(section, 1);

        second.name = 'Renamed';
        vm.emit('targetsUpdate');
        assert.ok(tab('Renamed'));
        controller.select(second.id);
        assert.equal(section, 2);
        tab('Renamed').querySelector<HTMLElement>('.dv-default-tab-action').click();
        assert.equal(vm.editingTarget, first);
        assert.equal(tab('Renamed'), undefined);
        controller.select(second.id);
        assert.ok(tab('Renamed'));
        assert.equal(section, 2);

        const replacement = sprite(first.id, 'New project sprite');
        vm.runtime.targets = [replacement];
        vm.setEditingTarget(replacement.id);
        assert.equal(selected, replacement.id);
        assert.ok(tab('New project sprite'));
        assert.equal(root.querySelectorAll('.dv-tab').length, 1);

        tab('New project sprite').querySelector<HTMLElement>('.dv-default-tab-action').click();
        assert.equal(selected, '');
        vm.emit('targetsUpdate');
        assert.equal(root.querySelectorAll('.dv-tab').length, 0);
        controller.select(replacement.id);
        assert.ok(root.contains(content));
    } finally {
        controller.dispose();
    }
    assert.equal(vm.listenerCount('targetsUpdate'), 0);
});

test('a project with many sprites opens them as tabs in one group, not as split columns', t => {
    const document = setupDom(t);
    const sprite = (id: string) => ({id, isOriginal: true, isStage: false, getName: () => id});
    const stage = {id: 'stage', isOriginal: true, isStage: true, getName: () => 'Stage'};
    const sprites = ['a', 'b', 'c', 'd'].map(sprite);
    const vm = Object.assign(new EventEmitter(), {
        runtime: {targets: [stage, ...sprites]},
        editingTarget: sprites[2],
        setEditingTarget(id: string) {
            this.editingTarget = this.runtime.targets.find(target => target.id === id);
            this.emit('targetsUpdate');
        }
    });
    const root = document.querySelector('main');
    const controller = mountSpriteTabs(root, document.createElement('div'), {vm, getSection: () => 0,
        activateSection() {}, selectTarget() {}, resize() {}, reopenLabel: 'Reopen'});
    try {
        const groups = () => [...root.querySelectorAll('.dv-groupview')]
            .map(group => [...group.querySelectorAll('.dv-default-tab-content')].map(tab => tab.textContent));
        assert.deepEqual(groups(), [['a', 'b', 'c', 'd']]);
        assert.equal(root.querySelector('.dv-tab.dv-active-tab .dv-default-tab-content')?.textContent, 'c');

        vm.runtime.targets.push(sprite('e'));
        vm.emit('targetsUpdate');
        assert.deepEqual(groups(), [['a', 'b', 'c', 'd', 'e']]);
    } finally {
        controller.dispose();
    }
});

test('the stage tab uses the editor locale and sprite tabs keep their names', t => {
    const document = setupDom(t);
    const root = document.querySelector('main');
    const content = document.createElement('div');
    const stage = {id: 'stage', isOriginal: true, isStage: true, getName: () => 'Stage'};
    const sprite = {id: 'sprite', isOriginal: true, isStage: false, getName: () => 'Stage'};
    const vm = Object.assign(new EventEmitter(), {
        runtime: {targets: [stage, sprite]},
        editingTarget: sprite,
        setEditingTarget(id: string) {
            this.editingTarget = this.runtime.targets.find(target => target.id === id);
            this.emit('targetsUpdate');
        }
    });
    for (const [locale, title] of [['ja-JP', 'ステージ'], ['en', 'Stage']]) {
        vm.editingTarget = sprite;
        const controller = mountSpriteTabs(root, content, {
            vm, locale, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {}, reopenLabel: 'Reopen'
        });
        try {
            const titles = () => [...root.querySelectorAll('.dv-default-tab-content')].map(tab => tab.textContent);
            assert.deepEqual(titles(), ['Stage']);
            controller.select(stage.id);
            assert.equal(vm.editingTarget, stage);
            assert.deepEqual(titles(), ['Stage', title]);
            vm.emit('targetsUpdate');
            assert.deepEqual(titles(), ['Stage', title]);
        } finally {
            controller.dispose();
        }
    }
});

test('split views of one sprite preserve their own editor state and release it when closed', t => {
    const document = setupDom(t);
    const icon = {encodeDataURI: () => '/sprite.svg'};
    const sprite = {id: 'sprite', isOriginal: true, isStage: false, getName: () => 'Sprite',
        getCurrentCostume: () => ({asset: icon})};
    const vm = Object.assign(new EventEmitter(), {
        runtime: {targets: [sprite]},
        editingTarget: sprite,
        setEditingTarget() { throw new Error('Splitting a sprite must not change the VM target'); }
    });
    const root = document.querySelector('main');
    const content = document.createElement('div');
    let section = 0;
    let position = 'origin';
    let inactiveActions = 0;
    let assets: Parameters<Parameters<typeof mountSpriteTabs>[2]['selectTarget']>[1];
    const firstSound = {};
    const secondSound = {};
    const disposed: string[] = [];
    const controller = mountSpriteTabs(root, content, {
        vm, multiView: true, getSection: () => section, activateSection: next => { section = next; },
        selectTarget(id, selections) { assets = selections; }, resize() {}, reopenLabel: 'Reopen',
        viewAdapter: {
            capture: () => position,
            renderInactive(body, view, snapshot: string | undefined) {
                const state = document.createElement('span');
                state.dataset.viewId = view.id;
                state.textContent = snapshot;
                state.addEventListener('click', () => { inactiveActions++; });
                body.append(state);
                return () => state.remove();
            },
            restore(view, snapshot) {
                position = snapshot ?? 'default';
            },
            dispose(view, snapshot) { disposed.push(snapshot); }
        }
    });
    try {
        const original = controller.currentView();
        position = 'left-position';
        assets.sounds.remember(sprite, secondSound);
        section = 1;
        const right = controller.split('right');
        assert.ok(right && right !== original.id);
        assert.equal(controller.currentView().id, right);
        assert.equal(controller.currentView().targetId, original.targetId);
        assert.equal(controller.currentView().section, 1);
        assert.equal(assets.sounds.restore(sprite, [secondSound, firstSound]), 0);
        assets.sounds.remember(sprite, firstSound);
        assert.equal(assets.sounds.restore({...sprite}, [firstSound]), undefined);
        assert.equal(root.querySelectorAll('.dv-groupview').length, 2);
        assert.equal(root.querySelectorAll('img[src="/sprite.svg"]').length, 2);
        assert.equal(root.querySelector('[data-view-id="sprite"]').textContent, 'left-position');

        controller.setViewSection(right, 2);
        position = 'right-position';
        root.querySelector('[data-view-id="sprite"]').dispatchEvent(
            new document.defaultView.Event('click', {bubbles: true}));
        assert.equal(controller.currentView().id, original.id);
        assert.equal(inactiveActions, 0);
        assert.equal(section, 1);
        assert.equal(position, 'left-position');
        assert.equal(assets.sounds.restore(sprite, [firstSound, secondSound]), 1);
        assert.equal(assets.costumes.restore(sprite, [firstSound, secondSound]), undefined);

        assert.equal(controller.activateView(right), true);
        assert.equal(section, 2);
        assert.equal(position, 'right-position');
        assert.equal(assets.sounds.restore(sprite, [firstSound, secondSound]), 0);
        controller.setViewSection(right, 0);
        assert.equal(position, 'default');
        position = 'code-position';
        controller.setViewSection(right, 2);
        assert.equal(position, 'right-position');
        const below = controller.split('below');
        assert.equal(root.querySelectorAll('.dv-groupview').length, 3);
        assert.equal(controller.currentView().id, below);
        assert.equal(controller.closeSplit(below), true);
        assert.equal(controller.closeSplit(right), true);
        assert.equal(controller.closeSplit(), false);
        assert.equal(controller.currentView().id, original.id);
        assert.equal(controller.views().length, 1);
        assert.equal(section, 1);
        assert.equal(position, 'left-position');
        assert.ok(disposed.includes('right-position'));
    } finally {
        controller.dispose();
    }
    assert.equal(vm.listenerCount('targetsUpdate'), 0);
});

test('the message section is reachable only when the host renders it', t => {
    const document = setupDom(t);
    const sprite = {id: 'sprite', isOriginal: true, isStage: false, getName: () => 'Sprite',
        getCurrentCostume: () => ({asset: {encodeDataURI: () => '/sprite.svg'}})};
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [sprite]}, editingTarget: sprite});
    const root = document.querySelector('main');
    let slots: {kind: string}[] = [];
    const mount = (options: object) => mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {},
        reopenLabel: 'Reopen', onAssetPreviewSlots: next => { slots = [...next]; }, ...options
    });

    const native = mount({});
    try {
        const {id} = native.currentView();
        assert.equal(native.setViewSection(id, 3), false);
        assert.equal(native.setViewSection(id, 4), false);
        assert.equal(native.setViewSection(id, 5), false);
        assert.equal(native.setViewSection(id, 2), true);
    } finally {
        native.dispose();
    }

    const both = mount({variables: true, messages: true});
    try {
        const {id} = both.currentView();
        assert.equal(both.setViewSection(id, 3), true);
        assert.deepEqual(slots.map(slot => slot.kind), ['variables']);
        assert.equal(both.setViewSection(id, 4), true);
        assert.deepEqual(slots.map(slot => slot.kind), ['messages']);
        assert.equal(both.setViewSection(id, 5), false);
        assert.equal(both.currentView().section, 4);
    } finally {
        both.dispose();
    }

    const all = mount({variables: true, messages: true, functions: true});
    try {
        const {id} = all.currentView();
        assert.equal(all.setViewSection(id, 5), true);
        assert.deepEqual(slots.map(slot => [slot.kind, slot.editable]), [['functions', true]]);
        // The call graph is a section of its own, numbered after the others so saved layouts keep theirs.
        assert.equal(all.setViewSection(id, 6), true);
        assert.deepEqual(slots.map(slot => [slot.kind, slot.editable]), [['calls', true]]);
        assert.equal(all.setViewSection(id, 7), false);
        assert.equal(all.currentView().section, 6);
    } finally {
        all.dispose();
    }

    const messagesOnly = mount({messages: true});
    try {
        const {id} = messagesOnly.currentView();
        assert.equal(messagesOnly.setViewSection(id, 3), false);
        assert.equal(messagesOnly.setViewSection(id, 4), true);
        assert.deepEqual(slots.map(slot => slot.kind), ['messages']);
    } finally {
        messagesOnly.dispose();
    }
});

test('returning the active view to a native section hides the variables, messages and functions pane', t => {
    const document = setupDom(t);
    const sprite = {id: 'sprite', isOriginal: true, isStage: false, getName: () => 'Sprite',
        getCurrentCostume: () => ({asset: {encodeDataURI: () => '/sprite.svg'}})};
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [sprite]}, editingTarget: sprite});
    const root = document.querySelector('main');
    let slots: {kind: string}[] = [];
    const controller = mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, variables: true, messages: true, functions: true, getSection: () => 0, activateSection() {},
        selectTarget() {}, resize() {}, reopenLabel: 'Reopen', onAssetPreviewSlots: next => { slots = [...next]; }
    });
    const pane = () => root.querySelector<HTMLElement>('.tw-plus-sprite-tab-asset-preview');
    try {
        const {id} = controller.currentView();
        for (const [section, kind] of [[3, 'variables'], [4, 'messages'], [5, 'functions']] as const) {
            for (const native of [0, 1, 2]) {
                assert.equal(controller.setViewSection(id, section), true);
                assert.deepEqual(slots.map(slot => slot.kind), [kind]);
                assert.equal(pane().hidden, false);
                // The native editor takes the pane's place; a pane left visible pushes it out of view.
                assert.equal(controller.setViewSection(id, native), true);
                assert.deepEqual(slots, []);
                assert.equal(pane().hidden, true, `${kind} pane stays visible after section ${native}`);
            }
        }
    } finally {
        controller.dispose();
    }
});

test('documents of one area open in their own split, gathered under tab groups', async t => {
    const document = setupDom(t);
    const sprite = {id: 'sprite', isOriginal: true, isStage: false, getName: () => 'Sprite',
        getCurrentCostume: () => ({asset: {encodeDataURI: () => '/sprite.svg'}})};
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [sprite]}, editingTarget: sprite});
    const root = document.querySelector('main');
    const controller = mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {}, reopenLabel: 'Reopen'
    });
    const mounted: string[] = [];
    const request = (documentId: string, tabGroup?: {id: string; label: string; color?: string}, area = 'diff') => ({
        reference: {providerId: 'test', documentId}, filename: documentId, title: documentId, transient: true,
        area, tabGroup, inactive: documentId !== 'first',
        mount(element: HTMLElement) {
            mounted.push(documentId);
            element.textContent = documentId;
            return {requestClose() {}, dispose() {}};
        }
    });
    try {
        const workspace = getDocumentWorkspace(vm);
        const stage = {id: 'stage', label: 'Stage', color: 'blue'};
        const cat = {id: 'cat', label: 'Cat', color: 'green'};
        workspace.open(request('first', stage));
        workspace.open(request('second', stage));
        workspace.open(request('third', cat));
        workspace.open(request('overview'));
        assert.deepEqual(mounted, ['first', 'second', 'third', 'overview']);
        const groups = [...root.querySelectorAll('.dv-groupview')];
        assert.equal(groups.length, 2, 'the area opens one split beside the sprite tabs');
        const tabs = (group: Element) => [...group.querySelectorAll('.dv-tab')].map(tab => tab.textContent);
        assert.deepEqual(tabs(groups[0]), ['Sprite']);
        assert.ok(tabs(groups[1]).join().includes('first'));
        assert.equal(groups[1].querySelectorAll('.dv-tab').length, 4);
        // dockview draws the chips once the tab groups settle, after the current task.
        await Promise.resolve();
        const chips = [...groups[1].querySelectorAll('.dv-tab-group-chip')].map(chip => chip.textContent);
        assert.deepEqual(chips, ['Stage', 'Cat']);
        // The first tab of the area is the one brought forward; the others wait behind it.
        assert.equal(groups[1].querySelector('.dv-active-tab')?.textContent, 'first');
        // A document of another area opens in another split.
        workspace.open(request('elsewhere', undefined, 'other'));
        assert.equal(root.querySelectorAll('.dv-groupview').length, 3);
    } finally {
        controller.dispose();
    }
});

/** Keeps layouts in memory, standing in for IndexedDB. */
function memoryLayoutStore(layouts: Record<string, string> = {}, exact = true) {
    let tabs: 'top' | 'left' | undefined;
    let sectionsHidden: boolean | undefined;
    let thumbnailHidden: boolean | undefined;
    const opened: string[] = [];
    const writes: string[] = [];
    const store = {
        async open(identity: {name: string}) {
            opened.push(identity.name);
            const layout = layouts[identity.name];
            return {layout, exact: Boolean(layout) && exact, saved: Boolean(layout),
                async write(raw: string) { writes.push(raw); }};
        },
        async readTabsPosition() { return tabs; },
        async writeTabsPosition(position: 'top' | 'left') { tabs = position; },
        async readSectionsHidden() { return sectionsHidden; },
        async writeSectionsHidden(hidden: boolean) { sectionsHidden = hidden; },
        async readThumbnailHidden() { return thumbnailHidden; },
        async writeThumbnailHidden(hidden: boolean) { thumbnailHidden = hidden; }
    };
    return {store, opened, writes, tabs: () => tabs, sectionsHidden: () => sectionsHidden,
        thumbnailHidden: () => thumbnailHidden};
}

function spriteTarget(id: string, name: string) {
    return {id, isOriginal: true, isStage: false, getName: () => name,
        getCurrentCostume: () => ({asset: {encodeDataURI: () => `/${id}.svg`}})};
}

/** A layout with each named sprite in its own split, from left to right. */
function splitLayout(...names: string[]) {
    const panels = Object.fromEntries(names.map((name, index) =>
        [`view-${index}`, {kind: 'sprite', name, stage: false, section: 0}]));
    return JSON.stringify({version: 1, project: 'saved project', activeGroup: 'group-0', editingView: 'view-0', panels,
        grid: {width: 1000, height: 700, orientation: 'HORIZONTAL', root: {type: 'branch', size: 700,
            data: names.map((_, index) => ({type: 'leaf', size: 1000 / names.length,
                data: {id: `group-${index}`, views: [`view-${index}`], activeView: `view-${index}`}}))}}});
}

test('a project found by its file reopens its splits and leaves out sprites it no longer has', async t => {
    const document = setupDom(t);
    const first = spriteTarget('first', 'First');
    const renamed = spriteTarget('second', 'Renamed');
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [first, renamed]}, editingTarget: first});
    const root = document.querySelector('main');
    const {store} = memoryLayoutStore({'Game.sb3': splitLayout('First', 'Second', 'First')});
    const controller = mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {}, reopenLabel: 'Reopen',
        workspaceLayout: {store, identify: () => ({kind: 'anonymous', name: 'Game.sb3'})}
    });
    try {
        await controller.layoutSettled();
        const groups = [...root.querySelectorAll('.dv-groupview')].map(group =>
            [...group.querySelectorAll('.dv-tab')].map(tab => tab.textContent));
        assert.deepEqual(groups, [['First'], ['First(2)']], 'the split of the renamed sprite is left out');
    } finally {
        controller.dispose();
    }
});

test('a project found only by its name and sprites opens with the default layout when its sprites changed', async t => {
    const document = setupDom(t);
    const first = spriteTarget('first', 'First');
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [first]}, editingTarget: first});
    const root = document.querySelector('main');
    const {store} = memoryLayoutStore({'Game': splitLayout('First', 'First')}, false);
    const controller = mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {}, reopenLabel: 'Reopen',
        workspaceLayout: {store, identify: () => ({kind: 'anonymous', name: 'Game'})}
    });
    try {
        await controller.layoutSettled();
        assert.equal(root.querySelectorAll('.dv-groupview').length, 1);
    } finally {
        controller.dispose();
    }
});

test('each project that loads reopens the layout it was left with', async t => {
    const document = setupDom(t);
    const first = spriteTarget('first', 'First');
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [first]}, editingTarget: first});
    const root = document.querySelector('main');
    const {store, opened} = memoryLayoutStore({'b.sb3': splitLayout('Hero', 'Enemy')});
    let loading = false;
    let name = 'a.sb3';
    const listeners = new Set<() => void>();
    const controller = mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {}, reopenLabel: 'Reopen',
        workspaceLayout: {store, identify: () => ({kind: 'anonymous', name}), isProjectLoading: () => loading,
            subscribeProject(listener) {
                listeners.add(listener);
                return () => listeners.delete(listener);
            }}
    });
    const notify = () => { for (const listener of listeners) listener(); };
    try {
        await controller.layoutSettled();
        assert.deepEqual(opened, ['a.sb3']);
        assert.equal(root.querySelectorAll('.dv-groupview').length, 1);

        loading = true;
        notify();
        const hero = spriteTarget('hero', 'Hero');
        vm.runtime.targets = [hero, spriteTarget('enemy', 'Enemy')];
        vm.editingTarget = hero;
        name = 'b.sb3';
        vm.emit('targetsUpdate');
        loading = false;
        notify();
        await controller.layoutSettled();
        assert.deepEqual(opened, ['a.sb3', 'b.sb3']);
        const groups = [...root.querySelectorAll('.dv-groupview')].map(group =>
            [...group.querySelectorAll('.dv-tab')].map(tab => tab.textContent));
        assert.deepEqual(groups, [['Hero'], ['Enemy']]);
    } finally {
        controller.dispose();
    }
});

function fileScreenState(state: {savedAt: number; slices: Record<string, unknown>} | undefined) {
    const slices = new Map<string, {capture(): unknown}>();
    return {
        slices,
        register(key: string, slice: {capture(): unknown}) {
            slices.set(key, slice);
            return () => slices.delete(key);
        },
        whenLoaded: async () => state && {version: 1 as const, ...state},
        capture: () => undefined,
        dispose() {}
    };
}

const tabGroups = (root: Element) => [...root.querySelectorAll('.dv-groupview')].map(group =>
    [...group.querySelectorAll('.dv-tab')].map(tab => tab.textContent));

for (const [title, localSavedAt, expected] of [
    ['the layout saved in the project file wins over an older one kept in this browser', 10, [['Hero'], ['Enemy']]],
    ['a layout kept in this browser after the file was saved wins over the file', 30, [['Enemy'], ['Hero']]]
] as const) {
    test(title, async t => {
        const document = setupDom(t);
        const targets = [spriteTarget('hero', 'Hero'), spriteTarget('enemy', 'Enemy')];
        // Each saved layout was left editing its first tab.
        const vm = Object.assign(new EventEmitter(), {runtime: {targets},
            editingTarget: targets.find(target => target.getName() === expected[0][0])});
        const root = document.querySelector('main');
        const store = {
            async open() {
                return {layout: splitLayout('Enemy', 'Hero'), exact: true, saved: true, savedAt: localSavedAt,
                    async write() {}};
            },
            async readTabsPosition() { return undefined; },
            async writeTabsPosition() {}
        };
        const screenState = fileScreenState({savedAt: 20, slices: {workspace: JSON.parse(splitLayout('Hero', 'Enemy'))}});
        const controller = mountSpriteTabs(root, document.createElement('div'), {
            vm, multiView: true, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {}, reopenLabel: 'Reopen',
            workspaceLayout: {store, identify: () => ({kind: 'anonymous', name: 'Game.sb3'}), screenState}
        });
        try {
            await controller.layoutSettled();
            assert.deepEqual(tabGroups(root), expected);
            const saved = screenState.slices.get('workspace')!.capture() as {panels: Record<string, {name: string}>};
            assert.deepEqual(Object.values(saved.panels).map(panel => panel.name).sort(), ['Enemy', 'Hero'],
                'saving the project writes the workspace on screen');
        } finally {
            controller.dispose();
        }
        assert.equal(screenState.slices.size, 0, 'the workspace slice is removed with the tabs');
    });
}

test('a tab reopens with the costume, sound and code area it showed when the project file was saved', async t => {
    const document = setupDom(t);
    const costumes = [{assetId: 'a'}, {assetId: 'b'}];
    const sounds = [{}, {}];
    const hero = {...spriteTarget('hero', 'Hero'), getCostumes: () => costumes, getSounds: () => sounds};
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [hero, spriteTarget('enemy', 'Enemy')]},
        editingTarget: hero});
    const root = document.querySelector('main');
    const content = document.createElement('div');
    const layout = JSON.parse(splitLayout('Hero', 'Enemy'));
    layout.panels['view-0'].pane = {costume: 1, sound: 0, code: {scroll: 'saved'}, unknown: true};
    const screenState = fileScreenState({savedAt: 1, slices: {workspace: layout}});
    let assets: Parameters<Parameters<typeof mountSpriteTabs>[2]['selectTarget']>[1];
    const restored: unknown[] = [];
    const {store} = memoryLayoutStore();
    const controller = mountSpriteTabs(root, content, {
        vm, multiView: true, getSection: () => 0, activateSection() {}, resize() {}, reopenLabel: 'Reopen',
        selectTarget(id, selections) { if (id === 'hero') assets = selections; },
        viewAdapter: {
            capture: () => 'captured',
            renderInactive() {},
            restore(view, snapshot) { if (view.targetId === 'hero') restored.push(snapshot); },
            serialize: (view, snapshot) => ({scroll: snapshot ?? 'on screen'}),
            deserialize: (view, value) => typeof value.scroll === 'string' ? value.scroll : undefined
        },
        workspaceLayout: {store, identify: () => ({kind: 'anonymous', name: 'Game.sb3'}), screenState}
    });
    try {
        await controller.layoutSettled();
        assert.equal(assets!.costumes.restore(hero, costumes), 1);
        assert.equal(assets!.sounds.restore(hero, sounds), 0);
        assert.equal(restored.at(-1), 'saved', 'the code area is put back where it was');

        assets!.sounds.remember(hero, sounds[1]);
        const saved = screenState.slices.get('workspace')!.capture() as {panels: Record<string, {pane?: object}>};
        assert.deepEqual(saved.panels['view-0'].pane, {costume: 1, sound: 1, code: {scroll: 'on screen'}},
            'a save reads the selections and the code area on screen');
    } finally {
        controller.dispose();
    }
});

test('a project file without a browser record opens with the layout saved in the file', async t => {
    const document = setupDom(t);
    const hero = spriteTarget('hero', 'Hero');
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [hero, spriteTarget('enemy', 'Enemy')]},
        editingTarget: hero});
    const root = document.querySelector('main');
    const {store} = memoryLayoutStore();
    const screenState = fileScreenState({savedAt: 1, slices: {workspace: JSON.parse(splitLayout('Hero', 'Enemy'))}});
    const controller = mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {}, reopenLabel: 'Reopen',
        workspaceLayout: {store, identify: () => ({kind: 'anonymous', name: 'Other.sb3'}), screenState}
    });
    try {
        await controller.layoutSettled();
        assert.deepEqual(tabGroups(root), [['Hero'], ['Enemy']]);
    } finally {
        controller.dispose();
    }
});

test('a host can wait until the restored layout and every change are saved', async t => {
    const document = setupDom(t);
    const first = spriteTarget('first', 'First');
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [first]}, editingTarget: first});
    const root = document.querySelector('main');
    const written: string[] = [];
    let started = 0;
    let finishWrites: () => void;
    const released = new Promise<void>(resolve => { finishWrites = resolve; });
    const store = {
        async open() {
            return {layout: undefined, exact: false, saved: true, async write(raw: string) {
                started++;
                await released;
                written.push(raw);
            }};
        },
        async readTabsPosition() { return undefined; },
        async writeTabsPosition() {}
    };
    const controller = mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {}, reopenLabel: 'Reopen',
        workspaceLayout: {store, identify: () => ({kind: 'anonymous', name: 'Game'})}
    });
    try {
        await controller.layoutSettled();
        assert.equal(root.dataset.workspaceLayout, 'settled');
        controller.split('right');
        let settled = false;
        const waiting = controller.layoutSettled().then(() => { settled = true; });
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(root.dataset.workspaceLayout, 'pending');
        assert.equal(settled, false, 'the write is still in the store');
        assert.ok(started > 0);
        finishWrites!();
        await waiting;
        assert.equal(written.length, started, 'every write had finished');
        assert.equal(JSON.parse(written.at(-1)!).grid.root.data.length, 2, 'the saved layout has the new split');
        assert.equal(root.dataset.workspaceLayout, 'settled');
    } finally {
        controller.dispose();
    }
});

test('the layout menu stands the tabs of every split in a column and remembers the choice', async t => {
    const document = setupDom(t);
    const sprite = {id: 'sprite', isOriginal: true, isStage: false, getName: () => 'Sprite',
        getCurrentCostume: () => ({asset: {encodeDataURI: () => '/sprite.svg'}})};
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [sprite]}, editingTarget: sprite});
    const root = document.querySelector('main');
    const layouts = memoryLayoutStore();
    const mount = () => mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, locale: 'ja', getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {},
        reopenLabel: 'Reopen', workspaceLayout: {store: layouts.store}
    });
    const item = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.tw-plus-sprite-layout-menu-popup button')]
        .find(button => button.textContent === label);
    const openMenu = () => root.querySelector<HTMLButtonElement>('.tw-plus-sprite-layout-menu-trigger').click();
    const positions = () => [...root.querySelectorAll('.dv-groupview')].map(group =>
        group.classList.contains('dv-groupview-header-left') ? 'left' : 'top');
    let controller = mount();
    try {
        controller.split('right');
        openMenu();
        assert.ok(item('タブを垂直に並べて表示'));
        assert.equal(item('タブを水平に並べて表示'), undefined);
        item('タブを垂直に並べて表示').click();
        assert.equal(layouts.tabs(), 'left');
        assert.deepEqual(positions(), ['left', 'left']);
        openMenu();
        assert.ok(item('タブを水平に並べて表示'), 'the item names the arrangement it switches to');
        document.body.dispatchEvent(new document.defaultView.Event('pointerdown', {bubbles: true}));
    } finally {
        controller.dispose();
    }
    root.replaceChildren();
    controller = mount();
    try {
        await controller.layoutSettled();
        assert.ok(positions().every(position => position === 'left'), 'a new workspace keeps the column');
        assert.deepEqual(layouts.writes, [], 'the tab position is not written over a layout');
    } finally {
        controller.dispose();
    }
});

test('the layout menu hides the section buttons of every sprite tab and remembers the choice', async t => {
    const document = setupDom(t);
    const sprite = spriteTarget('sprite', 'Sprite');
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [sprite]}, editingTarget: sprite});
    const root = document.querySelector('main');
    const layouts = memoryLayoutStore();
    const mount = () => mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, locale: 'ja', getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {},
        onToolbarSlots() {}, reopenLabel: 'Reopen', workspaceLayout: {store: layouts.store}
    });
    const item = () => [...document.querySelectorAll<HTMLButtonElement>('.tw-plus-sprite-layout-menu-popup button')]
        .find(button => button.textContent === 'パネル切り替えボタンを表示');
    const openMenu = () => root.querySelector<HTMLButtonElement>('.tw-plus-sprite-layout-menu-trigger').click();
    const hidden = () => [...root.querySelectorAll('.tw-plus-sprite-tab-toolbar')]
        .map(toolbar => toolbar.hasAttribute('data-sections-hidden'));
    let controller = mount();
    try {
        controller.split('right');
        assert.deepEqual(hidden(), [false, false]);
        openMenu();
        assert.equal(item().getAttribute('role'), 'menuitemcheckbox');
        assert.equal(item().getAttribute('aria-checked'), 'true', 'the buttons are shown at first');
        assert.deepEqual([...document.querySelector('.tw-plus-sprite-layout-menu-popup').children].slice(-5)
            .map(child => child.getAttribute('role') === 'separator' ? '-' : child.textContent),
        ['-', 'タブを垂直に並べて表示', '-', 'パネル切り替えボタンを表示', 'サムネイルを表示']);
        item().click();
        assert.equal(layouts.sectionsHidden(), true);
        assert.deepEqual(hidden(), [true, true]);
        openMenu();
        assert.equal(item().getAttribute('aria-checked'), 'false', 'the same item is left unchecked');
        item().click();
        assert.deepEqual(hidden(), [false, false]);
        assert.equal(layouts.sectionsHidden(), false);
        openMenu();
        item().click();
    } finally {
        controller.dispose();
    }
    root.replaceChildren();
    controller = mount();
    try {
        await controller.layoutSettled();
        assert.ok(hidden().length > 0 && hidden().every(Boolean), 'a new workspace keeps the buttons hidden');
    } finally {
        controller.dispose();
    }
});

test('the layout menu leaves out the section buttons item when the tabs have no toolbar', async t => {
    const document = setupDom(t);
    const sprite = spriteTarget('sprite', 'Sprite');
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [sprite]}, editingTarget: sprite});
    const root = document.querySelector('main');
    const controller = mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, locale: 'en', getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {},
        reopenLabel: 'Reopen'
    });
    try {
        root.querySelector<HTMLButtonElement>('.tw-plus-sprite-layout-menu-trigger').click();
        const labels = [...document.querySelectorAll('.tw-plus-sprite-layout-menu-popup button')].map(button => button.textContent);
        assert.ok(labels.includes('Show tabs vertically'));
        assert.ok(!labels.includes('Show panel switch buttons'));
        const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.tw-plus-sprite-layout-menu-popup button')]
            .find(item => item.textContent === label)!;
        assert.equal(button('Open panel fullscreen').disabled, true, 'fullscreen is unavailable without the browser API');
        assert.equal(button('Maximize panel').disabled, false, 'maximizing remains available');
        const order = [...document.querySelector('.tw-plus-sprite-layout-menu-popup').children]
            .map(child => child.getAttribute('role') === 'separator' ? '-' : child.textContent);
        assert.deepEqual(order, ['Split right', 'Split below', 'Close this split', 'Maximize panel', 'Open panel fullscreen', '-',
            'Show tabs vertically', '-', 'Show thumbnail'],
            'groups are divided, and a missing group leaves no extra divider');
    } finally {
        controller.dispose();
    }
});

test('the layout menu hides the costume thumbnail of every sprite tab and remembers the choice', async t => {
    const document = setupDom(t);
    const sprite = spriteTarget('sprite', 'Sprite');
    const vm = Object.assign(new EventEmitter(), {runtime: {targets: [sprite]}, editingTarget: sprite});
    const root = document.querySelector('main');
    const layouts = memoryLayoutStore();
    const mount = () => mountSpriteTabs(root, document.createElement('div'), {
        vm, multiView: true, locale: 'en', getSection: () => 0, activateSection() {}, selectTarget() {}, resize() {},
        reopenLabel: 'Reopen', workspaceLayout: {store: layouts.store}
    });
    const item = () => [...document.querySelectorAll<HTMLButtonElement>('.tw-plus-sprite-layout-menu-popup button')]
        .find(button => button.textContent === 'Show thumbnail');
    const openMenu = () => root.querySelector<HTMLButtonElement>('.tw-plus-sprite-layout-menu-trigger').click();
    const hidden = () => [...root.querySelectorAll('.tw-plus-sprite-tab-body')]
        .map(body => body.hasAttribute('data-thumbnail-hidden'));
    let controller = mount();
    try {
        controller.split('right');
        assert.deepEqual(hidden(), [false, false]);
        openMenu();
        assert.equal(item().getAttribute('aria-checked'), 'true');
        assert.ok(item().querySelector('path').getAttribute('d'), 'a check mark is drawn');
        item().click();
        assert.equal(layouts.thumbnailHidden(), true);
        assert.deepEqual(hidden(), [true, true]);
        openMenu();
        assert.equal(item().getAttribute('aria-checked'), 'false');
        assert.equal(item().querySelector('path').getAttribute('d'), '', 'no check mark is drawn');
        item().click();
        assert.deepEqual(hidden(), [false, false]);
        assert.equal(layouts.thumbnailHidden(), false);
        openMenu();
        item().click();
    } finally {
        controller.dispose();
    }
    root.replaceChildren();
    controller = mount();
    try {
        await controller.layoutSettled();
        assert.ok(hidden().length > 0 && hidden().every(Boolean), 'a new workspace keeps the thumbnail hidden');
    } finally {
        controller.dispose();
    }
});

function mountTwoSprites(t: TestContext, options: Record<string, unknown> = {}) {
    const document = setupDom(t);
    const store = Object.assign(new EventEmitter(), {
        projectChanged: false,
        getState: () => ({scratchGui: {projectChanged: store.projectChanged}}),
        subscribe(listener: () => void) {
            store.on('change', listener);
            return () => { store.off('change', listener); };
        }
    });
    Object.assign(document.defaultView, {ReduxStore: store});
    const sprite = (id: string) => ({
        id, x: 0, isOriginal: true, isStage: false, getName: () => id,
        toJSON() { return {x: this.x, costume: 0, costumes: [] as object[], sounds: [] as object[]}; }
    });
    const [first, second] = [sprite('first'), sprite('second')];
    const vm = Object.assign(new EventEmitter(), {
        runtime: Object.assign(new EventEmitter(), {targets: [first, second]}), editingTarget: first,
        setEditingTarget(id: string) {
            this.editingTarget = this.runtime.targets.find(target => target.id === id);
            this.emit('targetsUpdate');
        }
    });
    const root = document.querySelector('main');
    const selected: string[] = [];
    const content = document.createElement('div');
    const controller = mountSpriteTabs(root, content, {
        vm, multiView: true, locale: 'ja', getSection: () => 0, activateSection() {}, resize() {},
        selectTarget(id: string) { selected.push(id); vm.setEditingTarget(id); }, ...options
    } as Parameters<typeof mountSpriteTabs>[2]);
    const frame = () => new Promise(resolve => document.defaultView.requestAnimationFrame(resolve));
    const markers = () => [...root.querySelectorAll<HTMLElement>('[data-tw-plus-unsaved-tab]')].map(marker => !marker.hidden);
    return {store, vm, first, document, root, content, selected, controller, frame, markers};
}

test('a tab shows the unsaved marker for a changed sprite and for a document with edits', async t => {
    const {store, vm, first, document, controller, frame, markers} = mountTwoSprites(t);
    assert.deepEqual(markers(), [false, false]);
    first.x = 10;
    store.projectChanged = true;
    store.emit('change');
    await frame();
    assert.deepEqual(markers(), [true, false]);
    store.projectChanged = false;
    store.emit('change');
    assert.deepEqual(markers(), [false, false], 'saving clears the marker');

    let panel: HTMLElement;
    let disposed = 0;
    getDocumentWorkspace(vm).open({reference: {providerId: 'notes', documentId: 'one'}, filename: 'a.yml',
        mount(element) { panel = element; return {requestClose() {}, dispose() { disposed++; }}; }});
    // The name turbowarp-plus-editor-document-editor dispatches.
    const report = (draft: boolean, applied: boolean) => panel.dispatchEvent(new (document.defaultView as any).CustomEvent(
        'tw-plus-document-edit-state', {detail: {draft, applied}}));
    report(true, false);
    assert.equal(markers().filter(Boolean).length, 1);
    report(false, false);
    assert.equal(markers().filter(Boolean).length, 0);
    controller.dispose();
    assert.equal(disposed, 1);
    assert.equal(store.listenerCount('change'), 0);
    assert.equal(vm.runtime.listenerCount('PROJECT_LOADED'), 0);
});

test('a tab change goes through the target switch, and one overtaken by another tab is dropped', t => {
    const pending: {id: string; activate(): void}[] = [];
    const {selected, controller} = mountTwoSprites(t, {
        runTargetSwitch: (id: string, activate: () => void) => { pending.push({id, activate}); }
    });
    selected.length = 0;
    controller.select('second');
    assert.deepEqual(pending.map(({id}) => id), ['second']);
    assert.deepEqual(selected, [], 'the editing target waits for the switch');
    const [overtaken] = pending.splice(0);
    controller.select('first');
    overtaken.activate();
    assert.deepEqual(selected, [], 'the overtaken switch does not select its sprite');
    controller.select('second');
    pending.at(-1).activate();
    assert.deepEqual(selected, ['second']);
    const late = pending.at(-1);
    controller.dispose();
    selected.length = 0;
    late.activate();
    assert.deepEqual(selected, [], 'a switch that runs after the workspace closed does nothing');
});

test('a click in an inactive tab activates it, except on a control the code view owns', t => {
    const {document, content, selected, controller} = mountTwoSprites(t, {
        viewAdapter: {capture: () => ({}), renderInactive() {}, restore() {},
            ownsClick: (element: Element) => element.matches('[data-control]')}
    });
    // Take the area of the second tab while it is shown, then leave it for the first tab.
    controller.select('second');
    const inactive = content.parentElement;
    controller.select('first');
    assert.notEqual(content.parentElement, inactive);
    const control = document.createElement('button');
    control.setAttribute('data-control', '');
    let clicks = 0;
    control.addEventListener('click', () => { clicks++; });
    const plain = document.createElement('span');
    inactive.append(control, plain);
    selected.length = 0;
    control.click();
    assert.equal(clicks, 1);
    assert.deepEqual(selected, []);
    plain.click();
    assert.deepEqual(selected, ['second']);
    controller.dispose();
});
