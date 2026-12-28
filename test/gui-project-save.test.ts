import assert from 'node:assert/strict';
import test from 'node:test';
import {EventEmitter} from 'node:events';
import React from 'react';
import {extendProjectSaver} from '../dist/gui-project-save.js';

/** Saves as the GUI's component does, with its stream to the file reduced to one chunk. */
const setup = (props: object = {}) => {
    const steps: string[] = [];
    class ProjectSaver extends React.Component<any, any> {
        static defaultProps = {className: 'saver'};
        constructor (all: any) {
            super(all);
            for (const name of ['downloadProject', 'saveToLastFile']) (this as any)[name] = (this as any)[name].bind(this);
        }
        startedSaving () { steps.push('started'); }
        finishedSaving () { steps.push('saved'); }
        handleSaveError (error: Error) { steps.push(`error ${error.message}`); }
        downloadProject () { assert.fail('the host downloads the project'); }
        saveToLastFile () { return this.saveToHandle(this.props.fileHandle); }
        async saveToHandle (handle: any) {
            if (!this.props.canSaveProject) return;
            const writable = await handle.createWritable();
            this.startedSaving();
            this.props.vm.saveProjectSb3Stream();
            await writable.write('x');
            await writable.close();
            this.finishedSaving();
        }
        render () {
            return this.props.children(this.props.className, this.downloadProject,
                {available: true, saveToLastFile: this.saveToLastFile, smartSave: this.saveToLastFile});
        }
    }
    const vm = Object.assign(new EventEmitter(), {
        runtime: {getTargetForStage: () => vm},
        saveProjectSb3: async () => { steps.push('blob'); return new Blob(); },
        saveProjectSb3Stream: () => steps.push('stream')
    });
    const fileHandle = {async createWritable () {
        steps.push('open');
        return {async write () { steps.push('write'); }, async close () { steps.push('close'); }, async abort () {}};
    }};
    const Extended: any = extendProjectSaver(ProjectSaver as any, filename => { steps.push(`download ${filename}`); }, {
        document: undefined,
        prepare: async () => {
            steps.push('prepare');
            return {assertCurrent () {}, commit () { steps.push('commit'); }};
        },
        saveFromMenu: (_vm, storage, prompt) => steps.push(`menu ${storage.filename} ${prompt}`)
    });
    const component = new Extended({...Extended.defaultProps, canSaveProject: true, projectFilename: 'game.sb3', fileHandle, vm,
        children: (...given: unknown[]) => given, ...props});
    const [className, download, save] = component.render();
    return {className, component, download, save, steps};
};

test('the GUI writes its file once, between the preparation and the commit of the host', async () => {
    const {save, steps} = setup();
    await save.saveToLastFile();
    assert.deepEqual(steps, ['prepare', 'open', 'started', 'stream', 'write', 'close', 'commit', 'saved']);
});

test('the download the GUI hands out goes through the host', async () => {
    const {download, steps} = setup();
    await download();
    assert.deepEqual(steps, ['prepare', 'started', 'blob', 'download game.sb3', 'commit', 'saved']);
});

test('nothing is saved while the project cannot be', async () => {
    const {download, save, steps} = setup({canSaveProject: false});
    await download();
    await save.saveToLastFile();
    assert.deepEqual(steps, []);
});

test('the menus receive what the GUI gives, the storage and the save shortcut of the host', () => {
    const {className, component, save, steps} = setup();
    assert.equal(className, 'saver');
    assert.equal(save.available, true);
    assert.equal(save.projectFileStorage.filename, 'game.sb3');
    save.smartSave();
    save.smartSave({type: 'click'});
    assert.deepEqual(steps, ['menu game.sb3 false', 'menu game.sb3 true']);
    component.props = {...component.props, projectFilename: 'renamed.sb3', children: (...given: any[]) => given[2]};
    assert.equal(component.render().projectFileStorage.filename, 'renamed.sb3');
});
