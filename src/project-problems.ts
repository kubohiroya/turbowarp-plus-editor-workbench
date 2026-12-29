// SPDX-License-Identifier: MPL-2.0
/**
 * The errors and warnings in a project, for the panel that lists them: the notes the code area draws as “!” on blocks,
 * what Named Functions finds in functions without a name, and the scripts the compiler gave up on while the project ran. It only reads the project and the runtime.
 */
import {NOTES_CHANGED, readConversionNotes} from '@kubohiroya/turbowarp-plus-editor-code-views/conversion-notes';
import {searchProject, type ProjectSearchResult, type SearchProject} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search';

export type ProblemLevel = 'error' | 'warning';
type Target = SearchProject['targets'][number];
export interface ProjectProblem {
    level: ProblemLevel;
    target: Target;
    /** The block, as the project search describes it. Without it the problem is only known to be in the sprite. */
    result?: Extract<ProjectSearchResult, {block: unknown}>;
    messages: string[];
}

type CachedBlocks = {_cache?: {compiledScripts?: Map<string, unknown>}};
interface Thread {target?: unknown; topBlock?: string; triedToCompile?: boolean; isCompiled?: boolean}
export type ProblemRuntime = Omit<SearchProject, 'on' | 'removeListener'> & {
    threads?: readonly Thread[];
    on?(event: string, listener: (...args: any[]) => void): unknown;
    removeListener?(event: string, listener: (...args: any[]) => void): unknown;
};
interface CompileError {target: Target; blockId?: string; message: string; compiled: unknown}

/**
 * Notes that an extension offers on the runtime and marks on the blocks by itself, in the form of the Code Views ones.
 * They are not among its `notePorts`, as the code area would draw a second mark.
 */
const ownMarks = Symbol.for('@kubohiroya/turbowarp-named-functions/block-notes/v1');
type Note = {blockId: string; message: string; level?: string};
function readOwnMarks(runtime: ProblemRuntime, target: Target, locale: string): Note[] {
    try {
        const notes = (runtime as {[ownMarks]?: {notes?(targetId: string, locale: string): unknown}})[ownMarks]?.notes?.(target.id, locale);
        return Array.isArray(notes) ? notes.filter(note => typeof note?.blockId === 'string' && typeof note.message === 'string') : [];
    } catch (error) {
        console.warn('The notes of Named Functions could not be read.', error);
        return [];
    }
}

const compiledScripts = (target: Target) => (target.blocks as CachedBlocks)._cache?.compiledScripts;

/**
 * The script being compiled when the runtime reports an error, which names only the sprite. The runtime adds a thread
 * and compiles it at once, so it is the last one; a script that failed before is in the cache and is not compiled again.
 */
function failedScript(runtime: ProblemRuntime, target: Target) {
    const thread = runtime.threads?.at(-1);
    if (!thread?.topBlock || thread.target !== target || !thread.triedToCompile || thread.isCompiled ||
        compiledScripts(target)?.has(thread.topBlock)) return undefined;
    return thread.topBlock;
}

export function watchProjectProblems(runtime: ProblemRuntime, {onChange, onCompileError}: {
    /** The list may be different now. */
    onChange(): void;
    /** A script failed to compile that was not in the list. */
    onCompileError?(): void;
}) {
    const errors = new Map<string, CompileError>();
    /**
     * The runtime compiles a script once and reports its error only then, until the code of the sprite changes. So an
     * error stays for as long as the runtime keeps what it compiled, and not until the green flag is pressed again.
     */
    const prune = () => {
        for (const [key, {target, compiled}] of errors) {
            if (!runtime.targets.includes(target) || compiledScripts(target) !== compiled) errors.delete(key);
        }
    };
    const failed = (reported: Target, error: unknown) => {
        const message = String(error);
        // A comment in the code asks for this, so it is not a mistake. The editor's own notice leaves it out as well.
        if (message.includes('Script explicitly disables compilation')) return;
        // A clone shares the code of its sprite.
        const target = reported.isOriginal ? reported :
            runtime.targets.find(item => item.isOriginal && item.blocks === reported.blocks);
        if (!target) return;
        prune();
        const blockId = failedScript(runtime, reported), key = JSON.stringify([target.id, blockId, message]);
        const known = errors.has(key);
        errors.set(key, {target, blockId, message, compiled: compiledScripts(target)});
        if (known) return;
        onCompileError?.();
        onChange();
    };
    const listeners = {COMPILE_ERROR: failed, PROJECT_CHANGED: onChange, PROJECT_LOADED: onChange, [NOTES_CHANGED]: onChange};
    for (const [event, listener] of Object.entries(listeners)) runtime.on?.(event, listener);

    return {
        hasCompileErrors() {
            prune();
            return errors.size > 0;
        },
        /** The problems by sprite in the order of the project, and in each sprite the errors first. */
        read(messages: Record<string, string>, locale: string): ProjectProblem[] {
            prune();
            const ja = /^ja(?:-|$)/i.test(locale);
            const compileMessage = (message: string) => ja ? `コンパイルできないため、遅い方法で実行します: ${message}` :
                `Cannot be compiled, so it runs in a slower way: ${message}`;
            return runtime.targets.filter(target => target.isOriginal).flatMap(target => {
                const found = new Map<string, {level: ProblemLevel; messages: string[]}>();
                const problems: ProjectProblem[] = [];
                const add = (blockId: string, level: ProblemLevel, message: string) => {
                    const problem = found.get(blockId) ?? {level, messages: []};
                    if (level === 'error') problem.level = level;
                    if (!problem.messages.includes(message)) problem.messages.push(message);
                    found.set(blockId, problem);
                };
                for (const {target: owner, blockId, message} of errors.values()) {
                    if (owner !== target) continue;
                    if (blockId && target.blocks.getBlock(blockId)) add(blockId, 'error', compileMessage(message));
                    else problems.push({level: 'error', target, messages: [compileMessage(message)]});
                }
                for (const {blockId, message, level} of [
                    ...readConversionNotes(runtime, target as never, locale), ...readOwnMarks(runtime, target, locale)
                ]) {
                    add(blockId, level === 'caution' ? 'warning' : 'error', message);
                }
                if (found.size) {
                    // Only this sprite, so that sprites without a problem cost nothing.
                    const project = {...labels(runtime), targets: [target, ...runtime.targets.filter(item => item !== target && item.isStage)]};
                    const texts = new Map([...found].map(([id, {messages}]) => [id, messages.join('\n')]));
                    for (const {results} of searchProject(project, messages, '', ja, undefined, undefined,
                        item => item === target ? texts : new Map())) {
                        for (const result of results) if ('block' in result) {
                            problems.push({target, result: {...result, label: argumentName(result.block) ?? result.label}, ...found.get(result.block.id)!});
                        }
                    }
                }
                return problems.sort((a, b) => Number(a.level !== 'error') - Number(b.level !== 'error'));
            });
        },
        dispose() {
            for (const [event, listener] of Object.entries(listeners)) runtime.removeListener?.(event, listener);
            errors.clear();
        }
    };
}
/** An argument of a custom block shows only its name. It has no text of its own, so the search would give its opcode. */
const argumentName = ({opcode, fields}: {opcode: string; fields?: Record<string, {value?: unknown}>}) =>
    opcode.startsWith('argument_reporter_') ? String(fields?.VALUE?.value ?? '') || undefined : undefined;
const labels = (runtime: ProblemRuntime) => ({getLabelForOpcode: (opcode: string) => runtime.getLabelForOpcode?.(opcode)});
