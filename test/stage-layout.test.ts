// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {defaults, fittedSize, intersectStage, logicalSize, stageRect, visibleStage} from '../src/stage-geometry.ts';
import {createStageLayout} from '../src/stage-layout.ts';
import {registerStage, registerStagePlayer} from '../src/stage-runtime.ts';

const portrait = {width: 360, height: 640};
const landscape = {width: 640, height: 360};
const cover = area => visibleStage(fittedSize(defaults, area, 'cover'), area);
const corner = {area: 'visible', anchor: 'tr', dx: -20, dy: -20} as const;
const sprite = () => ({dragging: false, x: 0, y: 0, setXY(x, y) {this.x = Math.min(240, x); this.y = y;}});
const position = item => [item.x, item.y];

test('intersection handles asymmetric offsets and independent display scales', () => {
    const drawing = {x: 100, y: 200, width: 960, height: 360};
    const visible = intersectStage(drawing, {x: 340, y: 110, width: 1200, height: 270});
    assert.deepEqual(stageRect(defaults, visible), {left: -120, right: 240, top: 180, bottom: 0});
    assert.equal(intersectStage(drawing, {...drawing, x: 1060}), undefined);
    assert.equal(intersectStage(drawing, {...drawing, width: NaN}), undefined);
    for (const mode of ['fixed', 'short', 'height', 'width', 'expand'] as const) {
        const size = logicalSize({...defaults, mode}, portrait);
        for (const fit of ['contain', 'stretch'] as const) {
            assert.deepEqual(stageRect(size, visibleStage(fittedSize(size, portrait, fit), portrait)), stageRect(size));
        }
    }
});

test('top-down percentages, replacement, rollback and independent stage pins', () => {
    const a = sprite(), b = sprite();
    const layout = createStageLayout(() => defaults, id => ({a, b})[id]);
    assert.deepEqual(layout.pin('a', corner), {ok: false, code: 'UNAVAILABLE'});
    layout.measure(cover(portrait));
    assert.deepEqual(layout.point('visible', 100, 0), {ok: true, value: {x: 101.25, y: 180}});
    assert.deepEqual(layout.point('stage', 25, 100), {ok: true, value: {x: -120, y: -180}});
    for (const p of [-1, 101, NaN, Infinity]) {
        assert.deepEqual(layout.point('stage', 0, p), {ok: false, code: 'INVALID_PERCENT'});
    }
    assert.equal(layout.pin('a', corner).ok, true);
    assert.deepEqual(position(a), [81.25, 160]);
    assert.deepEqual(layout.pin('a', {...corner, dx: 500}), {ok: false, code: 'LIMIT'});
    assert.deepEqual(position(a), [81.25, 160]);
    assert.equal(layout.pin('b', {...corner, area: 'stage'}).ok, true);
    b.setXY(8, 9);
    layout.measure(cover(landscape));
    layout.flush();
    assert.deepEqual(position(a), [220, 115]);
    assert.deepEqual(position(b), [8, 9]);
    layout.pin('a', {...corner, anchor: 'mc'});
    layout.unpin('a');
    layout.measure(cover(portrait));
    layout.flush();
    assert.deepEqual(position(a), [-20, -20]);
    assert.equal(layout.isPinned('a'), false);
    layout.dispose();
    assert.equal(layout.isPinned('b'), false);
});

test('one final notification after drag and resize, none on first measurement, noise or hidden frames', () => {
    const a = sprite(), layout = createStageLayout(() => defaults, () => a);
    const events = [];
    const off = layout.onVisibleChange(rect => events.push([rect.top, ...position(a)]));
    layout.measure(cover(portrait));
    layout.flush();
    layout.pin('a', corner);
    a.setXY(1, 2);
    layout.measure({...cover(portrait), x: cover(portrait).x + 1e-8});
    layout.flush();
    assert.deepEqual(position(a), [1, 2]);
    layout.measure();
    layout.flush();
    assert.deepEqual(layout.rect('visible'), {ok: false, code: 'UNAVAILABLE'});
    a.dragging = true;
    layout.measure(cover({width: 220, height: 400}));
    layout.measure(cover(landscape));
    layout.flush();
    assert.deepEqual(position(a), [1, 2]);
    assert.deepEqual(events, []);
    a.dragging = false;
    layout.flush();
    layout.flush();
    assert.deepEqual(events, [[135, 220, 115]]);
    off();
    layout.measure(cover(portrait));
    layout.flush();
    assert.equal(events.length, 1);
});

test('player rotation moves a pinned clone without logical resize hats and clears it on VM boundaries', () => {
    const original = sprite(), clone = sprite();
    const runtime = Object.assign(new EventEmitter(), {
        stageWidth: 480, stageHeight: 360, getTargetForStage: () => ({}),
        getTargetById: id => ({original, clone})[id], startHats: () => assert.fail('unexpected size change')
    });
    const vm = {runtime, setStageSize(w, h) {runtime.stageWidth = w; runtime.stageHeight = h;}, extensionManager: {addBuiltinExtension() {}, isExtensionLoaded: () => true}};
    const controller = registerStage(vm, () => 'ja');
    controller.apply({...defaults, fit: 'cover'});
    let resize;
    const view = {innerWidth: 360, innerHeight: 640, addEventListener(_, fn) {resize = fn;}};
    registerStagePlayer(vm, 'ja', view as any);
    resize();
    const {layout} = controller;
    layout.pin('clone', corner);
    assert.equal(layout.isPinned('original'), false);
    assert.deepEqual(position(clone), [81.25, 160]);
    view.innerWidth = 640; view.innerHeight = 360;
    resize();
    runtime.emit('AFTER_EXECUTE');
    assert.deepEqual(position(clone), [220, 115]);
    layout.pin('original', corner);
    runtime.emit('targetWasRemoved', {id: 'clone'});
    assert.equal(layout.isPinned('clone'), false);
    assert.equal(layout.isPinned('original'), true);
    for (const event of ['PROJECT_STOP_ALL', 'PROJECT_START', 'PROJECT_LOADED', 'RUNTIME_DISPOSED']) {
        assert.ok(layout.pin('original', corner).ok);
        runtime.emit(event);
        assert.equal(layout.isPinned('original'), false);
    }
});
