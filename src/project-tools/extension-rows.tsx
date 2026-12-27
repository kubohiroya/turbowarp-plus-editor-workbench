// SPDX-License-Identifier: MPL-2.0
/**
 * The rows of the extensions screen, drawn with the row of the extension security dialog, so that
 * an extension has the same name, picture, description and creator wherever it is listed.
 */
import React from 'react';
import {render, unmountComponentAtNode} from 'react-dom';
import {ExtensionRow} from '@kubohiroya/turbowarp-extension-security-dialog/react';
import type {ExtensionMetadata} from '@kubohiroya/turbowarp-extension-security-dialog';

export interface ExtensionRowView {
    id: string;
    metadata: ExtensionMetadata;
    /** Whether the host's catalog lists exactly this code. */
    listed?: boolean;
    /** Where the code comes from and how it is stored, for the metadata the row shows: the catalog may add a version. */
    details?(metadata: ExtensionMetadata): string;
    /** The controls of this extension, built by the form. */
    controls: HTMLElement;
}

/** Puts an element the form owns into the row, and leaves it alone when the row is drawn again. */
const Controls = React.memo(({element}: {element: HTMLElement}) =>
    <div ref={node => { if (node && element.parentNode !== node) node.append(element); }} />);

/** Draw the rows into `list`; drawing again changes what a row says and keeps its controls. */
export function renderExtensionRows(list: HTMLElement, locale: string, rows: readonly ExtensionRowView[]) {
    render(<>{rows.map(({id, metadata, listed = false, details, controls}) => {
        const text = details?.(metadata);
        return <ExtensionRow
            key={id}
            metadata={metadata}
            ids={[id]}
            locale={locale}
            trusted={listed}
            plusFamily={listed}
            itemProps={{'data-extension-id': id}}
            details={text ? <p className="twextsec-source" title={text}>{text}</p> : undefined}
        ><Controls element={controls} /></ExtensionRow>;
    })}</>, list);
}

export const removeExtensionRows = (list: HTMLElement) => { unmountComponentAtNode(list); };
