// SPDX-License-Identifier: MPL-2.0
/**
 * The extensions screen: each extension the project uses, the version and form to change it to,
 * and what checking that change found (turbowarp-plus-editor#901, stage 3).
 *
 * Only Apply changes the project. Changing versions or stored forms also requires a checked
 * plan. The palette checkbox alone needs no download, approval or project reload.
 */
import {dialogAction, dialogActions} from '@kubohiroya/turbowarp-plus-editor-windows';
import {showProjectLoadFailure} from '../project-load-failure.js';
import {showNotice} from '../project-notice.js';
import {diagnosticList, failureText, foldedList} from './extension-diagnostics.js';
import {fileFacts, sizeChange, type ExtensionFile} from './extension-files.js';
import {executionChoice, type ExecutionMode} from './execution-choice.js';
import {extensionSettingsButtons, unlistedExtensionSettings, type ExtensionSettings} from '../extension-settings.js';
import {removeExtensionRows, renderExtensionRows, type ExtensionRowView} from './extension-rows.js';
import {changesCode, knownSource, stepRuntime} from './extension-updates.js';
import type {ProjectExtension, ProjectExtensionPlan, ProjectExtensionPlanStep, ProjectExtensionRequest,
    ListedExtension, createExtensionUpdates} from './extension-updates.js';

type Updates = ReturnType<typeof createExtensionUpdates>;
type Format = ProjectExtension['format'];
const formats: readonly Format[] = ['remote-non-cacheable', 'remote-cacheable', 'embedded-file', 'embedded-data'];
const isRemote = (format: string) => format.startsWith('remote-');

/** Errors the person can accept after reading them, and the request option that accepts each. */
const acceptable = {
    API_BREAKING: 'allowBreakingApi',
    BLOCK_IN_USE_REMOVED: 'allowBreakingApi',
    EXECUTION_WIDENED: 'allowExecutionChange',
    CAPABILITIES_CHANGED: 'allowExecutionChange',
    PRERELEASE_NOT_REQUESTED: 'allowPrerelease'
} as const;
type Allowance = typeof acceptable[keyof typeof acceptable];

