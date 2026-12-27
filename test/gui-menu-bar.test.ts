import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {extendMenuBar} from '../dist/gui-containers.js';

const h = React.createElement as any;
const part = (name: string) => ({children, className, onClick, onOpen, onRequestOpen, menu, closeOnSelect}: any) =>
    h(name, {class: className, 'data-close': closeOnSelect ? 'yes' : undefined}, children);
const MenuBarMenu = part('x-menu');
const MenuItem = part('x-item');
const MenuLabel = part('x-label');
const MenuSection = part('x-section');
const SaveStatus = Object.assign(() => h('x-save-status'), {
    WrappedComponent: ({alertsList, projectChanged}: any) => h('x-messages', null, `${alertsList} ${projectChanged}`)
});
const ChangeUsername = ({children}: any) => children(() => {});
const Turbo = ({children}: any) => children(() => {}, {on: false});
const Settings = (props: any) => h(MenuLabel, {onOpen: props.onRequestOpen}, h('img'),
    h(MenuBarMenu, null, h(MenuSection, null, 'Language')));
const SB3Downloader = ({children}: any) => children('', () => {}, {projectFileStorage: 'storage'});
// As in the GUI, no class name for what holds the community button: its style sheet has none.
const styles = {menuBarItem: 'item', growable: 'grow', titleFieldGrowable: 'field', feedbackLink: 'feedback',
    menuBarMenu: 'menu', collapsibleLabel: 'label'};

// The GUI's own bar, as far as its handlers and the order of its parts go.
class MenuBar extends React.Component<any> {
    handleClickNew () {}
    handleClickNewWindow () {}
    handleClickPackager () {}
    handleClickRestorePoints () {}
    restoreOptionMessage (item: string): any {return `Restore ${item}`;}
    render () {
        const {props} = this;
        return h(React.Fragment, null, h('nav', null,
            h('main', null,
                h('div', null,
                    props.errors && h('div', null, h(MenuLabel, {onOpen: props.onClickErrors}, 'Errors')),
                    h(Settings, {onRequestOpen: props.onClickSettings}),
                    h(MenuLabel, {onOpen: props.onClickFile}, 'File', h(MenuBarMenu, null, 'GUI file items')),
                    h(MenuLabel, {onOpen: props.onClickEdit}, h('img', {src: 'edit.svg'}), 'Edit', h('img', {src: 'caret.svg'}), h(MenuBarMenu, null,
                        h(MenuItem, null, this.restoreOptionMessage('Sprite')),
                        h(MenuSection, null,
                            h(Turbo, null, (_toggle: any, {on}: any) => h(MenuItem, null, `Turbo ${on}`)),
                            h(ChangeUsername, null, (change: any) => h(MenuItem, {onClick: change}, 'Username'))),
                        h(MenuSection, null, h(MenuItem, {onClick: props.onClickSettingsModal}, 'Advanced item')))),
                    h('div', {onClick: props.onClickAddonSettings}, h('img', {src: 'addons.svg'}), 'Addons'),
                    h('div', {onClick: props.onClickSettingsModal}, h('img', {src: 'advanced.svg'}), 'Advanced')),
                h('hr'),
                props.canEditTitle ? h('div', {className: 'item grow'}, h('label', null, h('input', {className: 'field'}))) : null,
                h('div', {className: 'item'}, props.enableCommunity && 'Community'),
                h('div', null, h('a', {className: 'feedback'}, 'Feedback'))),
            h('div', null, h(SaveStatus)),
            props.onClickAbout ? 'About' : null), h('x-news'));
    }
}
const actions = Object.fromEntries(['Errors', 'Settings', 'File', 'Edit', 'SettingsModal', 'AddonSettings']
    .map(name => [`onClick${name}`, () => {}]));
