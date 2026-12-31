// SPDX-License-Identifier: MPL-2.0
/**
 * The host's parts around the GUI's stage, sprite list and backdrops. Each of the GUI's components draws its own page;
 * these take the drawn elements, find the parts by their order, and add or replace what the host has.
 */
import React from 'react';
import {childrenOf, drawnBy, withChildren, type Element} from './gui-elements.js';

type Component = React.FunctionComponent<any>;

/** What the layout gives to the stage. */
interface StageLayout {
    stageClassName?: string;
    stageDisplayWidth?: number;
    stageTools?: React.ReactNode;
    handleStagePreset?(): void;
}

/** What the target pane tells the sprite list. */
interface HostList {
    compact?: boolean;
    hideSpriteInfo?: boolean;
    renameSpriteLabel?: string;
    stageTile?: React.ReactNode;
    onRenameSprite?(id: string): void;
}

/** The code views' windows, one for each sprite. */
interface CodeWindows {
    selectedId?: string;
    openLabel: React.ReactNode;
    open(id: string): void;
    select?(id: string): void;
}

export interface StageTargetsHost {
    StagePanel?: React.ElementType;
    StageDisplayMenu?: React.ElementType;
    TargetListLayout?: React.ElementType;
    TargetListPanel?: React.ElementType;
    SpriteGrid?: React.ElementType;
    BackdropTile?: React.ElementType;
    spriteListClasses?: {scroll?: string; compact?: string; selector?: string};
    useSpriteCodeWindows?(): CodeWindows | null;
    wrapSpriteInfo?: unknown;
    /** The commands for the stage's menu and its add button, or nothing. */
    hostStageTransferMenu?(context: {vm: unknown; locale: string}): StageMenu | null | undefined;
}

const joined = (...names: unknown[]) => names.filter(Boolean).join(' ');
const noHost: StageTargetsHost = {};

/** Show the stage in the host's panel, at the width that the layout gives it. */
export function extendStageWrapper (StageWrapper: Component, {StagePanel}: StageTargetsHost = noHost) {
    return drawnBy(StageWrapper, ({hostLayout = {}, stageBounds, ...props}: any) => {
        const {stageClassName, stageDisplayWidth}: StageLayout = hostLayout;
        const drawn = StageWrapper(props) as Element;
        const [menu, canvas, ...rest] = childrenOf(drawn);
        const [header] = childrenOf(menu);
        const [stage] = childrenOf(canvas);
        const renderHeader = (width?: number) => React.cloneElement(header, {hostLayout, stageDisplayWidth: width});
        const renderStage = (width?: number, refreshBounds?: unknown, inputDocument?: Document) => stage &&
            React.cloneElement(stage, {stageDisplayWidth: width,
                stageInput: StagePanel && {refreshBounds, document: inputDocument}});
        const parts = StagePanel && stageBounds && stage ? [
            <StagePanel {...stageBounds} isFullScreen={props.isFullScreen} render={renderStage}
                renderHeader={renderHeader} width={stageDisplayWidth} />,
            null
        ] : [
            withChildren(menu, [renderHeader(stageDisplayWidth)]),
            withChildren(canvas, [renderStage(stageDisplayWidth)])
        ];
        return withChildren(drawn, [...parts, ...rest], {className: joined(drawn.props.className, stageClassName)});
    });
}

const fullScreen = {
    id: 'gui.stageHeader.stageSizeFull',
    defaultMessage: 'Enter full screen mode',
    description: 'Button to change stage size to full screen'
};

