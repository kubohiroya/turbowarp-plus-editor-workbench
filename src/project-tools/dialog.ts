// SPDX-License-Identifier: MPL-2.0
import {dialogAction, dialogActions} from '@kubohiroya/turbowarp-plus-editor-windows';
import {createWorkbenchDialog, dialogButton} from '../workbench-dialog.js';
import {contactLink, descriptionParts} from './links.js';
import {diagnosticText} from './diagnostics.js';
import {renderBundleAssetForm, renderPayloadForm} from '../project-payload-forms.js';
import {isValidSaveName, projectFileDialogTitle} from '../project-file-dialogs.js';
import {closeProjectLoadFailure, showProjectLoadFailure} from '../project-load-failure.js';
import type {ProjectFormatStatus, ProjectSb3Format} from './format.js';

/**
 * The snackbar's presentation is supplied by the host's CSS Modules build. The dialogs open in the shared frame of
 * turbowarp-plus-editor-windows; `styles` is no longer read and stays only so older hosts keep compiling.
 */
export function createProjectDialogService({snackbarStyles, isCancelled = () => false}: {
    /** @deprecated The dialogs use the shared frame; this is ignored. */
    styles?: Record<string, string>; snackbarStyles: Record<string, string>;
    isCancelled?: (error: unknown) => boolean;
}) {
    const element = <Tag extends keyof HTMLElementTagNameMap>(document: Document, tag: Tag, text?: string, attributes: Record<string, string> = {}) => {
        const node = document.createElement(tag);
        if (text !== undefined) node.textContent = text;
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        return node;
    };

    /** Native modal dialogs keep focus and Escape handling in the browser, outside the stage. */
    const createProjectDialogs = (document, properties, history, diagnostics, {
        locale: hostLocale, getLocale, newLayout = () => false
    }: {locale?: string; getLocale?: () => string | undefined; newLayout?: () => boolean} = {}) => {
        let active = null;
        let returnFocus = null;
        let identity = 0;
        let disposeView = null;
        let notice = null;
        // The stylesheet hides the extension warning while the notice shows. A `:has()` rule on the body would make the
        // browser check every block whenever anything is added to the editor.
        const removeNotice = () => {
            if (!notice) return;
            notice.remove();
            document.body.removeAttribute('data-plus-diagnostics-notice');
        };
        let noticeReturnFocus = null;
        let notifiedError = '';
        const close = () => {
            if (!active) return;
            disposeView?.(); disposeView = null;
            active.remove(); active = null;
            if (returnFocus?.isConnected) returnFocus.focus();
        };
        /** Every view opens in the shared frame: × and Esc close it, a backdrop click does not. */
        const open = (title: string, locale: string, size: 'medium' | 'large' = 'medium') => {
            close();
            returnFocus = document.activeElement;
            ++identity;
            // × and Esc close the view at once rather than waiting for the dialog's queued close event.
            const frame = createWorkbenchDialog(document, locale, {title, size, onRequestClose: () => close()});
            const {dialog} = frame;
            dialog.setAttribute('data-project-tools', '');
            dialog.addEventListener('close', close);
            document.body.appendChild(dialog);
            active = dialog;
            return {dialog, body: frame.body, label: (ja, en) => locale.startsWith('ja') ? ja : en};
        };
        const confirmStandardFormat = (locale: string, label: (ja: string, en: string) => string) =>
            new Promise<boolean>(resolve => {
                const title = label('標準形式に変更しますか？', 'Change to Standard format?');
                const messageId = `project-format-confirmation-message-${identity}`;
                const frame = createWorkbenchDialog(document, locale, {title, size: 'small', onRequestClose: () => dismiss()});
                const confirmation = frame.dialog;
                confirmation.setAttribute('data-project-tools', '');
                confirmation.setAttribute('aria-describedby', messageId);
                const message = element(document, 'p', label(
                    '標準形式で保存した SB3 には、Plus マニフェストの拡張機能の取得元、キャッシュ方針、実行モード、検証情報、作品の URI は引き継がれません。',
                    'An SB3 saved in Standard format will omit the Plus manifest, including extension sources, cache policies, execution modes, verification information and the project URI.'), {id: messageId});
                const copyLabel = projectFileDialogTitle('save-as', locale);
                const advice = element(document, 'p', label(
                    `変更は次回の保存時に反映されます。元のファイルを残すには、適用後に「${copyLabel}…」を選んでください。`,
                    `The change takes effect on the next save. To keep the original file, choose “${copyLabel}…” after applying it.`));
                const cancel = dialogButton(document, label('キャンセル', 'Cancel'), 'cancel');
                const confirm = dialogButton(document, label('標準形式に変更', 'Change to Standard'), 'confirm');
                const finish = (confirmed: boolean) => {
                    if (disposeView !== dismiss) return;
                    disposeView = null;
                    confirmation.remove();
                    resolve(confirmed);
                };
                const dismiss = () => finish(false);
                cancel.addEventListener('click', dismiss);
                confirm.addEventListener('click', () => finish(true));
                confirmation.addEventListener('close', dismiss);
                frame.body.append(message, advice);
                frame.actions(cancel, confirm);
                disposeView = dismiss;
                document.body.append(confirmation);
                try { confirmation.showModal(); }
                catch (error) { dismiss(); return; }
                cancel.focus();
            });
        const unsubscribe = properties.subscribe(() => {
            // A form must never apply an old project's draft to the newly opened project.
            if (properties.loadState().phase === 'loading') {close(); closeProjectLoadFailure(document);}
        });
        const stopNotice = diagnostics?.subscribe(() => {
            const sessions = diagnostics.snapshot();
            const error = sessions[0]?.events.filter(event => ['error', 'project-error'].includes(event.type)).at(-1);
            const key = error ? `${sessions[0].id}:${error.time}:${error.code}:${error.type}` : '';
            if (!key || key === notifiedError) return;
            notifiedError = key;
            if (!notice?.contains(document.activeElement)) noticeReturnFocus = document.activeElement;
            removeNotice();
            const locale = getLocale?.() || hostLocale || document.documentElement.lang || 'en';
            const ja = locale.startsWith('ja');
            if (error.type === 'project-error') {
                notice = null;
                showProjectLoadFailure(document, {locale, error, cancelled: isCancelled(error),
                    onDetails: () => api.showDiagnostics(locale, sessions[0].id)});
                return;
            }
            notice = element(document, 'aside', undefined, {class: snackbarStyles.snackbar, 'data-project-tools': '',
                'data-testid': 'project-diagnostics-snackbar'});
            const message = error.type === 'project-error' ?
                (ja ? '作品を開けませんでした。' : 'Could not open the project.') :
                (ja ? '拡張機能を読み込めませんでした。' : 'Could not load the extension.');
            notice.appendChild(element(document, 'span', message, {role: 'status', 'aria-atomic': 'true'}));
            const show = element(document, 'button', ja ? '詳細ログを表示' : 'View detailed log', {type: 'button'});
            show.addEventListener('click', () => {
                api.showDiagnostics(locale, sessions[0].id);
                returnFocus = noticeReturnFocus;
                removeNotice();
            });
            const dismiss = element(document, 'button', ja ? '閉じる' : 'Dismiss', {type: 'button'});
            dismiss.addEventListener('click', () => {
                const restore = notice.contains(document.activeElement);
                removeNotice();
                if (restore && noticeReturnFocus?.isConnected) noticeReturnFocus.focus();
            });
            notice.append(show, dismiss); document.body.appendChild(notice);
            document.body.setAttribute('data-plus-diagnostics-notice', '');
        });
        const api = {
            showView(title: string, locale: string, render: (document: Document, close: () => void) =>
                HTMLElement | {element: HTMLElement; dispose(): void}) {
                const {dialog, body} = open(title, locale);
                const view = render(document, () => {if (active === dialog) close();});
                if ('element' in view) {
                    body.append(view.element);
                    disposeView = view.dispose;
                } else body.append(view);
                dialog.showModal();
            },
            showProperties(locale = 'en', editURI, {offerSb3Formats = false, openExtensions}: {offerSb3Formats?: boolean;
                openExtensions?: () => void} = {}) {
                const {dialog, body, label} = open(locale.startsWith('ja') ? '作品のプロパティ' : 'Project Properties', locale);
                dialog.setAttribute('data-testid', 'project-properties');
                const value = properties.snapshot();
                const inputs: Record<string, HTMLInputElement | HTMLTextAreaElement> = {};
                const form = element(document, 'form');
                const field = (key: string, title: string, list?: string[]) => {
                    const id = `project-properties-${key}-${identity}`;
                    const row = element(document, 'label', title, {for: id});
                    const input = element(document, key === 'description' ? 'textarea' : 'input', undefined,
                        {id, name: key});
                    input.value = value[key] ?? '';
                    input.disabled = value.readOnly || value.loading;
                    if (key === 'title') input.maxLength = 100;
                    if (key === 'description') (input as HTMLTextAreaElement).rows = 5;
                    if (list) {
                        input.setAttribute('list', `${id}-history`);
                        const datalist = element(document, 'datalist', undefined, {id: `${id}-history`});
                        for (const text of list) datalist.appendChild(element(document, 'option', undefined, {value: text}));
                        form.appendChild(datalist);
                    }
                    row.appendChild(input); form.appendChild(row); inputs[key] = input;
                    return input;
                };
                if (history) field('title', label('作品タイトル', 'Project title'));
                const format: ProjectFormatStatus | undefined = offerSb3Formats ? properties.projectFormatStatus() : undefined;
                let formatInput: HTMLSelectElement | undefined;
                if (format) {
                    const id = `project-format-${identity}`;
                    const row = element(document, 'label', label('SB3 の保存形式', 'SB3 save format'), {for: id});
                    formatInput = element(document, 'select', undefined, {id, name: 'sb3Format'});
                    if (format.format === 'unknown') {
                        formatInput.append(element(document, 'option', label('未確認', 'Unknown'), {value: 'unknown'}));
                    }
                    formatInput.append(
                        element(document, 'option', label('Scratch / TurboWarp 標準', 'Standard Scratch / TurboWarp'), {value: 'standard'}),
                        element(document, 'option', 'TurboWarp Plus', {value: 'plus'}));
                    formatInput.value = format.format;
                    formatInput.disabled = !history || value.readOnly || value.loading ||
                        format.format === 'unknown' || format.manifest.status === 'invalid';
                    row.append(formatInput);
                    form.append(row);
                }
                const stageOption = (name: string, title: string) => {
                    const input = element(document, 'input', undefined, {type: 'checkbox', name});
                    input.checked = value[name] === true;
                    input.disabled = value.readOnly || value.loading;
                    const row = element(document, 'label', title);
                    row.prepend(input);
                    if (history) form.append(row);
                    return input;
                };
                const stageOptions = newLayout() ? [
                    stageOption('allowSpriteDragWhileRunning', label('再生中にスプライトのドラッグを許可する',
                        'Allow dragging sprites while the project is running')),
                    stageOption('allowSpriteSelectionWhileRunning', label('再生中にステージからのスプライト選択を許可する',
                        'Allow selecting sprites on the stage while the project is running'))
                ] : [
                    stageOption('lockSpriteDragWhileRunning', label('再生中はスプライトのドラッグを禁止する',
                        'Prevent dragging sprites while the project is running')),
                    stageOption('lockSpriteSelectionWhileRunning', label('再生中はステージからのスプライト選択を禁止する',
                        'Prevent selecting sprites on the stage while the project is running'))
                ];
                let saveNameInput: HTMLInputElement | undefined;
                const saveNameError = element(document, 'p', '', {'aria-live': 'polite'});
                const checkSaveName = () => {
                    const name = saveNameInput.value.trim();
                    const valid = !name || isValidSaveName(name);
                    if (valid) saveNameInput.removeAttribute('aria-invalid');
                    else saveNameInput.setAttribute('aria-invalid', 'true');
                    saveNameError.textContent = valid ? '' : label('この名前は使えません。使える文字を確かめてください。',
                        'This name cannot be used. Check the allowed characters.');
                    return valid;
                };
                if (history) {
                    // The name of the project's folder or GitHub repository, where the title cannot be used (#679).
                    saveNameInput = field('saveName', label('保存用の名前', 'Save name')) as HTMLInputElement;
                    saveNameInput.maxLength = 100;
                    saveNameInput.spellcheck = false;
                    saveNameInput.setAttribute('autocomplete', 'off');
                    const help = element(document, 'p', label(
                        'フォルダや GitHub のリポジトリの名前に使います。使える文字は英数字と「-」「_」「.」で、100 文字までです（「.」「..」と、末尾の「.git」は使えません）。空のままにすると、作品名が使えるときは作品名を使います。',
                        'Used as the name of the project\'s folder or GitHub repository. Use letters, digits, "-", "_" and ".", up to 100 characters (not "." or "..", and not ending in ".git"). When it is empty, the project title is used if it can be.'),
                    {id: `${saveNameInput.id}-help`});
                    saveNameInput.setAttribute('aria-describedby', `${help.id} ${saveNameInput.id}-error`);
                    saveNameError.id = `${saveNameInput.id}-error`;
                    saveNameInput.addEventListener('input', checkSaveName);
                    form.append(help, saveNameError);
                }
                let uriInput;
                if (editURI) {
                    const id = `project-uri-${identity}`;
                    const row = element(document, 'label', label('作品の URI', 'Project URI'), {for: id});
                    uriInput = element(document, 'input', undefined, {
                        id, name: 'uri', inputmode: 'url', 'aria-describedby': `${id}-help`
                    });
                    uriInput.value = editURI.uri;
                    uriInput.disabled = value.loading;
                    row.appendChild(uriInput);
                    const help = element(document, 'p', label(
                        '適用した URI は、次に作品を保存したときに SB3 に記録されます。',
                        'The URI will be recorded in the SB3 the next time you save the project.'), {id: `${id}-help`});
                    form.append(row, help);
                }
                if (history) {
                    const recent = history.snapshot();
                    const description = field('description', label('作品概要', 'Description'));
                    const preview = element(document, 'div', undefined, {class: 'tw-workbench-dialog__preview',
                        'aria-label': label('作品概要のプレビュー', 'Description preview')});
                    const renderPreview = () => {
                        preview.replaceChildren();
                        for (const part of descriptionParts(description.value)) {
                            preview.appendChild(part.href ? element(document, 'a', part.text,
                                {href: part.href, target: '_blank', rel: 'noopener noreferrer'}) : document.createTextNode(part.text));
                        }
                    };
                    description.addEventListener('input', renderPreview); renderPreview(); form.appendChild(preview);
                    field('author', label('作者名', 'Author name'), recent.names);
                    const contact = field('contact', label('連絡先', 'Contact'), recent.contacts);
                    const contactView = element(document, 'div', undefined, {class: 'tw-workbench-dialog__preview'});
                    const renderContact = () => {
                        const href = contactLink(contact.value);
                        contactView.replaceChildren();
                        if (!href) return;
                        contactView.appendChild(element(document, 'a', contact.value, {href,
                            ...(href.startsWith('https:') ? {target: '_blank', rel: 'noopener noreferrer'} : {})}));
                    };
                    contact.addEventListener('input', renderContact); renderContact(); form.appendChild(contactView);
                    const dates = element(document, 'dl');
                    for (const [key, title] of [['createdAt', label('作成日時', 'Created')],
                        ['updatedAt', label('最終更新日時', 'Last updated')]]) {
                        dates.appendChild(element(document, 'dt', title));
                        const row = element(document, 'dd');
                        row.appendChild(value[key] ? element(document, 'time', new Date(value[key]).toLocaleString(locale),
                            {datetime: value[key]}) : document.createTextNode(label('未記録', 'Not recorded')));
                        dates.appendChild(row);
                    }
                    form.appendChild(dates);
                    form.appendChild(element(document, 'p', label(
                        '作者名・連絡先の候補はこのブラウザに各5件保持します。作品ファイルには今回の入力値を保存します。',
                        'This browser remembers five recent names and contacts. Only the current values are saved in the project.')));
                    if (value.readOnly) form.appendChild(element(document, 'p', label(
                        'この作品情報の形式は未対応です。元の情報を保持し、編集はできません。',
                        'This metadata version is unsupported. The original data is preserved and cannot be edited.')));
                }
                const canApplyMetadata = Boolean(history) && !value.readOnly;
                const error = element(document, 'p', '', {role: 'alert'});
                form.appendChild(error);
                const cancel = element(document, 'button', label('キャンセル', 'Cancel'), {type: 'button'});
                cancel.addEventListener('click', close);
                const apply = element(document, 'button', label('適用', 'Apply'), {type: 'submit'});
                apply.disabled = value.loading || (!canApplyMetadata && !uriInput);
                const diagnosticsButton = element(document, 'button', label('作品の診断…', 'Project Diagnostics…'), {type: 'button'});
                diagnosticsButton.addEventListener('click', () => api.showDiagnostics(locale));
                // The extensions in use, their versions and stored forms (#901). Leaving discards this form's draft.
                const extensionsButton = openExtensions ? element(document, 'button', label('機能拡張…', 'Extensions…'),
                    {type: 'button', 'data-testid': 'project-properties-extensions'}) : undefined;
                extensionsButton?.addEventListener('click', () => openExtensions());
                // Buttons that open another dialog belong to the body; the action row only applies or cancels.
                const links = element(document, 'div', undefined, {class: 'tw-workbench-dialog__links'});
                links.append(...(extensionsButton ? [extensionsButton] : []), diagnosticsButton);
                form.append(links, dialogActions(document, dialogAction(cancel, 'cancel'), dialogAction(apply, 'confirm')));
                form.addEventListener('submit', async event => {
                    event.preventDefault();
                    if (apply.disabled) return;
                    if (saveNameInput && !checkSaveName()) {
                        saveNameInput.focus();
                        return;
                    }
                    apply.disabled = true;
                    error.textContent = '';
                    const draft = Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value]));
                    const stageFlags = Object.fromEntries(stageOptions.map(input => [input.name, input.checked]));
                    const selected = formatInput?.disabled ? undefined : formatInput?.value;
                    const sb3Format: ProjectSb3Format | undefined =
                        (selected === 'plus' || selected === 'standard') && selected !== format?.format ? selected : undefined;
                    const uri = uriInput?.value;
                    try {
                        if (format?.format === 'plus' && sb3Format === 'standard') {
                            const confirmed = await confirmStandardFormat(locale, label);
                            if (active !== dialog) return;
                            if (!confirmed) {
                                formatInput.value = format.format;
                                apply.disabled = false;
                                formatInput.focus();
                                return;
                            }
                        }
                        // Validate and apply the URI first so a rejected URI cannot commit the metadata draft.
                        if (uri !== undefined && uri.trim() !== editURI.uri) await editURI.apply(uri);
                        if (active !== dialog) return;
                        if (canApplyMetadata) {
                            properties.apply({...draft, ...stageFlags}, sb3Format);
                            history.remember(draft.author, draft.contact);
                        }
                        close();
                    } catch (failure) {
                        error.textContent = failure.code === 'INVALID_SAVE_NAME' ?
                            label('保存用の名前に使えない文字があります。', 'The save name has characters that cannot be used.') :
                            failure.code === 'INVALID_PROJECT_URI' ?
                            label('認証情報やフラグメントを含まない HTTPS URI を入力してください。',
                                'Enter an HTTPS URI without credentials or a fragment.') :
                            label('作品情報を適用できませんでした。読み込み完了後に開き直してください。',
                                'Could not apply properties. Reopen this dialog after loading has finished.');
                        apply.disabled = false;
                        if (failure.code === 'INVALID_PROJECT_URI' && active === dialog) uriInput.focus();
                    }
                });
                body.appendChild(form);
                dialog.showModal(); (inputs.title || uriInput)?.focus();
            },
            showPayloadFormats(edit, locale = 'en', addAssets?: () => void, publishAssets?: () => void) {
                const {dialog, body} = open(locale.startsWith('ja') ? '作品データの形式' : 'Project Data Formats', locale);
                const {form, dispose} = renderPayloadForm(document, edit, locale, close, publishAssets);
                disposeView = dispose;
                if (addAssets) {
                    const button = element(document, 'button', locale.startsWith('ja') ?
                        'バンドル素材を作品に追加…' : 'Add Bundle Material to Project…', {type: 'button'});
                    button.onclick = addAssets;
                    form.querySelector('.tw-workbench-dialog__links')?.prepend(button);
                }
                body.append(form);
                dialog.showModal();
            },
            showBundleAssetConversion(conversion, locale = 'en') {
                const {dialog, body} = open(locale.startsWith('ja') ? 'バンドル素材を作品に追加' : 'Add Bundle Material to Project', locale);
                const {form, dispose} = renderBundleAssetForm(document, conversion, locale, close);
                disposeView = dispose;
                body.append(form);
                dialog.showModal();
            },
            showDiagnostics(locale = 'en', initialSession?: number) {
                const {dialog, body, label} = open(locale.startsWith('ja') ? '作品の診断' : 'Project Diagnostics', locale, 'large');
                dialog.setAttribute('data-testid', 'project-diagnostics');
                const selectorLabel = element(document, 'label', label('読み込みの記録', 'Load attempt'));
                const selector = element(document, 'select', undefined, {'aria-label': label('読み込みの記録', 'Load attempt')});
                selectorLabel.appendChild(selector); body.appendChild(selectorLabel);
                const content = element(document, 'div'); body.appendChild(content);
                const status = element(document, 'p', '', {role: 'status'}); body.appendChild(status);
                const copy = dialogButton(document, label('診断をコピー', 'Copy diagnostics'), 'confirm');
                // The × in the header closes the log; the action row keeps only the copy.
                body.append(dialogActions(document, copy));
                let selected = initialSession;
                let exported = '';
                const states = {
                    loading: label('読み込み中', 'Loading'), loaded: label('読み込み完了', 'Loaded'),
                    failed: label('読み込み失敗・キャンセル', 'Failed or cancelled'),
                    verified: label('内容を検証済み', 'Content verified'), authorized: label('実行を許可済み', 'Execution approved'),
                    review: label('実行許可を確認中', 'Reviewing execution permission'),
                    retry: label('接続を再試行中', 'Retrying connection'), error: label('読み込みを拒否', 'Loading rejected'),
                    'project-error': label('作品を開けませんでした', 'Could not open project')
                };
                const render = () => {
                    const sessions = diagnostics?.snapshot() || [];
                    const session = sessions.find(value => value.id === selected) || sessions[0];
                    selected = session?.id;
                    selector.replaceChildren(...sessions.map(value => element(document, 'option',
                        `${new Date(value.startedAt).toLocaleString(locale)} · ${value.title || label('タイトル未設定', 'Untitled')} · ${states[value.phase] || value.phase}`,
                        {value: value.id})));
                    if (session) selector.value = String(session.id);
                    selector.disabled = sessions.length < 2; copy.disabled = !session;
                    exported = diagnosticText(session); content.replaceChildren();
                    if (!session || !session.events.length) {
                        content.appendChild(element(document, 'p', label('診断イベントはまだありません。', 'No diagnostic events have been recorded.')));
                    }
                    if (!session) return;
                    for (const extension of session.extensions) {
                        const details = element(document, 'details');
                        details.appendChild(element(document, 'summary', extension.id));
                        details.appendChild(element(document, 'pre', [extension.source, extension.execution,
                            `SHA-256: ${extension.sha256}`].filter(Boolean).join('\n')));
                        content.appendChild(details);
                    }
                    const list = element(document, 'ol');
                    for (const event of session.events) {
                        const details = element(document, 'details');
                        details.appendChild(element(document, 'summary',
                            [states[event.type] || event.type, event.id, event.ids?.join(', '), event.code].filter(Boolean).join(' · ')));
                        details.appendChild(element(document, 'pre', JSON.stringify(event, null, 2)));
                        const item = element(document, 'li'); item.appendChild(details); list.appendChild(item);
                    }
                    content.appendChild(list);
                };
                selector.addEventListener('change', () => { selected = Number(selector.value); render(); });
                copy.addEventListener('click', async () => {
                    try {
                        await document.defaultView.navigator.clipboard.writeText(exported);
                        status.textContent = label('コピーしました。', 'Copied.');
                    } catch (error) {
                        // Clipboard permissions differ by browser; offer selectable text without opening a new window.
                        const text = element(document, 'textarea', undefined, {readonly: '',
                            'aria-label': label('コピーする診断内容', 'Diagnostics to copy')});
                        text.value = exported; content.replaceChildren(text); text.focus(); text.select();
                        status.textContent = label('選択した内容をコピーしてください。', 'Copy the selected text.');
                    }
                });
                disposeView = diagnostics?.subscribe(render);
                render(); dialog.showModal();
                [copy, selector, dialog.querySelector<HTMLButtonElement>('.tw-plus-dialog__close')]
                    .find(control => control && !control.disabled)?.focus();
            },
            ownsKeyEvent: event => Boolean(event.target?.closest?.('[data-project-tools]')),
            dispose () { unsubscribe(); stopNotice?.(); removeNotice(); close(); closeProjectLoadFailure(document); }
        };
        return api;
    };

    return {createProjectDialogs};
}
