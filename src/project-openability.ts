// SPDX-License-Identifier: MPL-2.0
/**
 * Where a saved project opens besides TurboWarp Plus Editor (turbowarp-plus-editor#1360). It reads the project JSON as
 * it was written, the way each VM does, rather than guessing from the blocks in the editor: the official Scratch
 * loads only its own extensions, and TurboWarp also those the file gives an address for. Opening is not running the
 * same: what a block does without TurboWarp Plus is for its extension to say.
 */
import {dialogAction, dialogActions} from '@kubohiroya/turbowarp-plus-editor-windows';
import {showNotice} from './project-notice.js';

/** An environment a project may not open in, beside the editor. */
export type OtherEnvironment = 'scratch' | 'turbowarp';
export interface UsedExtension {
    id: string;
    /** How many blocks and monitors use it. */
    uses: number;
}
export interface ProjectOpenability {
    /** For each environment, the extensions that keep the project from opening there; empty when it opens. */
    blocked: Record<OtherEnvironment, UsedExtension[]>;
    /** Extensions TurboWarp loads only after the person who opens the project allows it. */
    permission: UsedExtension[];
    /** Those of them that have a web address. TurboWarp always runs these in the sandbox; only code in the project may run without. */
    sandboxed: UsedExtension[];
    /** Whether the project has a Plus Manifest, which sends it to the editor's own HTML export. */
    manifest: boolean;
    /** Extensions with an address outside the manifest. The editor's own HTML export does not take them. */
    custom: UsedExtension[];
}

// `getExtensionIdForOpcode` of scratch-vm's serialization/sb3.js, which decides what a project needs.
const core = new Set(['argument', 'colour', 'control', 'data', 'event', 'looks', 'math', 'motion', 'operator',
    'procedures', 'sensing', 'sound']);
export const extensionOf = (opcode: unknown) => {
    if (typeof opcode !== 'string') return;
    const id = opcode.slice(0, Math.max(0, opcode.indexOf('_'))).replace(/[^\w-]/g, '-');
    return id && !core.has(id) ? id : undefined;
};
const shared = ['coreExample', 'pen', 'wedo2', 'music', 'microbit', 'text2speech', 'translate', 'videoSensing', 'ev3',
    'makeymakey', 'boost', 'gdxfor'];
// scratch-vm 16.1 (official) and TurboWarp's VM with its tw-default-extension-urls.js, as of December 2026.
const known: Record<OtherEnvironment, ReadonlySet<string>> = {
    scratch: new Set([...shared, 'faceSensing']),
    turbowarp: new Set([...shared, 'tw', 'text', 'audiostr', 'faceSensing', 'videoSprites'])
};
const record = (value: unknown): Record<string, any> =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};

/** Throws when `project` is not an SB3 project, so that a caller never reports an unread project as fine. */
export function inspectProjectOpenability(project: unknown): ProjectOpenability {
    const {targets, monitors, extensionURLs, turboWarpPlus} = record(project);
    if (!Array.isArray(targets)) throw new TypeError('Not an SB3 project');
    const uses = new Map<string, number>();
    const add = (opcode: unknown) => {
        const id = extensionOf(opcode);
        if (id) uses.set(id, (uses.get(id) ?? 0) + 1);
    };
    // A top-level variable or list is stored as an array and has no opcode.
    for (const target of targets) for (const block of Object.values(record(record(target).blocks))) add(record(block).opcode);
    if (Array.isArray(monitors)) for (const monitor of monitors) add(record(monitor).opcode);
    const used = [...uses].map(([id, count]) => ({id, uses: count})).sort((a, b) => a.id < b.id ? -1 : 1);
    const urls = record(extensionURLs);
    const address = ({id}: UsedExtension) => Object.hasOwn(urls, id) && typeof urls[id] === 'string' ? urls[id] as string : '';
    const custom = used.filter(({id}) => !known.turbowarp.has(id));
    const permission = custom.filter(extension => address(extension) &&
        !address(extension).startsWith('https://extensions.turbowarp.org/'));
    const plus = record(turboWarpPlus).extensions;
    const pinned = new Set(Array.isArray(plus) ? plus.map(spec => record(spec).id) : []);
    return {
        blocked: {
            scratch: used.filter(({id}) => !known.scratch.has(id)),
            turbowarp: custom.filter(extension => !address(extension))
        },
        permission,
        sandboxed: permission.filter(extension => !address(extension).startsWith('data:')),
        manifest: turboWarpPlus !== undefined,
        custom: Object.keys(urls).filter(id => !pinned.has(id)).map(id => ({id, uses: uses.get(id) ?? 0}))
    };
}

