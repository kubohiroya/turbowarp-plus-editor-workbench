// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {JSDOM} from 'jsdom';
import JSZip from '@turbowarp/jszip';
import {defaults, logicalSize, fittedSize, presets, readSettings, anchorPoint} from '../src/stage-geometry.ts';
import {registerStage, stagePackage, storedStage, STAGE_ID} from '../src/stage-runtime.ts';
import {stageMenuItems} from '../src/stage-settings.ts';

function fixture() {
    const hats = [];
    const comment = {text: '{"turbo":true,"width":640} // _twconfig_'};
    let changes = 0;
    let blocks;
    const runtime = Object.assign(new EventEmitter(), {
        stageWidth: 640, stageHeight: 360, getTargetForStage: () => ({}),
        generateDifferingProjectOptions: () => ({width: runtime.stageWidth, height: runtime.stageHeight, framerate: 60}),
        findProjectOptionsComment: () => comment,
        startHats: event => hats.push(event), extensionStorage: {} as Record<string, any>, threads: [], sequencer: {activeThread: null},
        emitProjectChanged() {changes++;}
    });
    const vm = {runtime,
        toJSON: (_target?: string) => JSON.stringify({extensions: ['pen'], extensionStorage: {pen: 1}}),
        setStageSize(width, height) {
            runtime.stageWidth = width;
            runtime.stageHeight = height;
            runtime.emit('STAGE_SIZE_CHANGED', width, height);
        },
        extensionManager: {
            isExtensionLoaded: () => true,
            addBuiltinExtension(id, factory) {assert.equal(id, STAGE_ID); blocks = new factory();}
        },
        // TurboWarp's own “store settings” button, which writes its comment anew.
        storeProjectOptions() {
            comment.text = JSON.stringify(runtime.generateDifferingProjectOptions()) + ' // _twconfig_';
        }
    };
    const controller = registerStage(vm, () => 'ja');
    // As the VM saves and opens a project: only the storage of an extension whose blocks are used is kept.
    const save = () => JSON.parse(vm.toJSON());
    const open = (project: {extensionStorage?: Record<string, any>}) => {
        runtime.extensionStorage = {};
        runtime.emit('RUNTIME_DISPOSED');
        runtime.extensionStorage = project.extensionStorage ?? {};
        runtime.emit('PROJECT_LOADED');
    };
    return {vm, controller, hats, blocks, comment, save, open, changes: () => changes};
}

test('presets, bounds and reference area', () => {
    const phone = {width: 390, height: 845};
    for (const [width,height] of presets) {
        assert.deepEqual(logicalSize({...defaults,width,height}, phone), {width,height});
    }
    for (const [mode, width, height] of [['short',360,780],['width',480,1040],['height',166,360],['expand',480,1040]] as const) {
        assert.deepEqual(logicalSize({...defaults,mode}, phone), {width,height});
    }
    assert.deepEqual(logicalSize({...defaults,mode:'short'}, {width: 1,height: 9999}), {width:360,height:4096});
    for (const width of [NaN,Infinity,0,1.5,-1,4097,'480']) assert.equal(readSettings({...defaults,width}), undefined);
    assert.equal(readSettings(null), undefined);
    assert.deepEqual(fittedSize(defaults, {width:640,height:360}, 'cover'), {width:640,height:480});
    assert.deepEqual(fittedSize(defaults, {width:640,height:360}, 'contain'), {width:480,height:360});
    assert.deepEqual(fittedSize(defaults, phone, 'stretch'), phone);
});

