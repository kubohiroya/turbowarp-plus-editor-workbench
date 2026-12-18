// SPDX-License-Identifier: MPL-2.0
import {createWorkbenchDialog, dialogButton} from './workbench-dialog.js';

export const tutorialCancellation = 'Tutorial loading cancelled';

interface FailureOptions {
    cancelled: boolean;
    error?: {code?: string; message?: string};
    locale?: string;
    onDetails?(): void;
    onReview?(): void;
    recoveryProject?: ArrayBuffer | Uint8Array;
}
const screens = new WeakMap<Document, {update(options: FailureOptions): void; close(): void}>();
let sequence = 0;

/** A fresh tab may include about:blank in history without having a usable previous page. */
export function canReturnToPreviousPage(document: Document) {
    const view = document.defaultView!;
    const navigation = (view as Window & {navigation?: {canGoBack: boolean}}).navigation;
    return view.history.length > 1 && !(navigation?.canGoBack === false && !document.referrer);
}

/** Drop all opening instructions while preserving display preferences such as the language. */
export function projectStartURL(view: Window) {
    const url = new URL('editor.html', view.location.href);
    url.search = view.location.search;
    for (const key of ['project_url', 'token', 'extension', 'twPlusOpenTab']) url.searchParams.delete(key);
    url.hash = '';
    return url;
}

/** A terminal opening result replaces the busy screen, including when navigation cannot leave it. */
export function showProjectLoadFailure(document: Document, options: FailureOptions) {
    const existing = screens.get(document);
    if (existing) {existing.update(options); return existing.close;}
    const view = document.defaultView!;
    // A terminal result: no × and Esc does nothing, so the stale loading screen never shows again.
    const frame = createWorkbenchDialog(document, options.locale, {title: '', size: 'full', dismissible: false,
        className: 'tw-project-load-failure'});
    const {dialog, title} = frame;
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('data-project-tools', '');
    dialog.setAttribute('data-testid', 'project-load-failure');
    const id = `project-load-failure-${++sequence}`;
    dialog.setAttribute('aria-describedby', `${id}-reason`);
    title.tabIndex = -1;
    const reason = document.createElement('p'); reason.id = `${id}-reason`;
    const button = (action: () => void, kind?: 'cancel' | 'confirm') => {
        const element = dialogButton(document, '', kind);
        element.addEventListener('click', action); return element;
    };
    // A local tutorial can be declined while a different project is still open.
    let tutorial = false;
    let resume = false;
    const back = button(() => resume ? closeProjectLoadFailure(document) : view.history.back());
    // Reopen the same requested project so the person can reconsider extension permissions.
    // Reload keeps its URL, including its project source, instead of opening a default project.
    let review = options.onReview ?? (() => view.location.reload());
    const confirm = button(() => review(), 'confirm');
    let recoveryProject: FailureOptions['recoveryProject'];
    const download = button(() => {
        if (!recoveryProject) return;
        const bytes = recoveryProject instanceof ArrayBuffer ? recoveryProject : Uint8Array.from(recoveryProject);
        const url = URL.createObjectURL(new Blob([bytes], {type: 'application/x.scratch.sb3'}));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'project-before-extension-update.sb3';
        document.body.append(link);
        link.click();
        link.remove();
        view.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }, 'confirm');
    const closeTab = button(() => view.close(), 'cancel');
    let details: (() => void) | undefined;
    // The log opens another dialog, so its button sits in the body rather than in the action row.
    const log = button(() => details?.());
    const links = document.createElement('div');
    links.className = 'tw-workbench-dialog__links';
    links.append(log);
    frame.body.append(reason, links);
    frame.actions(back, closeTab, confirm, download);
    let locale = options.locale ?? new URL(view.location.href).searchParams.get('lang') ?? document.documentElement.lang ?? 'en';
    const screen = {
        update(value: FailureOptions) {
            locale = value.locale ?? locale;
            details = value.onDetails ?? details;
            review = value.onReview ?? review;
            recoveryProject = value.recoveryProject ?? recoveryProject;
            const ja = locale.startsWith('ja');
            dialog.dataset.outcome = value.cancelled ? 'cancelled' : 'failed';
            title.textContent = ja ? '作品を開けませんでした' : 'The project could not be opened';
            reason.textContent = value.cancelled ?
                (ja ? '機能拡張を実行しないことを選んだため、作品の読み込みを中止しました。' :
                    'You chose not to run the extensions, so loading the project has stopped.') :
                (ja ? '読み込み中に問題が起きたため、作品の読み込みを中止しました。詳細ログを確認できます。' :
                    'Loading stopped because a problem occurred. You can view the detailed log.');
            // Diagnostics and the GUI can report the same cancellation in either order.
            tutorial ||= value.error?.code === 'CANCELLED' && value.error.message === tutorialCancellation;
            const params = new URL(view.location.href).searchParams;
            resume = tutorial && !params.has('project_url') && !params.has('twPlusOpenTab');
            if (tutorial) {
                title.textContent = ja ? '講座を開くのをキャンセルしました' : 'Tutorial cancelled';
                reason.textContent = ja ? '旧レイアウトのまま、講座の読み込みを中止しました。' :
                    'The tutorial was not loaded. Your layout is unchanged.';
            }
            if (recoveryProject) {
                dialog.dataset.outcome = 'failed';
                title.textContent = ja ? '機能拡張の更新前の作品を開き直せませんでした' :
                    'The project could not be restored after the extension update';
                reason.textContent = ja ?
                    'この画面を閉じる前に、未保存の編集を含む更新前の SB3 をダウンロードしてください。' :
                    'Download the SB3 from before the update, including your unsaved edits, before leaving this page.';
            }
            back.textContent = ja ? '前の画面に戻る' : 'Go back';
            back.hidden = Boolean(recoveryProject);
            if (resume) back.textContent = ja ? '作品に戻る' : 'Return to project';
            back.disabled = !resume && !canReturnToPreviousPage(document);
            confirm.textContent = ja ? '確認画面に戻る' : 'Return to confirmation';
            confirm.hidden = Boolean(recoveryProject) || resume;
            download.textContent = ja ? '更新前の SB3 をダウンロード' : 'Download the pre-update SB3';
            download.hidden = !recoveryProject;
            closeTab.textContent = ja ? 'このタブを閉じる' : 'Close this tab';
            closeTab.hidden = Boolean(recoveryProject) || !params.has('twPlusOpenTab');
            log.textContent = ja ? '詳細ログを表示' : 'View detailed log'; log.hidden = !details;
            links.hidden = !details;
        },
        close() {dialog.remove(); screens.delete(document);}
    };
    screens.set(document, screen); screen.update(options);
    frame.showModal(); title.focus();
    return screen.close;
}

export const closeProjectLoadFailure = (document: Document) => screens.get(document)?.close();

/** Preserve routing identity while ending the load; no default-project fetch follows a refusal. */
export function stoppedProjectLoadState(initial: any, states: {NOT_LOADED: string}, current = initial) {
    return {...current, loadingState: states.NOT_LOADED, projectData: null, error: null};
}
