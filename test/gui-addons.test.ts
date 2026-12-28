import assert from 'node:assert/strict';
import test from 'node:test';
import {createAddonStartup, finishContextMenus, getSortableHOC} from '../dist/gui-addons.js';

const turn = () => new Promise(resolve => setImmediate(resolve));
/** As the GUI does it: scripts are loaded in the run, and called without waiting for them. */
const runner = (scripts: Record<string, () => unknown>) => class {
    id: string;
    resources: Record<string, any> | null = null;
    loading = true;
    constructor (id: string) { this.id = id; }
    async run () {
        await turn();
        this.resources = {'userscript.js': scripts[this.id], 'icon.svg': 'data:'};
        assert.equal(this.resources['icon.svg'], 'data:');
        this.resources['userscript.js']({id: this.id});
        this.loading = false;
    }
};

test('the host waits for the addons it names, and only for those', async () => {
    let patch = () => {};
    const seen: unknown[] = [];
    const startup = createAddonStartup(['patches'], error => assert.fail(String(error)));
    await startup.ready();
    const Runner = runner({
        patches: (...api: unknown[]) => { seen.push(...api); return new Promise<void>(resolve => { patch = resolve; }); },
        endless: () => new Promise(() => {})
    });
    let load = () => {};
    startup.watchAddonStartup(new Promise<void>(resolve => { load = resolve; }));
    let ready = false;
    void startup.ready().then(() => { ready = true; });
    startup.watchAddons(Runner);
    const addons = [new Runner('patches'), new Runner('endless')];
    void addons.map(addon => addon.run());
    load();
    await turn(); await turn(); await turn();
    assert.deepEqual([ready, seen, addons.map(({loading}) => loading)], [false, [{id: 'patches'}], [false, false]]);
    patch();
    await turn();
    assert.equal(ready, true);
});

test('an addon that fails, and addons that do not load, reach whoever waits', async () => {
    for (const fail of ['script', 'load']) {
        const errors: unknown[] = [];
        const startup = createAddonStartup(['patches'], error => errors.push(error));
        const Runner = runner({patches: () => Promise.reject(new Error('script'))});
        startup.watchAddons(Runner);
        if (fail === 'script') void new Runner('patches').run();
        startup.watchAddonStartup(fail === 'load' ? Promise.reject(new Error('load')) : Promise.resolve());
        await assert.rejects(startup.ready(), {message: fail});
        assert.deepEqual(errors.map(String), [`Error: ${fail}`]);
    }
});

test('context menus get their last change after the addons, once, in the same array', () => {
    const shown: unknown[] = [];
    const blocks = {ContextMenu: {show (_event: unknown, items: any[], rtl?: boolean) { shown.push(items.map(({text}) => text), rtl); }}};
    const finish = (items: any[]) => items.filter(({text}) => text !== 'Paste').reverse();
    finishContextMenus(blocks, finish);
    finishContextMenus(blocks, finish);
    const {show} = blocks.ContextMenu;
    let decorated: any[] = [];
    blocks.ContextMenu.show = function (event, items, rtl) {
        decorated = [...items, {text: 'Addon'}];
        show.call(this, event, decorated, rtl);
    };
    blocks.ContextMenu.show({}, [{text: 'Copy'}, {text: 'Paste'}], true);
    assert.deepEqual([shown, decorated.map(({text}) => text)], [[['Addon', 'Copy'], true], ['Addon', 'Copy']]);
});

test('the component that sorts a tile is found above it, whatever the host has put between them', () => {
    const sortable = {handleAddSortable () {}, getOrdering () {}};
    const list = {stateNode: sortable, return: {stateNode: {handleAddSortable () {}, getOrdering () {}}, return: null}};
    const chrome = {stateNode: {handleAddSortable () {}}, return: {stateNode: null, return: list}};
    assert.equal(getSortableHOC({stateNode: {}, return: chrome}), sortable);
    assert.equal(getSortableHOC({stateNode: {}, return: null}), undefined);
    assert.equal(getSortableHOC(undefined), undefined);
});
