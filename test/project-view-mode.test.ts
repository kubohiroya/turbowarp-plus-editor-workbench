// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {copyName, projectMode} from '../src/project-view-mode.ts';

test('project view modes are opt-in and playback takes priority', () => {
    for (const search of ['', '?project_url=demo.sb3', '?mode=edit', '?readonly=0', '?mode=unexpected']) {
        assert.equal(projectMode(search), undefined);
    }
    assert.equal(projectMode('?mode=play&readonly=1'), 'play');
    for (const search of ['?mode=view', '?readonly=1', '?readonly=true']) assert.equal(projectMode(search), 'view');
});

test('copy names preserve the project name and leave space for a suffix', () => {
    assert.equal(copyName('物語.SB3', true), '物語 のコピー.sb3');
    assert.equal(copyName('part.1.sb3', false), 'part.1 - Copy.sb3');
    assert.ok(copyName('x'.repeat(120), false).endsWith(' - Copy.sb3'));
});
