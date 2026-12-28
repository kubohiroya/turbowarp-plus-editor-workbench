import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {extendGUI} from '../dist/gui-containers.js';

const h = React.createElement as any;
const styles = {menuBarPosition: 'bar', bodyWrapper: 'page', flexWrapper: 'body', editorWrapper: 'editor',
    blocksWrapper: 'blocks', extensionButtonContainer: 'add', extensionButtonIcon: 'icon', stageAndTargetWrapper: 'column', targetWrapper: 'targets'};
const Box = ({className, children, style, componentRef: _ref}: any) => h('div', {className, style}, children);
/** Shows the props that it was given, so that a test can read them. */
const probe = (name: string) => ({children, vm: _vm, securityManager: _manager, onAddExtension, ...props}: any) =>
    h(name, {'data-props': JSON.stringify({...props, ...(onAddExtension && {onAddExtension: true})})}, children);
const [SecurityManager, MenuBar, Blocks, CostumeTab, SoundTab, StageWrapper, TargetPane, Tabs] =
    ['x-security', 'x-menu', 'x-blocks', 'x-costumes', 'x-sounds', 'x-stage', 'x-target', 'x-tabs'].map(probe);
const [TabList, Tab, TabPanel] = ['x-list', 'x-tab', 'x-panel'].map(name => ({children, className}: any) =>
    h(name, {class: className}, children));
const MediaQuery = ({children}: any) => children(true);

// The GUI's own page, as far as its class names and the order of its parts go.
const GUIComponent: any = (props: any) => {
    if (props.children) return h(Box, null, props.children);
    return h(MediaQuery, null, (wide: boolean) => {
        const stageSize = wide ? 'large' : 'small';
        const modals = h(React.Fragment, null, h(SecurityManager, {securityManager: {}}), h('x-restore'));
        if (props.isPlayerOnly) return h(React.Fragment, null, h(StageWrapper, {stageSize: 'full'}), modals);
        return h(Box, null, modals,
            h(MenuBar, {className: styles.menuBarPosition}),
            h(Box, {className: styles.bodyWrapper}, h(Box, {className: styles.flexWrapper},
                h(Box, {className: styles.editorWrapper},
                    h(Tabs, {selectedIndex: props.activeTabIndex},
                        h(TabList, {className: 'list'}, h(Tab, {className: 'tab'}, 'Code'), h(Tab, {className: 'tab'}, 'Costumes'),
                            h(Tab, {className: 'tab'}, 'Sounds')),
                        h(TabPanel, {className: 'panel'},
                            h(Box, {className: styles.blocksWrapper}, h(Blocks, {isVisible: props.activeTabIndex === 0})),
                            h(Box, {className: styles.extensionButtonContainer}, 'Add extension', h('img', {className: 'icon', src: 'extension.svg'}))),
                        h(TabPanel, {className: 'panel'}, props.costumesTabVisible ? h(CostumeTab) : null),
                        h(TabPanel, {className: 'panel'}, props.soundsTabVisible ? h(SoundTab) : null)),
                    props.backpackVisible ? h('x-backpack') : null),
                h(Box, {className: `${styles.stageAndTargetWrapper} large`}, h(StageWrapper, {stageSize}),
                    h(Box, {className: styles.targetWrapper}, h(TargetPane, {stageSize}))))));
    });
};
GUIComponent.defaultProps = {activeTabIndex: 0, backpackVisible: true, canManageFiles: true, vm: {}, intl: {locale: 'ja'},
    customStageSize: {width: 480, height: 360}, onExtensionButtonClick: () => {}};
const ports = {LazyScratchBlocks: 'blocks', log: 'log', styles, getMinWidth: () => 408,
    getStageDimensions: (size: string) => size === 'large' ? {width: 480, height: 360} : {width: 240, height: 180}};
const draw = (host: any, props = {}) => renderToStaticMarkup(h(extendGUI(GUIComponent, {...ports, host} as any), props));
const read = (html: string, name: string) =>
    JSON.parse(html.match(new RegExp(`<${name} data-props="([^"]*)"`))![1].replaceAll('&quot;', '"'));
const withLayout = (layout: object, seen: any[] = []) => ({EditorLayout: ({render, ...props}: any) => {
    seen.push(props);
    return h('x-layout', null, render(layout));
}});

