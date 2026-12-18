// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {gateTutorialLoad} from '../dist/project-tools/tutorial-load.js';

const tutorial = {extensionStorage: {kubohiroyakamishibai4: {components: {
    kubohiroyakamishibairuntime4: {artifact: {controlProfile: 'tutorial'}}
}}}};
const loading = {shareArchive: true};

function setup(project: unknown, answer: boolean) {
    const log: string[] = [];
    const prepared = {input: new Uint8Array(), context: null, manifest: null, originalArchive: {project}};
    const io = gateTutorialLoad({
        supportsSharedArchive: true, activate() {}, embeddedReader: {},
        async prepare() { log.push('archive'); return prepared; }
    }, () => true, async () => { log.push('confirm'); return answer; });
    const open = async () => {
        const result = await io.prepare(prepared.input, loading);
        log.push('replace', 'PROJECT_LOADED');
        return result;
    };
    return {open, io, prepared, log};
}

test('declining a direct-start SB3 leaves the open project untouched and never starts its runtime', async () => {
    const {open, log} = setup(tutorial, false);
    await assert.rejects(open(), {code: 'CANCELLED'});
    assert.deepEqual(log, ['archive', 'confirm']);
});

test('the original verified archive reaches the loader only after consent', async () => {
    const {open, log, io, prepared} = setup(tutorial, true);
    assert.equal(io.supportsSharedArchive, true);
    assert.equal(await open(), prepared);
    assert.deepEqual(log, ['archive', 'confirm', 'replace', 'PROJECT_LOADED']);
});

test('the existing Pura and Moko courses are recognized by the saved sprite names', async () => {
    const {open} = setup({targets: ['Pura', 'Moko', 'Heading'].map(name => ({name})),
        extensionStorage: {kubohiroyakamishibairuntime4: {application: {startup: 'story'},
            artifact: {controlProfile: 'production', resolvedKeymap: {}}}}}, false);
    await assert.rejects(open(), {code: 'CANCELLED'});
});

test('ordinary projects, validation calls and hosts already using the new layout do not prompt', async () => {
    const plain = setup({targets: [{name: 'Moko'}]}, false);
    await plain.open();
    assert.deepEqual(plain.log, ['archive', 'replace', 'PROJECT_LOADED']);
    const {io, log, prepared} = setup(tutorial, false);
    assert.equal(await io.prepare(prepared.input), prepared);
    const current = gateTutorialLoad({prepare: async () => prepared}, () => false, assert.fail);
    assert.equal(await current.prepare(prepared.input, loading), prepared);
    assert.deepEqual(log, ['archive']);
});

test('aborted loads and archive errors never reach the VM or present a layout question', async () => {
    const stopped = new AbortController();
    const {io, log, prepared} = setup(tutorial, true);
    stopped.abort();
    await assert.rejects(io.prepare(prepared.input, {...loading, signal: stopped.signal}), {code: 'CANCELLED'});
    assert.deepEqual(log, ['archive']);
    const broken = gateTutorialLoad({prepare: async () => {throw Error('broken archive');}}, () => true, assert.fail);
    await assert.rejects(broken.prepare(null, loading), /broken archive/);
});
