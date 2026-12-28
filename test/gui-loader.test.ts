import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import React from 'react';
import {extendLoader} from '../dist/gui-loader.js';
import {beginProjectLoad} from '../dist/project-load-progress.js';

const dom = new JSDOM('<!doctype html><main></main>', {pretendToBeVisual: true});
Object.assign(globalThis, {window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true});
const {createRoot} = await import('react-dom/client');
const h = React.createElement;

const intl = {locale: 'ja', formatMessage: ({text}: any, values?: any) => values ? `${text} ${values.complete}/${values.total}` : text};
const runtime = {finishedAssetRequests: 0, totalAssetRequests: 0};

/** Writes its message and its bar past React, as the GUI's loading screen does. */
class Loader extends React.Component<any, any> {
    static defaultProps = {messageId: 'headline'};
    messageEl: HTMLElement | null = null;
    barInnerEl: HTMLElement | null = null;
    constructor (props: any) {
        super(props);
        for (const name of ['messageRef', 'barInnerRef']) (this as any)[name] = (this as any)[name].bind(this);
    }
    componentDidMount () {
        this.handleAssetProgress(runtime.finishedAssetRequests, runtime.totalAssetRequests);
    }
    handleAssetProgress (complete: number, total: number) {
        if (!this.barInnerEl || !this.messageEl) return;
        this.barInnerEl.style.width = total ? `${complete / total * 100}%` : '0';
        this.messageEl.textContent = total ? intl.formatMessage({text: 'assets'}, {complete, total}) : intl.formatMessage({text: 'data'});
    }
    messageRef (element: HTMLElement | null) { this.messageEl = element; }
    barInnerRef (element: HTMLElement | null) { this.barInnerEl = element; }
    render () {
        return h('div', {className: this.props.isFullScreen ? 'background fullscreen' : 'background'},
            h('div', {className: 'container'},
                h('div', {className: 'animation'}, h('img'), h('img')),
                h('div', {className: 'title'}, this.props.messageId),
                h('div', {className: 'message', ref: this.messageRef}),
                h('div', {className: 'bar'}, h('div', {className: 'inner', ref: this.barInnerRef}))));
    }
}

const show = async (t: any, vm: object) => {
    const main = dom.window.document.querySelector('main')!;
    const root = createRoot(main);
    const loader = React.createRef<any>();
    const Extended: any = extendLoader(Loader);
    const render = (props?: object) => React.act(() => root.render(h(Extended, {ref: loader, vm, intl, ...props})));
    await render();
    t.after(() => React.act(() => root.unmount()));
    return {main, loader, render, message: () => main.querySelector('.message')!};
};
const nextFrame = () => React.act(() => new Promise<void>(resolve => dom.window.requestAnimationFrame(() => resolve())));

test('the message is written into an element of its own, and the rest is drawn as the GUI does', async t => {
    const {main, loader, render, message} = await show(t, {});
    assert.equal(main.innerHTML, '<div class="background"><div class="container"><div class="animation"><img><img></div>' +
        '<div class="title">headline</div><div class="message"><span><span>data</span></span></div>' +
        '<div class="bar"><div class="inner" style="width: 0px;"></div></div></div></div>');
    const written = loader.current.messageEl;
    loader.current.handleAssetProgress(1, 4);
    await render({isFullScreen: true});
    assert.equal(loader.current.messageEl, written);
    assert.equal(message().textContent, 'assets 1/4');
    assert.equal(loader.current.barInnerEl.style.width, '25%');
    assert.equal(main.firstElementChild!.className, 'background fullscreen');
});

test('the steps of a load stand in for the message, which the GUI can still write', async t => {
    const vm = {};
    const load = beginProjectLoad(vm, new Uint8Array([0x50, 0x4b]))!;
    const {loader, message} = await show(t, vm);
    const written = loader.current.messageEl;
    assert.equal(message().querySelector('[role="status"]')!.textContent, 'プロジェクトの読み込みを準備中…');
    assert.equal(written.parentElement.hidden, true);
    loader.current.handleAssetProgress(2, 4);
    assert.ok(message().querySelector('[role="status"]'));
    load.finish();
    await nextFrame();
    assert.equal(message().querySelector('[role="status"]'), null);
    assert.equal(loader.current.messageEl, written);
    assert.equal(written.parentElement.hidden, false);
    assert.equal(message().textContent, 'assets 2/4');
});

test('the GUI has no element to write to once the screen is gone', async t => {
    const {loader, render} = await show(t, {});
    const shown = loader.current;
    await render({key: 'another'});
    assert.equal(shown.messageEl, null);
    assert.notEqual(loader.current, shown);
});
