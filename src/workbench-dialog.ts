// SPDX-License-Identifier: MPL-2.0
import {confirmDialog, createPlusDialog, dialogAction} from '@kubohiroya/turbowarp-plus-editor-windows';
import type {PlusDialog, PlusDialogOptions} from '@kubohiroya/turbowarp-plus-editor-windows';

/**
 * The workbench's dialogs all open in the shared frame of turbowarp-plus-editor-windows
 * (`createPlusDialog`): a header bar with the title and a round ×, a body, and the action row at the foot.
 * The workbench only styles what it puts in the body (`project-file-menu.css`, `.tw-workbench-dialog`);
 * the frame's colours, corners, padding and backdrop come from the frame.
 */
export const workbenchDialogClass = 'tw-workbench-dialog';

const japanese = (locale: string | undefined) => Boolean(locale?.startsWith('ja'));

/** The words every dialog shares, in Japanese and English. */
export function dialogTexts(locale: string | undefined) {
    return japanese(locale) ?
        {close: '閉じる', cancel: 'キャンセル', ok: 'OK'} :
        {close: 'Close', cancel: 'Cancel', ok: 'OK'};
}

export type WorkbenchDialogOptions = Omit<PlusDialogOptions, 'closeLabel'> & {closeLabel?: string};

/** {@link createPlusDialog} with the workbench's body styles and a translated close label. */
export function createWorkbenchDialog(document: Document, locale: string | undefined,
    {className, ...options}: WorkbenchDialogOptions): PlusDialog {
    return createPlusDialog(document, {
        closeLabel: dialogTexts(locale).close,
        ...options,
        className: className ? `${workbenchDialogClass} ${className}` : workbenchDialogClass
    });
}

/** A button for a dialog; `action` marks its place in the action row. */
export function dialogButton(document: Document, text: string,
    action?: 'cancel' | 'confirm' | 'delete', type: 'button' | 'submit' = 'button') {
    const button = document.createElement('button');
    button.type = type;
    button.textContent = text;
    return action ? dialogAction(button, action) : button;
}

/** Asks a yes/no question in place of `window.confirm`. */
export function askConfirmation(document: Document, locale: string | undefined, {title, message, confirmLabel, destructive}: {
    title: string; message: string; confirmLabel: string; destructive?: boolean;
}): Promise<boolean> {
    if (!document?.body) return Promise.resolve(false);
    const texts = dialogTexts(locale);
    return confirmDialog(document, {title, message, confirmLabel, cancelLabel: texts.cancel, closeLabel: texts.close,
        destructive});
}

/** Tells the person something in place of `window.alert`. Resolves when the dialog closes. */
export function showMessage(document: Document, locale: string | undefined, {title, message}: {title: string; message: string}):
    Promise<void> {
    if (!document?.body) return Promise.resolve();
    return new Promise(resolve => {
        const done = () => {frame.close(); frame.dialog.remove(); resolve();};
        const frame = createWorkbenchDialog(document, locale, {title, size: 'small', onRequestClose: done});
        const text = document.createElement('p');
        text.className = 'tw-plus-dialog__message';
        text.textContent = message;
        const ok = dialogButton(document, dialogTexts(locale).ok, 'confirm');
        ok.addEventListener('click', done);
        frame.body.append(text);
        frame.actions(ok);
        frame.showModal();
        ok.focus();
    });
}