test('settings are saved in the project, never in the comment of TurboWarp\'s advanced settings', () => {
    const {vm,controller,hats,comment,save,open,changes} = fixture();
    const before = comment.text;
    const generate = vm.runtime.generateDifferingProjectOptions;
    assert.equal(controller.settings().width,640);
    assert.deepEqual(save(), {extensions:['pen'], extensionStorage:{pen:1}}, 'a project without stage settings is saved as it was');
    controller.apply({...defaults, mode:'short'});
    assert.deepEqual([comment.text, changes()], [before, 1]);
    assert.equal(vm.runtime.generateDifferingProjectOptions, generate, 'the VM\'s own options are not intercepted');
    hats.length = 0;
    controller.setPreview({width:360,height:640}, true);
    controller.setPreview({width:720,height:1280}, true);
    assert.deepEqual(hats, ['plusstage_resized','plusstage_turned']);
    controller.setArea({width:1920,height:1080});
    assert.deepEqual(controller.size(), {width:360,height:640});
    assert.equal(changes(),1);
    const saved = save();
    assert.deepEqual(saved, {extensions:['pen',STAGE_ID], extensionStorage:{pen:1, [STAGE_ID]:{settings:{...defaults, mode:'short'}}}});
    assert.equal(vm.toJSON('sprite'), JSON.stringify({extensions:['pen'], extensionStorage:{pen:1}}), 'a sprite carries no stage settings');
    hats.length = 0;
    open({});
    assert.equal(controller.configured(), false);
    assert.equal(controller.viewport(), undefined);
    assert.deepEqual(hats, []);
    open(saved);
    assert.equal(controller.settings().mode, 'short');
});

test('a size chosen in the advanced settings is kept, also while scripts run, and one a script sets is not', () => {
    const {vm,controller,save} = fixture();
    // As the field of the advanced settings calls it, while the event of the person is handled.
    const type = (width, height, event: object = {isTrusted: true, target: {localName: 'input'}}) => {
        Object.assign(globalThis, {event});
        try {vm.setStageSize(width, height);} finally {delete (globalThis as {event?: unknown}).event;}
    };
    controller.apply({...defaults, mode:'short'});
    type(800,600);
    assert.deepEqual(save().extensionStorage[STAGE_ID].settings, {...defaults, width:800, height:600});
    vm.runtime.threads = [{}];
    type(500,400);
    assert.deepEqual(save().extensionStorage[STAGE_ID].settings, {...defaults, width:500, height:400});
    vm.runtime.sequencer.activeThread = vm.runtime.threads[0];
    type(100,100);
    assert.equal(save().extensionStorage[STAGE_ID].settings.width, 500);
    // A block that waited sets it outside the step of its script, when the script may even have ended.
    vm.runtime.sequencer.activeThread = null;
    for (const threads of [[{}], []]) {
        vm.runtime.threads = threads;
        vm.setStageSize(300 + threads.length,200);
        assert.deepEqual([controller.size().height, save().extensionStorage[STAGE_ID].settings.width], [200, 500]);
    }
    type(310,200,{isTrusted: false, target: {localName: 'input'}});
    type(320,200,{isTrusted: true, target: {localName: 'canvas'}});
    assert.equal(save().extensionStorage[STAGE_ID].settings.width, 500);
    const {setStageSize} = vm;
    const calls = [];
    vm.setStageSize = (...args: any[]) => {calls.push(args); (setStageSize as any)(...args);};
    controller.setPreview({width:360,height:640}, false);
    controller.setPreview(undefined, false);
    controller.setArea({width:360,height:640});
    assert.deepEqual(calls, [], 'the size a script left is never named as the project\'s');
    (vm as any).setStageSize(700,300,{project:{width:700,height:300}});
    assert.equal(save().extensionStorage[STAGE_ID].settings.width, 700, 'as the shared workspace applies the edit of another person');
});

test('a size that only fits the display names the size of the project', () => {
    const {vm,controller} = fixture();
    const calls = [];
    const {setStageSize} = vm;
    vm.setStageSize = (...args: any[]) => {calls.push(args); setStageSize(args[0], args[1]);};
    controller.apply({...defaults, mode:'short'});
    const project = {width:defaults.width, height:defaults.height};
    controller.setArea({width:360,height:640});
    controller.setPreview({width:1920,height:1080}, false);
    controller.setPreview(undefined, false);
    controller.setArea(undefined);
    assert.ok(calls.length >= 4);
    assert.deepEqual(calls.map(args => args[2]), calls.map(() => ({project})));
    controller.apply({...defaults, width:640, height:360});
    assert.deepEqual(calls.at(-1), [640, 360, {project:{width:640,height:360}}]);
});

