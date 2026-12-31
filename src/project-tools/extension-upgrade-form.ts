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
 *
 * Each extension is drawn with the row every list of extensions uses. Under it come only the
 * version change, what the person has to answer and what stops it; the rest is folded away.
 */
import {dialogAction, dialogActions} from '@kubohiroya/turbowarp-plus-editor-windows';
import {fileFacts, sizeChange, type ExtensionFile} from './extension-files.js';
import {executionChoice, type ExecutionMode} from './execution-choice.js';
import {diagnosticElement, diagnosticText, failureText, foldedList} from './extension-diagnostics.js';
import {applyExtensionPlan} from './extension-update-form.js';
import {knownSource} from './extension-updates.js';
import {removeExtensionRows, renderExtensionRows} from './extension-rows.js';
import type {ExtensionMetadata} from '@kubohiroya/turbowarp-extension-security-dialog';
import type {ListedExtension, ProjectExtension, ProjectExtensionUpgrade, ProjectExtensionUpgradePlan, createExtensionUpdates}
    from './extension-updates.js';

type Updates = ReturnType<typeof createExtensionUpdates>;

/** Whether the person can select a row: it changes something and nothing blocks it. */
export const isUpgradable = (item: ProjectExtensionUpgrade) =>
    item.blockedBy.length === 0 && item.step.change !== 'none';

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
    const sourceText = (source: ProjectExtension['source']) =>
        source.kind === 'npm' ? `npm ${source.package}@${source.version}` :
            source.kind === 'github' ? `GitHub ${source.repository} ${source.tag}` :
                source.kind === 'build' ? label('ビルド', 'Build') : label('取得元不明', 'Unknown source');
    const unknownVersion = label('版不明', 'unknown version');

    const controller = new AbortController();
    const form = make('form', undefined, {'data-testid': 'project-extension-upgrades'});
    form.append(make('p', label(
        '互換性のある最新の公開版へ、選んだ機能拡張をまとめて更新します。',
        'Upgrade the selected extensions to their newest compatible published releases.')));
    form.append(foldedList(document, label('更新のしくみ', 'How upgrading works'), [
        label('互換性は版番号（^ の範囲）で判断します。新しいメジャー版があっても自動では移りません。',
            'Compatibility follows the version number (the ^ range). A newer major version is reported but never chosen.'),
        label('更新後は、公開元から機能拡張ローダーが読み込む形式（HTTPS から取得・キャッシュ可）で保存します。',
            'Each is then stored as a reference the Extension Loader fetches from its published source (HTTPS, caching allowed).'),
        label('新しいコードは、作品を読み込み直すときに機能拡張ローダーが改めて実行の許可を確認します。',
            'The Extension Loader asks again for permission to run the new code when the project reloads.')
    ].map(text => make('li', text))));
    // The look of the rows is the security dialog's, which styles them inside its own review element.
    const review = make('div', undefined, {class: 'twextsec-review'});
    const list = make('ul', undefined, {'data-extension-list': '', class: 'twextsec-rows'});
    review.append(list);
    const status = make('p', label('互換性のある公開版を確認中…', 'Looking for compatible releases…'), {role: 'status'});
    const cancel = make('button', label('キャンセル', 'Cancel'), {type: 'button'});
    cancel.onclick = close;
    const upgrade = make('button', label('アップグレード', 'Upgrade'), {type: 'submit'});
    upgrade.disabled = true;
    form.append(review, status, dialogActions(document, dialogAction(cancel, 'cancel'), dialogAction(upgrade, 'confirm')));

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
    /** The extensions of the project, shown while the releases are looked up. */
    let extensions: readonly ListedExtension[] = [];
    let described: ReadonlyMap<string, ExtensionMetadata> = new Map();
    let files: ReadonlyMap<string, ExtensionFile> = new Map();
    let controls = new Map<string, HTMLElement>();
    const draw = () => {
        const upgrades = new Map(shown?.upgrades.map(item => [item.id, item]));
        const listed = new Map(extensions.map(item => [item.id, item]));
        renderExtensionRows(list, locale, [...new Set([...listed.keys(), ...upgrades.keys()])].map(id => {
            const item = upgrades.get(id);
            const current = listed.get(id) ?? item!.current;
            const known = described.get(id);
            if (!controls.has(id)) controls.set(id, make('div'));
            const file = files.get(id);
            return {id, listed: known !== undefined, ...(file ? {file: fileFacts(file, locale)} : {}),
                metadata: {...(listed.get(id)?.metadata ?? {id, version: current.version}), ...file?.metadata, ...known},
                details: metadata => [...(metadata.version ? [] : [unknownVersion]), sourceText(knownSource(current))].join(' · '),
                pick: {checked: item !== undefined && isUpgradable(item) && !deselected.has(id),
                    disabled: busy || !item || !isUpgradable(item),
                    onToggle: () => {
                        if (!deselected.delete(id)) deselected.add(id);
                        upgrade.disabled = busy || !selectedIds().length;
                        draw();
                    }},
                controls: controls.get(id)!};
        }));
    };
    const selectedIds = () => shown ? shown.upgrades.filter(item => isUpgradable(item) && !deselected.has(item.id))
        .map(item => item.id) : [];
    const setBusy = (value: boolean) => {
        busy = value;
        for (const element of controls.values()) for (const input of element.querySelectorAll('input')) input.disabled = value;
        draw();
        upgrade.disabled = value || !selectedIds().length;
    };

    const question = (type: string, id: string, checked: boolean, text: string, change: (checked: boolean) => void) => {
        const input = make('input', undefined, {type: 'checkbox', [type]: ''});
        input.id = `${type}-${id}`;
        input.checked = checked;
        input.onchange = () => { change(input.checked); void plan(); };
        const row = make('label', undefined, {for: input.id});
        row.append(input, ` ${text}`);
        return row;
    };

    /** What this screen adds under an extension's row. */
    const renderControls = (item: ProjectExtensionUpgrade) => {
        const {current, step} = item;
        const box = make('div', undefined, {class: 'tw-extension-upgrade'});
        const suggestion = current.suggestedReference;
        // A confirmed header suggestion is what the installed version is taken from.
        const from = step.from.version ?? current.version ?? suggestion?.version ?? unknownVersion;
        const to = step.to.version ?? unknownVersion;
        if (step.change !== 'none') box.append(make('p', step.change === 'version' || step.change === 'version-and-format' ?
            `${from} → ${to}` : `${from} · ${label('保存形式のみ変更', 'Stored form only')}`, {'data-extension-versions': ''}));
        // The row says where the code in use comes from; this is where the new code does.
        if (step.to.source.kind !== 'unknown' && step.change !== 'none') box.append(make('p',
            `${label('更新後の取得元', 'New source')}: ${sourceText(step.to.source)}`, {class: 'tw-extension-facts'}));
        if (step.change === 'none' && !item.blockedBy.length) box.append(make('p', label('更新はありません', 'No upgrade available'),
            {'data-extension-versions': ''}));

        const sizes = step.to.sha256 === step.from.sha256 ? undefined : sizeChange(
            files.get(item.id)?.bytes ?? extensions.find(({id}) => id === item.id)?.bytes, updates.publishedBytes(step.to.sha256), locale);
        if (sizes) box.append(make('p', sizes, {'data-extension-sizes': '', class: 'tw-extension-facts'}));

        // Code of unknown source names where it says it comes from. It is used only once the person confirms it.
        // Code identified by its bytes needs no answer: its release is known.
        if (suggestion && suggestion.basis !== 'published-code') {
            const name = `${suggestion.package ?? suggestion.repository ?? suggestion.reference} ${suggestion.version ?? unknownVersion}`;
            const row = question('data-extension-confirm', item.id, confirmed.has(item.id),
                label(`取得元は ${name} で正しい`, `The source is ${name}`),
                checked => { if (checked) confirmed.add(item.id); else confirmed.delete(item.id); });
            row.setAttribute('data-extension-suggestion', '');
            box.append(row);
        }
        // A wider execution mode is requested only for an ID the person confirmed; the Loader still asks.
        if (item.needsExecutionConfirmation || executionConfirmed.has(item.id)) {
            const widened = step.diagnostics.some(note => note.code === 'EXECUTION_WIDENED');
            const added = step.diagnostics.filter(note => note.code === 'CAPABILITIES_CHANGED').map(note => diagnosticText(note, locale));
            const row = make('div', undefined, {'data-extension-execution': ''});
            for (const message of added) row.append(make('p', message, {'data-code': 'CAPABILITIES_CHANGED'}));
            row.append(question('data-extension-execution-confirm', item.id, executionConfirmed.has(item.id), widened ?
                label('サンドボックス外で動く版への更新を認める', 'Allow a release that runs unsandboxed') :
                label('追加される権限での更新を認める', 'Allow the new capabilities'),
            checked => { if (checked) executionConfirmed.add(item.id); else executionConfirmed.delete(item.id); }));
            box.append(row);
        }
        if (item.needsExecutionChoice || executionChosen.has(item.id)) box.append(executionChoice(document, locale, item.id,
            executionChosen.get(item.id), mode => { executionChosen.set(item.id, mode); void plan(); }));

        const asked = item.needsConfirmation || item.needsExecutionConfirmation || item.needsExecutionChoice;
        if (item.blockedBy.length) box.append(make('p', item.needsConfirmation ?
            label('取得元を確認すると、更新先を調べます。', 'Confirm the source to look for a release.') :
            item.needsExecutionChoice ? label('実行モードを選ぶと更新できます。', 'Choose the execution mode to upgrade.') :
                item.needsExecutionConfirmation ? label('更新を認めると選べます。', 'Allow the change to upgrade.') :
                    label('この機能拡張はアップグレードできません。', 'This extension cannot be upgraded.'),
        {'data-extension-blocked': ''}));
        // Losing part of an extension is said openly even when it does not stop the upgrade.
        const open = step.diagnostics.filter(note => note.code === 'VARIANT_REPLACED' || (note.severity === 'error' && !asked));
        for (const note of open) box.append(make('p', diagnosticText(note, locale),
            {'data-extension-reason': note.code}));
        const rest = step.diagnostics.filter(note => note.code !== 'EXECUTION_UNRECORDED' && !open.includes(note));
        if (rest.length) box.append(foldedList(document, label(`詳細（${rest.length}件）`, `Details (${rest.length})`),
            rest.map(note => diagnosticElement(document, note, locale))));
        return box;
    };

    const drawControls = (result: ProjectExtensionUpgradePlan) => {
        controls = new Map(result.upgrades.map(item => [item.id, renderControls(item)]));
        draw();
    };
    const render = (result: ProjectExtensionUpgradePlan) => {
        shown = result;
        drawControls(result);
        status.textContent = !result.upgrades.length ? label('使用中の機能拡張はありません。', 'No extensions in use.') :
            !result.upgrades.some(isUpgradable) ? result.upgrades.some(item =>
                item.needsConfirmation || item.needsExecutionConfirmation || item.needsExecutionChoice) ?
                label('確認が必要な機能拡張があります。各項目に答えると更新できます。', 'Some extensions need your answer before they can be upgraded.') : label('アップグレードできる機能拡張はありません。', 'No extension can be upgraded.') :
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
            if (!controller.signal.aborted) status.textContent = failureText(error, locale);
        } finally {
            if (!controller.signal.aborted) {
                setBusy(false);
                if (focused) document.getElementById(focused)?.focus();
            }
        }
    }
    void plan();
    // Names and pictures come from the code and the host's catalog, and neither holds the plan up.
    void updates.list(controller.signal).then(async found => {
        if (controller.signal.aborted) return;
        extensions = found;
        draw();
        await Promise.all([
            updates.describe(found, controller.signal).then(value => {
                described = value;
                if (!controller.signal.aborted) draw();
            }),
            updates.files(found, controller.signal).then(value => {
                files = value;
                if (controller.signal.aborted) return;
                draw();
                // A size change shown as unknown can be said now; a plan under way draws it itself.
                if (shown && !busy && !list.contains(document.activeElement)) drawControls(shown);
            })
        ]);
    }).catch(() => { /* The plan reports what is wrong with the project. */ });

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
            if (!controller.signal.aborted && form.isConnected) status.textContent = failureText(error, locale);
        } finally {
            if (!controller.signal.aborted && form.isConnected && busy) setBusy(false);
        }
    };

    return {element: form, dispose() { controller.abort(); removeExtensionRows(list); }};
}
