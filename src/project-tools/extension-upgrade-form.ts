// SPDX-License-Identifier: MPL-2.0
/**
 * Upgrade Extensions: move every extension the open project embeds or depends on to the newest
 * published release its installed version is compatible with (`^installed`), stored as
 * `remote-cacheable` so the Extension Loader loads it from the published source.
 *
 * Which release is compatible, and what blocks a step, belong to `@kubohiroya/sb3-toolchain`'s
 * `planProjectExtensionUpgrades`. This screen shows that plan, lets the person leave rows out and
 * confirm where code of unknown source says it comes from and when a release asks to run with
 * wider permissions (unsandboxed or with new capabilities), choose how to run a release that works
 * both sandboxed and unsandboxed when the project does not record it, plans again with only the rows left
 * selected (a plan with any blocked step cannot be applied), and applies it through the same path
 * as the extensions screen.
 */
import {dialogAction, dialogActions} from '@kubohiroya/turbowarp-plus-editor-windows';
import {executionChoice, type ExecutionMode} from './execution-choice.js';
import {applyExtensionPlan} from './extension-update-form.js';
import type {ProjectExtension, ProjectExtensionUpgrade, ProjectExtensionUpgradePlan, createExtensionUpdates}
    from './extension-updates.js';

type Updates = ReturnType<typeof createExtensionUpdates>;

/** Whether the person can select a row: it changes something and nothing blocks it. */
export const isUpgradable = (item: ProjectExtensionUpgrade) =>
    item.blockedBy.length === 0 && item.step.change !== 'none';

/** Diagnostics a person can clear by confirming the change in how the extension runs. */
const executionCodes = new Set(['EXECUTION_WIDENED', 'CAPABILITIES_CHANGED']);

/** What a row promises: the code and where it is loaded from. A re-plan must promise the same. */
const promise = (item: ProjectExtensionUpgrade) =>
    JSON.stringify([item.id, item.step.change, item.step.to.sha256, item.step.to.version ?? null, item.step.to.url ?? null,
        item.step.to.execution, [...item.step.to.capabilities].sort()]);

