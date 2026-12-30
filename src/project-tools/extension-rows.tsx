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
    /** The size of the code and when it was cached, once known. */
    file?: string;
    /** Given, the row has a checkbox to choose it by. */
    pick?: {checked: boolean; disabled?: boolean; onToggle(): void};
    /** The controls of this extension, built by the form. */
    controls: HTMLElement;
}

/** Puts an element the form owns into the row, and leaves it alone when the row is drawn again. */
const Controls = React.memo(({element}: {element: HTMLElement}) =>
    <div className="tw-extension-controls" ref={node => { if (node && element.parentNode !== node) node.replaceChildren(element); }} />);

/** The license and address an extension states, which the row itself does not show. */
const Facts = ({metadata, locale}: {metadata: ExtensionMetadata; locale: string}) => {
    const label = (jp: string, en: string) => locale.startsWith('ja') ? jp : en;
    const address = [metadata.docsURL, metadata.repository].find(url => /^https?:\/\//iu.test(url ?? ''));
    return <p className="tw-extension-facts" data-extension-facts="">
        {label('ライセンス', 'License')}: {metadata.license || label('記載なし', 'Not stated')}
        {address && <> · URL: <a href={address} target="_blank" rel="noopener noreferrer">{address}</a></>}
    </p>;
};

/**
 * One row. What tells extensions apart and where the code comes from stay in sight; what an
 * extension says about itself (description, creator, license and address) opens with a button. The row draws some of
 * that itself, so the folded state is an attribute the stylesheet reads.
 */
function Row({view: {id, metadata, listed = false, details, file, pick, controls}, locale}: {view: ExtensionRowView; locale: string}) {
    const [open, setOpen] = React.useState(false);
    const text = details?.(metadata);
    return <ExtensionRow
        metadata={metadata}
        ids={[id]}
        locale={locale}
        trusted={listed}
        plusFamily={listed}
        pick={pick}
        itemProps={{'data-extension-id': id, 'data-extension-folded': String(!open)}}
        details={<>
            {text && <p className="tw-extension-facts" data-extension-source="">{text}</p>}
            {file && <p className="tw-extension-facts" data-extension-file="">{file}</p>}
            <button type="button" className="tw-extension-more" aria-expanded={open} onClick={() => setOpen(!open)}>
                {locale.startsWith('ja') ? '説明・製作者・ライセンス' : 'Description, creator and license'}
            </button>
            {open && <Facts metadata={metadata} locale={locale} />}
        </>}
    ><Controls element={controls} /></ExtensionRow>;
}

/** Draw the rows into `list`; drawing again changes what a row says and keeps its controls. */
export function renderExtensionRows(list: HTMLElement, locale: string, rows: readonly ExtensionRowView[]) {
    render(<>{rows.map(view => <Row key={view.id} view={view} locale={locale} />)}</>, list);
}

export const removeExtensionRows = (list: HTMLElement) => { unmountComponentAtNode(list); };
