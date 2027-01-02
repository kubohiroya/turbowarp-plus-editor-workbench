// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {defaults, fittedSize, intersectStage, logicalSize, stageRect, visibleStage} from '../src/stage-geometry.ts';
import {createStageLayout} from '../src/stage-layout.ts';
import {stageBlocks} from '../src/stage-blocks.ts';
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
    const original = sprite(), clone = sprite(), hats = [];
    const runtime = Object.assign(new EventEmitter(), {
        stageWidth: 480, stageHeight: 360, getTargetForStage: () => ({}),
        getTargetById: id => ({original, clone})[id], startHats: name => hats.push([name, ...position(clone)])
    });
    const vm = {runtime, setStageSize(w, h) {runtime.stageWidth = w; runtime.stageHeight = h;}, extensionManager: {addBuiltinExtension() {}, isExtensionLoaded: () => true}};
    const controller = registerStage(vm, () => 'ja');
    controller.apply({...defaults, fit: 'cover'});
    let resize;
    const view = {innerWidth: 360, innerHeight: 640, addEventListener(_, fn) {resize = fn;}};
    registerStagePlayer(vm, 'ja', view as any);
    resize();
    const {layout} = controller;
    runtime.emit('AFTER_EXECUTE');
    assert.deepEqual(hats, []);
    layout.pin('clone', corner);
    assert.equal(layout.isPinned('original'), false);
    assert.deepEqual(position(clone), [81.25, 160]);
    view.innerWidth = 640; view.innerHeight = 360;
    resize();
    runtime.emit('AFTER_EXECUTE');
    assert.deepEqual(position(clone), [220, 115]);
    assert.deepEqual(hats, [['plusstage_visibleChanged', 220, 115]]);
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

const costume = () => ({
    ...sprite(), size: 100,
    setSize(value: number) {this.size = value;},
    getBounds() {
        return {left: this.x - this.size, right: this.x + this.size * 3,
            bottom: this.y - this.size / 2, top: this.y + this.size / 2};
    }
});

test('one-shot fitting respects an offset centre, keeps the nearest position and never enlarges', () => {
    const a = costume();
    const layout = createStageLayout(() => defaults, () => a);
    assert.deepEqual(layout.fitOnce('a', 'visible', 0), {ok: false, code: 'UNAVAILABLE'});
    layout.measure(cover(portrait));
    a.setXY(80, 175);
    assert.deepEqual(layout.fitOnce('a', 'visible', 1.25), {ok: true, value: 50});
    assert.deepEqual(position(a), [-50, 153.75]);
    assert.deepEqual(a.getBounds(), {left: -100, right: 100, top: 178.75, bottom: 128.75});
    a.setXY(-20, 15);
    layout.measure(cover(landscape));
    layout.flush();
    assert.deepEqual(layout.fitOnce('a', 'stage', 10), {ok: true, value: 50});
    assert.deepEqual(position(a), [-20, 15]);
});

test('invalid bounds, margins and VM limits restore size and position', () => {
    const a = costume();
    const layout = createStageLayout(() => defaults, () => a);
    layout.measure(cover(portrait));
    for (const margin of [-1, 102, NaN, Infinity]) {
        assert.deepEqual(layout.fitOnce('a', 'visible', margin), {ok: false, code: 'INVALID_MARGIN'});
    }
    a.setSize = value => {a.size = Math.max(80, value);};
    assert.deepEqual(layout.fitOnce('a', 'visible', 8), {ok: false, code: 'LIMIT'});
    assert.equal(a.size, 100);
    a.setSize = value => {a.size = value;};
    a.setXY = (x, y) => {a.x = Math.max(-10, x); a.y = y;};
    assert.deepEqual(layout.fitOnce('a', 'visible', 8), {ok: false, code: 'LIMIT'});
    assert.deepEqual([a.size, a.x, a.y], [100, 0, 0]);
    a.getBounds = () => {throw new Error('drawable removed');};
    assert.deepEqual(layout.fitOnce('a', 'visible', 8), {ok: false, code: 'UNAVAILABLE'});
    a.dragging = true;
    assert.deepEqual(layout.fitOnce('a', 'visible', 8), {ok: false, code: 'DRAGGING'});
});

