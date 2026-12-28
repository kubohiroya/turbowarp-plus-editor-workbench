import assert from 'node:assert/strict';
import {test} from 'node:test';
import {limitDragSelection} from '../dist/stage-drag.js';

test('the end of a drag selects the sprite only where the host allows it', () => {
    class VM {
        editing = 'first';
        dragged: string | null = 'second';
        setEditingTarget (id: string) {
            this.editing = id;
        }
        stopDrag (id: string) {
            this.dragged = null;
            if (id === 'broken') throw new Error('No sprite');
            this.setEditingTarget(id);
        }
    }
    const vm = new VM();
    let allowed = false;
    limitDragSelection(vm, asked => {
        assert.equal(asked, vm);
        return allowed;
    });
    vm.stopDrag('second');
    assert.deepEqual([vm.editing, vm.dragged], ['first', null]);
    assert.throws(() => vm.stopDrag('broken'), /No sprite/);
    vm.setEditingTarget('third');
    assert.equal(vm.editing, 'third', 'a selection of its own still works');
    allowed = true;
    vm.stopDrag('second');
    assert.equal(vm.editing, 'second');
});
