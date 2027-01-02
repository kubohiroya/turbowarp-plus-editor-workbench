// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fittedSize, visibleStage} from '../src/stage-geometry.ts';

test('the visible part of a centred drawing follows the frame without changing logical size', () => {
    const source = {width: 480, height: 360};
    const portrait = {width: 360, height: 640};
    const landscape = {width: 640, height: 360};
    for (const fit of ['contain', 'stretch'] as const) {
        assert.deepEqual(visibleStage(fittedSize(source, portrait, fit), portrait),
            {x: 0, y: 0, width: 1, height: 1});
    }
    const clip = visibleStage(fittedSize(source, portrait, 'cover'), portrait)!;
    assert.ok(Math.abs((clip.x + clip.width - 0.5) * source.width - 101.25) < 1e-8);
    assert.deepEqual([clip.x, clip.y, clip.height], [0.2890625, 0, 1]);
    assert.deepEqual(visibleStage(fittedSize(source, landscape, 'cover'), landscape),
        {x: 0, y: 0.125, width: 1, height: 0.75});
    for (const width of [0, -1, NaN, Infinity]) {
        assert.equal(visibleStage(source, {width, height: 1}), undefined);
        assert.equal(visibleStage({width, height: 1}, portrait), undefined);
    }
});
