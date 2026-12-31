// SPDX-License-Identifier: MPL-2.0
/**
 * What checking an extension found, in the person's language. `@kubohiroya/sb3-toolchain` reports
 * a code and an English sentence; a Japanese screen says the same in Japanese, taking the versions
 * and names from that sentence, and keeps the original only as the tooltip.
 */
import type {ProjectExtension} from './extension-updates.js';

export type ExtensionDiagnostic = ProjectExtension['diagnostics'][number];

const list = (names: string | undefined) => names ? names.split(', ').join('、') : 'なし';
const modes: Record<string, string> = {sandboxed: 'サンドボックス内', unsandboxed: 'サンドボックス外'};

/** For each code, the sentence without values, and how to name them when the message has them. */
const japanese: Record<ExtensionDiagnostic['code'],
    readonly [plain: string, pattern?: RegExp, filled?: (...values: string[]) => string]> = {
    SOURCE_UNKNOWN: ['取得元が作品に記録されていません。更新するには公開元を指定してください。'],
    SOURCE_SUGGESTED: ['取得元の候補があります。使うには確認が必要です。',
        /^(The address|The code's own header) says it is (\S+?)(?: (\S+))?\. Confirm/u,
        (from, name, version) => `${from === 'The address' ? '読み込み元のアドレス' : 'コードの冒頭'}によると、取得元は ${name}${version ? ` ${version}` : ''} です。使うには確認が必要です。`],
    SOURCE_IDENTIFIED: ['コードの内容が公開版と一致したため、取得元と版を特定しました。',
        /^This is exactly the code published as (\S+) (\S+)\.$/u,
        (name, version) => `コードの内容が ${name} ${version} の公開版と一致しました。`],
    LEGACY_DATA_URL: ['作品にコードだけが埋め込まれています。取得元・版・実行モードの記録はありません。'],
    UNPINNED_URL: ['アドレスから直接読み込んでいます。取得元・版・実行モードと、内容を確かめる記録はありません。'],
    CODE_UNAVAILABLE: ['このアドレスのコードには、内容と実行モードの記録がありません。保存形式を変えるには、公開元と版を指定してください。'],
    LOCK_STALE: ['記録されている取得元は、作品にあるコードのものではありません。'],
    LOCK_INVALID: ['機能拡張の取得元の記録を読み取れませんでした。'],
    RESOLVE_FAILED: ['公開版を取得できませんでした。', /^(\S+?):? /u, name => `公開版を取得できませんでした（${name}）。`],
    ID_MISMATCH: ['公開版の機能拡張 ID が、作品で使っているものと違います。',
        /^(\S+) publishes extension (\S+), not (\S+)\.$/u,
        (name, actual, expected) => `${name} の機能拡張 ID は ${actual} で、作品で使っている ${expected} と違います。`],
    VARIANT_REPLACED: ['作品は同じ機能拡張の別のビルドを使っています。更新すると、そのビルドだけの機能は使えなくなります。',
        /^The project uses (\S+), but this update installs (\S+)\. /u,
        (used, installed) => `作品は別のビルド（${used}）を使っています。更新すると通常のビルド（${installed}）になり、元のビルドだけの機能は使えなくなります。`],
    PRERELEASE: ['指定された版は、正式公開前の版です。', /^(\S+) is a prerelease/u, version => `${version} は正式公開前の版です。`],
    PRERELEASE_NOT_REQUESTED: ['見つかった版は、正式公開前の版です。', /the prerelease (\S+), which/u,
        version => `見つかった ${version} は、正式公開前の版です。`],
    DOWNGRADE: ['今より古い版に戻します。', /^Goes back from (\S+) to (\S+)\.$/u, (from, to) => `${from} から、古い ${to} に戻します。`],
    INSTALLED_VERSION_UNKNOWN: ['使用中の版が作品に記録されていないため、更新先を選べません。'],
    NO_COMPATIBLE_RELEASE: ['互換性のある公開版がないため、今のコードをそのまま使います。', /within \^(\S+) is/u,
        version => `${version} と互換性のある公開版がないため、今のコードをそのまま使います。`],
    NEWER_MAJOR_AVAILABLE: ['互換性が保証されない、新しいメジャー版があります。', /^(\S+) is outside/u,
        version => `新しいメジャー版 ${version} がありますが、互換性が保証されないため自動では選びません。`],
    API_UNVERIFIED: ['今のコードのブロック構成が記録されていないため、作品で使っているブロックだけを確かめました。'],
    API_CHANGED: ['ブロック構成に、互換性のある変更があります。', /^(\d+) /u, count => `ブロック構成に、互換性のある変更が${count}件あります。`],
    API_BREAKING: ['ブロック構成に、互換性のない変更があります。', /^(\d+) .*?: (.+)\.$/u,
        (count, changes) => `ブロック構成に、互換性のない変更が${count}件あります（${changes.replace(/[a-z]+(?:-[a-z]+)* (?=\S)/gu, '')}）。`],
    BLOCK_IN_USE_REMOVED: ['作品で使っているブロックが、新しい版にありません。', /not in (\S+): (.+)\.$/u,
        (version, names) => `作品で使っているブロックが ${version} にありません：${list(names)}`],
    EXECUTION_WIDENED: ['新しい版はサンドボックス外で動きます。実行の許可は、作品を読み込むときに確認します。', /^(\S+) (?:will|declares)/u,
        version => `${version} はサンドボックス外で動きます。実行の許可は、作品を読み込むときに確認します。`],
    EXECUTION_NARROWED: ['新しい版はサンドボックス内で動きます。サンドボックス外でだけ使える機能は使えません。', /^(\S+) (?:will|runs)/u,
        version => `${version} はサンドボックス内で動きます。サンドボックス外でだけ使える機能は使えません。`],
    EXECUTION_UNRECORDED: ['実行モードが作品に記録されていないため、選ぶ必要があります。'],
    EXECUTION_UNSUPPORTED: ['新しい版は、選んだ実行モードでは動きません。', /^(\S+) is published to run (\w+), not (\w+)\.$/u,
        (version, supported, wanted) => `${version} は${modes[supported] ?? supported}用で、${modes[wanted] ?? wanted}では動きません。`],
    RUNTIME_CONTRACT_UNVERIFIED: ['新しい版には、必要な別の機能拡張や権限についての申告がありません。'],
    RUNTIME_CONTRACT_INVALID: ['機能拡張の実行条件の記録に誤りがあります。'],
    CAPABILITIES_CHANGED: ['必要な権限が変わります。', /from \[(.*?)\] to \[(.*?)\]\.$/u,
        (from, to) => `必要な権限が変わります：${list(from)} → ${list(to)}`],
    DEPENDENCIES_CHANGED: ['必要な別の機能拡張が変わります。', /from \[(.*?)\] to \[(.*?)\]\.$/u,
        (from, to) => `必要な別の機能拡張が変わります：${list(from)} → ${list(to)}`],
    DEPENDENCY_MISSING: ['必要な別の機能拡張が、作品にありません。', /^Required extension (\S+) is/u,
        name => `必要な機能拡張 ${name} が、作品にありません。`],
    DEPENDENCY_CYCLE: ['機能拡張どうしが互いを必要としているため、読み込む順番を決められません。'],
    URL_REQUIRED: ['この保存形式には、コードを配信しているアドレスが必要です。'],
    REMOTE_UNVERIFIED: ['配信元のコードが公開版と同じかどうかは、確かめていません。'],
    REMOTE_MISMATCH: ['配信元のコードが、公開版と一致しません。', /^(\S+) does not/u, url => `配信元のコードが、公開版と一致しません：${url}`],
    REMOTE_ADDRESS_GUESSED: ['npm の版に対応する jsDelivr のアドレスから読み込みます。', /version: (\S+)$/u,
        url => `npm の版に対応する jsDelivr のアドレスから読み込みます：${url}`]
};

/** The sentence for a diagnostic. A code this version does not know is still said in Japanese. */
export function diagnosticText({code, message}: Pick<ExtensionDiagnostic, 'code' | 'message'>, locale: string) {
    if (!locale.startsWith('ja')) return message;
    const entry = Object.hasOwn(japanese, code) ? japanese[code] : undefined;
    if (!entry) return `確認が必要な点があります（${code}）。`;
    const [plain, pattern, filled] = entry;
    const match = pattern?.exec(message);
    return match && filled ? filled(...match.slice(1)) : plain;
}

/** What stopped a check. A Japanese screen does not show the original words, which go to the console. */
export function failureText(error: unknown, locale: string) {
    const {code, message} = (error ?? {}) as {code?: unknown; message?: string};
    if (!locale.startsWith('ja')) return message ?? String(error);
    console.error(error);
    return code === 'PROJECT_REPLACED' ? '別の作品が開かれました。この画面を開き直してください。' :
        code === 'INVALID_PROJECT' ? '作品の内容を読み取れませんでした。' :
            `機能拡張を確認できませんでした。もう一度試してください${typeof code === 'string' ? `（${code}）` : ''}。`;
}

/** A diagnostic as a list item, or another element. */
export function diagnosticElement(document: Document, note: ExtensionDiagnostic, locale: string, tag: 'li' | 'p' = 'li') {
    const ja = locale.startsWith('ja');
    const severities = ja ? {error: 'エラー', warning: '警告', info: '情報'} : {error: 'Error', warning: 'Warning', info: 'Info'};
    const element = document.createElement(tag);
    element.setAttribute('data-severity', note.severity);
    element.setAttribute('data-code', note.code);
    element.textContent = `${severities[note.severity]}: ${diagnosticText(note, locale)}`;
    if (ja) element.title = note.message;
    return element;
}

/** Items that need no answer, folded under a summary. */
export function foldedList(document: Document, summary: string, items: readonly HTMLElement[]) {
    const details = document.createElement('details');
    details.className = 'tw-extension-details';
    const heading = document.createElement('summary');
    heading.textContent = summary;
    const notes = document.createElement('ul');
    notes.append(...items);
    details.append(heading, notes);
    return details;
}

/** Diagnostics with what needs attention in the open, and the rest folded. */
export function diagnosticList(document: Document, notes: readonly ExtensionDiagnostic[], locale: string): HTMLElement[] {
    const items = (chosen: readonly ExtensionDiagnostic[]) => chosen.map(note => diagnosticElement(document, note, locale));
    const open = notes.filter(note => note.severity !== 'info');
    const folded = notes.filter(note => note.severity === 'info');
    const found: HTMLElement[] = [];
    if (open.length) {
        const element = document.createElement('ul');
        element.append(...items(open));
        found.push(element);
    }
    if (folded.length) found.push(foldedList(document,
        locale.startsWith('ja') ? `詳細（${folded.length}件）` : `Details (${folded.length})`, items(folded)));
    return found;
}