export function renderExtensionUpdateForm(document: Document, locale: string, close: () => void, updates: Updates,
    {add, settings = [], inclusion}: {add?: () => void; settings?: readonly ExtensionSettings[];
        inclusion?: {current?: boolean; apply(value: boolean): void}} = {}) {
    const ja = locale.startsWith('ja');
    const label = (jp: string, en: string) => ja ? jp : en;
    const make = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, text?: string, attributes: Record<string, string> = {}) => {
        const node = document.createElement(tag);
        if (text !== undefined) node.textContent = text;
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        return node;
    };
    // Built from this document, which need not be the global one.
    const option = (text: string, value: string) => {
        const node = document.createElement('option');
        node.textContent = text;
        node.value = value;
        return node;
    };
    const formatLabels: Record<Format, string> = {
        'remote-non-cacheable': label('HTTPS から毎回取得', 'Fetch from HTTPS each time'),
        'remote-cacheable': label('HTTPS から取得・キャッシュ可', 'Fetch from HTTPS, caching allowed'),
        'embedded-file': label('SB3 内のファイル', 'File in the SB3'),
        'embedded-data': label('作品 JSON 内のデータ', 'Data in the project JSON')
    };
    const allowanceLabels: Record<Allowance, string> = {
        allowBreakingApi: label('互換性のない変更を承知で進める', 'Proceed despite the incompatible changes'),
        allowExecutionChange: label('より広い実行条件を要求する（実行の許可は作品の再読み込み時に確認します）',
            'Request broader execution conditions (execution permission is checked when the project reloads)'),
        allowPrerelease: label('プレリリース版を使う', 'Use the prerelease')
    };
    const sourceText = (source: ProjectExtension['source']) =>
        source.kind === 'npm' ? `npm ${source.package}@${source.version}` :
            source.kind === 'github' ? `GitHub ${source.repository} ${source.tag}` :
                source.kind === 'build' ? label('ビルド', 'Build') : label('取得元不明', 'Unknown source');
    const executionText = (execution: ProjectExtensionPlanStep['to']['execution']) =>
        execution === 'sandboxed' ? label('サンドボックス内', 'Sandboxed') : label('サンドボックス外', 'Unsandboxed');
    const runtimeListText = (values: readonly string[] | undefined) => values === undefined ? label('不明', 'Unknown') :
        values.length ? values.join(', ') : label('なし', 'None');

    const controller = new AbortController();
    const form = make('form', undefined, {'data-testid': 'project-extension-updates'});
    const include = make('input', undefined, {type: 'checkbox', 'data-testid': 'include-unused-extensions',
        'aria-describedby': 'include-unused-extensions-help'});
    if (inclusion) {
        include.indeterminate = typeof inclusion.current !== 'boolean';
        include.checked = inclusion.current === true;
        const choice = make('label');
        choice.append(include, label(' ブロックを使用していない機能拡張も作品に含める',
            ' Include extensions whose blocks are not used in the project'));
        const help = make('p', undefined, {id: 'include-unused-extensions-help'});
        const explain = () => {
            help.textContent = (include.indeterminate ? label('未指定です。変更するまで従来の保存方法を使います。',
                'Unset. The previous save behavior applies until you change this setting. ') : '') +
                label('オンにすると、パレットに追加しただけの機能拡張も保存され、作品を開き直したときに復元されます。',
                    'When checked, extensions added only to the palette are saved and restored when you reopen the project.');
        };
        explain();
        include.onchange = () => { explain(); refreshApply(); };
        form.append(choice, help);
    }
    const changedInclusion = () => inclusion && !include.indeterminate && inclusion.current !== include.checked ?
        include.checked : undefined;
    form.append(make('p', label(
        '使用中の機能拡張の版と保存形式を変更できます。「変更内容を確認」で取得と検査を行い、「適用」で編集中の作品を変更します。',
        'Change the version and stored form of the extensions this project uses. Check the changes to fetch and verify them, then apply them to the open project.')));
    form.append(foldedList(document, label('保存形式について', 'About stored forms'), [
        label('HTTPS からの取得は、作品を初めて開くときに配信元へ接続します。キャッシュは常に残るとは限らず、オフラインで開けることは保証されません。',
            'A reference is fetched from its address the first time the project is opened. A cached copy may not be kept, so opening offline is not guaranteed.'),
        label('埋め込むと SB3 が大きくなります。埋め込んでも、拡張機能自体が使う外部サービスや Plus 固有の機能への依存はなくなりません。',
            'Embedding makes the SB3 larger. It does not remove what the extension itself depends on, such as external services or Plus features.'),
        label('標準の TurboWarp は Plus マニフェストを読みません。取得元・版・実行モードの記録は Plus でだけ使われます。',
            'Standard TurboWarp does not read the Plus manifest; the recorded source, version and execution mode are used by Plus only.')
    ].map(text => make('li', text))));
    // The look of the rows is the security dialog's, which styles them inside its own review element.
    const review = make('div', undefined, {class: 'twextsec-review'});
    const list = make('ul', undefined, {'data-extension-list': '', class: 'twextsec-rows'});
    review.append(list);
    let views: ExtensionRowView[] = [];
    let files: ReadonlyMap<string, ExtensionFile> = new Map();
    const draw = () => renderExtensionRows(list, locale, views);
    /** Settings of extensions the project does not list, so that none becomes unreachable. */
    const unlisted = (listed: readonly string[]) => unlistedExtensionSettings(settings, listed).map(([id, own]) =>
        ({id, metadata: {id}, controls: extensionSettingsButtons(document, locale, close, own)}));
    const status = make('p', label('確認中…', 'Inspecting…'), {role: 'status'});
    const cancel = make('button', label('キャンセル', 'Cancel'), {type: 'button'});
    cancel.onclick = close;
    const check = make('button', label('変更内容を確認', 'Check Changes'), {type: 'button'});
    const apply = make('button', label('適用', 'Apply'), {type: 'submit'});
    check.disabled = true;
    apply.disabled = true;
    // The dialog closes from the × in its header; the action row cancels, checks, then applies.
    const actions = dialogActions(document, dialogAction(cancel, 'cancel'), check, dialogAction(apply, 'confirm'));
    if (add) {
        // Adding an extension opens the GUI's library, so it belongs to the body rather than the action row.
        const links = make('div', undefined, {class: 'tw-workbench-dialog__links'});
        const button = make('button', label('機能拡張の追加', 'Add Extension'), {type: 'button'});
        button.onclick = () => {close(); add();};
        links.append(button);
        form.append(links);
    }
    form.append(review, status, actions);

    interface Row {
        extension: ListedExtension;
        version: HTMLSelectElement;
        exact: HTMLInputElement;
        reference: HTMLInputElement;
        format: HTMLSelectElement;
        url: HTMLInputElement;
        allowances: Map<Allowance, HTMLInputElement>;
        /** Asked only for a release that runs both ways when the project records no mode. */
        execution?: {box: HTMLFieldSetElement; mode?: ExecutionMode};
        result: HTMLElement;
    }
    const rows: Row[] = [];
    let plan: ProjectExtensionPlan | undefined;
    let busy = false;
    const invalidate = () => {
        plan = undefined;
        refreshApply();
        for (const row of rows) row.result.replaceChildren();
        status.textContent = '';
    };
    const request = (row: Row): ProjectExtensionRequest | undefined => {
        const version = row.version.value === 'exact' ? row.exact.value.trim() : row.version.value === 'latest' ? 'latest' : undefined;
        const reference = row.reference.value.trim() || undefined;
        const format = row.format.value as Format;
        const url = isRemote(format) ? row.url.value.trim() || undefined : undefined;
        const allowances = Object.fromEntries([...row.allowances].filter(([, input]) => input.checked)
            .map(([name]) => [name, true]));
        if (version === undefined && !reference && format === row.extension.format && url === undefined) return undefined;
        return {...(version ? {version} : {}), ...(reference ? {reference} : {}),
            ...(format !== row.extension.format ? {format} : {}), ...(url ? {url} : {}), ...allowances,
            ...(row.execution?.mode ? {execution: row.execution.mode} : {})};
    };
    const requests = () => Object.fromEntries(rows.flatMap(row => {
        const value = request(row);
        return value ? [[row.extension.id, value]] : [];
    }));
    function refreshApply() {
        const needsCheck = !plan && Object.keys(requests()).length > 0;
        const changesExtensions = plan?.steps.some(step => step.change !== 'none');
        apply.disabled = busy || needsCheck || Boolean(plan?.blocked) ||
            (!changesExtensions && changedInclusion() === undefined);
    }
    const setBusy = (value: boolean) => {
        busy = value;
        for (const row of rows) for (const input of [row.version, row.exact, row.reference, row.format, row.url,
            ...row.allowances.values(), ...(row.execution?.box.querySelectorAll('input') ?? [])]) input.disabled = value;
        check.disabled = value || !rows.length;
        include.disabled = value;
        refreshApply();
    };

    const renderStep = (row: Row, step: ProjectExtensionPlanStep) => {
        const {from, to} = step;
        const versions = `${from.version ?? row.extension.metadata?.version ?? label('版不明', 'unknown version')} → ${to.version ?? label('版不明', 'unknown version')}`;
        const summary = step.change === 'none' ? label('変更なし', 'No change') :
            `${versions} · ${from.format === to.format ? '' : `${formatLabels[from.format]} → `}${formatLabels[to.format]}`;
        const result = row.result;
        result.replaceChildren(make('p', summary));
        const sizes = changesCode(step) ? sizeChange(files.get(step.id)?.bytes ?? row.extension.bytes,
            updates.publishedBytes(to.sha256), locale) : undefined;
        if (sizes) result.append(make('p', sizes, {'data-extension-sizes': '', class: 'tw-extension-facts'}));
        result.append(make('p', (to.sha256 ? `SHA-256 ${to.sha256}` : label('SHA-256 不明', 'Unknown SHA-256')) + (to.url ? ` · ${to.url}` : '') + ` · ${sourceText(to.source)}`, {class: 'tw-extension-facts'}));
        const fromRuntime = stepRuntime(from);
        const toRuntime = stepRuntime(to);
        // The toolchain reports unrecorded code as sandboxed; the person was asked because that is not known.
        const chosen = row.execution?.mode !== undefined;
        const executionChanged = fromRuntime.execution !== undefined && toRuntime.execution !== undefined &&
            (chosen || fromRuntime.execution !== toRuntime.execution);
        if (executionChanged) result.append(make('p',
            `${label('実行モード', 'Execution mode')} · ${chosen ? label('記録なし', 'Not recorded') : executionText(fromRuntime.execution)} → ${executionText(toRuntime.execution)}`));
        let runtimeChanged = executionChanged;
        for (const [field, title] of [
            ['dependencies', label('依存拡張', 'Extension dependencies')],
            ['capabilities', label('実行能力', 'Execution capabilities')]
        ] as const) {
            const before = fromRuntime[field];
            const after = toRuntime[field];
            if (after === undefined || JSON.stringify(before) === JSON.stringify(after)) continue;
            runtimeChanged = true;
            result.append(make('p', `${title} · ${runtimeListText(before)} → ${runtimeListText(after)}`));
        }
        if (changesCode(step) || runtimeChanged) result.append(make('p', label(
            '更新後の拡張を実行できるか、作品を読み込み直すときに確認します。',
            'Execution permission for the updated extension is checked when the project reloads.')));
        // An unrecorded mode is asked below instead.
        result.append(...diagnosticList(document, step.diagnostics.filter(note => note.code !== 'EXECUTION_UNRECORDED'), locale));
        if (step.diagnostics.some(item => item.code === 'EXECUTION_UNRECORDED') && !row.execution) {
            const execution: NonNullable<Row['execution']> = {box: executionChoice(document, locale, step.id, undefined, mode => {
                execution.mode = mode;
                invalidate();
            })};
            row.execution = execution;
            result.parentElement!.insertBefore(execution.box, result);
        }
        for (const item of step.diagnostics) {
            const name = acceptable[item.code as keyof typeof acceptable];
            if (!name || item.severity !== 'error' || row.allowances.has(name)) continue;
            const input = make('input', undefined, {type: 'checkbox'});
            input.onchange = invalidateKeepingAllowances;
            row.allowances.set(name, input);
            const choice = make('label');
            choice.append(input, ` ${allowanceLabels[name]}`);
            row.result.parentElement!.insertBefore(choice, row.result);
        }
    };
    // Accepting a warning changes the request, so it needs a new check, but the boxes stay.
    function invalidateKeepingAllowances() { invalidate(); }

    void updates.list(controller.signal).then(extensions => {
        if (controller.signal.aborted) return;
        status.textContent = extensions.length || settings.length ? '' : label('使用中の機能拡張はありません。', 'No extensions in use.');
        for (const extension of extensions) {
            const item = make('div');
            const unpinned = extension.diagnostics.some(note => note.code === 'UNPINNED_URL');
            views.push({id: extension.id, controls: item,
                metadata: extension.metadata ?? {id: extension.id, version: extension.version},
                details: metadata => [unpinned ? label('HTTPS から取得（内容の固定なし）', 'Fetched from HTTPS, content not pinned') : formatLabels[extension.format], ...(metadata.version ? [] : [label('版不明', 'Unknown version')]),
                    sourceText(knownSource(extension)), extension.sha256 ? `SHA-256 ${extension.sha256.slice(0, 12)}…` :
                        label('コードを取得できませんでした', 'The code could not be read')].join(' · ')});
            const own = settings.filter(entry => entry.settingsFor === extension.id);
            if (own.length) item.append(extensionSettingsButtons(document, locale, close, own));
            item.append(...diagnosticList(document, extension.diagnostics, locale));
            const id = (name: string) => `extension-${name}-${extension.id}`;
            const field = (title: string, control: HTMLElement, name: string) => {
                control.id = id(name);
                const row = make('label', title, {for: control.id});
                row.append(control);
                item.append(row);
                return row;
            };
            const version = make('select');
            version.add(option(label('変更しない', 'Keep this version'), 'keep'));
            version.add(option(label('最新の安定版', 'Latest stable release'), 'latest'));
            version.add(option(label('版を指定', 'Exact version'), 'exact'));
            field(label('版', 'Version'), version, 'version');
            const exact = make('input', undefined, {inputmode: 'text', autocomplete: 'off', placeholder: '1.2.3'});
            const exactRow = field(label('指定する版', 'Exact version'), exact, 'exact');
            const reference = make('input', undefined, {autocomplete: 'off', spellcheck: 'false',
                placeholder: label('例: @scope/package または GitHub のリポジトリ URL', 'e.g. @scope/package or a GitHub repository URL')});
            const referenceRow = field(knownSource(extension).kind === 'unknown' ?
                label('公開元（取得元が不明なため必要）', 'Published source (required: the source is unknown)') :
                label('公開元（変更する場合のみ）', 'Published source (only to change it)'), reference, 'reference');
            const format = make('select');
            for (const value of formats) format.add(option(formatLabels[value], value));
            format.value = extension.format;
            field(label('保存形式', 'Stored form'), format, 'format');
            const url = make('input', undefined, {inputmode: 'url', autocomplete: 'off', spellcheck: 'false',
                placeholder: label('空欄なら公開版のアドレス', 'Empty: the published address')});
            const urlRow = field(label('HTTPS URL', 'HTTPS URL'), url, 'url');
            const result = make('div', undefined, {'aria-live': 'polite', 'data-extension-plan': ''});
            item.append(result);
            const row: Row = {extension, version, exact, reference, format, url, allowances: new Map(), result};
            const sync = () => {
                exactRow.hidden = version.value !== 'exact';
                referenceRow.hidden = version.value === 'keep' && !reference.value;
                urlRow.hidden = !isRemote(format.value);
            };
            const edit = () => {
                for (const allowance of row.allowances.values()) allowance.parentElement?.remove();
                row.allowances.clear();
                row.execution?.box.remove();
                delete row.execution;
                sync();
                invalidate();
            };
            const address = extension.suggestedReference?.basis === 'address' ? extension.suggestedReference.reference : undefined;
            if (address) version.addEventListener('change', () => {
                // The project already loads this address; offer the source it names, visibly and editable.
                if (version.value !== 'keep' && !reference.value) reference.value = address;
                else if (version.value === 'keep' && reference.value === address) reference.value = '';
            });
            for (const input of [version, exact, reference, format, url]) {
                input.addEventListener('input', edit);
                input.addEventListener('change', edit);
            }
            sync();
            rows.push(row);
        }
        views.push(...unlisted(extensions.map(extension => extension.id)));
        draw();
        check.disabled = !rows.length;
        void updates.files?.(extensions, controller.signal).then(found => {
            if (controller.signal.aborted) return;
            files = found;
            views = views.map(view => {
                const file = found.get(view.id);
                return file ? {...view, file: fileFacts(file, locale),
                    metadata: {...view.metadata, ...file.metadata, ...(view.listed ? view.metadata : {})}} : view;
            });
            draw();
        });
        // The catalog may be slow or unavailable, so the rows never wait for it.
        void updates.describe?.(extensions, controller.signal).then(found => {
            if (controller.signal.aborted || !found.size) return;
            views = views.map(view => {
                const metadata = found.get(view.id);
                return metadata ? {...view, listed: true, metadata: {...view.metadata, ...metadata}} : view;
            });
            draw();
        });
    }, error => {
        if (controller.signal.aborted) return;
        views = unlisted([]);
        draw();
        status.textContent = failureText(error, locale);
    });

    check.onclick = async () => {
        if (busy) return;
        const wanted = requests();
        invalidate();
        if (!Object.keys(wanted).length) {
            status.textContent = label('変更はありません。', 'Nothing to change.');
            return;
        }
        setBusy(true);
        status.textContent = label('取得・検査中…', 'Fetching and checking…');
        try {
            const result = await updates.plan(wanted, controller.signal);
            if (controller.signal.aborted) return;
            for (const step of result.steps) {
                const row = rows.find(item => item.extension.id === step.id);
                if (row) renderStep(row, step);
            }
            plan = result;
            const reload = result.steps.some(step => step.change !== 'none');
            status.textContent = result.steps.some(step => step.diagnostics.some(item => item.code === 'EXECUTION_UNRECORDED')) ?
                label('実行モードを選んで、もう一度「変更内容を確認」を押してください。', 'Choose the execution mode, then check the changes again.') :
                result.blocked ?
                label('適用できない変更があります。内容を確かめてください。', 'Some changes cannot be applied. Review them.') :
                updates.opensInNewPage(result.steps) ?
                    label('適用すると、変更した作品を新しいタブで開きます。このタブの作品は元のままです。新しいタブの作品は未保存です。',
                        'Applying opens the changed project in a new tab; the project in this tab stays as it is. The new tab\'s project is unsaved.') :
                    [reload ? label('適用すると作品を読み込み直します。元に戻す操作の履歴は消えます。',
                        'Applying reloads the project; its undo history is cleared.') : '',
                    label('適用後の作品は未保存です。保存は通常の保存操作で行います。',
                        'The project is unsaved after applying. Save it as usual.')].filter(Boolean).join(' ');
        } catch (error) {
            if (!controller.signal.aborted) status.textContent = failureText(error, locale);
        } finally {
            if (!controller.signal.aborted) {
                setBusy(false);
            }
        }
    };

    form.onsubmit = async event => {
        event.preventDefault();
        if (busy || apply.disabled) return;
        const pending = changedInclusion();
        if (!plan || plan.steps.every(step => step.change === 'none')) {
            if (pending !== undefined) inclusion.apply(pending);
            close();
            return;
        }
        const current = plan;
        setBusy(true);
        status.textContent = label('適用中…', 'Applying…');
        try {
            const message = await applyExtensionPlan(document, locale, updates, current, form, close,
                () => controller.signal.aborted, pending);
            if (message !== undefined) {
                invalidate();
                status.textContent = message;
            }
        } finally {
            if (!controller.signal.aborted) setBusy(false);
        }
    };

    return {element: form, dispose() { controller.abort(); removeExtensionRows(list); }};
}