test('the shared workspace takes the settings over by a VM method, and takes them away with a size alone', () => {
    const [mine, theirs] = [fixture(), fixture()];
    const sent = [];
    const {setStageSettings} = mine.vm as any;
    (mine.vm as any).setStageSettings = value => {sent.push(value); setStageSettings(value);};
    const settings = {...defaults, mode:'short', backdrop:'cover'} as const;
    mine.controller.apply(settings);
    assert.deepEqual(sent, [settings]);
    theirs.controller.setArea({width:360,height:640});
    const set = (theirs.vm as any).setStageSettings;
    set(sent[0]);
    assert.deepEqual(theirs.save(), mine.save());
    assert.deepEqual([theirs.controller.size(), theirs.changes()], [{width:360,height:640}, 1], 'fitted to their own window');
    for (const bad of [{...settings, mode:'other'}, {width:0, height:360}]) set(bad);
    assert.deepEqual(theirs.controller.settings(), settings);
    set({width:640, height:360});
    assert.equal(theirs.controller.configured(), false);
    assert.deepEqual(theirs.controller.size(), {width:640,height:360});
    assert.deepEqual(theirs.save(), {extensions:['pen'], extensionStorage:{pen:1}}, 'saved as a project without stage settings');
});

test('a project of another size is named even when the display stays as it is', () => {
    const {vm,controller} = fixture();
    controller.apply({...defaults, mode:'short'});
    controller.setArea({width:360,height:640});
    const calls = [];
    const {setStageSize} = vm;
    vm.setStageSize = (...args: any[]) => {calls.push(args); setStageSize(args[0], args[1]);};
    controller.apply({...defaults, width:360, height:640});
    assert.deepEqual(calls, [[360, 640, {project:{width:360,height:640}}]]);
    controller.setArea({width:300,height:300});
    assert.equal(calls.length, 1);
});

test('reporters, edge coordinates and positioning track the VM', () => {
    const {vm,controller,blocks} = fixture();
    controller.apply({...defaults, mode:'short'});
    controller.setArea({width: 360,height: 640});
    assert.equal(blocks.isOrientation({DIRECTION:'portrait'}), true);
    assert.deepEqual([blocks.left(),blocks.right(),blocks.top(),blocks.bottom()],[-180,180,320,-320]);
    let position;
    blocks.place({ANCHOR:'tr', X:-20, Y:-20}, {target: {setXY(x,y) {position = [x,y];}}});
    assert.deepEqual(position,[160,300]);
    assert.deepEqual(anchorPoint(defaults,'mc',0,0),{x:0,y:0});
    vm.setStageSize(320,320);
    assert.equal(controller.settings().mode,'fixed');
    assert.equal(blocks.ratio(),1);
});

test('preview and settings dialogs have independent submit actions', () => {
    const {vm,controller,changes} = fixture();
    const {window} = new JSDOM('<body></body>');
    const doc = window.document;
    window.HTMLDialogElement.prototype.showModal = function() {this.open=true;};
    window.HTMLDialogElement.prototype.close = function() {this.dispatchEvent(new window.Event('close'));};
    const [settings, preview] = stageMenuItems(vm, 'ja', undefined, doc);
    const change = (name, value) => {
        const field = doc.querySelector('select[name=' + name + ']');
        field.value = value;
        field.dispatchEvent(new window.Event('change', {bubbles:true}));
    };
    const submit = () => doc.querySelector('button[type=submit]').click();
    settings.onSelect();
    change('preset','5');
    submit();
    assert.deepEqual(controller.size(), {width:360,height:640});
    preview.onSelect();
    change('device','pc');
    doc.querySelector('button').click();
    submit();
    assert.equal(changes(),1);
    assert.deepEqual(controller.viewport(),{width:360,height:640});
    assert.equal(doc.querySelector('dialog'),null);
});

