import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {extendPackagerIntegration} from '../dist/gui-packager.js';

const PACKAGER = 'https://packager.test';
const tick = () => new Promise(resolve => setImmediate(resolve));

/** Opens the Packager and answers it as the GUI does. The host claims the projects whose first byte is 1. */
const setup = ({packages = true, own = false, blocked = false, failure = undefined as Error | undefined} = {}) => {
    const steps: any[] = [];
    const popup = {name: 'popup'};
    const source: any = {postMessage: (message: any, origin: string, transfer?: unknown[]) =>
        steps.push([message.p4.type, origin, ...(transfer ? [message.p4.name, transfer[0] === message.p4.data] : [])])};
    Object.assign(globalThis, {location: {origin: 'https://editor.test'}, window: {open: (url: string) => {
        steps.push(['window', url]);
        return blocked ? null : popup;
    }}});
    class Integration extends React.Component<any, any> {
        constructor (props: any) {
            super(props);
            this.handleClickPackager = this.handleClickPackager.bind(this);
            this.handleMessage = this.handleMessage.bind(this);
        }
        handleClickPackager () {
            if (this.props.canOpenPackager) window.open(`${PACKAGER}/gui`);
        }
        handleMessage (event: any) {
            if (event.origin !== PACKAGER || !this.props.canOpenPackager || event.data.p4.type !== 'ready-for-import') return;
            event.source.postMessage({p4: {type: 'start-import'}}, event.origin);
            this.props.vm.saveProjectSb3('arraybuffer').then((data: ArrayBuffer) => {
                event.source.postMessage({p4: {type: 'finish-import', data, name: this.props.title}}, event.origin, [data]);
            }).catch(() => event.source.postMessage({p4: {type: 'cancel-import'}}, event.origin));
        }
    }
    const vm = {saveProjectSb3: () => assert.fail('the host writes the project')};
    const Extended = extendPackagerIntegration(Integration as any, PACKAGER, {
        connectPackager: (getVM, getTitle) => packages ? {
            open: (window, url) => steps.push(['open', window === popup as any, url, getVM() === vm]),
            async claim (window, project, cancelImport) {
                steps.push(['claim', window === source]);
                if (new Uint8Array(project)[0] !== 1) return false;
                cancelImport();
                steps.push(['taken', getTitle()]);
                return true;
            },
            handleMessage: event => event.data === 'own page'
        } : null,
        serialize: async saved => {
            steps.push(['serialize', saved === vm]);
            if (failure) throw failure;
            return Uint8Array.of(own ? 1 : 0).buffer;
        }
    });
    const component: any = new Extended({canOpenPackager: true, title: 'Game', reduxProjectTitle: 'Game', vm});
    const ready = {origin: PACKAGER, source, data: {p4: {type: 'ready-for-import'}}};
    return {component, ready, steps};
};

test('the window opens during the click, before the host looks at the project', () => {
    const {component: {handleClickPackager}, steps} = setup();
    handleClickPackager();
    assert.deepEqual(steps, [['window', 'about:blank'],
        ['open', true, `${PACKAGER}/?import_from=https://editor.test`, true]]);
});

test('a blocked window, or a project that is not shown, hands nothing over', () => {
    const blocked = setup({blocked: true});
    blocked.component.handleClickPackager();
    assert.deepEqual(blocked.steps, [['window', 'about:blank']]);
    const loading = setup();
    loading.component.props = {...loading.component.props, canOpenPackager: false};
    loading.component.handleClickPackager();
    loading.component.handleMessage(loading.ready);
    assert.deepEqual(loading.steps, []);
});

test('a host that packages nothing leaves the window to the GUI and still writes the project', async () => {
    const {component, ready, steps} = setup({packages: false, own: true});
    component.handleClickPackager();
    component.handleMessage(ready);
    await tick();
    assert.deepEqual(steps, [['window', `${PACKAGER}/gui`], ['start-import', PACKAGER], ['serialize', true],
        ['finish-import', PACKAGER, 'Game', true]]);
});

test('a project the host does not claim is sent by the GUI, under its title at that moment', async () => {
    const {component, ready, steps} = setup();
    component.handleMessage(ready);
    component.props = {...component.props, title: 'Renamed'};
    await tick();
    assert.deepEqual(steps, [['start-import', PACKAGER], ['serialize', true], ['claim', true],
        ['finish-import', PACKAGER, 'Renamed', true]]);
});

test('a claimed project cancels the import once and is not sent', async () => {
    const {component, ready, steps} = setup({own: true});
    component.handleMessage(ready);
    await tick();
    await tick();
    assert.deepEqual(steps, [['start-import', PACKAGER], ['serialize', true], ['claim', true],
        ['cancel-import', PACKAGER], ['taken', 'Game']]);
});

test('a project that cannot be written cancels the import', async () => {
    const {component, ready, steps} = setup({failure: new Error('Missing asset')});
    component.handleMessage(ready);
    await tick();
    assert.deepEqual(steps, [['start-import', PACKAGER], ['serialize', true], ['cancel-import', PACKAGER]]);
});

test('the host answers its own page, and other windows and closed ones get nothing', async () => {
    const {component, ready, steps} = setup();
    component.handleMessage({...ready, data: 'own page'});
    component.handleMessage({...ready, origin: 'https://other.test'});
    component.handleMessage({...ready, source: null});
    await tick();
    assert.deepEqual(steps, []);
});
