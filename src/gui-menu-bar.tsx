// SPDX-License-Identifier: MPL-2.0
/**
 * What the Workbench changes in the GUI's menu bar. The GUI draws its own bar; this takes the drawn elements, finds the
 * parts by the handlers and components they carry, and moves, fills or leaves them out. A part that is not found
 * stays as the GUI drew it.
 */
import React from 'react';
import {childrenOf, contains, isElement, replace, withChildren, type Element} from './gui-elements.js';

type Render<Props = any> = (props: Props) => React.ReactNode;

/** The parts of the host that the menu bar shows, read again for each drawing: a distribution can replace any. */
export interface MenuBarHost {
    /** The `connect` of the react-redux that the GUI uses. */
    connect(read: (state: any) => object): (component: React.FunctionComponent<any>) => React.ElementType;
    ProjectInfoMenu?: React.ComponentType<any> & {
        reorganizeMenuBar?: boolean; titleFieldClassName?: string; titleGroupClassName?: string;
    };
    bindPaletteExtensionLibrary?(action?: () => void): void;
    bindProjectOpenTabStorage?: Render;
    createFileMenuItem?(MenuItem: React.ElementType, extensionIcon: string): React.ElementType;
    renderProjectSaveMenu?: Render;
    renderProjectFileWorkflow?: Render;
    renderProjectSearch?: Render;
    renderEditMenu?: Render;
    renderEditMenuRestore?(label: React.ReactNode): React.ReactNode;
    renderCodeMenu?: Render;
    renderStageControls?: Render;
    renderAccountControls?: Render;
}

/** The GUI's own components and class names. */
export interface MenuBarPorts {
    host: MenuBarHost;
    ChangeUsername: React.ElementType;
    MenuBarMenu: React.ElementType;
    MenuItem: React.ElementType;
    MenuSection: React.ElementType;
    SB3Downloader: React.ElementType;
    styles: Record<string, string>;
}

interface MenuBarParts {
    handleClickNew(): void;
    handleClickNewWindow(): void;
    handleClickPackager(): void;
    handleClickRestorePoints(): void;
    restoreOptionMessage(deletedItem: string): React.ReactNode;
}

const defaultTitle = {id: 'tw.gui.defaultProjectTitle', defaultMessage: 'Project'};

