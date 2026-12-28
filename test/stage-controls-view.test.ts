// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {createRoot} from 'react-dom/client';
import {JSDOM} from 'jsdom';
import StageControlsView from '../dist/stage-controls-view.js';
import {createStageControlsService} from '../dist/stage-controls.js';

const mountView = (t: import('node:test').TestContext) => {
    const dom = new JSDOM('<section id="host"></section>');
    const document = dom.window.document;
    const host = document.querySelector<HTMLElement>('#host')!;
    const globals = {window: dom.window, document, IS_REACT_ACT_ENVIRONMENT: true};
    Object.assign(globalThis, globals);
    const root = createRoot(host);
    t.after(() => {
        React.act(() => root.unmount());
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    const service = createStageControlsService();
    const render = (options: {isSmall?: boolean; menuLocale?: string; children?: React.ReactNode} = {}) => React.act(() => {
        root.render(React.createElement(StageControlsView, {service, ...options}));
    });
    return {document, host, service, render};
};

test('standalone extension control renders its visibility, focus, label and compact icon', t => {
    const {document, host, service, render} = mountView(t);
    const calls: string[] = [];
    const control = service.api.addButton({
        id: 'details', label: 'Show details', text: 'Details', icon: '+', onClick: () => calls.push('details')
    });
    const button = () => host.querySelector<HTMLButtonElement>('[data-extension-stage-control="details"]');
    render();
    assert.equal(button(), null);
    React.act(() => control.update({visible: true}));
    assert.equal(button()?.getAttribute('aria-expanded'), 'false');
    assert.equal(button()?.textContent?.trim(), '+Details');
    React.act(() => {
        button()!.click();
        control.focus();
        control.update({label: 'Hide details', expanded: true});
    });
    assert.deepEqual(calls, ['details']);
    assert.equal(document.activeElement, button());
    assert.equal(button()?.getAttribute('aria-label'), 'Hide details');
    assert.equal(button()?.getAttribute('aria-expanded'), 'true');
    render({isSmall: true});
    assert.equal(button()?.textContent, '+');
    assert.equal(button()?.title, 'Hide details');
    React.act(() => control.update({visible: false}));
    assert.equal(button(), null);
});

test('menu places host controls after the recorder and before the extension tray, and leaves the debugger to the Panels menu', t => {
    const {document, host, service, render} = mountView(t);
    const debuggerElement = document.createElement('div');
    debuggerElement.innerHTML = '<button data-tw-stage-button>Debug</button>';
    service.setDebuggerButton(debuggerElement);
    const recorderElement = document.createElement('span'); recorderElement.textContent = 'Record';
    service.setRecordButton(recorderElement, 'Record');
    service.api.addButton({id: 'details', label: 'Details', text: 'Details', icon: '+', onClick() {}}).update({visible: true});
    const pair = React.createElement('button', {'data-pair-control': true}, 'Pair');
    render({menuLocale: 'ja', children: pair});
    assert.deepEqual([...host.querySelectorAll('button')].map(element => element.textContent), ['🎥', 'Pair', '+']);
    render({children: pair});
    assert.equal(host.querySelector('[data-pair-control]'), null);
    React.act(() => {service.setDebuggerButton(null); service.setRecordButton(null);});
    render({menuLocale: 'ja', children: pair});
    assert.ok(host.querySelector('[data-pair-control]'));
});

test('standalone recorder mirrors a detached add-on element and forwards activation', async t => {
    const {document, host, service, render} = mountView(t);
    const element = document.createElement('span');
    element.textContent = '開始';
    let activations = 0;
    element.addEventListener('click', () => activations++);
    service.setRecordButton(element, '開始');
    render({menuLocale: 'ja'});
    const button = () => host.querySelector<HTMLButtonElement>('[data-addon-stage-control="mediarecorder"]');
    assert.equal(button()?.textContent, '🎥');
    assert.equal(button()?.getAttribute('aria-label'), '開始');
    assert.equal(button()?.getAttribute('aria-pressed'), 'false');
    assert.equal(host.querySelector('[role="group"]'), null);
    assert.equal(element.isConnected, false);
    React.act(() => button()!.click());
    assert.equal(activations, 1);
    await React.act(async () => { element.textContent = '停止'; });
    assert.equal(button()?.textContent, '🎥停止');
    assert.equal(button()?.getAttribute('aria-label'), '停止');
    assert.equal(button()?.getAttribute('aria-pressed'), 'true');
    React.act(() => service.setRecordButton(null));
    assert.equal(button(), null);
});

const recordButtonOf = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('.tw-stage-controls__record button');
const menuItems = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];

test('the recorders share one button, which offers them in a menu and leaves the extension tray alone', async t => {
    const {document, host, service, render} = mountView(t);
    const calls: string[] = [];
    const element = document.createElement('span');
    element.textContent = '録画';
    element.addEventListener('click', () => calls.push('stage'));
    service.setRecordButton(element, '録画');
    const part = service.recordActions.addButton({
        id: 'plus-recorder', label: '画面の一部を録画', icon: '🎬', onClick: () => calls.push('part')
    });
    render({menuLocale: 'ja'});
    React.act(() => recordButtonOf(host)!.click());
    assert.deepEqual(calls, ['stage'], 'an action that is not visible leaves the single recorder as it was');

    React.act(() => part.update({visible: true}));
    assert.equal(host.querySelectorAll('button').length, 1);
    assert.equal(host.querySelector('[role="group"]'), null, 'not in the extension tray');
    assert.equal(recordButtonOf(host)!.getAttribute('aria-label'), '録画');
    assert.equal(recordButtonOf(host)!.getAttribute('aria-haspopup'), 'menu');
    React.act(() => recordButtonOf(host)!.click());
    assert.deepEqual(calls, ['stage'], 'opening the menu records nothing');
    assert.deepEqual(menuItems(host).map(item => item.textContent), ['🎥ステージを録画', '🎬画面の一部を録画']);
    React.act(() => menuItems(host)[1]!.click());
    assert.equal(menuItems(host).length, 0);
    React.act(() => recordButtonOf(host)!.click());
    React.act(() => menuItems(host)[0]!.click());
    assert.deepEqual(calls, ['stage', 'part', 'stage']);

    // While the add-on records, stopping it takes one press.
    await React.act(async () => {element.textContent = '録画を停止';});
    assert.equal(recordButtonOf(host)!.textContent, '🎥録画を停止');
    React.act(() => recordButtonOf(host)!.click());
    assert.deepEqual(calls, ['stage', 'part', 'stage', 'stage']);
    await React.act(async () => {element.textContent = '録画';});
    assert.equal(recordButtonOf(host)!.getAttribute('aria-haspopup'), 'menu');

    recordButtonOf(host)!.blur();
    part.focus();
    assert.equal(document.activeElement, recordButtonOf(host), 'a closed recorder gives the focus back');
});

test('without the add-on a single recorder starts from the button, and a project load keeps it', t => {
    const {host, service, render} = mountView(t);
    let opened = 0;
    const part = service.recordActions.addButton({id: 'plus-recorder', label: 'Record part of the screen', onClick: () => opened++});
    part.update({visible: true});
    render({menuLocale: 'en'});
    assert.equal(recordButtonOf(host)!.getAttribute('aria-label'), 'Record part of the screen');
    React.act(() => recordButtonOf(host)!.click());
    assert.equal(opened, 1);
    React.act(() => service.clear());
    assert.ok(recordButtonOf(host));
    React.act(() => part.dispose());
    assert.equal(recordButtonOf(host), null);
});

test('a control that opens an extension\'s settings stays off the menu bar', async () => {
    const {createStageControlsService} = await import('../dist/stage-controls.js');
    const service = createStageControlsService();
    let opened = 0;
    const settings = service.api.addButton({id: 'compute', label: 'Backend', icon: '🧠', settingsFor: 'story', onClick: () => opened++});
    service.api.addButton({id: 'camera', label: 'Camera', onClick() {}}).update({visible: true});
    assert.deepEqual(service.extensionSettings(), [], 'hidden until the extension shows it');
    settings.update({visible: true, label: 'Backend (WASM)'});
    assert.deepEqual(service.snapshot().map(control => control.id), ['camera']);
    assert.deepEqual(service.extensionSettings().map(control => [control.settingsFor, control.label]), [['story', 'Backend (WASM)']]);
    service.extensionSettings()[0].onClick();
    assert.equal(opened, 1);
    settings.focus();
    service.clear();
    assert.deepEqual(service.extensionSettings(), []);
});

test('the elements the add-ons put on the page are taken out each time they are handed over', t => {
    const {document, service} = mountView(t);
    const header = document.body.appendChild(document.createElement('div'));
    const debuggerElement = document.createElement('div'), recorder = document.createElement('div');
    for (let pass = 0; pass < 2; pass++) {
        header.append(debuggerElement, recorder);
        service.setDebuggerButton(debuggerElement);
        service.setRecordButton(recorder, 'Record');
        assert.equal(header.childElementCount, 0);
    }
    assert.equal(service.debuggerButton(), debuggerElement);
    assert.equal(service.recordButton()?.element, recorder);
});