/**
 * Apply a plan a screen showed, and close the screen when it is done. Returns the message to show
 * when the change failed and the screen is still open; `undefined` when there is nothing to show.
 */
export async function applyExtensionPlan(document: Document, locale: string, updates: Updates,
    plan: ProjectExtensionPlan, form: HTMLElement, close: () => void, aborted: () => boolean, includeUnusedExtensions?: boolean): Promise<string | undefined> {
    const label = (jp: string, en: string) => locale.startsWith('ja') ? jp : en;
    try {
        // Applying reloads the project, and a reload closes this dialog. Closing it must not
        // cancel the Loader half way through its own load: the original could then not be
        // restored either. So the change runs to the end once it starts, whatever the dialog does.
        const applied = await updates.apply(plan, undefined, includeUnusedExtensions);
        if (form.isConnected) close();
        if (applied === 'new-page') showNotice(document, label(
            '更新した作品を新しいタブで開きます。新しいコードは同じページでは読み込めないためです。このタブの作品は元のままです。',
            'The updated project opens in a new tab, because new code cannot load in the same page. This tab keeps the original project.'),
            {locale});
        return undefined;
    } catch (error) {
        const {code, originalProject, isRecoveryCurrent} = (error ?? {}) as {
            code?: string; originalProject?: unknown; isRecoveryCurrent?: () => boolean;
        };
        // A reload closes this form. Recovery must still offer the snapshot taken before Apply.
        if (code === 'PROJECT_RECOVERY_REQUIRED' && isRecoveryCurrent?.() === false) return undefined;
        if (code === 'PROJECT_RECOVERY_REQUIRED' &&
            (originalProject instanceof ArrayBuffer || originalProject instanceof Uint8Array)) {
            showProjectLoadFailure(document, {locale, cancelled: false, recoveryProject: originalProject});
            if (form.isConnected) close();
            return undefined;
        }
        if (aborted() || !form.isConnected) return undefined;
        return code === 'PLAN_CHANGED' ? label(
            '作品か公開版が確認後に変わりました。もう一度確認してください。',
            'The project or a published version changed after the check. Check again.') :
            code === 'PROJECT_RECOVERY_REQUIRED' ? label(
                '適用に失敗し、元の作品へも戻せませんでした。保存せずに、元のファイルを開き直してください。',
                'Applying failed and the original project could not be restored. Do not save; reopen the original file.') :
            code === 'NEW_PAGE_REQUIRED' || code === 'NEW_PAGE_UNAVAILABLE' ? label(
                '新しいタブを開けなかったため、適用しませんでした。作品は元のままです。',
                'A new tab could not be opened, so nothing was applied; the project is unchanged.') :
            code === 'PROJECT_REPLACED' ? label(
                '別の作品が開かれました。この画面を開き直してください。',
                'Another project was opened. Open this screen again.') :
                locale.startsWith('ja') ? (console.error(error), '適用できませんでした。作品は元のままです。') :
                    `Could not apply the changes; the project is unchanged. ${(error as Error)?.message ?? ''}`;
    }
}
