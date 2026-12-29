// SPDX-License-Identifier: MPL-2.0
/**
 * Marks the blocks that do not work in another environment (turbowarp-plus-editor#1360). The person picks the
 * environment, since for the official Scratch every block of an extension would have a mark. The code area draws the
 * marks and the search lists the blocks; both read them from the runtime.
 */
import {NOTES_CHANGED, notePorts, readConversionNotes, type ConversionNote, type NoteReason}
    from '@kubohiroya/turbowarp-plus-editor-code-views/conversion-notes';
import {environmentCauses, extensionOf, type OtherEnvironment, type ProjectOpenability} from './project-openability.js';

export interface NotedRuntime {
    getTargetById?(id: string): {blocks: {_blocks: Record<string, {opcode?: unknown; shadow?: boolean} | undefined>}} | undefined;
    emit?(event: string): unknown;
    _blockInfo?: readonly {id: string; name: unknown}[];
}
interface Shown {environment: OtherEnvironment; causes: ReadonlyMap<string, 'problem' | 'caution'>}
const shown = new WeakMap<object, Shown>();

/** The name of an extension as the palette shows it. */
export const extensionName = (runtime: NotedRuntime | undefined, id: string) => {
    const name = runtime?._blockInfo?.find(info => info.id === id)?.name;
    return typeof name === 'string' ? name : id;
};
/** Whether an extension runs without a sandbox here. Then it may need to do so elsewhere as well. */
export const runsUnsandboxed = (runtime: object | undefined, id: string) =>
    Boolean((runtime as Record<string, unknown> | undefined)?.[`ext_${id}`]);

const messages: Record<OtherEnvironment, Record<'problem' | 'caution',
    (name: string, ja: boolean) => string>> = {
    turbowarp: {
        problem: (name, ja) => ja ? `標準のTurboWarpでは使えません。機能拡張「${name}」が、標準のTurboWarpの読める形で保存されていません。` :
            `Does not work in standard TurboWarp: the extension “${name}” is not stored in a form it reads.`,
        caution: (name, ja) => ja ? `標準のTurboWarpでは使えないことがあります。機能拡張「${name}」はURLから読み込まれ、サンドボックスの中で動きます。` :
            `May not work in standard TurboWarp: the extension “${name}” is loaded from a URL and runs in the sandbox there.`
    },
    scratch: {
        problem: (name, ja) => ja ? `本家Scratchでは使えません。機能拡張「${name}」が、本家Scratchにありません。` :
            `Does not work in the official Scratch, which does not have the extension “${name}”.`,
        caution: name => name
    }
};

export const shownEnvironment = (runtime: object) => shown.get(runtime)?.environment;

/** Marks the blocks that do not work in `environment`, or none without one. */
export function showEnvironmentNotes(runtime: NotedRuntime, environment?: OtherEnvironment, openability?: ProjectOpenability) {
    const causes = environment && openability && environmentCauses(openability, environment, id => runsUnsandboxed(runtime, id));
    if (environment && causes?.size) shown.set(runtime, {environment, causes});
    else if (!shown.delete(runtime)) return;
    const ports = runtime as Record<symbol, unknown>;
    if (shown.has(runtime)) {
        ports[notePorts.environment] = {notes: (targetId: string, locale: string): ConversionNote[] => {
            const current = shown.get(runtime);
            const ja = /^ja(?:-|$)/i.test(locale);
            return !current ? [] : Object.entries(runtime.getTargetById?.(targetId)?.blocks._blocks ?? {}).flatMap(([blockId, block]) => {
                const id = block && !block.shadow ? extensionOf(block.opcode) : undefined;
                const level = id && current.causes.get(id);
                return level ? [{blockId, level, message: messages[current.environment][level](extensionName(runtime, id), ja)}] : [];
            });
        }};
    } else delete ports[notePorts.environment];
    runtime.emit?.(NOTES_CHANGED);
}
/** After the project was saved or looked at again: an extension may be stored in another form now. */
export function refreshEnvironmentNotes(runtime: NotedRuntime | undefined, openability: ProjectOpenability) {
    const current = runtime && shown.get(runtime);
    if (current) showEnvironmentNotes(runtime, current.environment, openability);
}

export interface NotedTarget {id: string; isOriginal?: boolean; blocks: object}
/**
 * The notes of one reason on the blocks of a sprite, by block, as the search lists them. All notes about an environment
 * say the same but for the extension, so its name is enough there.
 */
export const notesOf = (runtime: object, target: NotedTarget, locale: string, reason: NoteReason) => {
    const notes = new Map<string, string>();
    const names = reason === 'environment' && shown.has(runtime);
    for (const {blockId, message} of readConversionNotes(runtime, target as never, locale, [reason])) {
        const id = names ? extensionOf((target.blocks as {_blocks?: Record<string, {opcode?: unknown}>})._blocks?.[blockId]?.opcode) : undefined;
        if (id) {
            notes.set(blockId, extensionName(runtime, id));
            continue;
        }
        const before = notes.get(blockId);
        notes.set(blockId, before ? `${before}\n${message}` : message);
    }
    return notes;
};
export const noteLabel = (runtime: object, reason: NoteReason, ja: boolean) =>
    reason === 'conversion' ? ja ? '計算用に変換できないブロック' : 'Blocks that cannot be converted for computing' :
        shownEnvironment(runtime) === 'scratch' ? ja ? '本家Scratchで使えないブロック' : 'Blocks that do not work in the official Scratch' :
            ja ? '標準のTurboWarpで使えないブロック' : 'Blocks that may not work in standard TurboWarp';
export {NOTES_CHANGED, type NoteReason};