/** Give the editor's stage header the layout's tools and width, and the host's menu instead of the size buttons. */
export function extendStageHeader (StageHeader: Component, {StageDisplayMenu}: StageTargetsHost = noHost) {
    return drawnBy(StageHeader, ({hostLayout = {}, stageDisplayWidth, ...props}: any) => {
        const drawn = StageHeader(props) as Element;
        if (props.isFullScreen || props.isEmbedded) return drawn;
        const {handleStagePreset, stageTools}: StageLayout = hostLayout;
        const style = typeof stageDisplayWidth === 'number' ? {style: {width: '100%'}} : undefined;
        if (props.isPlayerOnly) return React.cloneElement(drawn, style);
        const [menu] = childrenOf(drawn);
        const [controls, sizeRow] = childrenOf(menu);
        const [sizes, fullScreenButton] = childrenOf(sizeRow);
        const [sizeButtons] = childrenOf(sizes);
        const presets = sizeButtons.props.buttons.map((button: any) => ({...button,
            handleClick: handleStagePreset ? () => {
                handleStagePreset();
                button.handleClick();
            } : button.handleClick}));
        return withChildren(drawn, [withChildren(menu, [controls, withChildren(sizeRow, [
            withChildren(sizes, [stageTools, StageDisplayMenu ? null : React.cloneElement(sizeButtons, {buttons: presets})]),
            StageDisplayMenu ? <StageDisplayMenu locale={props.intl.locale} presets={presets} fullscreen={{
                handleClick: props.onSetStageFullScreen, title: props.intl.formatMessage(fullScreen)}} /> : fullScreenButton
        ])])], style);
    });
}

/** Lay out the sprites and the backdrops as the host does: in a compact list, the backdrops are one of its tiles. */
export function extendTargetPaneComponent (TargetPane: Component, {TargetListLayout}: StageTargetsHost = noHost) {
    return drawnBy(TargetPane, ({hideSpriteInfo, onRenameSprite, renameSpriteLabel, ...props}: any) => {
        const lay = (compact: boolean) => {
            const drawn = TargetPane(props) as Element;
            const [sprites, below] = childrenOf(drawn);
            const [stage, ...libraries] = childrenOf(below);
            const stageSelector = stage && React.cloneElement(stage, {compact});
            const hostList: HostList = {compact, hideSpriteInfo, onRenameSprite, renameSpriteLabel,
                stageTile: compact ? stageSelector : null};
            return withChildren(drawn, [
                React.cloneElement(sprites, {hostList}),
                withChildren(below, [compact ? null : stageSelector, ...libraries], compact ? {className: null} : undefined)
            ]);
        };
        return TargetListLayout ? <TargetListLayout render={lay} /> : lay(false);
    });
}

/** Put the sprite list in the host's panel, without the sprite's properties where a tab has them. */
export function extendSpriteSelector (SpriteSelector: Component, host: StageTargetsHost = noHost) {
    const {TargetListPanel = React.Fragment, spriteListClasses, wrapSpriteInfo} = host;
    return drawnBy(SpriteSelector, ({hostList = {}, ...props}: any) => {
        const {compact, hideSpriteInfo}: HostList = hostList;
        const drawn = SpriteSelector(props) as Element;
        const [info, list, ...rest] = childrenOf(drawn);
        return withChildren(drawn, [
            hideSpriteInfo ? null : info,
            React.createElement(TargetListPanel, null, React.cloneElement(list, {hostList}), ...rest)
        ], {className: joined(drawn.props.className, (wrapSpriteInfo || compact) && spriteListClasses?.selector)});
    });
}

/** Show the sprites in the host's grid, and let the code views' windows follow the chosen sprite. */
export function extendSpriteList (SpriteList: Component, host: StageTargetsHost = noHost) {
    const {SpriteGrid, spriteListClasses, useSpriteCodeWindows = () => null} = host;
    return drawnBy(SpriteList, ({hostList = {}, ...props}: any) => {
        const {compact, onRenameSprite, renameSpriteLabel, stageTile}: HostList = hostList;
        const codeWindows = useSpriteCodeWindows();
        // The same function for a sprite until something it shows changes, so that the sprites do not all render again.
        const editorMenu = React.useMemo(() => {
            const menus = new Map<string, RenderEditorMenu>();
            return (id: string) => {
                if (!menus.has(id)) {
                    menus.set(id, ({MenuItem}, rename) => ({
                        open: codeWindows && <MenuItem onClick={() => codeWindows.open(id)}>{codeWindows.openLabel}</MenuItem>,
                        rename: rename && renameSpriteLabel ? <MenuItem onClick={rename}>{renameSpriteLabel}</MenuItem> : null
                    }));
                }
                return menus.get(id);
            };
        }, [codeWindows, renameSpriteLabel]);
        const drawn = SpriteList(props) as Element;
        const [grid] = childrenOf(drawn);
        const sprites = childrenOf(grid).map((sortable: Element) => {
            const [sprite] = childrenOf(sortable);
            return withChildren(sortable, [React.cloneElement(sprite, {
                ...(codeWindows && {selected: sprite.props.id === codeWindows.selectedId}),
                onClick: codeWindows?.select || sprite.props.onClick,
                renderEditorMenu: codeWindows || renameSpriteLabel ? editorMenu(sprite.props.id) : null,
                onRenameButtonClick: onRenameSprite
            })]);
        });
        return withChildren(drawn, [SpriteGrid ?
            <SpriteGrid className={grid.props.className} compact={compact} stageTile={stageTile}>{sprites}</SpriteGrid> :
            React.cloneElement(grid, undefined, sprites)
        ], {className: joined(drawn.props.className, spriteListClasses?.scroll, compact && spriteListClasses?.compact),
            'data-plus-sprite-list': ''});
    });
}

