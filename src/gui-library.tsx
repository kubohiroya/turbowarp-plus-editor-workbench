// SPDX-License-Identifier: MPL-2.0
/** The host's own tab in one of the GUI's libraries: a tag whose page the host draws, and which can hold the library open. */
import React from 'react';
import {currentCatalogCategory, requestCatalogCategory, editorLibraryItems} from './editor-extensions.ts';
import {childrenOf, replace, withChildren, type Element} from './gui-elements.js';

/** What the GUI's library is given for the host's tab. Without `customTag`, the library only reports its pressed tag. */
interface HostTab {
    /** While the host works, the library neither closes nor changes what it shows. */
    busy?: boolean;
    customTag?: string;
    customClasses?: {library?: string; tags?: string; content?: string};
    renderCustomContent?: ((filterQuery: string) => React.ReactNode) | null;
}
interface Library extends React.Component<any, any> {
    handleClose(): void;
    handleTagClick(tag: string): void;
    handleFilterChange(event: {target: {value: string}}): void;
    handleFilterClear(): void;
}

const joined = (...names: unknown[]) => names.filter(Boolean).join(' ');
const isTag = ({props}: Element) => typeof props.tag === 'string' && 'intlLabel' in props;

/** Give the library the host's tab. The library binds its handlers when it is made, so the ones here are the ones it uses. */
export function extendLibrary (LibraryComponent: new (props: any) => React.Component<any, any>) {
    return class extends (LibraryComponent as new (props: any) => Library) {
        constructor(props: any) {
            super(props);
            if (props.customTag && currentCatalogCategory()) this.state = {...this.state, selectedTag: props.customTag};
        }
        componentWillUnmount() {
            if (this.props.customTag) requestCatalogCategory();
            super.componentWillUnmount?.();
        }
        handleClose () {
            if (!this.props.busy) super.handleClose();
        }
        handleTagClick (tag: string) {
            if (!this.props.busy) super.handleTagClick(tag);
        }
        handleFilterChange (event: {target: {value: string}}) {
            if (this.props.busy) return;
            const {customTag} = this.props;
            const onHostTab = customTag && this.state.selectedTag === customTag;
            super.handleFilterChange(event);
            // The library searches all its items; the host's tab searches its own.
            if (onHostTab) this.setState({selectedTag: customTag});
        }
        handleFilterClear () {
            if (!this.props.busy) super.handleFilterClear();
        }
        render () {
            const {busy, customClasses, customTag, renderCustomContent}: HostTab = this.props;
            const {filterQuery, selectedTag} = this.state;
            const drawn = super.render() as Element;
            const [bar, page] = childrenOf(drawn);
            const markTag = (tag: Element) =>
                React.cloneElement(tag, {disabled: busy, 'aria-pressed': tag.props.active});
            const isTagList = (element: Element) => childrenOf(element).flat().some(child =>
                React.isValidElement(child) && isTag(child as Element));
            const tags = replace(bar, isTagList, list => React.cloneElement(list,
                {className: joined(list.props.className, customTag && customClasses?.tags)},
                childrenOf(list).flat().map(markTag)));
            const onHostTab = renderCustomContent && selectedTag === customTag;
            return withChildren(drawn, [tags, onHostTab ?
                React.cloneElement(page, {className: joined(page.props.className, customClasses?.content)},
                    renderCustomContent(filterQuery)) : page
            ], customTag ? {className: customClasses?.library} : undefined);
        }
    };
}

/** The tab the host adds to the extension library. `context` is what the GUI gave that library, its VM included. */
export interface ExtensionLibraryTab {
    tagProps: {tag: string; [name: string]: unknown};
    classes?: HostTab['customClasses'];
    render(filterQuery: string, context: any, onBusyChange: (busy: boolean) => void): React.ReactNode;
}

/** Add the host's tab to the GUI's extension library. It draws a library that `extendLibrary` has extended. */
export function extendExtensionLibrary (ExtensionLibrary: new (props: any) => React.Component<any, any>,
    tab?: ExtensionLibraryTab | null) {
    if (!tab) return ExtensionLibrary;
    return class extends ExtensionLibrary {
        setBusy = (busy: boolean) => this.setState({busy});
        renderTab = (filterQuery: string) => tab.render(filterQuery, this.props, this.setBusy);
        render () {
            const library = super.render() as Element;
            const {vm, intl, onCategorySelected} = this.props;
            const items = editorLibraryItems(vm, intl?.locale);
            const extra = items.length && library.props.data ? {
                data: [...items, ...library.props.data],
                onItemSelected: item => {
                    const local = items.find(entry => entry.extensionId === item.extensionId);
                    if (!local) return library.props.onItemSelected(item);
                    local.activate();
                    onCategorySelected(item.extensionId);
                }
            } : {};
            return React.cloneElement(library, {
                ...extra, busy: this.state.busy ?? false,
                customClasses: tab.classes,
                customTag: tab.tagProps.tag,
                renderCustomContent: this.renderTab,
                tags: [...library.props.tags, tab.tagProps]
            });
        }
    };
}
