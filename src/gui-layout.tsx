// SPDX-License-Identifier: MPL-2.0
/**
 * The host's layout around the GUI's editor. The GUI draws its own page; this takes the drawn elements, finds the
 * parts by the class names and props they carry, and puts them in the panels of the host's layout.
 */
import React from 'react';
import {childrenOf, contains, find, isElement, replace, withChildren, type Element} from './gui-elements.js';

/** What the layout gives for one drawing. The GUI's own page is drawn with none of it. */
export interface EditorPageLayout {
    bodyClassName?: string;
    bodyStyle?: React.CSSProperties;
    editorStyle?: React.CSSProperties;
    stageColumnStyle?: React.CSSProperties;
    targetClassName?: string;
    editorWidth?: number;
    observe?: React.Ref<HTMLElement>;
    columnSplitter?: React.ReactNode;
    rowSplitter?: React.ReactNode;
    propertiesTab?: {title: React.ReactNode; content: React.ReactNode; renameLabel?: string};
    renderEditor?(editor: React.ReactNode): React.ReactNode;
    renderEditorTabRow?(tabs: React.ReactNode): React.ReactNode;
    renderEditorPanel?(index: number, content: React.ReactNode): React.ReactNode;
    isEditorPanelOpen?(index: number): boolean;
}

export interface GUILayoutHost {
    /** Calls `render` with the layout of each drawing. */
    EditorLayout?: React.ComponentType<any>;
    /** The File menu adds extensions, so the button below the blocks is left out. */
    extensionInFileMenu?: boolean;
    createWorkspaceAttachment?(parts: {LazyScratchBlocks: unknown; log: unknown}): React.ComponentType;
}

/** The GUI's own class names and functions. */
export interface GUILayoutPorts {
    host: GUILayoutHost;
    LazyScratchBlocks: unknown;
    log: unknown;
    getStageDimensions(stageSize: string, customStageSize: Size, isFullScreen: boolean): Size;
    getMinWidth(stageSize: string): number;
    styles: Record<string, string>;
}

interface Size {
    width: number;
    height: number;
}

/** The tab after the GUI's own three, which a layout can add. */
const propertiesTabIndex = 3;
const noLayout: EditorPageLayout = {};
const PlainLayout = ({render}: {render(layout: EditorPageLayout): React.ReactElement}) => render(noLayout);
const joined = (...names: (string | undefined)[]) => names.filter(Boolean).join(' ');

