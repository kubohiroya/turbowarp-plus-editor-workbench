import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {
    extendSpriteList, extendSpriteSelector, extendSpriteSelectorItem, extendStageHeader, extendStageSelector, extendStageWrapper,
    extendTargetPaneComponent
} from '../dist/gui-containers.js';

const h = React.createElement as any;
const Box = ({className, children, style, componentRef: _ref}: any) => h('div', {className, style}, children);
/** Keeps the props of its last drawing, so that a test can read and call them. */
const probe = (name: string) => {
    const Probe: any = (props: any) => {
        Probe.last = props;
        return h(name, null, props.children);
    };
    return Probe;
};
const draw = (component: any, props = {}) => renderToStaticMarkup(h(component, props));
const plainHost: any = {};

// The GUI's own components, as far as the order of their parts goes.
const [Header, Stage] = ['x-header', 'x-stage'].map(probe);
const StageWrapper = ({isRendererSupported = true, loading}: any) => h(Box, {className: 'wrapper'},
    h(Box, {className: 'menu'}, h(Header, {stageSize: 'large'})),
    h(Box, {className: 'canvas'}, isRendererSupported ? h(Stage, {stageSize: 'large'}) : null),
    loading ? h('x-loader') : null);

test('the stage goes into the host\'s panel, which gives it its width and its document', () => {
    const StagePanel = ({render, renderHeader, ...props}: any) =>
        h('x-panel', {'data-props': Object.keys(props).join()}, renderHeader(300), render(300, true, 'other'));
    const stageBounds = {aspect: 4 / 3, defaultWidth: 480};
    const hostLayout = {stageClassName: 'laid', stageDisplayWidth: 320};
    const Wrapper = extendStageWrapper(StageWrapper as any, {StagePanel});
    assert.equal(draw(Wrapper, {hostLayout, stageBounds, isFullScreen: false, loading: true}),
        '<div class="wrapper laid"><x-panel data-props="aspect,defaultWidth,isFullScreen,width"><x-header></x-header>' +
        '<x-stage></x-stage></x-panel><x-loader></x-loader></div>');
    assert.deepEqual([Header.last.hostLayout, Header.last.stageDisplayWidth], [hostLayout, 300]);
    assert.deepEqual([Stage.last.stageDisplayWidth, Stage.last.stageInput], [300, {refreshBounds: true, document: 'other'}]);
    assert.doesNotMatch(draw(Wrapper, {hostLayout, stageBounds, isRendererSupported: false}), /x-panel|x-stage/);
    // The player gives no bounds.
    assert.doesNotMatch(draw(Wrapper), /x-panel/);
});

test('a stage without a panel stays where the GUI draws it, at the layout\'s width', () => {
    const Wrapper = extendStageWrapper(StageWrapper as any, plainHost);
    assert.equal(draw(Wrapper, {loading: true}), draw(StageWrapper, {loading: true}));
    draw(Wrapper, {hostLayout: {stageDisplayWidth: 320}});
    assert.deepEqual([Header.last.stageDisplayWidth, Stage.last.stageDisplayWidth, Stage.last.stageInput], [320, 320, undefined]);
});

const Toggle = probe('x-toggle');
const StageHeader = ({isFullScreen, isPlayerOnly, choose}: any) => isFullScreen ? h(Box, {className: 'overlay'}) :
    h(Box, {className: 'header', style: {minWidth: '482px'}}, h(Box, {className: 'menu'}, h('x-controls'),
        h('div', {className: 'row', key: 'editor'},
            isPlayerOnly ? [] : h('div', {className: 'sizes'},
                h(Toggle, {buttons: ['small', 'full'].map(title => ({title, handleClick: () => choose(title)}))})),
            h('div', null, 'Full screen'))));
const intl = {locale: 'ja', formatMessage: ({id}: any) => id};

test('the stage header takes the layout\'s tools and width, and tells the layout when a size is chosen', () => {
    const chosen: string[] = [];
    const props = {intl, choose: (title: string) => chosen.push(title), stageDisplayWidth: 300,
        hostLayout: {stageTools: h('x-tools'), handleStagePreset: () => chosen.push('preset')}};
    const PlainHeader = extendStageHeader(StageHeader as any, plainHost);
    assert.match(draw(PlainHeader, props), /class="header" style="width:100%".*<x-tools><\/x-tools><x-toggle>.*Full screen/);
    Toggle.last.buttons[1].handleClick();
    assert.deepEqual(chosen, ['preset', 'full']);
    assert.equal(draw(PlainHeader, {intl, choose () {}}), draw(StageHeader, {}));
    assert.equal(draw(PlainHeader, {...props, isFullScreen: true}), '<div class="overlay"></div>');
});

