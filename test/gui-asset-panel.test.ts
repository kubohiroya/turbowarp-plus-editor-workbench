import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {extendAssetPanel, extendAssetSelector} from '../dist/gui-containers.js';
import {extendAssetTabPanel} from '../dist/gui-asset-panel.js';

const h = React.createElement as any;
const draw = (component: any, props = {}) => renderToStaticMarkup(h(component, props));
const boxes: any[] = [];
const Box = ({componentRef, onScroll, children, ...props}: any) => {
    boxes.push({componentRef, onScroll});
    return h('div', props, children);
};

// The GUI's own components, as far as the order of their parts goes.
const Selector: any = ({buttons, containerRef, items}: any) => h(Box, {className: 'list', componentRef: containerRef},
    h(Box, {className: 'area'}, items.map((item: any) => h('i', {key: item.name}, item.name))),
    buttons.length > 0 ? h('button', null, buttons[0].title) : null);
Selector.propTypes = {items: () => null};
const extendedSelector: any = extendAssetSelector(Selector);
/** What the GUI's dragging adds to the list. */
const Sortable = (props: any) => h(extendedSelector, {...props, containerRef: 'sortable'});
let given: any;
const Panel: any = (props: any) => h(Box, {className: 'wrapper'},
    h((selector: any) => {
        given = selector;
        return h(Sortable, selector);
    }, {className: 'selector', ...props}),
    h(Box, {className: 'detail'}, props.children));
const ExtendedPanel = extendAssetPanel(Panel);
const panel = {buttons: [{title: 'Add'}], items: [{name: 'a'}, {name: 'b'}], children: 'detail'};
const page = '<div class="wrapper"><div class="list"><div class="area"><i>a</i><i>b</i></div><button>Add</button></div>' +
    '<div class="detail">detail</div></div>';

test('without a sprite tab, the panel is the GUI\'s own', () => {
    assert.equal(draw(ExtendedPanel, panel), page);
    assert.equal(draw(ExtendedPanel, {...panel, assetSelection: {}}), page);
    assert.equal(draw(ExtendedPanel, {...panel, assetSelection: {renderPanel: () => undefined}}), page);
    assert.equal(draw(extendedSelector, {items: [], buttons: []}), '<div class="list"><div class="area"></div></div>');
    assert.equal(extendedSelector.propTypes, Selector.propTypes);
});

test('a sprite tab names the panel\'s parts, draws its list and keeps the detail out of the list\'s props', () => {
    const renders: any[] = [];
    const assetSelection = {renderPanel (render: any, plain: any, props: any) {
        renders.push(render);
        assert.equal(plain, extendedSelector);
        assert.equal('assetSelection' in props, false);
        return render({...props, children: 'tab detail'}, {
            panelAttributes: {'data-panel': 'costumes'}, detailAttributes: {'data-detail': ''},
            renderSelector: (Component: any, selector: any) => h('section', null, h(Component, selector))
        });
    }};
    assert.equal(draw(ExtendedPanel, {...panel, assetSelection}), page
        .replace('"wrapper"', '"wrapper" data-panel="costumes"').replace('"detail">detail', '"detail" data-detail="">tab detail')
        .replace('<div class="list">', '<section><div class="list">').replace('</button></div>', '</button></div></section>'));
    assert.equal(given.className, 'selector');
    assert.equal('children' in given, false);
    draw(ExtendedPanel, {...panel, assetSelection});
    // The sprite tab remembers its panel for as long as it is given the same function.
    assert.equal(renders[0], renders[1]);
});

test('the list tells its scrolling, has the host\'s name, and puts the host\'s actions around the button', () => {
    const listRef = () => {};
    const onListScroll = () => {};
    const listActions = ({buttons, children}: any) => h('nav', {title: buttons[0].title}, children);
    boxes.length = 0;
    assert.equal(draw(Sortable, {...panel, listActions, listRef, onListScroll, wrapperAttributes: {'data-list': ''}}),
        '<div class="list" data-list=""><div class="area"><i>a</i><i>b</i></div><nav title="Add"><button>Add</button></nav></div>');
    assert.deepEqual(boxes, [{componentRef: 'sortable', onScroll: undefined}, {componentRef: listRef, onScroll: onListScroll}]);
});

test('a tab hands its selection to its panel, and the actions only to the list of backdrops', () => {
    const seen: any[] = [];
    const TabPanel = (props: any) => {
        seen.push(props);
        return null;
    };
    class Tab extends React.Component<any> {
        render () { return this.props.vm.editingTarget ? h(TabPanel, {items: ['a']}) : null; }
    }
    const Actions = () => null;
    const assetSelection = {};
    const show = (kind: 'costume' | 'sound', editingTarget?: object, actions: any = Actions) => {
        seen.length = 0;
        draw(extendAssetTabPanel(Tab, kind, actions), {vm: {editingTarget}, assetSelection});
        return seen[0];
    };
    const plain = {items: ['a'], assetSelection, listActions: null};
    assert.deepEqual(show('costume', {isStage: true}), {...plain, listActions: Actions});
    assert.deepEqual(show('costume', {isStage: false}), plain);
    assert.deepEqual(show('sound', {isStage: true}), plain);
    assert.equal(show('costume'), undefined, 'without a target, the tab stays empty');
});
