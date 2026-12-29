// SPDX-License-Identifier: MPL-2.0
import {createWorkbenchDialog, dialogButton, showMessage} from './workbench-dialog.js';

export interface SavedCopy {
    title: string;
    location: 'browser' | 'device' | 'file' | 'download';
    git?: boolean;
    /** `replaceUnsaved` opens it in this tab even though the project has unsaved changes, because the copy has them too. */
    open?(newTab: boolean, replaceUnsaved?: boolean): Promise<boolean>;
}

/**
 * Moves on to a copy saved for using Git. The copy holds the project as it is on screen, so it opens in this tab; when
 * something was edited after the copy was read, the person chooses as for any other copy.
 */
export async function openSavedCopy(document: Document, locale: string, copy: SavedCopy, current: () => boolean, edited: () => boolean) {
    if (!copy.open || edited()) return chooseSavedCopy(document, locale, copy, current, edited);
    if (!current()) return;
    try {
        if (await copy.open(false, true)) return;
    } catch (error) {
        console.error(error);
    }
    if (current()) await copyNotOpened(document, locale);
}

const copyNotOpened = (document: Document, locale: string) => showMessage(document, locale, locale.startsWith('ja') ? {
    title: 'コピーを開けませんでした', message: 'コピーは保存済みです。「ファイル」から保存したコピーを開いてください。'
} : {title: 'Could not open the copy', message: 'The copy was saved. Open it from the File menu.'});

/** A successful write and opening its result are separate operations. Never retry the write on an open error. */
export async function chooseSavedCopy(document: Document, locale: string, copy: SavedCopy,
    current: () => boolean, dirty: () => boolean) {
    const label = (ja: string, en: string) => locale.startsWith('ja') ? ja : en;
    if (!copy.open) {
        await showMessage(document, locale, {
            title: label('コピーのダウンロードを開始しました', 'Copy download started'),
            message: label(`元の作品を開いたままにします。コピーを編集するには、ダウンロードした「${copy.title}.sb3」を Plus Editor にドラッグしてください。`,
                `The original stays open. To edit the copy, drag the downloaded “${copy.title}.sb3” into Plus Editor.`)
        });
        return;
    }
    const place = copy.location === 'browser' ? label('ブラウザー内のプロジェクトフォルダ', 'Project folder in this browser') :
        copy.location === 'device' ? label('デバイス内のプロジェクトフォルダ', 'Project folder on this device') :
            label('SB3 ファイル', 'SB3 file');
    const detail = place + (copy.git ? label('（Git 有効）', ' (Git enabled)') : '');
    const keepTab = dirty();
    const frame = createWorkbenchDialog(document, locale, {
        title: label('プロジェクトのコピーを保存しました', 'Project copy saved')
    });
    const name = document.createElement('strong');
    name.textContent = copy.title;
    const destination = document.createElement('p');
    destination.textContent = detail;
    const question = document.createElement('p');
    question.textContent = label('どちらのプロジェクトで作業を続けますか？', 'Which project would you like to continue editing?');
    frame.body.append(name, destination, question);
    if (keepTab) {
        const note = document.createElement('p');
        note.textContent = label('未保存の変更を残すため、コピーは新しいタブで開きます。',
            'The copy will open in a new tab to preserve unsaved changes.');
        frame.body.append(note);
    }
    const keep = dialogButton(document, label('元のプロジェクトで続ける', 'Keep editing the original'), 'cancel');
    const use = dialogButton(document, label('保存したコピーを開く', 'Open the saved copy'), 'confirm');
    frame.actions(keep, use);
    const open = await new Promise<boolean>(resolve => {
        let selected = false;
        keep.onclick = () => frame.close();
        use.onclick = () => {selected = true; frame.close();};
        frame.dialog.addEventListener('close', () => {
            frame.dialog.remove();
            resolve(selected);
        }, {once: true});
        frame.showModal();
        keep.focus();
    });
    if (!open || !current()) return;
    try {
        if (await copy.open(keepTab || dirty())) return;
    } catch (error) {
        console.error(error);
    }
    if (current()) await copyNotOpened(document, locale);
}