test('the settings dialog shows the size of the project, not the one a block left on the display', () => {
    const {vm,controller,save,changes,open} = fixture();
    const {window} = new JSDOM('<body></body>');
    const doc = window.document;
    window.HTMLDialogElement.prototype.showModal = function() {this.open=true;};
    window.HTMLDialogElement.prototype.close = function() {this.dispatchEvent(new window.Event('close'));};
    const [settings] = stageMenuItems(vm, 'ja', undefined, doc);
    const field = name => doc.querySelector('[name=' + name + ']');
    const shown = () => [field('preset').value, field('width').valueAsNumber, field('height').valueAsNumber];
    const submit = () => doc.querySelector('button[type=submit]').click();
    // Without stage settings, 640 × 360 is the size the project was opened with.
    vm.setStageSize(800,600);
    settings.onSelect();
    assert.deepEqual(shown(), ['1',640,360]);
    field('preset').value = 'responsive';
    submit();
    const kept = {...defaults, width:640, height:360, mode:'short'};
    assert.deepEqual(save().extensionStorage[STAGE_ID].settings, kept);
    assert.deepEqual([controller.size(), changes()], [{width:640,height:360}, 1]);
    vm.setStageSize(800,600);
    settings.onSelect();
    assert.deepEqual(shown(), ['responsive',640,360]);
    // Applied as it is: the display goes back to the project, which has not changed.
    submit();
    assert.deepEqual([controller.size(), controller.settings(), changes()], [{width:640,height:360}, kept, 1]);
    assert.deepEqual(save().extensionStorage[STAGE_ID].settings, kept);
    // The size of another project, or one named as the project's, is shown.
    open({});
    (vm as any).setStageSize(500,400,{project:{width:500,height:400}});
    vm.setStageSize(800,600);
    settings.onSelect();
    assert.deepEqual(shown(), ['custom',500,400]);
});

test('settings-only exports select the Plus Packager without changing the original', async () => {
    const {vm,controller} = fixture();
    const zip = new JSZip();
    zip.file('project.json',JSON.stringify({extensions: []}));
    const original = await zip.generateAsync({type:'arraybuffer'});
    assert.equal(await stagePackage(vm,original,JSZip),original);
    controller.apply({...defaults,mode:'expand'});
    const copy = await JSZip.loadAsync(await stagePackage(vm,Promise.resolve(original),JSZip));
    assert.deepEqual(JSON.parse(await copy.file('project.json').async('string')).extensions, [STAGE_ID]);
});

test('only real changes trigger events and all nine anchors use the current origin', () => {
    const {controller, hats, blocks} = fixture();
    controller.apply({...defaults,mode:'short'});
    hats.length = 0;
    controller.setArea({width:1920,height:1080});
    controller.setArea({width:1280,height:720});
    assert.deepEqual(hats,['plusstage_resized']);
    const points = [];
    for (const item of blocks.getInfo().menus.anchor.items) {
        blocks.place({ANCHOR:item.value,X:0,Y:0}, {target:{setXY(x,y){points.push([x,y]);}}});
    }
    assert.deepEqual(points,[180,0,-180].flatMap(y=>[-320,0,320].map(x=>[x,y])));
});

test('repeated backdrops reuse their skin and release extra drawables on reset', async () => {
    const {backdropLayer} = await import('../src/stage-backdrop.ts');
    const copies = new Set();
    const scales = [];
    let serial=1;
    const renderer = {
        getSkinSize:()=>[480,360],
        createDrawable(group) {assert.equal(group,'background');copies.add(++serial);return serial;},
        updateDrawableSkinId(id,skin) {assert.equal(skin,12);},
        updateDrawablePosition(){},
        updateDrawableScale(id,scale) {scales.push([id,scale]);},
        destroyDrawable(id) {copies.delete(id);}
    };
    const layer=backdropLayer({renderer,requestRedraw(){},getTargetForStage:()=>({
        drawableID:1,currentCostume:0,getCostumes:()=>[{skinId:12}]
    })});
    layer.update('repeat',{width:640,height:360});
    layer.update('repeat',{width:640,height:360});
    assert.equal(copies.size,2);
    assert.equal(serial,3);
    layer.update('cover',{width:960,height:360});
    assert.equal(copies.size,0);
    assert.deepEqual(scales.at(-1),[1,[200,200]]);
    layer.clear();
    assert.deepEqual(scales.at(-1),[1,[100,100]]);
});

const plusPresentation = {layout:'chat', history:false, speakers:[{name:'A', target:'A', side:'left'}]};