test('layout blocks keep errors local to the thread, and fitting never cancels a pin', () => {
    const a = costume(), layout = createStageLayout(() => defaults, id => id === 'a' ? a : undefined);
    const u = {target: {id: 'a'}, thread: {}}, other = {...u, thread: {}};
    const Blocks = stageBlocks(() => defaults, () => 'ja', layout);
    const ext = new Blocks();
    assert.equal(ext.visibleMetric({METRIC: 'left'}, u), '');
    assert.equal(ext.layoutError({}, u), 'UNAVAILABLE');
    assert.equal(ext.layoutError({}, other), '');
    layout.measure(cover(portrait));
    assert.equal(ext.visibleMetric({METRIC: 'width'}, u), 202.5);
    assert.equal(ext.layoutError({}, u), '');
    assert.equal(ext.areaCoordinate({AREA: 'visible', AXIS: 'y', PERCENT: '25'}, u), 90);
    ext.pin({AREA: 'visible', ANCHOR: 'tr', X: -20, Y: -20}, u);
    ext.fitOnce({AREA: 'visible', MARGIN: 8}, u);
    assert.equal(ext.layoutError({}, u), 'PINNED');
    assert.equal(ext.pinned({}, other), true);
    assert.deepEqual(position(a), [81.25, 160]);
    ext.unpin({}, u);
    ext.fitOnce({AREA: 'visible', MARGIN: 8}, u);
    assert.equal(ext.layoutError({}, u), '');
    assert.equal(a.size, 46.625);
    const info = ext.getInfo();
    assert.equal(info.id, 'plusstage');
    assert.equal(new Set(info.blocks.map(b => b.opcode)).size, info.blocks.length);
    assert.deepEqual(info.blocks.map(b => b.opcode),
        new (stageBlocks(() => defaults, () => 'en', layout))().getInfo().blocks.map(b => b.opcode));
});

test('event changes coalesce when full, never replay partial delivery and release on stop', () => {
    const target = Object.assign(sprite(), {id: 'a'});
    const runtime = Object.assign(new EventEmitter(), {
        stageWidth: 480, stageHeight: 360, getTargetForStage: () => ({}), getTargetById: () => target,
        startHats() {}
    });
    const sent = [];
    let release = 0;
    const port = {
        bind: (_, value) => value === 'evt' ? {ok: true, value: () => release++} : {ok: false, code: 'NOT_FOUND'},
        tryEmit(_, data) {
            sent.push([data.previous.top, data.current.top, target.x]);
            return {full: 1, unavailable: 0, accepted: sent.length === 1 ? 0 : 1};
        }
    };
    runtime[Symbol.for('@kubohiroya/turbowarp-events/events/v1')] = {version: 1, forTarget: () => port};
    let blocks;
    const vm = {runtime, extensionManager: {addBuiltinExtension(_, ctor) {blocks = new ctor();}, isExtensionLoaded: () => true}};
    const {layout} = registerStage(vm, () => 'en');
    const u = {target, thread: {}};
    blocks.notifyVisible({EVENT: 'evt'}, u);
    blocks.notifyVisible({EVENT: 'invalid'}, u);
    assert.equal(blocks.layoutError({}, u), 'NOT_FOUND');
    const step = frame => {layout.measure(cover(frame)); runtime.emit('AFTER_EXECUTE');};
    step(portrait);
    layout.pin(target.id, corner);
    step(landscape);
    step({width: 720, height: 360});
    runtime.emit('AFTER_EXECUTE');
    assert.deepEqual(sent[0], [180, 135, 220]);
    assert.equal(sent.length, 2);
    assert.equal(sent[1][0], 180);
    assert.ok(Math.abs(sent[1][1] - 120) < 1e-8);
    assert.equal(sent[1][2], 220);
    blocks.notifyVisible({EVENT: 'evt'}, u);
    assert.equal(release, 1);
    blocks.stopVisible({}, u);
    assert.equal(layout.isPinned(target.id), true);
    step(portrait);
    assert.equal(sent.length, 2);
    blocks.notifyVisible({EVENT: 'evt'}, u);
    runtime.emit('PROJECT_STOP_ALL');
    assert.equal(release, 3);
});

test('fitting compensates for pixel-rounded renderers without moving the other axis', () => {
    const a = costume();
    a.setXY(220, 115.25);
    a.getBounds = () => ({left: Math.round(a.x), right: Math.round(a.x) + 61.49,
        top: Math.round(a.y), bottom: Math.round(a.y) - 117.73});
    const layout = createStageLayout(() => defaults, () => a);
    assert.deepEqual(layout.fitOnce('a', 'stage', 8), {ok: true, value: 100});
    assert.deepEqual(position(a), [170, 115.25]);
    assert.ok(a.getBounds().right <= 232);
});