test('the host\'s display menu replaces the size buttons and the full screen button of the editor', () => {
    const StageDisplayMenu = probe('x-display');
    const Header = extendStageHeader(StageHeader as any, {StageDisplayMenu});
    const full = () => {};
    const html = draw(Header, {intl, onSetStageFullScreen: full});
    assert.match(html, /<div class="sizes"><\/div><x-display><\/x-display>/);
    assert.doesNotMatch(html, /x-toggle|Full screen/);
    const {presets, fullscreen, locale} = StageDisplayMenu.last;
    assert.deepEqual(presets.map((preset: any) => preset.title), ['small', 'full']);
    assert.deepEqual([fullscreen, locale], [{handleClick: full, title: 'gui.stageHeader.stageSizeFull'}, 'ja']);
    assert.match(draw(Header, {intl, isPlayerOnly: true}), /Full screen/);
});

const [Sprites, StageTile] = ['x-sprites', 'x-backdrops'].map(probe);
const TargetPane = ({stage = true, children: _children, ...unknown}: any) => h('div', {className: 'pane', 'data-unknown': Object.keys(unknown).join()},
    h(Sprites), h('div', {className: 'below'}, stage && h(StageTile), h('div', null, 'library')));

test('the target pane hands the backdrops to a compact list, and the host\'s props to the sprite list only', () => {
    const rename = () => {};
    const props = {hideSpriteInfo: true, onRenameSprite: rename, renameSpriteLabel: 'Rename'};
    const at = (compact: boolean) => extendTargetPaneComponent(TargetPane as any, {TargetListLayout: ({render}: any) => render(compact)});
    assert.equal(draw(TargetPane), draw(at(false), props));
    assert.deepEqual(Sprites.last.hostList, {compact: false, hideSpriteInfo: true, onRenameSprite: rename, renameSpriteLabel: 'Rename', stageTile: null});
    assert.equal(draw(at(true), props), '<div class="pane" data-unknown=""><x-sprites></x-sprites><div><div>library</div></div></div>');
    assert.equal(Sprites.last.hostList.stageTile.props.compact, true);
    assert.equal(draw(extendTargetPaneComponent(TargetPane as any, plainHost), {stage: false}), draw(TargetPane, {stage: false}));
});

test('the sprite selector puts its list and its button in the host\'s panel', () => {
    const List = probe('x-list');
    const Selector = ({...unknown}: any) => h(Box, {className: 'selector', ...unknown}, h('x-info'), h(List), h('x-add'));
    const TargetListPanel = ({children}: any) => h('x-dock', null, children);
    const spriteListClasses = {selector: 'flat'};
    const hostList = {compact: false, hideSpriteInfo: true};
    assert.equal(draw(extendSpriteSelector(Selector as any, {TargetListPanel, spriteListClasses, wrapSpriteInfo: () => {}}), {hostList}),
        '<div class="selector flat"><x-dock><x-list></x-list><x-add></x-add></x-dock></div>');
    assert.equal(List.last.hostList, hostList);
    assert.equal(draw(extendSpriteSelector(Selector as any, {spriteListClasses})), draw(Selector));
});

const Sprite = probe('x-sprite');
const select = () => {};
const SpriteList = ({items = ['a', 'b']}: any) => h(Box, {className: 'scroll'}, h(Box, {className: 'items'},
    items.map((id: string) => h(Box, {key: id}, h(Sprite, {id, selected: id === 'a', onClick: select})))));

test('the sprite list uses the host\'s grid, and follows the code views\' windows', () => {
    const SpriteGrid = ({className, compact, stageTile, children}: any) =>
        h('x-grid', {class: className, 'data-compact': String(compact)}, stageTile, children);
    const opened: string[] = [];
    const windows = {selectedId: 'b', openLabel: 'Open', open: (id: string) => opened.push(id), select: () => {}};
    const rename = () => {};
    const List = extendSpriteList(SpriteList as any, {SpriteGrid, useSpriteCodeWindows: () => windows,
        spriteListClasses: {scroll: 'host', compact: 'small'}});
    const html = draw(List, {hostList: {compact: true, stageTile: h('x-tile'), renameSpriteLabel: 'Rename', onRenameSprite: rename}});
    assert.match(html, /^<div class="scroll host small"><x-grid class="items" data-compact="true"><x-tile><\/x-tile><div><x-sprite>/);
    const {selected, onClick, onRenameButtonClick, renderEditorMenu} = Sprite.last;
    assert.deepEqual([selected, onClick, onRenameButtonClick], [true, windows.select, rename]);
    const menu = renderEditorMenu({MenuItem: 'x-item'}, rename);
    menu.open.props.onClick();
    assert.deepEqual([opened, menu.open.props.children, menu.rename.props.children], [['b'], 'Open', 'Rename']);
    assert.equal(renderEditorMenu({MenuItem: 'x-item'}, undefined).rename, null);
});

