import assert from 'node:assert/strict';
import test from 'node:test';
import {keepRestorationSilent} from '../dist/project-restoration.js';

// The VM's own blocks and runtime, as far as reporting a change goes.
class Blocks {
    runtime: Runtime;
    constructor (runtime: Runtime) { this.runtime = runtime; }
    emitProjectChanged () { this.runtime.changes++; }
    createBlock () { this.emitProjectChanged(); }
}
class Runtime {
    changes = 0;
    targets: {blocks: Blocks}[] = [];
    flyoutBlocks = new Blocks(this);
}
class VM {
    runtime = new Runtime();
    /** Make a sprite's blocks, and own them later, as the VM does for a file and for a copy. */
    async make (during?: () => void) {
        const blocks = new Blocks(this.runtime);
        await undefined;
        blocks.createBlock();
        during?.();
        this.runtime.targets.push({blocks});
        return blocks;
    }
    deserializeProject (during?: () => void) { return this.make(during); }
    addSprite (during?: () => void) { return this.make(during); }
    duplicateSprite () { return this.make(); }
}
const make = () => {
    const vm = new VM();
    keepRestorationSilent(vm as any);
    return {vm, changes: () => vm.runtime.changes};
};

test('restoring a file is no edit', async () => {
    const {vm, changes} = make();
    make();
    const blocks = await vm.deserializeProject();
    await vm.addSprite();
    assert.equal(changes(), 0);
    blocks.createBlock();
    assert.equal(changes(), 1);
});

test('copying a sprite is an edit, also after a file was restored or refused', async () => {
    const {vm, changes} = make();
    await vm.duplicateSprite();
    assert.equal(changes(), 1);
    await vm.deserializeProject();
    await assert.rejects(vm.addSprite(() => { throw new Error('refused'); }), /refused/);
    await vm.duplicateSprite();
    assert.equal(changes(), 2);
});

test('an edit made while a sprite is being added is reported, and other projects are not affected', async () => {
    const {vm, changes} = make();
    const other = make();
    const own = await vm.deserializeProject();
    await vm.addSprite(() => {
        own.createBlock();
        new Blocks(other.vm.runtime).createBlock();
    });
    assert.deepEqual([changes(), other.changes()], [1, 1]);
});