export function extendMenuBar (MenuBar: new (props: any) => React.Component<any, any> & MenuBarParts, ports: MenuBarPorts) {
    const {host, ChangeUsername, MenuBarMenu, MenuItem, MenuSection, SB3Downloader, styles} = ports;
    // One component for as long as the picture stays, so that the items keep their state.
    let fileMenuItem: {icon: string; Item: React.ElementType} | undefined;
    const fileMenuItemWith = (icon: string) => {
        if (fileMenuItem?.icon !== icon) fileMenuItem = {icon, Item: host.createFileMenuItem?.(MenuItem, icon) ?? MenuItem};
        return fileMenuItem!.Item;
    };
    const WhenChanged = host.connect(({scratchGui}) => ({changed: scratchGui.projectChanged}))(
        ({changed, children}) => changed ? children : null);
    /** The GUI's own save status without its save shortcut, which it shows while the project is changed. */
    let messages: {status: unknown; Messages: React.ElementType} | undefined;
    const messagesOf = (status: any) => {
        if (messages?.status !== status) {
            messages = {status, Messages: host.connect(({scratchGui}) => ({alertsList: scratchGui.alerts.alertsList}))(
                props => status.WrappedComponent({...props, projectChanged: false}))};
        }
        return messages!.Messages;
    };

    const opens = (handler: unknown) => (element: Element) => Boolean(handler) && element.props.onOpen === handler;
    const clicks = (handler: unknown) => (element: Element) => Boolean(handler) && element.props.onClick === handler;
    const isStyled = (name: string) => (element: Element) =>
        typeof element.props.className === 'string' && element.props.className.split(' ').includes(styles[name]);
    const isMenu = (element: Element) => element.type === MenuBarMenu;

    /** The settings menu's own items, without the button and the menu around them. */
    const SettingsItems = ({menu: {type, props}}: {menu: Element}) => {
        const label = (type as (props: any) => React.ReactNode)(props);
        const menu = isElement(label) && childrenOf(label).find(child => isElement(child) && isMenu(child));
        return menu ? <>{menu.props.children}</> : null;
    };
    const isPlainFunction = (type: unknown) =>
        typeof type === 'function' && !(type as React.ComponentClass).prototype?.isReactComponent;

    /** The same settings with another component for each item; each draws its item in a function of its own. */
    const settingsWith = (section: Element, Item: React.ElementType) => React.Children.map(section.props.children, setting => {
        const draw = isElement(setting) && setting.props.children;
        if (typeof draw !== 'function') return setting;
        const closeOnSelect = setting.type === ChangeUsername || undefined;
        return React.cloneElement(setting, undefined, ((...args: unknown[]) => replace(draw(...args),
            ({type}) => type === MenuItem, ({props, key}) => <Item {...props} key={key} closeOnSelect={closeOnSelect} />)) as any);
    });

    return class extends MenuBar {
        restoreOptionMessage (deletedItem: string) {
            const label = super.restoreOptionMessage(deletedItem);
            return host.renderEditMenuRestore?.(label) ?? label;
        }
        withProjectStorage (render: (storage: any) => React.ReactNode) {
            return <SB3Downloader showSaveFilePicker={this.props.showSaveFilePicker}>
                {(_className: string, _download: () => void, {projectFileStorage}: any) => render(projectFileStorage)}
            </SB3Downloader>;
        }
        renderFileMenu (render: Render) {
            const {vm, locale, intl, onRequestCloseFile, onClickNewWindow, onStartSelectingFileUpload, onClickPackager,
                onAddExtension, extensionIcon} = this.props;
            return this.withProjectStorage(storage => render({
                vm, locale, storage, MenuItem: fileMenuItemWith(extensionIcon), MenuSection,
                close: onRequestCloseFile,
                create: this.handleClickNew,
                newWindow: onClickNewWindow && this.handleClickNewWindow,
                open: onStartSelectingFileUpload,
                restore: this.handleClickRestorePoints,
                exportProject: onClickPackager && this.handleClickPackager,
                addExtension: onAddExtension,
                defaultTitle: intl.formatMessage(defaultTitle)
            }));
        }
        renderTitle (group: Element, saveMenu: Render | undefined, reorganized: boolean) {
            const {vm, locale, intl} = this.props;
            const {titleGroupClassName, titleFieldClassName} = (reorganized && host.ProjectInfoMenu) || {};
            const [field] = childrenOf(group);
            return withChildren(group, [
                titleFieldClassName ? replace(field, isStyled('titleFieldGrowable'),
                    title => React.cloneElement(title, {className: titleFieldClassName})) : field,
                host.bindProjectOpenTabStorage && this.withProjectStorage(storage => host.bindProjectOpenTabStorage!({
                    vm, locale, storage, create: this.handleClickNew, defaultTitle: intl.formatMessage(defaultTitle)
                })),
                saveMenu && <WhenChanged>{this.withProjectStorage(storage => saveMenu({vm, locale, storage}))}</WhenChanged>
            ], titleGroupClassName ? {className: `${styles.menuBarItem} ${titleGroupClassName}`} : undefined);
        }
        render () {
            const drawn = super.render() as Element;
            const {props} = this;
            const {vm, intl: {locale}, isPlayerOnly, isRtl} = props;
            host.bindPaletteExtensionLibrary?.(props.onAddExtension);
            const savesToServer = props.canSave || props.canCreateCopy || props.canRemix;
            const saveMenu = props.canEditTitle && props.canManageFiles && !savesToServer ?
                host.renderProjectSaveMenu : undefined;
            const fileMenu = savesToServer ? undefined : host.renderProjectFileWorkflow;
            const InfoMenu = props.onClickAbout ? undefined : host.ProjectInfoMenu;
            const reorganized = InfoMenu?.reorganizeMenuBar === true && !isPlayerOnly;

            const [bar, ...rest] = childrenOf(drawn);
            const [main, account, about] = childrenOf(bar);
            const [group, divider, title, ...mainRest] = childrenOf(main);
            const feedback = mainRest.findIndex(part => contains(part, isStyled('feedbackLink')));
            const editableTitle = props.canEditTitle && this.renderTitle(title, saveMenu, reorganized);

            // What moves into the project information menu, or behind the other menus.
            let errors: React.ReactNode;
            let displaySettings: object | null = null;
            let addons: object | null = null;
            let advanced: object | null = null;
            let runtimeSection: Element | undefined;
            const button = (element: Element) => ({
                icon: childrenOf(element).find(isElement)?.props.src, onClick: element.props.onClick
            });

            const editMenu = (menu: Element) => {
                const [restorer, ...sections] = childrenOf(menu);
                return withChildren(menu, [
                    restorer,
                    !isPlayerOnly && host.renderEditMenu?.({vm, locale, MenuItem, MenuSection,
                        onRequestClose: props.onRequestCloseEdit}),
                    ...sections.map(section => {
                        if (!reorganized || !isElement(section)) return section;
                        if (contains(section, ({type}) => type === ChangeUsername)) {
                            runtimeSection = section;
                            return null;
                        }
                        return contains(section, clicks(props.onClickSettingsModal)) ? null : section;
                    })
                ]);
            };

            const parts = childrenOf(group).flatMap(part => {
                if (!isElement(part)) return [part];
                if (opens(props.onClickFile)(part)) {
                    return [fileMenu ? replace(part, isMenu, menu => withChildren(menu, [this.renderFileMenu(fileMenu)])) : part];
                }
                if (opens(props.onClickEdit)(part)) {
                    return [replace(part, isMenu, editMenu),
                        !isPlayerOnly && host.renderCodeMenu?.({
                            vm, locale, MenuLabel: part.type, MenuBarMenu, MenuSection, MenuItem,
                            menuClassName: styles.menuBarMenu, labelClassName: styles.collapsibleLabel,
                            caret: childrenOf(part).filter(isElement).filter(({type}) => type === 'img').pop()?.props.src,
                            place: isRtl ? 'left' : 'right'
                        }),
                        reorganized && host.renderProjectSearch?.({vm, locale}),
                        reorganized && errors];
                }
                if (!reorganized) return [part];
                if (contains(part, opens(props.onClickErrors))) {
                    errors = part;
                    return [null];
                }
                if (part.props.onRequestOpen === props.onClickSettings && isPlainFunction(part.type)) {
                    displaySettings = {items: <SettingsItems menu={part} />, open: props.settingsMenuOpen, onOpen: props.onClickSettings,
                        onClose: props.onRequestCloseSettings};
                    return [null];
                }
                if (clicks(props.onClickAddonSettings)(part)) {
                    addons = button(part);
                    return [null];
                }
                if (clicks(props.onClickSettingsModal)(part)) {
                    advanced = button(part);
                    return [null];
                }
                return [part];
            });

            const infoMenu = InfoMenu ? <InfoMenu locale={locale} {...(reorganized ? {
                leading: true, displaySettings, addons, advanced,
                renderRuntimeSettings: runtimeSection && ((Item: React.ElementType) => settingsWith(runtimeSection!, Item))
            } : {})} /> : about;

            return withChildren(drawn, [withChildren(bar, [
                withChildren(main, [
                    reorganized && infoMenu,
                    reorganized && editableTitle,
                    withChildren(group, parts),
                    divider,
                    props.canEditTitle ? !reorganized && editableTitle : title,
                    ...mainRest.map((part, index) => {
                        if (!InfoMenu || !isElement(part)) return part;
                        // The project information menu links to the project's pages instead.
                        if (index === feedback) return null;
                        // The class name of what holds the community button is in no style sheet, so go by its place.
                        return index === feedback - 1 && (props.enableCommunity || props.showComingSoon) ?
                            withChildren(part, [null]) : part;
                    })
                ]),
                // Beside the save menu, the GUI's own save shortcut would be a second one. Its messages stay.
                saveMenu ? replace(account, ({type}) => Boolean((type as any).WrappedComponent),
                    ({type}) => React.createElement(messagesOf(type))) : account,
                !reorganized && infoMenu,
                host.renderStageControls?.({vm, menuLocale: locale}),
                !isPlayerOnly && host.renderAccountControls?.({vm, locale})
            ]), ...rest]);
        }
    };
}
