// SPDX-License-Identifier: MPL-2.0
/** The host's own tab in one of the GUI's libraries: a tag whose page the host draws, and which can hold the library open. */
import React from 'react';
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
