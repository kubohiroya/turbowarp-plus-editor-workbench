// SPDX-License-Identifier: MPL-2.0
import {dialogAction, dialogActions} from '@kubohiroya/turbowarp-plus-editor-windows';
import type {PayloadPublicationFile, PayloadPublicationItem, PublishedPayloadFormat} from '@kubohiroya/turbowarp-sb3-save-format/payload-publication';
import type {PagesAssetPublicationPort, PagesAssetPublicationResult} from '@kubohiroya/turbowarp-plus-editor-git/pages-asset-publication';

export interface PreparedAssetPublication {
    readonly items: readonly PayloadPublicationItem[];
    readonly files: readonly PayloadPublicationFile[];
    assertCurrent(): void;
    verify(baseURL: string, format: PublishedPayloadFormat, signal?: AbortSignal): Promise<void>;
    apply(): number;
    dispose(): void;
}
export interface AssetPublicationSource {
    readonly items: readonly {id: string; kind: string; label: string; size: number}[];
    prepare(ids: readonly string[], signal?: AbortSignal): Promise<PreparedAssetPublication>;
}

/** The screen owns no GitHub credential and never applies a format before anonymous URL verification. */
export function renderAssetPublicationForm(document: Document, source: AssetPublicationSource,
    publisher: PagesAssetPublicationPort, locale: string, close: () => void) {
    const ja = locale.startsWith('ja');
    const text = (jp: string, en: string) => ja ? jp : en;
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, value = '') => {
        const node = document.createElement(tag);node.textContent = value;return node;
    };
    const button = (label: string, action: () => void) => {
        const node = make('button', label);node.type = 'button';node.onclick = action;return node;
    };
    const field = (label: string, node: HTMLElement) => {const row = make('label', label);row.append(node);return row;};
    const lifetime = new AbortController();
    let operation: AbortController | undefined;
    let prepared: PreparedAssetPublication | undefined;
    let repository: Awaited<ReturnType<PagesAssetPublicationPort['inspect']>> | undefined;
    let draft: {remote: string; branch: string; base: string; folder: '/' | '/docs'; url: string; format: PublishedPayloadFormat} | undefined;
    let receipt: PagesAssetPublicationResult | undefined;
    let disposed = false;
    let busy = false;
    let ready = false;
    const form = make('form');
    form.dataset.assetPublication = '';
    form.onsubmit = event => event.preventDefault();
    form.append(make('p', text('選んだデータを GitHub Pages に公開します。URLを知る人は誰でも取得できます。公開先のデータが元の内容と一致すると確認できるまで、作品の保存形式は変えません。',
        'Publish selected data to GitHub Pages, where anyone with its URL can fetch it. The project keeps its storage forms until the published data is verified to match.')));
    const choices = new Map<string, HTMLInputElement>();
    const selection = make('fieldset');selection.append(make('legend', text('公開するデータ', 'Data to publish')));
    for (const item of source.items) {
        const check = make('input');check.type = 'checkbox';check.dataset.assetSelect = item.id;
        choices.set(item.id, check);
        const row = field(`${item.label} (${item.size.toLocaleString()} B)`, check);
        selection.append(row);
    }
    if (!choices.size) selection.append(make('p', text('公開できる対応データがありません。', 'There is no supported data to publish.')));
    const all = button(text('すべて選択', 'Select all'), () => {for (const check of choices.values()) check.checked = true;});
    const none = button(text('選択を解除', 'Clear selection'), () => {for (const check of choices.values()) check.checked = false;});
    selection.append(all, none);form.append(selection);
    const destination = make('fieldset');destination.append(make('legend', text('公開先', 'Destination')));
    const remote = make('p', text('現在の作品の GitHub リポジトリを確認してください。', 'Load the current project’s GitHub repository.'));
    const branch = make('select');branch.dataset.assetBranch = '';
    const folder = make('select');folder.dataset.assetFolder = '';
    for (const path of ['/', '/docs']) {const option = make('option', path);option.value = path;folder.append(option);}
    const address = make('input');address.type = 'url';address.dataset.assetPublicUrl = '';address.placeholder = 'https://author.github.io/project/';
    const format = make('select');format.dataset.assetRemoteFormat = '';
    for (const [value, label] of [
        ['remote-cacheable', text('取得したデータをキャッシュしてよい', 'Allow caching of fetched data')],
        ['remote-non-cacheable', text('毎回取得し、永続キャッシュしない', 'Fetch each time without persistent caching')]
    ]) {const option = make('option', label);option.value = value;format.append(option);}
    const load = button(text('公開先のブランチを取得', 'Load destination branches'), () => void inspect());
    load.dataset.assetInspect = '';
    destination.append(remote, load, field(text('Pages の公開ブランチ', 'Pages publishing branch'), branch),
        field(text('Pages の公開フォルダ', 'Pages publishing folder'), folder),
        field(text('公開サイトの HTTPS URL（末尾は /）', 'Public HTTPS site URL (ending in /)'), address),
        field(text('適用する保存形式', 'Storage form to apply'), format),
        make('p', text('既存の Pages 設定に合わせて選んでください。設定や既存の HTML は変更しません。',
            'Match the existing Pages settings. Settings and existing HTML are kept.')));
    form.append(destination);
    const preview = make('pre');preview.dataset.assetPreview = '';preview.hidden = true;form.append(preview);
    const status = make('p');status.setAttribute('role', 'status');status.setAttribute('aria-live', 'polite');
    const error = make('p');error.setAttribute('role', 'alert');
    const outcome = make('p');outcome.dataset.assetPublicationOutcome = '';
    const plan = button(text('公開内容を確認', 'Review publication'), () => void prepare());plan.dataset.assetPrepare = '';
    const publish = button(text('この内容で公開', 'Publish these files'), () => void send());publish.dataset.assetPublish = '';
    const verify = button(text('公開を再確認', 'Recheck published files'), () => void verifyPublished());verify.dataset.assetVerify = '';
    const apply = button(text('確認した参照を作品へ適用', 'Apply verified references to the project'), () => {
        if (!ready || !prepared || busy) return;
        try {prepared.apply();close();} catch (failure) {ready = false;error.textContent = explain(failure);refresh();}
    });apply.dataset.assetApply = '';
    const reset = button(text('設定を見直す', 'Review settings'), () => {
        prepared?.dispose();prepared = undefined;draft = undefined;receipt = undefined;ready = false;
        preview.hidden = true;status.textContent = '';error.textContent = '';refresh();
    });reset.dataset.assetReset = '';
    const stop = button(text('中止', 'Stop'), () => {
        if (busy) {operation?.abort();prepared?.dispose();}
    });
    // The × in the dialog's header closes it. The action row has the secondary steps, Stop while a step runs,
    // and the next step of the publication last; only one of plan, publish and apply shows at a time.
    form.append(outcome, status, error, dialogActions(document,
        reset, verify, dialogAction(stop, 'cancel'), dialogAction(plan, 'confirm'), dialogAction(publish, 'confirm'),
        dialogAction(apply, 'confirm')));

    function refresh() {
        const locked = busy || !!draft;
        for (const control of [...choices.values(), all, none, load, branch, folder, address, format]) control.disabled = locked;
        plan.disabled = busy || !repository || !choices.size;plan.hidden = !!draft;
        publish.hidden = !draft || !!receipt;publish.disabled = busy;
        verify.hidden = !receipt;verify.disabled = busy;
        apply.hidden = !receipt;apply.disabled = busy || !ready;
        reset.hidden = !draft;reset.disabled = busy;
        if (!busy && document.activeElement === stop) {
            [plan, publish, apply, verify, reset].find(control => !control.hidden && !control.disabled)?.focus();
        }
        stop.hidden = !busy;
    }
    function explain(failure: unknown): string {
        const code = (failure as {code?: string})?.code;
        if (code === 'session') return text('GitHub に接続し、このリポジトリへの push を許可してください。', 'Connect to GitHub and allow push to this repository.');
        if (code === 'changed' || code === 'diverged') return text('作品または公開先が変わりました。画面を開き直して確認してください。', 'The project or destination changed. Reopen this screen and check again.');
        if (code === 'large') return text('公開するデータが送信上限を超えています。選択する項目を減らしてください。', 'The data exceeds the upload limit. Select fewer items.');
        if (code === 'author') return text('コミットの作者の名前とメールが決まっていません。「ローカル Git」のコミット欄で名前とメールを入れるか、右上の「コミットに使うアカウント」でアカウントを選んで入れてください。',
            'The commit has no author name and email. Enter them in the commit form of Local Git, or choose the account under "Account for commits" at the top right and enter them there.');
        if (code === 'identity') return text('コミットに使うアカウントの名前かメールが入っていません。右上のアカウントを開いて「本人が確認したコミット用メール」を入れてください。GitHub の非公開用メールも使えます。',
            'The account for commits has no name or email. Open the account at the top right and enter its "Confirmed commit email". Your GitHub no-reply address also works.');
        if (code === 'unsupported') return text('公開先のパスが既存ファイルと衝突しています。既存の内容は上書きしていません。', 'A destination path conflicts with existing files. They were not overwritten.');
        if (code === 'pushUnknown') return text('送信結果を確認できません。ファイルは公開済みの可能性があります。GitHub で確認してからやり直してください。', 'The push outcome is unknown. Files may already be published. Check GitHub before retrying.');
        return text('処理を完了できませんでした。', 'The operation could not be completed.') + ' ' +
            (failure instanceof Error ? failure.message : String(failure));
    }
    async function run(action: (signal: AbortSignal) => Promise<void>) {
        if (busy || disposed) return;
        const controller = new AbortController();operation = controller;busy = true;error.textContent = '';refresh();
        try {await action(controller.signal);} catch (failure) {
            if (disposed) return;
            ready = false;
            if (controller.signal.aborted) {
                prepared?.dispose();prepared = undefined;draft = undefined;receipt = undefined;preview.hidden = true;
                status.textContent = text('中止しました。作品の形式は変えていません。送信済みのファイルは公開先に残る場合があります。',
                    'Stopped. Project forms are unchanged. Files already sent may remain at the destination.');
            } else error.textContent = explain(failure);
        } finally {if (!disposed) {busy = false;operation = undefined;refresh();}}
    }
    async function inspect() {
        await run(async signal => {
            repository = undefined;branch.replaceChildren();
            repository = await publisher.inspect(signal);signal.throwIfAborted();if (disposed) return;
            remote.textContent = repository.remote;
            branch.replaceChildren(...repository.branches.map(ref => {const option = make('option', ref.name);option.value = ref.name;return option;}));
            branch.value = repository.branches.some(ref => ref.name === 'gh-pages') ? 'gh-pages' : repository.defaultBranch ?? repository.branches[0]?.name ?? '';
            if (!address.value) {
                const path = repository.remote.match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?$/u);
                if (path) address.value = `https://${path[1]}.github.io/${path[2]?.toLowerCase() === `${path[1]}.github.io`.toLowerCase() ? '' : path[2] + '/'}`;
            }
            status.textContent = text('公開先を選び、公開内容を確認してください。', 'Select the destination and review the publication.');
        });
    }
    async function prepare() {
        await run(async signal => {
            const ref = repository?.branches.find(ref => ref.name === branch.value);
            const ids = [...choices].filter(([, check]) => check.checked).map(([id]) => id);
            if (!ref || !repository || !ids.length) throw new Error(text('公開する項目とブランチを選んでください。', 'Select data and a branch.'));
            const url = new URL(address.value.trim());
            if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/'))
                throw new Error(text('認証情報等を含まず末尾が / の HTTPS URL を入力してください。', 'Enter an HTTPS site URL ending in / without credentials, a query or a fragment.'));
            prepared = await source.prepare(ids, lifetime.signal);signal.throwIfAborted();if (disposed) {prepared.dispose();return;}
            draft = {remote: repository.remote, branch: ref.name, base: ref.oid, folder: folder.value as '/' | '/docs',
                url: url.href, format: format.value as PublishedPayloadFormat};
            const files = prepared.files;
            preview.textContent = [draft.remote, `${draft.branch}:${draft.folder}`, draft.url,
                text(`${prepared.items.length}項目・${files.length}ファイル・${files.reduce((sum, file) => sum + file.bytes.length, 0).toLocaleString()} B`,
                    `${prepared.items.length} items, ${files.length} files, ${files.reduce((sum, file) => sum + file.bytes.length, 0).toLocaleString()} B`),
                ...files.map(file => file.path)].join('\n');preview.hidden = false;
            status.textContent = text('この内容でファイルを公開します。作品の形式変更は取得確認後の適用まで行いません。',
                'These files will be published. Project forms change only when you apply the verified references.');
        });
    }
    async function verifyPrepared(signal: AbortSignal) {
        if (!prepared || !draft) return;
        status.textContent = text('公開 URL の内容を確認しています…', 'Checking the published URLs…');
        try { await prepared.verify(draft.url, draft.format, signal); } catch (failure) {
            status.textContent = text('公開内容は未確認です。反映待ち、取得権限、CORS、内容の一致を確認し、再確認してください。作品は変更していません。',
                'The publication is not verified. Check deployment, access, CORS and the bytes, then recheck. The project is unchanged.');
            throw failure;
        }
        signal.throwIfAborted();if (disposed) return;
        ready = true;status.textContent = text('内容の一致を確認しました。参照を適用してから通常の保存を行ってください。',
            'The published bytes match. Apply the references, then save the project normally.');
    }
    async function send() {
        await run(async signal => {
            if (!prepared || !draft) return;
            prepared.assertCurrent();status.textContent = text('ファイルを公開しています…', 'Publishing files…');
            try {
                receipt = await publisher.publish({...draft, files: prepared.files, signal, guard: () => prepared!.assertCurrent()});
            } catch (failure) {
                const unknown = (failure as {publication?: PagesAssetPublicationResult})?.publication;
                if (unknown && !disposed) {
                    receipt = unknown;
                    outcome.textContent += text(`送信結果未確認: ${draft.remote}、${unknown.commit.slice(0, 12)}。 `,
                        `Unconfirmed push: ${draft.remote}, ${unknown.commit.slice(0, 12)}. `);
                }
                throw failure;
            }
            if (disposed) return;
            if (repository) repository = {...repository, branches: repository.branches.map(ref =>
                ref.name === draft!.branch ? {...ref, oid: receipt!.commit} : ref)};
            outcome.textContent += text(`送信先 ${draft.remote}、${receipt.commit.slice(0, 12)}、${receipt.paths.length}ファイル。 `,
                `Sent to ${draft.remote}, ${receipt.commit.slice(0, 12)}, ${receipt.paths.length} files. `);
            await verifyPrepared(signal);
        });
    }
    async function verifyPublished() {await run(verifyPrepared);}
    form.addEventListener('keydown', event => {
        if (event.key === 'Escape' && busy) {event.preventDefault();event.stopPropagation();operation?.abort();prepared?.dispose();}
    });
    refresh();
    return {element: form, dispose() {disposed = true;lifetime.abort();operation?.abort();prepared?.dispose();}};
}
