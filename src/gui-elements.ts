// SPDX-License-Identifier: MPL-2.0
/** Reading and changing the elements that a component of the GUI drew. */
import React from 'react';

export type Element = React.ReactElement<any>;

export const isElement = (node: unknown): node is Element => React.isValidElement(node);
/** The children as they were given, so that each part keeps its place and its state. */
export const childrenOf = (element: Element): any[] => {
    const {children} = element.props;
    return Array.isArray(children) ? children : [children];
};
export const withChildren = (element: Element, children: React.ReactNode[], props?: object) =>
    React.cloneElement(element, props, ...children);
export const contains = (node: unknown, matches: (element: Element) => boolean): boolean => isElement(node) &&
    (matches(node) || childrenOf(node).some(child => contains(child, matches)));
export const find = (node: unknown, matches: (element: Element) => boolean): Element | undefined => {
    if (!isElement(node) || matches(node)) return node as Element | undefined;
    for (const child of childrenOf(node)) {
        const found = isElement(child) && find(child, matches);
        if (found) return found;
    }
    return undefined;
};
/** Give a new version of each matching element, at any depth that the drawn elements show. */
export const replace = (node: any, matches: (element: Element) => boolean, change: (element: Element) => React.ReactNode): any => {
    if (!isElement(node)) return node;
    if (matches(node)) return change(node);
    return contains(node, matches) ?
        withChildren(node, childrenOf(node).map(child => replace(child, matches, change))) : node;
};

type Component = React.FunctionComponent<any>;
/** Draw a component of the GUI that has no state of its own, so that its elements can be taken as it draws them. */
export const drawnBy = (Drawn: Component, draw: (props: any) => React.ReactNode): Component =>
    Object.assign((props: any) => draw(props) as React.ReactElement,
        {propTypes: Drawn.propTypes, defaultProps: Drawn.defaultProps});