export function renderExtensionUpgradeForm(document: Document, locale: string, close: () => void, updates: Updates) {
    const ja = locale.startsWith('ja');
    const label = (jp: string, en: string) => ja ? jp : en;
    const make = <Tag extends keyof HTMLElementTagNameMap>(tag: Tag, text?: string, attributes: Record<string, string> = {}) => {
        const node = document.createElement(tag);
        if (text !== undefined) node.textContent = text;
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        return node;
    };
    const severities = {error: label('エラー', 'Error'), warning: label('警告', 'Warning'), info: label('情報', 'Info')};
    const sourceText = (source: ProjectExtension['source']) =>
        source.kind === 'npm' ? `npm ${source.package}@${source.version}` :
            source.kind === 'github' ? `GitHub ${source.repository} ${source.tag}` :
                source.kind === 'build' ? label('ビルド', 'Build') : label('取得元不明', 'Unknown source');
    const unknownVersion = label('版不明', 'unknown version');

    const controller = new AbortController();
    const form = make('form', undefined, {'data-testid': 'project-extension-upgrades'});
    form.append(make('p', label(
        '作品が埋め込んでいる、または依存している機能拡張を、それぞれ互換性のある最新の公開版へまとめて更新します。更新後は公開元から機能拡張ローダーが読み込む形式（HTTPS から取得・キャッシュ可）で保存します。',
        'Upgrade every extension this project embeds or depends on to its newest compatible published release, in one pass. Each is then stored as a reference the Extension Loader fetches from its published source (HTTPS, caching allowed).')));
    const notes = make('ul');
    for (const text of [
        label('互換性は版番号（^ の範囲）で判断します。新しいメジャー版があっても自動では移りません。',
            'Compatibility follows the version number (the ^ range). A newer major version is reported but never chosen.'),
        label('新しいコードは、作品を読み込み直すときに機能拡張ローダーが改めて実行の許可を確認します。',
            'The Extension Loader asks again for permission to run the new code when the project reloads.')
    ]) notes.append(make('li', text));
    form.append(notes);
    const list = make('ul', undefined, {'data-extension-list': ''});
    const status = make('p', label('互換性のある公開版を確認中…', 'Looking for compatible releases…'), {role: 'status'});
    const cancel = make('button', label('キャンセル', 'Cancel'), {type: 'button'});
    cancel.onclick = close;
    const upgrade = make('button', label('アップグレード', 'Upgrade'), {type: 'submit'});
    upgrade.disabled = true;
    form.append(list, status, dialogActions(document, dialogAction(cancel, 'cancel'), dialogAction(upgrade, 'confirm')));

    /** IDs whose suggested source the person confirmed. */
    const confirmed = new Set<string>();
    /** IDs whose wider execution mode or new capabilities the person confirmed. */
    const executionConfirmed = new Set<string>();
    /** The mode the person chose for a release that runs both ways, by ID. */
    const executionChosen = new Map<string, ExecutionMode>();
    /** IDs the person unticked; kept when the list is planned again. */
    const deselected = new Set<string>();
    let shown: ProjectExtensionUpgradePlan | undefined;
    let busy = false;
    const selectedIds = () => shown ? shown.upgrades.filter(item => isUpgradable(item) && !deselected.has(item.id))
        .map(item => item.id) : [];
    const setBusy = (value: boolean) => {
        busy = value;
        for (const input of list.querySelectorAll('input')) input.disabled = value || input.hasAttribute('data-unavailable');
        upgrade.disabled = value || !selectedIds().length;
    };

    const renderRow = (item: ProjectExtensionUpgrade) => {
        const {current, step} = item;
        const row = make('li', undefined, {'data-extension-id': item.id});
        const select = make('input', undefined, {type: 'checkbox', 'data-extension-select': ''});
        select.id = `extension-upgrade-${item.id}`;
        const upgradable = isUpgradable(item);
        select.checked = upgradable && !deselected.has(item.id);
        if (!upgradable) select.setAttribute('data-unavailable', '');
        select.disabled = !upgradable;
        select.onchange = () => {
            if (select.checked) deselected.delete(item.id); else deselected.add(item.id);
            upgrade.disabled = busy || !selectedIds().length;
        };
        const title = make('label', undefined, {for: select.id});
        title.append(select, ` ${item.id}`);
        row.append(make('h3'));
        row.firstElementChild!.append(title);
        // A confirmed header suggestion is what the installed version is taken from.
        const from = step.from.version ?? current.version ??
            (item.needsConfirmation ? undefined : current.suggestedReference?.version) ?? unknownVersion;
        const to = step.to.version ?? unknownVersion;
        const summary = step.change === 'none' ? `${from} · ${label('変更なし', 'No change')}` :
            step.change === 'version' || step.change === 'version-and-format' ? `${from} → ${to}` :
                `${from} → ${to} · ${label('保存形式のみ変更', 'Stored form only')}`;
        row.append(make('p', summary, {'data-extension-versions': ''}));
        row.append(make('p', `${sourceText(current.source)} → ${sourceText(step.to.source)}`));

        const suggestion = current.suggestedReference;
        if (suggestion) {
            // Code of unknown source names where it says it comes from. It is used only once the person confirms it.
            const box = make('fieldset', undefined, {'data-extension-suggestion': ''});
            box.append(make('legend', suggestion.basis === 'address' ?
                label('読み込み元のアドレスが示す取得元の候補', 'Source named by the address it is loaded from') :
                label('コード冒頭に書かれた取得元の候補', 'Source named in the code header')));
            const facts = make('dl');
            for (const [name, value] of [
                ['ID', item.id],
                [label('版', 'Version'), suggestion.version ?? unknownVersion],
                ...(suggestion.package ? [[label('npm パッケージ', 'npm package'), suggestion.package]] : []),
                ...(suggestion.repository ? [[label('リポジトリ', 'Repository'), suggestion.repository]] : [])
            ]) facts.append(make('dt', name), make('dd', value));
            box.append(facts);
            const confirm = make('input', undefined, {type: 'checkbox', 'data-extension-confirm': ''});
            confirm.id = `extension-upgrade-confirm-${item.id}`;
            confirm.checked = confirmed.has(item.id);
            confirm.onchange = () => {
                if (confirm.checked) confirmed.add(item.id); else confirmed.delete(item.id);
                void plan();
            };
            const confirmLabel = make('label', undefined, {for: confirm.id});
            confirmLabel.append(confirm, ` ${label(
                'この取得元と版がこの機能拡張のものであることを確認しました',
                'I confirm this source and version belong to this extension')}`);
            box.append(confirmLabel);
            row.append(box);
        }
        if (item.needsExecutionConfirmation || executionConfirmed.has(item.id)) {
            // A wider execution mode is requested only for an ID the person confirmed; the Loader still asks.
            const box = make('fieldset', undefined, {'data-extension-execution': ''});
            box.append(make('legend', label('実行条件の変更', 'Change in how it runs')));
            // While the step is blocked its target still shows the current runtime; the diagnostics name the change.
            const changes = make('ul');
            for (const note of step.diagnostics.filter(note => executionCodes.has(note.code)))
                changes.append(make('li', note.message, {'data-code': note.code}));
            if (!item.needsExecutionConfirmation) {
                const executionText = (value: string) => value === 'unsandboxed' ?
                    label('サンドボックス外', 'Unsandboxed') : label('サンドボックス内', 'Sandboxed');
                changes.append(make('li', `${label('実行', 'Execution')}: ${executionText(step.from.execution)} → ${executionText(step.to.execution)}`));
                const added = step.to.capabilities.filter(name => !step.from.capabilities.includes(name));
                if (added.length) changes.append(make('li', `${label('追加される権限', 'New capabilities')}: ${added.join(', ')}`));
            }
            box.append(changes);
            const allow = make('input', undefined, {type: 'checkbox', 'data-extension-execution-confirm': ''});
            allow.id = `extension-upgrade-execution-${item.id}`;
            allow.checked = executionConfirmed.has(item.id);
            allow.onchange = () => {
                if (allow.checked) executionConfirmed.add(item.id); else executionConfirmed.delete(item.id);
                void plan();
            };
            const allowLabel = make('label', undefined, {for: allow.id});
            allowLabel.append(allow, ` ${label(
                'この実行条件での更新を求めます（作品を読み込むときに、機能拡張ローダーが改めて許可を確認します）',
                'Request this change (the Extension Loader still asks for permission when the project loads)')}`);
            box.append(allowLabel);
            row.append(box);
        }
        if (item.needsExecutionChoice || executionChosen.has(item.id)) row.append(executionChoice(document, locale, item.id,
            executionChosen.get(item.id), mode => { executionChosen.set(item.id, mode); void plan(); }));
        const diagnostics = step.diagnostics.filter(note => note.code !== 'EXECUTION_UNRECORDED' &&
             !(note.code === 'SOURCE_SUGGESTED' && suggestion) &&
            !(executionCodes.has(note.code) && row.querySelector('[data-extension-execution]')));
        if (diagnostics.length) {
            const notes = make('ul');
            for (const note of diagnostics) notes.append(make('li', `${severities[note.severity]}: ${note.message}`,
                {'data-severity': note.severity, 'data-code': note.code}));
            row.append(notes);
        }
        if (item.blockedBy.length) row.append(make('p', item.needsConfirmation ?
            label('取得元を確認するまでアップグレードできません。', 'Confirm the source to upgrade this extension.') :
            item.needsExecutionChoice ?
                label('実行モードを選ぶまでアップグレードできません。', 'Choose the execution mode to upgrade this extension.') :
            item.needsExecutionConfirmation ?
                label('実行条件の変更を確認するまでアップグレードできません。', 'Confirm the change in how it runs to upgrade this extension.') :
                label('この機能拡張はアップグレードできません。', 'This extension cannot be upgraded.'), {'data-extension-blocked': ''}));
        return row;
    };

    const render = (result: ProjectExtensionUpgradePlan) => {
        shown = result;
        list.replaceChildren(...result.upgrades.map(renderRow));
        status.textContent = !result.upgrades.length ? label('使用中の機能拡張はありません。', 'No extensions in use.') :
            !result.upgrades.some(isUpgradable) ? label('アップグレードできる機能拡張はありません。', 'No extension can be upgraded.') :
                updates.opensInNewPage(result.upgrades.filter(isUpgradable).map(item => item.step)) ?
                    label('アップグレードすると、更新した作品を新しいタブで開きます。このタブの作品は元のままです。新しいタブの作品は未保存です。',
                        'Upgrading opens the upgraded project in a new tab; the project in this tab stays as it is. The new tab\'s project is unsaved.') :
                    label('アップグレードすると作品を読み込み直します。元に戻す操作の履歴は消え、作品は未保存になります。',
                        'Upgrading reloads the project; its undo history is cleared and it is left unsaved.');
    };

    /** What the person confirmed so far; only these IDs are ever passed on. */
    const choices = () => ({confirmedSuggestions: [...confirmed], allowExecutionChange: [...executionConfirmed],
        ...(executionChosen.size ? {execution: Object.fromEntries(executionChosen)} : {})});

    /** Plan every extension, with the suggestions confirmed so far. */
    async function plan() {
        if (busy) return;
        // Planning draws the list again; keep the keyboard on the control that asked for it.
        const focused = list.contains(document.activeElement) ? document.activeElement!.id : '';
        setBusy(true);
        status.textContent = label('互換性のある公開版を確認中…', 'Looking for compatible releases…');
        try {
            const result = await updates.planUpgrades(choices(), controller.signal);
            if (!controller.signal.aborted) render(result);
        } catch (error) {
            if (!controller.signal.aborted) status.textContent = (error as Error).message;
        } finally {
            if (!controller.signal.aborted) {
                setBusy(false);
                if (focused) document.getElementById(focused)?.focus();
            }
        }
    }
    void plan();

    form.onsubmit = async event => {
        event.preventDefault();
        const only = selectedIds();
        if (busy || !shown || !only.length) return;
        const expected = new Map(shown.upgrades.map(item => [item.id, promise(item)]));
        setBusy(true);
        status.textContent = label('アップグレード中…', 'Upgrading…');
        try {
            // A plan with any blocked step cannot be applied: plan again with only the selected rows.
            const result = await updates.planUpgrades({...choices(), only}, controller.signal);
            if (controller.signal.aborted) return;
            if (result.plan.blocked || result.upgrades.some(item => !isUpgradable(item) || expected.get(item.id) !== promise(item))) {
                // Something changed since the list was shown: show it again rather than apply what was not shown.
                setBusy(false);
                await plan();
                if (!controller.signal.aborted) status.textContent = label(
                    '作品か公開版が変わりました。内容を確かめてから、もう一度アップグレードしてください。',
                    'The project or a published release changed. Review the list and upgrade again.');
                return;
            }
            const message = await applyExtensionPlan(document, locale, updates, result.plan, form, close,
                () => controller.signal.aborted);
            if (message !== undefined) status.textContent = message;
        } catch (error) {
            if (!controller.signal.aborted && form.isConnected) status.textContent = (error as Error).message;
        } finally {
            if (!controller.signal.aborted && form.isConnected && busy) setBusy(false);
        }
    };

    return {element: form, dispose() { controller.abort(); }};
}
