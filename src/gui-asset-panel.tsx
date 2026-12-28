// SPDX-License-Identifier: MPL-2.0
/** The host's parts in the costume and sound tabs' panel: each sprite tab's own selection, and the backdrops' actions. */
import React from 'react';
import type {NativeAssetPanelRenderer, NativeAssetSelector} from '@kubohiroya/turbowarp-plus-editor-sprite-panes/sprite-asset-pane';
import {childrenOf, drawnBy, isElement, withChildren, type Element} from './gui-elements.js';
import type {SpriteAssetSelection} from './sprite-tabs.js';

type Component = React.FunctionComponent<any>;

/** Pass the tab's selection to its panel, and the host's actions where the panel lists the backdrops. */
export function extendAssetTabPanel (AssetTab: new (props: any) => React.Component<any, any>, kind: 'costume' | 'sound',
    BackdropListActions?: React.ElementType) {
    return class extends AssetTab {
        render () {
            const panel = super.render();
            const {assetSelection, vm} = this.props;
            return isElement(panel) ? React.cloneElement(panel, {assetSelection,
                listActions: kind === 'costume' && vm.editingTarget.isStage ? BackdropListActions : null}) : panel;
        }
    };
}

/**
 * The list by itself, without the GUI's dragging. A tab that is not in front draws its panel with it. The GUI makes the
 * list before the panel that holds it, and only hands the panel the list that can be dragged.
 */
let plainSelector: NativeAssetSelector;

/** Let the host follow the list's scrolling, name its parts and put its actions around the GUI's button. */
export function extendAssetSelector (Selector: Component) {
    const Extended = drawnBy(Selector, ({listActions: ListActions, listRef, onListScroll, wrapperAttributes, ...props}: any) => {
        const drawn = Selector(props) as Element;
        const [list, newButton] = childrenOf(drawn);
        return withChildren(drawn, [
            React.cloneElement(list, {componentRef: listRef, onScroll: onListScroll}),
            ListActions ? <ListActions buttons={props.buttons}>{newButton}</ListActions> : newButton
        ], wrapperAttributes);
    });
    plainSelector = Extended as NativeAssetSelector;
    return Extended;
}

/** Give the panel the selection of the sprite tab that shows it, where it has one. */
export function extendAssetPanel (AssetPanel: Component) {
    const render: NativeAssetPanelRenderer = (props, {detailAttributes, panelAttributes, renderSelector}) => {
        const drawn = AssetPanel(props) as Element;
        const [selector, detail] = childrenOf(drawn);
        const {children: _detail, ...selectorProps} = selector.props;
        return withChildren(drawn, [
            renderSelector(selector.type, selectorProps),
            React.cloneElement(detail, detailAttributes)
        ], panelAttributes);
    };
    return drawnBy(AssetPanel, ({assetSelection, ...props}: {assetSelection?: SpriteAssetSelection}) =>
        assetSelection?.renderPanel?.(render, plainSelector, props as any) ?? AssetPanel(props));
}