/**
 * The extensions that cannot go into one exported HTML, or nothing when Export… works. Custom extensions go to the
 * standard Packager, which has none of the editor's own; the editor's export refuses custom ones.
 */
export function exportConflict({blocked, manifest, custom}: ProjectOpenability, isIncluded: (id: string) => boolean = () => false) {
    const included = blocked.turbowarp.filter(({id}) => isIncluded(id));
    return custom.length && (manifest || included.length) ? {custom, included} : undefined;
}

/** The extensions whose blocks do not work in `environment`, or may not: those that run without a sandbox only here. */
export function environmentCauses({blocked, sandboxed}: ProjectOpenability, environment: OtherEnvironment,
    needsNoSandbox: (id: string) => boolean = () => false) {
    const causes = new Map<string, 'problem' | 'caution'>();
    if (environment === 'turbowarp') for (const {id} of sandboxed) if (needsNoSandbox(id)) causes.set(id, 'caution');
    for (const {id} of blocked[environment]) causes.set(id, 'problem');
    return causes;
}

export const blockedEnvironments = ({blocked}: ProjectOpenability): OtherEnvironment[] =>
    (['scratch', 'turbowarp'] as const).filter(environment => blocked[environment].length);

const maxRemembered = 200;
const storageKey = 'tw-plus:project-openability';
type Told = OtherEnvironment[] | 'never';

/** What this browser has already told about each project. It never goes into the project. */
export function createOpenabilityMemory(storage?: Pick<Storage, 'getItem' | 'setItem'>) {
    const entries = new Map<string, Told>();
    const read = () => {
        try {
            const saved: unknown = JSON.parse(storage?.getItem(storageKey) ?? '[]');
            for (const entry of Array.isArray(saved) ? saved : []) {
                if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
                if (entry[1] === 'never' || Array.isArray(entry[1])) entries.set(entry[0], entry[1]);
            }
        } catch { /* Blocked or damaged storage leaves what this page remembers. */ }
    };
    const write = (project: string, told: Told) => {
        // Another tab may have written since; the newest entries stay.
        read();
        entries.delete(project);
        entries.set(project, told);
        for (const key of [...entries.keys()].slice(0, Math.max(0, entries.size - maxRemembered))) entries.delete(key);
        try { storage?.setItem(storageKey, JSON.stringify([...entries])); } catch { /* This page still remembers. */ }
    };
    return {
        /** Whether `environments` has one this project was not reported for, and remembers them as reported. */
        shouldTell(project: string, environments: readonly OtherEnvironment[]) {
            read();
            const told = entries.get(project);
            if (told === 'never' || environments.every(environment => told?.includes(environment))) return false;
            write(project, [...new Set([...told ?? [], ...environments])]);
            return true;
        },
        silence(project: string) { write(project, 'never'); }
    };
}

const environmentNames = (ja: boolean): Record<OtherEnvironment, string> => ja ?
    {scratch: '本家Scratch', turbowarp: '標準のTurboWarp'} : {scratch: 'the official Scratch', turbowarp: 'standard TurboWarp'};

