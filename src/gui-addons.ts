// SPDX-License-Identifier: MPL-2.0
/**
 * The GUI's addons, as the host needs them. The GUI starts each enabled addon and does not wait for it. Some addons
 * replace methods of ScratchBlocks that the host reads, so the host has to know when those have finished.
 */
type Script = (...args: unknown[]) => unknown;
interface AddonRunner {
    id: string;
    resources: Record<string, unknown> | null;
    run(): Promise<unknown>;
}

/** Watches the addons named in `awaited`. A failure is reported once, and `ready` gives it to whoever waits. */
export function createAddonStartup (awaited: readonly string[], onError: (error: unknown) => void) {
    const runs: Promise<unknown>[] = [];
    let started: Promise<unknown> = Promise.resolve();
    return {
        /** Given the class that runs one addon, before the first one runs. */
        watchAddons ({prototype}: {prototype: AddonRunner}) {
            const {run} = prototype;
            prototype.run = function () {
                if (!awaited.includes(this.id)) return run.call(this);
                const scripts: unknown[] = [];
                const watched = (script: unknown) => typeof script !== 'function' ? script : (...args: unknown[]) => {
                    const running = (script as Script)(...args);
                    scripts.push(running);
                    return running;
                };
                let {resources} = this;
                // The runner loads its scripts while it runs, then calls each without waiting for it.
                Object.defineProperty(this, 'resources', {
                    configurable: true, enumerable: true,
                    get: () => resources,
                    set (loaded: AddonRunner['resources']) {
                        resources = loaded && Object.fromEntries(
                            Object.entries(loaded).map(([name, value]) => [name, watched(value)]));
                    }
                });
                const running = run.call(this).then(() => Promise.all(scripts));
                runs.push(running);
                return running;
            };
        },
        /** Given the loading of the addons, which has started every enabled one when it ends. */
        watchAddonStartup (loading: Promise<unknown>) {
            started = loading.then(() => Promise.all(runs));
            started.catch(onError);
        },
        ready: () => started
    };
}

interface Fiber {return: Fiber | null; stateNode: any}

/**
 * The GUI component that sorts the tile drawn by `fiber`, for the folders addon. The addon looks for it at a fixed place
 * below the list, where the host's own parts can be.
 */
export function getSortableHOC (fiber: Fiber | null | undefined) {
    for (let current = fiber; current; current = current.return) {
        const instance = current.stateNode;
        if (typeof instance?.handleAddSortable === 'function' && typeof instance.getOrdering === 'function') return instance;
    }
    return undefined;
}

interface ContextMenuItem {text?: string; separator?: boolean}
interface ContextMenus {ContextMenu: {show(event: unknown, items: ContextMenuItem[], rtl?: boolean): unknown}}
const finished = new WeakSet<object>();

/**
 * Give the items of each context menu a last change, after the addons have offered theirs. Call it as soon as
 * ScratchBlocks exists: an addon that wraps `show` later passes its items on to this one. The array itself changes,
 * because the addons go through it again to decorate the menu that is shown.
 */
export function finishContextMenus (ScratchBlocks: ContextMenus, finish: (items: any[]) => any[]) {
    const {ContextMenu} = ScratchBlocks;
    if (finished.has(ContextMenu)) return;
    finished.add(ContextMenu);
    const {show} = ContextMenu;
    ContextMenu.show = function (event, items, rtl) {
        items.splice(0, items.length, ...finish([...items]));
        return show.call(this, event, items, rtl);
    };
}
