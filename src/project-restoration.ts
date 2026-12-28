// SPDX-License-Identifier: MPL-2.0

interface Runtime {targets: {blocks: Blocks}[]; flyoutBlocks: Blocks}
interface Blocks {runtime: Runtime; emitProjectChanged(): void}
interface VM {
    runtime: Runtime;
    deserializeProject(...args: unknown[]): Promise<unknown>;
    addSprite(...args: unknown[]): Promise<unknown>;
}

/** How many files each runtime is restoring. */
const restoring = new WeakMap<Runtime, number>();
const patched = new WeakSet<object>();

/**
 * Restoring saved blocks is not a project edit, but this VM reports each restored block as one. While a file is being
 * restored, report only the blocks that a sprite of the project owns: those are edits made in the meantime. Copying a
 * sprite also makes blocks before a sprite owns them, and stays an edit. The VM itself reports an added sprite.
 */
export function keepRestorationSilent (vm: VM) {
    const {runtime} = vm;
    for (const name of ['deserializeProject', 'addSprite'] as const) {
        const restore = vm[name];
        vm[name] = async function (...args) {
            restoring.set(runtime, (restoring.get(runtime) ?? 0) + 1);
            try {
                return await restore.apply(this, args);
            } finally {
                restoring.set(runtime, restoring.get(runtime)! - 1);
            }
        };
    }
    // The VM exports no Blocks class, so take it from the blocks that every runtime has.
    const {prototype} = runtime.flyoutBlocks.constructor as {prototype: Blocks};
    if (patched.has(prototype)) return;
    patched.add(prototype);
    const {emitProjectChanged} = prototype;
    prototype.emitProjectChanged = function () {
        if (restoring.get(this.runtime) && !this.runtime.targets.some(({blocks}) => blocks === this)) return;
        emitProjectChanged.call(this);
    };
}
