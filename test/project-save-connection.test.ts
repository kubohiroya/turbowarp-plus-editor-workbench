import assert from 'node:assert/strict';
import test from 'node:test';
import {EventEmitter} from 'node:events';
import {connectProjectSave} from '../dist/project-save-connection.js';

/** The GUI's save component, with its stream to the file reduced to one chunk. */
function setup(ports: object = {}, options: {fail?: boolean; onWrite?: () => void; vmSaves?: boolean} = {}) {
    const steps: string[] = [];
    let stage = {};
    const saves = {
        saveProjectSb3: async () => { steps.push('blob'); return new Blob(); },
        saveProjectSb3Stream: () => { steps.push('stream'); return {}; }
    };
    // Older GUIs hand the two saves over as props; newer ones call them on the VM.
    const vm = Object.assign(new EventEmitter(), {runtime: {getTargetForStage: () => stage}}, options.vmSaves && saves);
    const file = {async createWritable() {
        steps.push('open');
        return {
            async write() { steps.push('write'); options.onWrite?.(); if (options.fail) throw new Error('disk full'); },
            async close() { steps.push('close'); }, async abort() { steps.push('abort'); }
        };
    }};
    const component: any = {
        props: {
            vm, canSaveProject: true, projectFilename: 'game.sb3', fileHandle: file,
            ...(!options.vmSaves && saves),
            onSetFileHandle: (handle: unknown) => steps.push(handle ? 'handle' : 'no handle'),
            onSetProjectTitle: (title: string) => steps.push(`title ${title}`),
            onShowSaveSuccessAlert: () => steps.push('alert')
        },
        startedSaving: () => steps.push('started'),
        finishedSaving: () => steps.push('saved'),
        handleSaveError: (error: Error) => steps.push(`error ${error.name}: ${error.message}`),
        async saveToHandle(handle: any): Promise<void> {
            if (this.hostSave) return this.hostSave.saveToHandle(handle);
            const writable = await handle.createWritable();
            this.startedSaving();
            if (options.vmSaves) this.props.vm.saveProjectSb3Stream();
            else this.props.saveProjectSb3Stream();
            await writable.write('x');
            await writable.close();
            this.finishedSaving();
        }
    };
    const save = component.hostSave = connectProjectSave(component, () => { steps.push('download'); }, {document: undefined, ...ports});
    return {steps, component, save, vm, file: file as any, replaceProject: () => { stage = {}; }};
}

const prepared = (steps: string[], targets: unknown[] = []) => async (_vm: unknown, _serialize: unknown, _current: unknown, target: unknown) => {
    steps.push('prepare');
    targets.push(target);
    return {assertCurrent() { steps.push('check'); }, serialize(run: () => unknown) { steps.push('prepared'); return run(); },
        commit() { steps.push('commit'); }};
};

test('a save is prepared before its file is opened, and committed once the file is closed', async () => {
    const targets: unknown[] = [];
    const steps: string[] = [];
    const context = setup({prepare: prepared(steps, targets)});
    const own = context.steps;
    await context.save.saveToHandle(context.file);
    assert.deepEqual(steps, ['prepare', 'check', 'prepared', 'check', 'commit']);
    assert.deepEqual(own, ['open', 'started', 'stream', 'write', 'close', 'saved']);
    await context.save.menuProps().projectFileStorage.download('copy.sb3', run => run(), () => true);
    assert.deepEqual(targets, [{kind: 'handle', handle: context.file}, {kind: 'download', filename: 'copy.sb3'}]);
});

test('a GUI that saves through its VM is prepared and committed like one that is handed the saves', async () => {
    const steps: string[] = [];
    const context = setup({prepare: prepared(steps)}, {vmSaves: true});
    await context.component.saveToHandle(context.file);
    assert.deepEqual(steps, ['prepare', 'check', 'prepared', 'check', 'commit']);
    assert.deepEqual(context.steps, ['open', 'started', 'stream', 'write', 'close', 'saved']);
    context.steps.length = 0;
    await context.save.downloadProject();
    assert.deepEqual(context.steps, ['started', 'blob', 'download', 'saved']);
});

test('a preparation that refuses opens no file', async () => {
    const context = setup({prepare: async () => { throw new Error('Digest mismatch'); }});
    const {projectFileStorage: storage} = context.save.menuProps();
    await assert.rejects(storage.write(context.file, run => run(), () => true), /Digest mismatch/);
    await assert.rejects(storage.download('copy.sb3', run => run(), () => true), /Digest mismatch/);
    assert.deepEqual(context.steps, []);
    await storage.write(context.file, run => run(), () => true, false);
    assert.deepEqual(context.steps, ['open', 'started', 'stream', 'write', 'close']);
});

test('a file that could not be completed is discarded', async () => {
    const context = setup({}, {fail: true});
    await assert.rejects(context.save.saveToHandle(context.file), /disk full/);
    assert.deepEqual(context.steps, ['open', 'started', 'stream', 'write', 'abort']);
});

test('a project replaced while saving is neither written nor marked as saved', async () => {
    const context = setup({}, {onWrite: () => context.replaceProject()});
    await context.save.menuProps().projectFileStorage.overwrite!();
    assert.deepEqual(context.steps, ['open', 'started', 'stream', 'write', 'abort', 'error AbortError: The project changed']);
    assert.equal(context.vm.listenerCount('PROJECT_CHANGED'), 0);
});

test('an edit made while saving keeps the project marked as changed', async () => {
    const edit = setup({}, {onWrite: () => edit.vm.emit('PROJECT_CHANGED')});
    await edit.save.menuProps().projectFileStorage.overwrite!();
    assert.deepEqual(edit.steps.slice(-2), ['close', 'alert']);
    const plain = setup();
    await plain.save.downloadProject();
    assert.deepEqual(plain.steps, ['started', 'blob', 'download', 'saved']);
});

test('an edit reported before the project is read for the file does not keep it marked as changed', async () => {
    // Blockly reports text typed into a block a moment after the save shortcut.
    const late = setup({prepare: async () => { late.vm.emit('PROJECT_CHANGED'); }});
    await late.save.menuProps().projectFileStorage.overwrite!();
    assert.deepEqual(late.steps.slice(-2), ['close', 'saved']);
    late.steps.length = 0;
    await late.save.downloadProject();
    assert.deepEqual(late.steps, ['started', 'blob', 'download', 'saved']);
    assert.equal(late.vm.listenerCount('PROJECT_CHANGED'), 0);
});

test('the save shortcut goes to the host only when the host takes it', () => {
    assert.equal('smartSave' in setup().save.menuProps(), false);
    const calls: unknown[] = [];
    const context = setup({saveFromMenu: (vm: unknown, storage: {filename: string}, prompt: boolean) =>
        calls.push([vm === context.vm, storage.filename, prompt])});
    context.save.menuProps().smartSave!({type: 'click'});
    context.save.menuProps().smartSave!();
    assert.deepEqual(calls, [[true, 'game.sb3', true], [true, 'game.sb3', false]]);
});

test('without a file or a picker the storage offers neither', () => {
    const context = setup();
    context.component.props.fileHandle = null;
    const {projectFileStorage: storage} = context.save.menuProps();
    assert.equal(storage.overwrite, undefined);
    assert.equal(storage.pick, undefined);
    storage.finish(null, 'Game', true);
    assert.deepEqual(context.steps, ['no handle', 'title Game', 'saved']);
});

test('no file is opened while the project cannot be saved', async () => {
    const context = setup();
    context.component.props.canSaveProject = false;
    await context.save.saveToHandle(context.file);
    assert.deepEqual(context.steps, []);
});
