// SPDX-License-Identifier: MPL-2.0
import {createWorkbenchDialog, dialogButton} from './workbench-dialog.js';
/**
 * Ask before sending an SB3-provided URL any request, including for non-cacheable data.
 *
 * The person sees every URL the project wants to load. When the data may be cached, they choose
 * whether to allow it. Without a document to show the question in, or once the load is cancelled,
 * the answer is `undefined`: nothing is requested.
 */

export interface ProjectPayloadApprovalOptions {
    /** @deprecated Ignored: the question opens in the shared dialog frame, which a host must not restyle. */
    className?: string;
    signal?: AbortSignal;
}

/**
 * @returns `true` to load and allow caching, `false` to load without caching, `undefined` to cancel.
 */
export function approveProjectPayloads(document: Document | undefined, locale: string | undefined,
    urls: readonly string[], cacheable: boolean, {signal}: ProjectPayloadApprovalOptions = {}):
    Promise<boolean | undefined> {
    if (!document?.body || signal?.aborted) return Promise.resolve(undefined);
    const ja = (locale || document.documentElement.lang || '').startsWith('ja');
    return new Promise(resolve => {
        const frame = createWorkbenchDialog(document, locale || document.documentElement.lang, {
            title: ja ? '作品のデータを取得する' : 'Load Project Data', onRequestClose: () => cancel()});
        const {dialog} = frame;
        dialog.setAttribute('data-project-tools', '');
        dialog.setAttribute('data-project-payload-approval', '');
        const list = document.createElement('ul');
        list.className = 'tw-workbench-dialog__urls';
        for (const url of urls) {
            const row = document.createElement('li');
            row.textContent = url;
            list.append(row);
        }
        const finish = (answer: boolean | undefined) => {
            signal?.removeEventListener('abort', cancel);
            dialog.remove();
            resolve(answer);
        };
        const cancel = () => finish(undefined);
        const button = (label: string, answer: boolean | undefined, action: 'cancel' | 'confirm' | undefined) => {
            const node = dialogButton(document, label, action);
            node.addEventListener('click', () => finish(answer));
            return node;
        };
        signal?.addEventListener('abort', cancel, {once: true});
        const openLabel = cacheable ? (ja ? 'キャッシュせずに開く' : 'Open without caching') : (ja ? '開く' : 'Open');
        const cancelButton = button(ja ? 'キャンセル' : 'Cancel', undefined, 'cancel');
        // With caching on offer, opening without it is the second choice and allowing it the main one.
        frame.body.append(list);
        frame.actions(cancelButton, ...cacheable ? [button(openLabel, false, undefined),
            button(ja ? 'キャッシュを許可して開く' : 'Allow caching and open', true, 'confirm')] :
            [button(openLabel, false, 'confirm')]);
        frame.showModal();
        cancelButton.focus();
    });
}