/** After a save that worked: the project is saved, and where it does not open. */
export function showOpenabilityNotice(document: Document, locale: string, environments: readonly OtherEnvironment[],
    {details, silence}: {details(): void; silence(): void}) {
    const ja = locale.startsWith('ja');
    const names = environments.map(environment => environmentNames(ja)[environment]).join(ja ? 'と' : ' or ');
    return showNotice(document, ja ? `保存しました。この作品は、${names}では開けません。` :
        `Saved. This project does not open in ${names}.`, {locale, action: [
        {label: ja ? 'この作品では出さない' : 'Don’t show for this project', run: silence},
        {label: ja ? 'くわしく' : 'Details', run: details}
    ]});
}

/** The body of the dialog that says, for each environment, whether the project opens and why not. */
export function renderOpenabilityView(document: Document, locale: string, openability: ProjectOpenability, close: () => void,
    {nameOf = id => id, changeFormats, runsUnsandboxed = () => false, isIncluded = () => false, marks}: {nameOf?(id: string): string; changeFormats?(): void;
        /** Whether an extension runs without a sandbox in the editor. */
        runsUnsandboxed?(id: string): boolean;
        /** Whether an extension is part of the editor, so that no way of storing it takes it elsewhere. */
        isIncluded?(id: string): boolean;
        /** Marks the blocks that do not work in an environment in the code area, and lists them. */
        marks?: {shown?: OtherEnvironment; show(environment: OtherEnvironment): void; hide(): void}} = {}) {
    const ja = locale.startsWith('ja');
    const label = (jp: string, en: string) => ja ? jp : en;
    const view = document.createElement('div');
    view.dataset.testid = 'project-openability';
    const list = document.createElement('ul');
    list.className = 'tw-project-openability';
    const names = (extensions: readonly UsedExtension[]) => extensions.map(({id, uses}) => label(`${nameOf(id)}（${uses}個）`,
        `${nameOf(id)} (${uses})`)).join(ja ? '、' : ', ');
    const row = (environment: string, name: string, opens: boolean | 'maybe', texts: string[], ...actions: ({label: string; run(): void} | undefined | false)[]) => {
        const item = document.createElement('li');
        item.dataset.environment = environment;
        item.dataset.opens = String(opens);
        const heading = document.createElement('strong');
        heading.textContent = `${name}${label('：', ': ')}${opens === 'maybe' ? label('開けないことがある', 'may not open') :
            opens ? label('開ける', 'opens') : environment === 'html' ? label('書き出せない', 'cannot be exported') : label('開けない', 'does not open')}`;
        item.append(heading);
        for (const text of texts) {
            const line = document.createElement('p');
            line.textContent = text;
            item.append(line);
        }
        for (const action of actions) if (action) {
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = action.label;
            button.onclick = action.run;
            item.append(button);
        }
        list.append(item);
    };
    const {blocked, permission} = openability;
    const risky = openability.sandboxed.filter(({id}) => runsUnsandboxed(id));
    const change = changeFormats && {label: label('格納方式を変える…', 'Change How They Are Stored…'), run: changeFormats};
    const mark = (environment: OtherEnvironment) => marks && (marks.shown === environment ?
        {label: label('ブロックの印を消す', 'Remove the Marks'), run: () => { marks.hide(); close(); }} :
        {label: label('使えないブロックを探す', 'Find These Blocks'), run: () => { close(); marks.show(environment); }});
    row('plus', 'TurboWarp Plus Editor', true, []);
    const included = blocked.turbowarp.filter(({id}) => isIncluded(id));
    const stored = blocked.turbowarp.filter(({id}) => !isIncluded(id));
    // Storing extensions another way opens the project only when none of them is part of the editor.
    const storing = changeFormats && !included.length;
    const includedLine = (where: string) => included.length ? [label(
        `TurboWarp Plus Editor に同梱の機能拡張は、${where}では動きません：${names(included)}。格納方式を変えても開けません。`,
        `Extensions included in TurboWarp Plus Editor do not work in ${where}: ${names(included)}. Storing them another way does not help.`)] : [];
    const conflict = exportConflict(openability, isIncluded);
    row('html', label('書き出したHTML', 'Exported HTML'), !conflict, conflict ? [label(
        `カスタム拡張は、TurboWarp Plus の機能拡張と一緒に書き出せません：${names(conflict.custom)}`,
        `Custom extensions cannot be exported together with TurboWarp Plus extensions: ${names(conflict.custom)}`),
    label('カスタム拡張を作品から外してください。同じ機能拡張が TurboWarp Plus の一覧にあれば、一覧から追加し直すと書き出せます。',
        'Remove the custom extensions from the project. If the same extension is in the TurboWarp Plus list, add it again from the list.')
    ] : [label(
        'エディターを使わない人に渡せます。「ファイル」→「書き出し・公開」→「書き出し…」で作ります。',
        'For people without the editor. Make it with File > Export and Publish > Export….')]);
    row('packager', label('標準のPackagerで作ったHTML', 'HTML from the Standard Packager'), !blocked.turbowarp.length, [
        ...stored.length ? [label(`標準のPackagerが読める形で保存されていない機能拡張のブロックがあります：${names(stored)}`,
            `It has blocks of extensions that are not stored in a form the standard Packager reads: ${names(stored)}`)] : [],
        ...includedLine(label('標準のPackager', 'the standard Packager')),
        ...stored.length && storing ? [label('機能拡張の格納方式を「作品 JSON 内のデータ」に変えて保存すると、開けるようになります。',
            'To make it open there, store these extensions as “Data in the project JSON” and save again.')] : []
    ], stored.length && storing && change);
    row('turbowarp', label('標準のTurboWarp', 'Standard TurboWarp'), blocked.turbowarp.length ? false : risky.length ? 'maybe' : true, blocked.turbowarp.length ? [
        ...stored.length ? [label(`標準のTurboWarpが読める形で保存されていない機能拡張のブロックがあります：${names(stored)}`,
            `It has blocks of extensions that are not stored in a form standard TurboWarp reads: ${names(stored)}`)] : [],
        ...includedLine(label('標準のTurboWarp', 'standard TurboWarp')),
        ...stored.length && storing ? [label('機能拡張の格納方式を「作品 JSON 内のデータ」に変えて保存すると、開けるようになります。',
            'To make it open there, store these extensions as “Data in the project JSON” and save again.')] : []
    ] : risky.length ? [label(
        `標準のTurboWarpは、URLから読み込む機能拡張をサンドボックスの中で動かします。サンドボックスなしが必要な機能拡張だと、作品を開けません：${names(risky)}`,
        `Standard TurboWarp runs extensions with a web address in the sandbox. If one needs to run without it, the project does not open: ${names(risky)}`),
    ...changeFormats ? [label('機能拡張の格納方式を「作品 JSON 内のデータ」に変えて保存すると、開く人が「サンドボックスなし」を選べるようになります。',
        'Store these extensions as “Data in the project JSON” and save again; the person who opens it can then choose to run them without the sandbox.')] : []
    ] : permission.length ? [label(
        `開く人が、機能拡張の実行を許可する必要があります：${names(permission)}。「サンドボックスなし」の許可が必要なものや、一部が動かないものもあります。`,
        `The person who opens it has to allow these extensions: ${names(permission)}. Some also need to run without the sandbox, or work only in part.`)] : [],
    (blocked.turbowarp.length ? storing : risky.length) && change, (blocked.turbowarp.length || risky.length) && mark('turbowarp'));
    row('scratch', label('本家Scratch', 'Official Scratch'), !blocked.scratch.length, blocked.scratch.length ? [label(
        `本家Scratchにない機能拡張のブロックがあります：${names(blocked.scratch)}。開こうとすると、読み込み中のまま進みません。`,
        `It has blocks of extensions the official Scratch does not have: ${names(blocked.scratch)}. Opening it there never finishes loading.`)] : [],
    blocked.scratch.length && mark('scratch'));
    const done = document.createElement('button');
    done.type = 'button';
    done.textContent = label('閉じる', 'Close');
    done.onclick = close;
    view.append(list, dialogActions(document, dialogAction(done, 'cancel')));
    return view;
}