test('a host without a layout keeps the page as the GUI draws it', () => {
    const plain = (html: string) => html.replace(/ data-props="[^"]*"/g, '');
    for (const props of [{}, {activeTabIndex: 1, costumesTabVisible: true}, {activeTabIndex: 2, soundsTabVisible: true, backpackVisible: false}, {isPlayerOnly: true}, {children: 'Own'}]) {
        assert.equal(plain(draw({}, props)), plain(renderToStaticMarkup(h(GUIComponent, props))));
    }
    assert.equal(read(draw({}, {activeTabIndex: 3}), 'x-tabs').selectedIndex, 0, 'without the properties tab, the code shows');
});

test('the layout gets the measures of the page', () => {
    const seen: any[] = [];
    draw(withLayout({}, seen), {activeTabIndex: 1, targetIsStage: true, isRtl: true, isFullScreen: false});
    const {vm: _vm, onActivateEditorTab: _activate, ...props} = seen[0];
    assert.deepEqual(props, {activeEditorTab: 1, editorTargetIsStage: true, defaultStageHeight: 360, defaultStageWidth: 480,
        fullscreen: false, horizontalInset: 18, locale: 'ja', rtl: true, stageAspect: 480 / 360, verticalInset: 46});
});

test('the parts of the page go where the layout puts them', () => {
    const wrap = (name: string) => (content: any) => h(name, null, content);
    const html = draw(withLayout({bodyClassName: 'laid', targetClassName: 'aim', editorWidth: 700,
        editorStyle: {width: 700}, stageColumnStyle: {width: 300},
        columnSplitter: h('x-column'), rowSplitter: h('x-row'),
        propertiesTab: {title: 'Properties', content: h('x-properties'), renameLabel: 'Rename'},
        renderEditor: wrap('x-editor'), renderEditorTabRow: wrap('x-row-of-tabs'),
        renderEditorPanel: (index: number, content: any) => h('x-dock', {id: `p${index}`}, content),
        isEditorPanelOpen: (index: number) => index < 2}), {activeTabIndex: 3});
    assert.match(html, /<div class="body laid">/);
    assert.match(html, /<div class="editor" style="width:700px"><x-editor><x-tabs[^>]*><x-row-of-tabs><x-list class="list">/);
    assert.match(html, /<x-tab class="tab">Properties<\/x-tab><\/x-list><\/x-row-of-tabs>/);
    assert.match(html, /<x-panel class="panel"><x-properties><\/x-properties><\/x-panel><\/x-tabs><\/x-editor><x-backpack>/);
    assert.match(html, /<x-column><\/x-column><div class="column large" style="width:300px">/);
    assert.match(html, /<\/x-stage><x-row><\/x-row><div class="targets aim">/);
    assert.equal(read(html, 'x-tabs').selectedIndex, 3);
    assert.deepEqual(read(html, 'x-blocks'), {isVisible: true, layoutWidth: 700});
    assert.match(html, /<x-dock id="p1"><x-costumes/, 'an open panel shows its content beside the selected tab');
    assert.match(html, /<x-dock id="p2"><\/x-dock>/, 'a closed one stays empty');
    assert.deepEqual(read(html, 'x-stage').stageBounds, {aspect: 480 / 360, defaultWidth: 480});
    assert.deepEqual(read(html, 'x-target'), {stageSize: 'large', hideSpriteInfo: true, renameSpriteLabel: 'Rename'});
});

test('extensions are added from the File menu only where there is one', () => {
    const inMenu = draw({extensionInFileMenu: true});
    assert.deepEqual([read(inMenu, 'x-menu').onAddExtension, read(inMenu, 'x-menu').extensionIcon], [true, 'extension.svg']);
    assert.doesNotMatch(inMenu, /Add extension/);
    for (const html of [draw({}), draw({extensionInFileMenu: true}, {canManageFiles: false})]) {
        assert.equal(read(html, 'x-menu').onAddExtension, undefined);
        assert.match(html, /Add extension/);
    }
});

test('the workspace attachment comes after the security manager, in the player as well', () => {
    let parts: unknown;
    const host = {createWorkspaceAttachment: (given: unknown) => {
        parts = given;
        return () => h('x-attachment');
    }};
    for (const isPlayerOnly of [false, true]) {
        assert.match(draw(host, {isPlayerOnly}), /<\/x-security><x-attachment><\/x-attachment><x-restore>/);
    }
    assert.deepEqual(parts, {LazyScratchBlocks: 'blocks', log: 'log'});
});
