// SPDX-License-Identifier: MPL-2.0

interface Blocks {runtime: {targets: {blocks: Blocks}[]}; emitProjectChanged(): void}
interface VM {runtime: {flyoutBlocks: Blocks}}

const patched = new WeakSet<object>();

/**
 * Restoring saved blocks is not a project edit, but this VM reports each restored block as one. It restores them before
 * a sprite owns them, so report only the blocks of the project's sprites. An added sprite is reported when it is added.
 */
export function keepRestorationSilent (vm: VM) {
    // The VM exports no Blocks class, so take it from the blocks that every runtime has.
    const {prototype} = vm.runtime.flyoutBlocks.constructor as {prototype: Blocks};
    if (patched.has(prototype)) return;
    patched.add(prototype);
    const {emitProjectChanged} = prototype;
    prototype.emitProjectChanged = function () {
        if (this.runtime.targets.some(({blocks}) => blocks === this)) emitProjectChanged.call(this);
    };
}
