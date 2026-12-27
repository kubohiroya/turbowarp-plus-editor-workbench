import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import React from 'react';
import {extendExtensionLibrary, extendLibrary} from '../dist/gui-containers.js';

const dom = new JSDOM('<!doctype html><div id="root"></div>');
Object.assign(globalThis, {window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true});
const {createRoot} = await import('react-dom/client');
const {act} = await import('react-dom/test-utils');
const h = React.createElement as any;

const Tag = ({active: _active, intlLabel, onClick, tag, ...props}: any) => h('button', {...props, onClick: () => onClick(tag)}, intlLabel);
// The GUI's library, as far as its handlers, its state and the order of its parts go.
class Library extends React.Component<any, any> {
    [name: string]: any;
    constructor (props: any) {
        super(props);
        for (const name of ['handleClose', 'handleFilterChange', 'handleFilterClear', 'handleTagClick']) {
            this[name] = this[name].bind(this);
        }
        this.state = {filterQuery: '', selectedTag: 'all'};
    }
    handleClose () {
        this.props.onRequestClose();
    }
    handleTagClick (tag: string) {
        this.setState({filterQuery: '', selectedTag: tag});
    }
    handleFilterChange (event: any) {
        this.setState({filterQuery: event.target.value, selectedTag: 'all'});
    }
    handleFilterClear () {
        this.setState({filterQuery: ''});
    }
    render () {
        const {data, filterable = true, tags} = this.props;
        return h('section', null,
            (filterable || tags) && h('nav', {className: 'bar'},
                filterable && h('input'),
                filterable && tags && h('hr'),
                tags && h('div', {className: 'tags'}, [{tag: 'all', intlLabel: 'All'}, ...tags].map((tag: any, id: number) =>
                    h(Tag, {active: this.state.selectedTag === tag.tag, key: id, onClick: this.handleTagClick, ...tag})))),
            h('div', {className: 'page'}, data && data.map((name: string) => h('i', {key: name}, name)), null, !data && 'loading'));
    }
}

const tags = [{tag: 'scratch', intlLabel: 'Scratch'}, {tag: 'plus', intlLabel: 'Plus'}];
const hostTab = {customTag: 'plus', customClasses: {library: 'h-library', tags: 'h-tags', content: 'h-content'},
    renderCustomContent: (query: string) => h('b', null, `host:${query}`)};
function open (props: any) {
    const Extended: any = extendLibrary(Library as any);
    const root = createRoot(document.getElementById('root')!);
    const library = React.createRef<any>();
    const draw = (more = {}) => act(() => root.render(h(Extended, {ref: library, data: ['a', 'b'], tags, ...props, ...more})));
    draw();
    return {
        library, draw, call: (name: string, value?: unknown) => act(() => library.current[name](value)),
        close: () => act(() => root.unmount()), html: () => document.getElementById('root')!.innerHTML,
        button: (label: string) => [...document.querySelectorAll('button')].find(({textContent}) => textContent === label)!
    };
}
const typed = (value: string) => ({target: {value}});

test('the host\'s tab shows the host\'s page, and its search stays on the tab', () => {
    const {library, button, call, close, html} = open(hostTab);
    assert.match(html(), /^<section class="h-library">.*<div class="tags h-tags">.*<div class="page"><i>a<\/i><i>b<\/i><\/div>/);
    act(() => button('Plus').click());
    assert.match(html(), /<div class="page h-content"><b>host:<\/b><\/div>/);
    assert.equal(button('Plus').getAttribute('aria-pressed'), 'true');
    assert.equal(button('All').getAttribute('aria-pressed'), 'false');
    call('handleFilterChange', typed('text'));
    assert.deepEqual(library.current.state, {filterQuery: 'text', selectedTag: 'plus'});
    assert.match(html(), /host:text/);
    act(() => button('Scratch').click());
    assert.match(html(), /<div class="page"><i>a/);
    call('handleFilterChange', typed('music'));
    assert.deepEqual(library.current.state, {filterQuery: 'music', selectedTag: 'all'});
    close();
});

test('the host\'s tab does not wait for the library\'s own items', () => {
    const {button, close, html} = open({...hostTab, data: null});
    assert.match(html(), /loading/);
    act(() => button('Plus').click());
    assert.doesNotMatch(html(), /loading/);
    assert.match(html(), /host:/);
    close();
});

test('while the host works, the library keeps its tag and its search and does not close', () => {
    let closes = 0;
    const {library, button, call, close, draw} = open({...hostTab, onRequestClose: () => closes++});
    act(() => button('Plus').click());
    call('handleFilterChange', typed('kept'));
    draw({busy: true});
    assert.ok(button('All').disabled);
    call('handleFilterChange', typed('changed'));
    call('handleFilterClear');
    call('handleTagClick', 'all');
    call('handleClose');
    assert.deepEqual(library.current.state, {filterQuery: 'kept', selectedTag: 'plus'});
    assert.equal(closes, 0);
    draw({busy: false});
    assert.ok(!button('All').disabled);
    call('handleClose');
    call('handleFilterClear');
    assert.deepEqual([closes, library.current.state.filterQuery], [1, '']);
    close();
});

test('a library without the host\'s tab only tells which tag is pressed', () => {
    const {button, close, html} = open({});
    assert.match(html(), /^<section><nav class="bar"><input><hr><div class="tags"><button aria-pressed="true">All/);
    act(() => button('Scratch').click());
    assert.equal(button('Scratch').getAttribute('aria-pressed'), 'true');
    close();
    const plain = open({tags: undefined, filterable: false});
    assert.equal(plain.html(), '<section><div class="page"><i>a</i><i>b</i></div></section>');
    plain.close();
});

test('the extension library gets the host\'s tab after its own, and the tab gets the library\'s context', () => {
    const Drawn: any = extendLibrary(Library as any);
    class ExtensionLibrary extends React.Component<any, any> {
        state = {gallery: ['a']};
        render () {
            return h(Drawn, {data: this.state.gallery, tags: [tags[0]], onRequestClose: this.props.onRequestClose});
        }
    }
    assert.equal(extendExtensionLibrary(ExtensionLibrary, null), ExtensionLibrary);
    let closes = 0;
    let setBusy: (busy: boolean) => void = () => {};
    const Extended: any = extendExtensionLibrary(ExtensionLibrary, {
        tagProps: tags[1]!, classes: hostTab.customClasses,
        render: (query, {vm, onRequestClose}, onBusyChange) => {
            setBusy = onBusyChange;
            return h('b', {onClick: onRequestClose}, `${vm}:${query}`);
        }
    });
    const root = createRoot(document.getElementById('root')!);
    act(() => root.render(h(Extended, {vm: 'vm', onRequestClose: () => closes++})));
    const buttons = () => [...document.querySelectorAll('button')];
    assert.deepEqual(buttons().map(({textContent}) => textContent), ['All', 'Scratch', 'Plus']);
    assert.match(document.getElementById('root')!.innerHTML, /^<section class="h-library">.*<i>a<\/i>/);
    act(() => buttons()[2]!.click());
    assert.match(document.getElementById('root')!.innerHTML, /<div class="page h-content"><b>vm:<\/b>/);
    act(() => setBusy(true));
    assert.ok(buttons().every(({disabled}) => disabled));
    act(() => setBusy(false));
    assert.ok(buttons().every(({disabled}) => !disabled));
    act(() => document.querySelector('b')!.click());
    assert.equal(closes, 1);
    act(() => root.unmount());
});
