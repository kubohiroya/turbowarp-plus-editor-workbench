// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {JSDOM} from 'jsdom';
import JSZip from '@turbowarp/jszip';
import {defaults, logicalSize, fittedSize, presets, readSettings, anchorPoint} from '../src/stage-geometry.ts';
import {registerStage, stagePackage, STAGE_ID} from '../src/stage-runtime.ts';
import {stageMenuItems} from '../src/stage-settings.ts';

function fixture() {
    const hats = [];
    const comment = {text: '{"turbo":true,"width":640} // _twconfig_'};
    let writes = 0;
    let blocks;
    const runtime = Object.assign(new EventEmitter(), {
        stageWidth: 640, stageHeight: 360, getTargetForStage: () => ({}),
        generateDifferingProjectOptions: () => ({width: runtime.stageWidth, height: runtime.stageHeight, framerate: 60}),
        findProjectOptionsComment: () => comment,
        startHats: event => hats.push(event)
    });
    const vm = {runtime,
        setStageSize(width, height) {
            runtime.stageWidth = width;
            runtime.stageHeight = height;
            runtime.emit('STAGE_SIZE_CHANGED', width, height);
        },
        extensionManager: {
            isExtensionLoaded: () => true,
            addBuiltinExtension(id, factory) {assert.equal(id, STAGE_ID); blocks = new factory();}
        },
        storeProjectOptions() {
            writes++;
            comment.text = JSON.stringify(runtime.generateDifferingProjectOptions()) + ' // _twconfig_';
        }
    };
    const controller = registerStage(vm, () => 'ja');
    return {vm, controller, hats, blocks, comment, writes: () => writes};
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

test('only the base is stored, including after an advanced settings save and a project switch', () => {
    const {vm,controller,hats,comment,writes} = fixture();
    assert.equal(controller.settings().width,640);
    controller.apply({...defaults, mode:'short'});
    assert.match(comment.text, /"turbo":true/);
    hats.length = 0;
    controller.setPreview({width:360,height:640}, true);
    controller.setPreview({width:720,height:1280}, true);
    assert.deepEqual(hats, ['plusstage_resized','plusstage_turned']);
    controller.setArea({width:1920,height:1080});
    assert.deepEqual(controller.size(), {width:360,height:640});
    assert.equal(writes(),1);
    vm.storeProjectOptions();
    assert.match(comment.text, /"width":480,"height":360,"framerate":60/);
    vm.runtime.emit('RUNTIME_DISPOSED');
    hats.length = 0;
    vm.runtime.emit('PROJECT_LOADED');
    assert.deepEqual(controller.size(), {width:640,height:360});
    assert.equal(controller.viewport(), undefined);
    assert.deepEqual(hats, []);
    vm.runtime.emit('RUNTIME_DISPOSED');
    comment.text = '';
    vm.runtime.emit('PROJECT_LOADED');
    assert.deepEqual(controller.settings(), defaults);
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
    const {vm,controller,writes} = fixture();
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
    assert.equal(writes(),1);
    assert.deepEqual(controller.viewport(),{width:360,height:640});
    assert.equal(doc.querySelector('dialog'),null);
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

test('explicit responsive settings survive save and resize independently of chat', () => {
    const {controller, vm, comment, writes} = fixture();
    vm.runtime.emit('RUNTIME_DISPOSED');
    const plusStage = {...defaults, mode: 'short'};
    comment.text = JSON.stringify({width:480, height:360, plusStage}) + ' // _twconfig_';
    vm.runtime.emit('PROJECT_LOADED');
    controller.setArea({width: 400, height: 800});
    assert.deepEqual(controller.size(), {width: 360, height: 720});
    assert.equal(writes(), 0);
    assert.deepEqual(vm.runtime.generateDifferingProjectOptions(), {width:480, height:360, plusStage, framerate:60});
    controller.setArea({width: 1280, height: 720});
    assert.deepEqual(controller.size(), {width:640, height:360});
    assert.equal(controller.configured(), true);
});

test('chat alone never changes stage size and is preserved by Apply and advanced settings', () => {
    const {controller, vm, comment} = fixture();
    vm.runtime.emit('RUNTIME_DISPOSED');
    vm.setStageSize(480, 360); // Simulate the default dimensions of the incoming project.
    const plusPresentation = {layout:'chat', history:false, speakers:[{name:'A', target:'A', side:'left'}]};
    comment.text = JSON.stringify({plusPresentation}) + ' // _twconfig_';
    vm.runtime.emit('PROJECT_LOADED');
    controller.setArea({width:400,height:800});
    assert.deepEqual(controller.size(), {width:480,height:360});
    assert.equal(controller.configured(), false);
    controller.apply({...defaults, width:640});
    vm.storeProjectOptions();
    vm.runtime.emit('RUNTIME_DISPOSED');
    vm.runtime.emit('PROJECT_LOADED');
    assert.deepEqual(controller.size(), {width:640, height:360});
    assert.deepEqual(vm.runtime.generateDifferingProjectOptions().plusPresentation, plusPresentation);
    vm.runtime.emit('RUNTIME_DISPOSED');
    comment.text = '';
    vm.runtime.emit('PROJECT_LOADED');
    assert.deepEqual(controller.size(), {width:480, height:360});
    assert.equal(vm.runtime.generateDifferingProjectOptions().plusPresentation, undefined);
});