export function extendGUI (GUIComponent: React.FunctionComponent<any>, ports: GUILayoutPorts) {
    const {host, LazyScratchBlocks, log, getStageDimensions, getMinWidth, styles} = ports;
    const EditorLayout: React.ElementType = host.EditorLayout ?? PlainLayout;
    const WorkspaceAttachment = host.createWorkspaceAttachment?.({LazyScratchBlocks, log});
    const isStyled = (name: string) => (element: Element) =>
        typeof element.props.className === 'string' && element.props.className.split(' ').includes(styles[name]);

    const layBlocks = (blocks: any, layout: EditorPageLayout, buttonInMenu: boolean) => {
        if (!isElement(blocks)) return blocks;
        if (isStyled('blocksWrapper')(blocks)) {
            const [area] = childrenOf(blocks);
            return withChildren(blocks, [React.cloneElement(area, {
                isVisible: area.props.isVisible || Boolean(layout.isEditorPanelOpen?.(0)),
                layoutWidth: layout.editorWidth
            })], {'data-plus-extension-button': buttonInMenu ? undefined : ''});
        }
        // The hide-flyout addon needs the button's place to exist, so keep it empty and out of the way.
        return buttonInMenu && isStyled('extensionButtonContainer')(blocks) ?
            <div hidden>{withChildren(blocks, [null])}</div> : blocks;
    };

    const layTabs = (tabs: Element, layout: EditorPageLayout, props: any, buttonInMenu: boolean) => {
        const [row, code, costumes, sounds] = childrenOf(tabs);
        const [firstTab] = childrenOf(row);
        const {propertiesTab, renderEditorTabRow, renderEditorPanel, isEditorPanelOpen} = layout;
        const panel = (element: Element, index: number, content: React.ReactNode) =>
            withChildren(element, [renderEditorPanel ? renderEditorPanel(index, content) : content]);
        // The GUI shows the costumes and the sounds only in the selected tab. A panel of its own shows them as well.
        const asset = (element: Element, index: number, isVisible: boolean) => panel(element, index,
            isVisible || isEditorPanelOpen?.(index) ? childrenOf(element)[0] : null);
        const tabRow = withChildren(row, [...childrenOf(row), propertiesTab &&
            <firstTab.type className={firstTab.props.className}>{propertiesTab.title}</firstTab.type>]);
        return withChildren(tabs, [
            renderEditorTabRow ? renderEditorTabRow(tabRow) : tabRow,
            panel(code, 0, React.createElement(React.Fragment, null,
                ...childrenOf(code).map(part => layBlocks(part, layout, buttonInMenu)))),
            asset(costumes, 1, props.costumesTabVisible),
            asset(sounds, 2, props.soundsTabVisible),
            propertiesTab && <code.type className={code.props.className}>{propertiesTab.content}</code.type>
        ], tabs.props.selectedIndex === propertiesTabIndex && !propertiesTab ? {selectedIndex: 0} : undefined);
    };

    const layBody = (body: Element, layout: EditorPageLayout, props: any, stage: Size, buttonInMenu: boolean) => {
        const [editor, stageColumn] = childrenOf(body);
        const [tabs, ...belowTabs] = childrenOf(editor);
        const [stageArea, targets] = childrenOf(stageColumn);
        const [targetPane] = childrenOf(targets);
        const {customStageSize} = props;
        const laidTabs = layTabs(tabs, layout, props, buttonInMenu);
        return withChildren(body, [
            withChildren(editor, [layout.renderEditor ? layout.renderEditor(laidTabs) : laidTabs, ...belowTabs],
                {style: layout.editorStyle}),
            layout.columnSplitter,
            withChildren(stageColumn, [
                React.cloneElement(stageArea, {
                    hostLayout: layout,
                    stageBounds: {aspect: customStageSize.width / customStageSize.height, defaultWidth: stage.width}
                }),
                layout.rowSplitter,
                withChildren(targets, [React.cloneElement(targetPane, {
                    hideSpriteInfo: Boolean(layout.propertiesTab),
                    renameSpriteLabel: layout.propertiesTab?.renameLabel
                })], {className: joined(targets.props.className, layout.targetClassName)})
            ], {style: layout.stageColumnStyle})
        ], {
            className: joined(body.props.className, layout.bodyClassName),
            componentRef: layout.observe,
            style: layout.bodyStyle
        });
    };

    const layPage = (page: Element, props: any) => {
        const attached = WorkspaceAttachment ? replace(page, element => 'securityManager' in element.props,
            manager => <>{manager}<WorkspaceAttachment /></>) : page;
        if (props.isPlayerOnly) return attached;
        const buttonInMenu = host.extensionInFileMenu === true && Boolean(props.canManageFiles);
        const withMenu = buttonInMenu ? replace(attached, isStyled('menuBarPosition'),
            menuBar => React.cloneElement(menuBar, {
                onAddExtension: props.onExtensionButtonClick,
                extensionIcon: find(page, isStyled('extensionButtonIcon'))?.props.src
            })) : attached;
        return replace(withMenu, isStyled('flexWrapper'), body => {
            const {customStageSize} = props;
            const {stageSize} = childrenOf(childrenOf(body)[1])[0].props;
            const stage = getStageDimensions(stageSize, customStageSize, false);
            return <EditorLayout
                activeEditorTab={props.activeTabIndex}
                editorTargetIsStage={props.targetIsStage}
                defaultStageHeight={stage.height}
                defaultStageWidth={Math.max(stage.width, getMinWidth(stageSize))}
                fullscreen={props.isFullScreen}
                horizontalInset={18}
                locale={props.intl.locale}
                onActivateEditorTab={props.onActivateTab}
                rtl={props.isRtl}
                stageAspect={customStageSize.width / customStageSize.height}
                verticalInset={46}
                vm={props.vm}
                render={(layout: EditorPageLayout) => layBody(body, layout, props, stage, buttonInMenu)}
            />;
        });
    };

    const GUI = (props: any) => {
        // The GUI's component has no state of its own, so its page can be taken as it draws it. It draws both asset
        // tabs, and the layout leaves out the one that is not shown.
        const drawn = GUIComponent({...props, costumesTabVisible: true, soundsTabVisible: true}) as Element;
        const drawPage = drawn.props.children;
        return typeof drawPage === 'function' ?
            React.cloneElement(drawn, undefined, ((...args: unknown[]) => layPage(drawPage(...args), props)) as any) : drawn;
    };
    GUI.propTypes = GUIComponent.propTypes;
    GUI.defaultProps = GUIComponent.defaultProps;
    return GUI;
}