test('settings in the comment of an earlier project are read, and move to the project with its next save', () => {
    const {controller, vm, comment, save, open, changes} = fixture();
    const plusStage = {...defaults, mode: 'short'};
    // TurboWarp writes an unlimited number of clones as a bare Infinity.
    const text = `{"runtimeOptions":{"maxClones":Infinity},"width":480,"height":360,"plusStage":${JSON.stringify(plusStage)},` +
        `"plusPresentation":${JSON.stringify(plusPresentation)}} // _twconfig_`;
    comment.text = text;
    open({});
    controller.setArea({width: 400, height: 800});
    assert.deepEqual(controller.size(), {width: 360, height: 720});
    controller.setArea({width: 1280, height: 720});
    assert.deepEqual(controller.size(), {width:640, height:360});
    assert.equal(controller.configured(), true);
    const saved = save();
    assert.deepEqual(saved.extensionStorage[STAGE_ID], {settings: plusStage, presentation: plusPresentation});
    assert.deepEqual([comment.text, changes()], [text, 0], 'opening changes neither the comment nor the project');
    // TurboWarp writing its comment anew loses nothing of ours.
    vm.storeProjectOptions();
    assert.doesNotMatch(comment.text, /plus/);
    open(saved);
    assert.deepEqual([controller.settings(), storedStage(vm.runtime).presentation], [plusStage, plusPresentation]);
    // The project's own place comes before the comment.
    comment.text = text;
    open({extensionStorage: {[STAGE_ID]: {settings: {...defaults, width: 640}}}});
    assert.deepEqual([controller.settings().width, storedStage(vm.runtime).presentation], [640, plusPresentation]);
    comment.text = 'broken // _twconfig_';
    open({extensionStorage: {[STAGE_ID]: 'broken'}});
    assert.equal(controller.configured(), false);
});

test('chat alone never changes stage size and is preserved by Apply', () => {
    const {controller, vm, comment, save, open} = fixture();
    open({});
    vm.setStageSize(480, 360); // Simulate the default dimensions of the incoming project.
    comment.text = JSON.stringify({plusPresentation}) + ' // _twconfig_';
    open({});
    controller.setArea({width:400,height:800});
    assert.deepEqual(controller.size(), {width:480,height:360});
    assert.equal(controller.configured(), false);
    controller.apply({...defaults, width:640});
    const saved = save();
    comment.text = '';
    open(saved);
    assert.deepEqual(controller.size(), {width:640, height:360});
    assert.deepEqual(storedStage(vm.runtime).presentation, plusPresentation);
    open({});
    assert.deepEqual(controller.size(), {width:480, height:360});
    assert.equal(storedStage(vm.runtime).presentation, undefined);
});

test('stage overlays see cover cropping, an empty frame, and a reset without persisting the clip', async () => {
    const {observeStage} = await import('../src/stage-viewport.ts');
    const {vm, save, controller} = fixture();
    vm.setStageSettings({...defaults, fit: 'cover'});
    const {window} = new JSDOM('<main><div><div><div data-gui-stage><canvas></canvas></div></div></div></main>');
    const node = window.document.querySelector('main');
    const stage = node.querySelector('[data-gui-stage]');
    let refresh;
    window.ResizeObserver = class {
        constructor(fn) { refresh = fn; }
        observe() {}
        disconnect() {}
    };
    Object.defineProperties(stage, {offsetWidth: {value: 480}, offsetHeight: {value: 360}});
    const frame = {width: 360, height: 640};
    Object.defineProperties(node, {clientWidth: {get: () => frame.width + 12}, clientHeight: {get: () => frame.height + 8}});
    const before = save();
    const dispose = observeStage(vm, node, null, true, false);
    const {layout} = controller;
    assert.deepEqual(layout.point('visible', 100, 0), {ok: true, value: {x: 101.25, y: 180}});
    assert.ok(Math.abs(Number(stage.dataset.plusStageClip.split(' ')[2]) - 0.421875) < 1e-8);
    Object.assign(frame, {width: 640, height: 360});
    refresh();
    assert.equal(stage.dataset.plusStageClip, '0 0.125 1 0.75');
    frame.width = 0;
    refresh();
    assert.equal(stage.dataset.plusStageClip, '0 0 0 0');
    assert.deepEqual(layout.rect('visible'), {ok: false, code: 'UNAVAILABLE'});
    frame.width = 640;
    refresh();
    assert.equal(stage.dataset.plusStageClip, '0 0.125 1 0.75');
    assert.deepEqual(save(), before);
    dispose();
    assert.equal(stage.dataset.plusStageClip, undefined);
    assert.deepEqual(layout.rect('visible'), {ok: false, code: 'UNAVAILABLE'});
    window.close();
});
