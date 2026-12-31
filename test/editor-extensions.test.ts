// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {editorExtensions, isEditorExtension, editorLibraryItems} from '../dist/editor-extensions.js';
import {createPaletteExtensionLoader} from '../dist/palette-extensions.js';

test('only requested services load, preserving URL-backed extensions and legacy project IDs', async () => {
    const loaded = new Map(), services = new Map(), delegated = [];
    const vm = {
        extensionManager: {
            getExtensionServicePort: () => services,
            nextExtensionWorker: 0, _loadedExtensions: loaded, isExtensionLoaded: id => loaded.has(id),
            registerExtensionServiceSync: name => assert.ok(services.has(name))
        },
        runtime: {}, async _loadExtensions(ids, urls) {delegated.push([ids, urls]);}
    };
    const registry = editorExtensions(vm);
    const ids = ['kubohiroyaeditorguide', 'plusstage', 'twplusactorstate'];
    for (const id of ids) registry.offer(id, class {
        getInfo() {return {id, name: id, color1: '#123456'};}
    });
    assert.equal(registry, editorExtensions(vm));
    const library = editorLibraryItems(vm, 'ja');
    assert.deepEqual(library.map(entry => entry.extensionId), ids);
    assert.ok(library.every(entry => entry.featured && /標準のPackager.*動きません/.test(entry.description)));
    assert.deepEqual(['plusstage', 'pen'].map(id => isEditorExtension(vm, id)), [true, false]);
    assert.equal(services.size, 0);
    library[1].activate();
    library[1].activate();
    assert.deepEqual([...loaded.keys()], ['plusstage']);
    const urls = new Map([['twplusactorstate', 'https://example.org/actor.js']]);
    await vm._loadExtensions(new Set([...ids, 'pen']), urls);
    assert.deepEqual([...loaded.keys()], ['plusstage', 'kubohiroyaeditorguide']);
    assert.deepEqual(delegated, [[[...ids, 'pen'], urls]]);
    assert.equal(services.size, 2);
});

test('the variables preset loads only missing extensions in dependency order and coalesces concurrent requests', async () => {
    const ids = ['lmsTempVars2', 'kubohiroyanameddata', 'kubohiroyanamedvalues', 'kubohiroyanamedfunctions'];
    const loaded = new Set([ids[3]]);
    let reads = 0;
    const vm = {extensionManager: {isExtensionLoaded: id => loaded.has(id),
        async loadExtensionURL(url) {
            assert.equal(url, 'https://extensions.turbowarp.org/Lily/TempVariables2.js');
            loaded.add(ids[0]);
        }}};
    const load = createPaletteExtensionLoader({
        plusCatalog: {async read() {
            reads++;
            return {catalog: {extensions: ids.slice(1).map(id => ({id, url: 'https://example.org/' + id + '.js',
                dependencies: id === ids[2] ? [ids[1]] : []}))}};
        }},
        async loadPlusExtensions(owner, entries, modes) {
            assert.equal(owner, vm);
            assert.deepEqual(entries.map(entry => entry.id), ids.slice(1, 3));
            for (const entry of entries) {
                assert.equal(modes.get(entry.url), 'unsandboxed');
                loaded.add(entry.id);
            }
        },
        beginPlusReview() {}, canLoadPlusExtension() {}
    });
    await Promise.all([load(vm, ids), load(vm, ids)]);
    await load(vm, ids);
    assert.equal(reads, 1);
    assert.deepEqual(loaded, new Set(ids));
});
