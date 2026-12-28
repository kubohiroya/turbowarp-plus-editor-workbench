// SPDX-License-Identifier: MPL-2.0
interface DraggingVM {
    stopDrag(...args: any[]): any;
    setEditingTarget(...args: any[]): any;
}

/** Select the sprite that was dragged on the stage only where `canSelect` allows it. The VM selects it as the drag ends. */
export function limitDragSelection<VM extends DraggingVM> (vm: VM, canSelect: (vm: VM) => boolean) {
    const stopDrag = vm.stopDrag;
    vm.stopDrag = function (this: VM, ...args) {
        if (canSelect(vm)) return stopDrag.apply(this, args);
        const own = Object.getOwnPropertyDescriptor(this, 'setEditingTarget');
        Object.defineProperty(this, 'setEditingTarget', {configurable: true, writable: true, value: () => {}});
        try {
            return stopDrag.apply(this, args);
        } finally {
            if (own) Object.defineProperty(this, 'setEditingTarget', own);
            else Reflect.deleteProperty(this, 'setEditingTarget');
        }
    };
}
