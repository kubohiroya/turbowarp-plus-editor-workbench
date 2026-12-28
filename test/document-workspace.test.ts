import assert from 'node:assert/strict';
import test from 'node:test';

import {unsavedWork} from '@kubohiroya/turbowarp-plus-editor-windows/surfaces';
import {documentPanelTitle, getDocumentWorkspace} from '../src/document-workspace.ts';

const request = {
    reference: {providerId: 'provider', documentId: 'example'},
    filename: 'example.yaml',
    mount: () => ({requestClose () {}, dispose () {}})
};

test('a document tab names its file and source unless the request gives a title', () => {
    assert.equal(documentPanelTitle(request), 'example.yaml (provider / example)');
    assert.equal(documentPanelTitle({...request, title: 'Debugger'}), 'Debugger');
});

test('an open file with unsaved changes counts as unsaved work until its tabs disconnect', () => {
    let dirty = false;
    const session = {requestClose () {}, dispose () {}, fileEdit: {
        directory: {} as FileSystemDirectoryHandle, path: 'notes.txt', isDirty: () => dirty, save: async () => {}
    }};
    const disconnect = getDocumentWorkspace({}).connect(() => {}, undefined, () => [undefined, session]);
    assert.equal(unsavedWork.exists(), false);
    dirty = true;
    assert.equal(unsavedWork.exists(), true);
    disconnect();
    assert.equal(unsavedWork.exists(), false);
});

test('an open document with a draft counts as unsaved work', () => {
    let dirty = false;
    const session = {requestClose () {}, dispose () {}, isDirty: () => dirty};
    const disconnect = getDocumentWorkspace({}).connect(() => {}, undefined, () => [session]);
    assert.equal(unsavedWork.exists(), false);
    dirty = true;
    assert.equal(unsavedWork.exists(), true);
    disconnect();
    assert.equal(unsavedWork.exists(), false);
});
