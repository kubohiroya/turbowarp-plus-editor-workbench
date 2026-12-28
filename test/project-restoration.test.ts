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

test('restored blocks are no edit, and the blocks of a sprite are', () => {
    const runtime = new Runtime();
    keepRestorationSilent({runtime});
    keepRestorationSilent({runtime: new Runtime()});
    const blocks = new Blocks(runtime);
    blocks.createBlock();
    assert.equal(runtime.changes, 0);
    runtime.targets.push({blocks});
    blocks.createBlock();
    assert.equal(runtime.changes, 1);
    new Blocks(runtime).createBlock();
    assert.equal(runtime.changes, 1);
});