const bar = (host: any, {projectChanged = false, ...props}: any = {}) => {
    const state = {scratchGui: {projectChanged, alerts: {alertsList: ['saving']}}};
    host.connect = (read: any) => (Drawn: any) => (own: any) => h(Drawn, {...own, ...read(state)});
    const Bar: any = extendMenuBar(MenuBar as any, {host, ChangeUsername, MenuBarMenu, MenuItem, MenuSection, SB3Downloader, styles});
    return () => renderToStaticMarkup(h(Bar, {vm: {}, locale: 'ja', canEditTitle: true, canManageFiles: true,
        extensionIcon: 'extension.svg', enableCommunity: true, intl: {locale: 'ja', formatMessage: (message: any) => message.defaultMessage}, ...actions, ...props}));
};
const infoMenu = (values: object, seen: any[] = []) => Object.assign((props: any) => {
    seen.push(props);
    return h('x-info', null, props.displaySettings?.items, props.renderRuntimeSettings?.(part('x-runtime')));
}, values);
const order = (html: string, ...parts: string[]) => {
    const found = parts.map(text => html.indexOf(text));
    assert.ok(found.every(index => index >= 0), `${parts} in ${html}`);
    assert.deepEqual(found, [...found].sort((a, b) => a - b), html);
};

test('a host with nothing to add leaves the menu bar as the GUI draws it', () => {
    const props = {vm: {}, canEditTitle: true, canManageFiles: true, enableCommunity: true, errors: true, ...actions};
    assert.equal(bar({}, {errors: true})(), renderToStaticMarkup(h(MenuBar, props)));
});

test('the project information menu takes the settings, and the title goes first', () => {
    const seen: any[] = [];
    const html = bar({
        ProjectInfoMenu: infoMenu({reorganizeMenuBar: true, titleGroupClassName: 'group', titleFieldClassName: 'title'}, seen),
        renderCodeMenu: ({MenuLabel: Label, caret}: any) => `Code ${Label === MenuLabel} ${caret}`, renderProjectSearch: () => 'Search', renderEditMenu: () => 'Find'
    }, {errors: true})();
    order(html, '<x-info>', 'Language', 'Turbo false', '<div class="item group">', '<input class="title"', 'File', 'Edit',
        'Restore Sprite', 'Find', 'Code true caret.svg', 'Search', 'Errors', '<hr/>');
    assert.match(html, /<x-runtime>Turbo false<\/x-runtime><x-runtime data-close="yes">Username</);
    for (const text of ['Addons', 'Advanced', 'Community', 'Feedback']) assert.doesNotMatch(html, new RegExp(text));
    const {leading, addons, advanced} = seen[0];
    assert.deepEqual([leading, addons.icon, advanced.icon, addons.onClick === actions.onClickAddonSettings],
        [true, 'addons.svg', 'advanced.svg', true]);
});

test('the player and a menu that does not reorganize keep the places of the GUI', () => {
    for (const [reorganizeMenuBar, props] of [[false, {}], [true, {isPlayerOnly: true}]] as const) {
        const html = bar({ProjectInfoMenu: infoMenu({reorganizeMenuBar}), renderAccountControls: () => 'Account'},
            {errors: true, ...props})();
        order(html, 'Errors', 'File', 'Username', 'Addons', '<div class="item grow">', 'x-save-status', '<x-info>');
        assert.equal(html.includes('Account'), !reorganizeMenuBar);
    }
});

test('the file and save menus serve projects that are not saved on a server', () => {
    const files: any[] = [];
    const host = {
        createFileMenuItem: (Item: unknown, icon: string) => `${Item === MenuItem}-${icon}`,
        renderProjectFileWorkflow: (options: any) => {files.push(options); return 'Host file items';},
        renderProjectSaveMenu: ({storage}: any) => `Save to ${storage}`
    };
    const local = bar(host, {projectChanged: true})();
    order(local, 'File', 'Host file items', 'Save to storage', '<x-messages>saving false</x-messages>');
    assert.doesNotMatch(local, /GUI file items|x-save-status/);
    assert.deepEqual([files[0].MenuItem, files[0].storage, files[0].defaultTitle, files[0].newWindow],
        ['true-extension.svg', 'storage', 'Project', undefined]);
    assert.doesNotMatch(bar(host)(), /Save to/);
    order(bar(host, {projectChanged: true, canSave: true})(), 'GUI file items', 'x-save-status');
});

test('each drawing reads the host again', () => {
    const host: any = {renderStageControls: () => 'Editor stage'};
    const draw = bar(host);
    assert.match(draw(), /Editor stage/);
    host.renderStageControls = ({menuLocale}: any) => `Desktop stage ${menuLocale}`;
    assert.match(draw(), /Desktop stage ja/);
});
