// SPDX-License-Identifier: MPL-2.0
interface ProjectEvents {
    on?(event: string, listener: () => void): unknown;
    off?(event: string, listener: () => void): unknown;
    removeListener?(event: string, listener: () => void): unknown;
}

/**
 * Tells whether a project was edited after it was read for a save, so that the save may mark it as saved.
 *
 * Call `reading()` right before the project is read. Edits reported earlier are in the file. Blockly reports the
 * text typed into a block a moment late, so on a busy computer that report can follow the save shortcut.
 */
export function watchEditsSinceSave(vm: ProjectEvents) {
    let edited = false;
    const changed = () => { edited = true; };
    vm.on?.('PROJECT_CHANGED', changed);
    return {
        get edited() { return edited; },
        reading() { edited = false; },
        stop() {
            if (vm.removeListener) vm.removeListener('PROJECT_CHANGED', changed);
            else vm.off?.('PROJECT_CHANGED', changed);
        }
    };
}