/** What the host adds to the menu of a sprite. Its `rename` replaces the GUI's own. */
type RenderEditorMenu = (primitives: any, rename?: (event: any) => void) => {
    open?: React.ReactNode; rename?: React.ReactNode; onShow?(event: any): void;
};

/** Add the host's commands to a sprite's menu. The tiles of costumes, sounds and the backpack are the same component. */
export function extendSpriteSelectorItem (SpriteSelectorItem: Component, contextMenuPrimitives: object) {
    let menus = 0;
    return drawnBy(SpriteSelectorItem, ({renderEditorMenu, ...props}: {renderEditorMenu?: RenderEditorMenu; [name: string]: any}) => {
        // The GUI counts a new id at each render. One that stays lets a menu that is open keep its tile.
        const [id] = React.useState(() => `${props.name}-${menus++}`);
        const drawn = SpriteSelectorItem(props) as Element;
        const parts = childrenOf(drawn);
        const menu: Element | null = parts[parts.length - 1];
        const added = renderEditorMenu?.(contextMenuPrimitives, props.onRenameButtonClick);
        const [duplicate, exportItem, rename, remove] = menu ? childrenOf(menu) : [];
        return withChildren(drawn, [...parts.slice(0, -1), menu && withChildren(menu,
            [added?.open, duplicate, exportItem, added?.rename ?? rename, remove], {id, onShow: added?.onShow})], {id});
    });
}

interface StageMenu {
    backdropButtons?(fileIcon: string): object[] | undefined;
    wrap?(content: React.ReactNode, components: object): React.ReactNode;
    wrapBackdropTile?(tile: React.ReactNode, components: object): React.ReactNode;
}

/** Add the host's commands to the backdrops, and draw them as a tile in the compact list. */
export function extendStageSelector (StageSelector: Component, {host, ...components}: {
    host: StageTargetsHost;
    ContextMenuTrigger: React.ElementType;
    ContextMenu: React.ElementType;
    MenuItem: React.ElementType;
    contextMenuPrimitives: object;
}) {
    const {BackdropTile} = host;
    return drawnBy(StageSelector, ({compact, ...props}: any) => {
        const menu = host.hostStageTransferMenu?.({vm: props.vm, locale: props.intl.locale});
        const drawn = StageSelector(props) as Element;
        const parts = childrenOf(drawn);
        if (compact && BackdropTile) {
            const {containerRef, dragOver, onClick, onMouseEnter, onMouseLeave, raised, receivedBlocks, selected, url} = props;
            const [label] = childrenOf(parts[2]);
            const tile = <BackdropTile containerRef={containerRef} highlighted={raised || dragOver || receivedBlocks}
                label={label} selected={selected} url={url} onClick={onClick} onMouseEnter={onMouseEnter}
                onMouseLeave={onMouseLeave} />;
            return menu?.wrapBackdropTile?.(tile, components) ?? tile;
        }
        const addButton = parts[parts.length - 1];
        const {moreButtons} = addButton.props;
        const added = menu?.backdropButtons?.(moreButtons[0].img) ?? [];
        const content = withChildren(drawn, [...parts.slice(0, -1),
            React.cloneElement(addButton, {moreButtons: [...added, ...moreButtons]})]);
        return menu?.wrap?.(content, components) ?? content;
    });
}