test('a host without a sprite list keeps the sprites as the GUI draws them', () => {
    assert.equal(draw(SpriteList), draw(extendSpriteList(SpriteList as any, plainHost)));
    assert.deepEqual([Sprite.last.selected, Sprite.last.onClick, Sprite.last.renderEditorMenu], [false, select, null]);
    assert.equal(draw(extendSpriteList(SpriteList as any, plainHost), {items: []}), draw(SpriteList, {items: []}));
});

const [Trigger, Menu] = ['x-trigger', 'x-menu'].map(probe);
let count = 0;
const SpriteItem = ({name, onDelete, onRenameButtonClick, ...unknown}: any) => h(Trigger, {id: `${name}-${count}`},
    h('b', null, name), h('i', null, Object.keys(unknown).join()), onDelete ? h(Menu, {id: `${name}-${count++}`},
        h('x-item', null, 'duplicate'), null, onRenameButtonClick ? h('x-item', null, 'rename') : null, h('x-item', null, 'delete')) : null);

test('a sprite\'s menu takes the host\'s commands, and its own rename only where the host has none', () => {
    const primitives = {MenuItem: 'x-item'};
    const Item = extendSpriteSelectorItem(SpriteItem as any, primitives);
    const rename = () => {};
    const show = () => {};
    const given: unknown[] = [];
    const props = {name: 'cat', onDelete: () => {}, onRenameButtonClick: rename};
    const labels = (html: string) => [...html.matchAll(/<x-item>(.*?)<\/x-item>/g)].map(([, label]) => label);
    assert.deepEqual(labels(draw(Item, {...props, renderEditorMenu: (...args: unknown[]) => {
        given.push(...args);
        return {open: h('x-item', null, 'open'), rename: h('x-item', null, 'host rename'), onShow: show};
    }})), ['open', 'duplicate', 'host rename', 'delete']);
    assert.deepEqual(given, [primitives, rename]);
    assert.deepEqual([Menu.last.onShow, Menu.last.id], [show, Trigger.last.id]);
    assert.deepEqual(labels(draw(Item, {...props, renderEditorMenu: () => ({open: null, rename: null})})), ['duplicate', 'rename', 'delete']);
    // Costumes, sounds and the backpack give no host commands, and some of them have no menu.
    assert.equal(draw(Item, props), draw(SpriteItem, props));
    assert.equal(draw(Item, {name: 'cat', details: '1 x 1'}), draw(SpriteItem, {name: 'cat', details: '1 x 1'}));
});

const AddButton = probe('x-add');
const StageSelector = ({url, count = 2, ...unknown}: any) => h(Box, {className: 'stage'}, h('div', null, 'Stage'),
    url ? h('img', {src: url}) : null, h('div', null, h('x-label')), h('div', null, count),
    h(AddButton, {moreButtons: [{title: 'file', img: 'file.svg'}], unknown: Object.keys(unknown).join()}));

test('the backdrops take the host\'s commands, and become a tile in the compact list', () => {
    const components: any = {ContextMenuTrigger: 'trigger', ContextMenu: 'menu', MenuItem: 'item', contextMenuPrimitives: {}};
    const BackdropTile = probe('x-tile');
    const given: any[] = [];
    const wrap = (name: string) => (content: any, parts: any) => {
        given.push(parts);
        return h(name, null, content);
    };
    const stageMenu = {backdropButtons: (img: string) => [{title: 'project', img}], wrap: wrap('x-wrap'), wrapBackdropTile: wrap('x-wrap-tile')};
    const contexts: any[] = [];
    const hostStageTransferMenu = (context: any) => {
        contexts.push(context);
        return stageMenu;
    };
    const vm = {};
    const Selector = extendStageSelector(StageSelector as any, {...components, host: {BackdropTile, hostStageTransferMenu}});
    assert.match(draw(Selector, {vm, intl, compact: false}), /^<x-wrap><div class="stage">/);
    assert.deepEqual(AddButton.last.moreButtons, [{title: 'project', img: 'file.svg'}, {title: 'file', img: 'file.svg'}]);
    assert.equal(AddButton.last.unknown, 'vm,intl', 'the GUI would put an unknown prop on its element');
    assert.equal(draw(Selector, {vm, intl, compact: true, url: 'u', selected: true, dragOver: true}), '<x-wrap-tile><x-tile></x-tile></x-wrap-tile>');
    const {label, selected, highlighted, url} = BackdropTile.last;
    assert.deepEqual([label.type, selected, Boolean(highlighted), url], ['x-label', true, true, 'u']);
    assert.deepEqual(given, [components, components]);
    assert.deepEqual(contexts, [{vm, locale: 'ja'}, {vm, locale: 'ja'}]);
    assert.equal(contexts[0].vm, vm);
    for (const host of [{}, {hostStageTransferMenu: () => null}]) {
        assert.equal(draw(extendStageSelector(StageSelector as any, {...components, host}), {vm, intl, compact: true}), draw(StageSelector));
    }
});
