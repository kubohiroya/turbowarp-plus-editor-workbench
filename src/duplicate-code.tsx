// SPDX-License-Identifier: MPL-2.0
/**
 * Find Duplicate Code: the conditions dialog, the list of duplicates it finds, and the move to each place.
 * The search itself is project-model's `findDuplicateCode`; this module owns the screen, the words and the
 * state of one search per project. The Code menu reaches the dialog through {@link duplicateCodeOpener},
 * which the editor tabs connect for each project as they connect the project search's navigation.
 */
import React from 'react';
import {createPortal} from 'react-dom';
import {PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import {findDuplicateCode, duplicateCodeDefaults, type DuplicateCodeUpdate, type DuplicateGroup,
    type DuplicateStrictness} from '@kubohiroya/turbowarp-plus-editor-project-model/duplicate-code';
import type {SearchProject} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search';
import {activateTargetView, connectionFor} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import {getDocumentWorkspace} from './document-workspace.js';
import {dialogTexts, workbenchDialogClass} from './workbench-dialog.js';

export type DuplicateDisplay = 'dialog' | 'tab';
export type DuplicateConditions = {
    strictness: DuplicateStrictness;
    minBlocks: number;
    /** The whole project, or only the target being edited when the search starts. */
    scope: 'project' | 'target';
    display: DuplicateDisplay;
};
export type DuplicateSearchStatus = 'idle' | 'searching' | 'complete' | 'cancelled' | 'failed';
export type DuplicateSearchState = {
    status: DuplicateSearchStatus;
    conditions?: DuplicateConditions;
    progress: {done: number; total: number};
    groups: DuplicateGroup[];
    /** The project changed after the search started, so the places may have moved. */
    stale: boolean;
};

export const duplicateConditionDefaults: DuplicateConditions = {
    strictness: duplicateCodeDefaults.strictness, minBlocks: duplicateCodeDefaults.minBlocks,
    scope: 'project', display: 'dialog'
};

const text = {
    en: {
        title: 'Find Duplicate Code',
        strictness: 'Match', exact: 'Exact match', renamed: 'Same except names and values', structure: 'Same structure',
        minBlocks: 'Minimum blocks', scope: 'Search in', project: 'Whole project', target: 'Sprite being edited',
        display: 'Show results in', dialog: 'This dialog', tab: 'A tab',
        search: 'Search', searchAgain: 'Search again', cancel: 'Cancel search',
        searching: (done: number, total: number) => `Searching… ${done} of ${total} scripts`,
        progress: 'Search progress',
        complete: (count: number) => count === 1 ? 'Found 1 duplicate.' : `Found ${count} duplicates.`,
        none: 'No duplicate code found.',
        cancelled: (count: number) => `Search stopped partway. Showing the ${count === 1 ? '1 duplicate' : `${count} duplicates`} found so far.`,
        failed: 'The search could not finish.',
        stale: 'The project has changed since this search. Search again for current results.',
        gone: 'That code is no longer there. Search again.',
        results: 'Duplicate code', stage: 'Stage',
        blocks: (count: number) => count === 1 ? '1 block' : `${count} blocks`,
        occurrences: (count: number) => `${count} places`,
        occurrence: (index: number, name: string, block: string) => `Go to place ${index}: ${name}, ${block}`
    },
    ja: {
        title: '重複コードの検索',
        strictness: '一致の厳しさ', exact: '完全一致', renamed: '名前・値の違いを許す', structure: '構造一致',
        minBlocks: '最小ブロック数', scope: '範囲', project: '作品全体', target: '編集中のスプライト',
        display: '結果の表示先', dialog: 'このダイアログ', tab: 'タブ',
        search: '検索', searchAgain: 'もう一度検索', cancel: '検索をやめる',
        searching: (done: number, total: number) => `検索中… ${total} 個のスクリプトのうち ${done} 個`,
        progress: '検索の進み具合',
        complete: (count: number) => `重複が ${count} 件見つかりました。`,
        none: '重複したコードは見つかりませんでした。',
        cancelled: (count: number) => `検索を途中で止めました。それまでに見つかった ${count} 件を示しています。`,
        failed: '検索を最後まで行えませんでした。',
        stale: '検索の後で作品が変わりました。今の結果を見るにはもう一度検索してください。',
        gone: 'そのコードはもうありません。もう一度検索してください。',
        results: '重複コード', stage: 'ステージ',
        blocks: (count: number) => `${count} ブロック`,
        occurrences: (count: number) => `${count} か所`,
        occurrence: (index: number, name: string, block: string) => `${index} か所目へ移動: ${name}、${block}`
    }
};
type Texts = typeof text.en;
const textsFor = (locale: string): Texts => /^ja(?:-|$)/i.test(locale) ? text.ja : text.en;

// ---- Opener: one per project, as project-model connects the replace opener. ----

const openers = new WeakMap<SearchProject, () => void>();

export function connectDuplicateCodeOpener(project: SearchProject, open: () => void) {
    openers.set(project, open);
    return () => {
        if (openers.get(project) === open) openers.delete(project);
    };
}

export function duplicateCodeOpener(project?: SearchProject) {
    return project ? openers.get(project) : undefined;
}

// ---- The remembered place for results. ----

const displayKey = 'tw-plus-duplicate-code-display';
type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): PreferenceStorage | undefined {
    try {
        return typeof window === 'undefined' ? undefined : window.localStorage;
    } catch {
        return undefined;
    }
}

export function readDuplicateDisplay(storage = defaultStorage()): DuplicateDisplay {
    try {
        return storage?.getItem(displayKey) === 'tab' ? 'tab' : 'dialog';
    } catch {
        return 'dialog';
    }
}

export function writeDuplicateDisplay(display: DuplicateDisplay, storage = defaultStorage()) {
    try {
        storage?.setItem(displayKey, display);
    } catch {
        // Without storage the choice lasts until the editor closes.
    }
}

// ---- One search at a time per project. ----

type Find = typeof findDuplicateCode;
export type DuplicateCodeSearch = ReturnType<typeof createDuplicateCodeSearch>;

/**
 * Runs `findDuplicateCode` and keeps what it found. Cancelling keeps the groups found so far; a change to
 * the project marks the result as stale.
 */
export function createDuplicateCodeSearch(project: SearchProject, find: Find = findDuplicateCode) {
    let state: DuplicateSearchState = {status: 'idle', progress: {done: 0, total: 0}, groups: [], stale: false};
    let controller: AbortController | undefined;
    let run = 0;
    const listeners = new Set<() => void>();
    const set = (next: Partial<DuplicateSearchState>) => {
        state = {...state, ...next};
        listeners.forEach(listener => listener());
    };
    const changed = () => {
        if (state.status !== 'idle' && !state.stale) set({stale: true});
    };
    project.on?.('PROJECT_CHANGED', changed);

    const stop = () => {
        controller?.abort();
        controller = undefined;
    };

    return {
        get state() {return state;},
        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => {listeners.delete(listener);};
        },
        start(conditions: DuplicateConditions, editingTargetId?: string) {
            stop();
            const current = ++run;
            const signal = (controller = new AbortController()).signal;
            set({status: 'searching', conditions, progress: {done: 0, total: 0}, groups: [], stale: false});
            const scope = conditions.scope === 'target' ? {targetIds: editingTargetId ? [editingTargetId] : []} : 'project';
            void (async () => {
                try {
                    for await (const update of find(project, {strictness: conditions.strictness,
                        minBlocks: conditions.minBlocks, scope, signal}) as AsyncIterable<DuplicateCodeUpdate>) {
                        if (current !== run || signal.aborted) return;
                        // Each update lists every group so far; groups that larger ones took in are gone from it.
                        set({progress: update.progress, groups: update.groups,
                            status: update.complete ? 'complete' : 'searching'});
                    }
                    if (current === run && state.status === 'searching') {
                        set({status: signal.aborted ? 'cancelled' : 'complete'});
                    }
                } catch {
                    if (current === run && !signal.aborted) set({status: 'failed'});
                } finally {
                    if (current === run) controller = undefined;
                }
            })();
        },
        /** Stops a running search and keeps what it found. */
        cancel() {
            if (state.status !== 'searching') return;
            stop();
            set({status: 'cancelled'});
        },
        dispose() {
            run++;
            stop();
            project.removeListener?.('PROJECT_CHANGED', changed);
            listeners.clear();
        }
    };
}

// ---- Words for a block. ----

type Target = SearchProject['targets'][number];

/** A short reading of a block, from the Scratch messages when they are at hand. */
export function describeBlock(project: SearchProject, target: Target | undefined, blockId: string,
    messages: Record<string, string> = {}): string {
    const block = target?.blocks.getBlock(blockId);
    if (!block) return '';
    const procedure = block.mutation?.proccode;
    if (procedure) return procedure.replace(/%[sbn]/g, '…').replace(/\s+/g, ' ').trim();
    const custom = block.mutation?.blockInfo?.text;
    if (typeof custom === 'string' && custom) return custom.replace(/\[[^\]]*\]/g, '…');
    const key = block.opcode.toUpperCase();
    const alternate = key.replace(/^OPERATOR_/, 'OPERATORS_').replace(/_AS_CLONE$/, 'ASCLONE');
    const label = project.getLabelForOpcode?.(block.opcode)?.label;
    const template = messages[key] ?? messages[alternate] ?? label ?? block.opcode.replace(/_/g, ' ');
    return template.replace(/%\d+/g, '…').replace(/\s+/g, ' ').trim();
}

// ---- The screen. ----

type HostVm = {
    runtime: SearchProject & {getTargetById?(id: string): Target | undefined};
    editingTarget?: {id: string} | null;
};
type ScratchBlocksLike = {
    getMainWorkspace?(): {getBlockById(id: string): {select?(): void} | null} | null;
    Msg?: Record<string, string>;
};
export type DuplicateCodeHostProps = {
    vm: HostVm;
    locale: string;
    getScratchBlocks?(): ScratchBlocksLike | undefined;
    /** Where the choice of dialog or tab is kept. Default `localStorage`. */
    storage?: PreferenceStorage;
    /** Default project-model's `findDuplicateCode`. */
    find?: Find;
};

const tabReference = {providerId: 'tw-plus-duplicate-code', documentId: 'results'};

/** Connects "Find Duplicate Code…" for the project of `vm` and shows the dialog and the results tab. */
export function DuplicateCodeHost({vm, locale, getScratchBlocks, storage, find}: DuplicateCodeHostProps) {
    const project = vm.runtime;
    const search = React.useMemo(() => createDuplicateCodeSearch(project, find), [project, find]);
    const [, setRevision] = React.useState(0);
    const [dialogOpen, setDialogOpen] = React.useState(false);
    const [tabElement, setTabElement] = React.useState<HTMLElement | null>(null);
    const [notice, setNotice] = React.useState<'gone'>();
    const latest = React.useRef({locale, getScratchBlocks});
    latest.current = {locale, getScratchBlocks};

    React.useEffect(() => {
        const unsubscribe = search.subscribe(() => setRevision(value => value + 1));
        return () => {
            unsubscribe();
            search.dispose();
        };
    }, [search]);
    React.useEffect(() => connectDuplicateCodeOpener(project, () => {
        setNotice(undefined);
        setDialogOpen(true);
    }), [project]);

    const texts = textsFor(locale);
    const openTab = () => getDocumentWorkspace(vm).open({
        reference: tabReference, filename: texts.title, title: textsFor(latest.current.locale).title,
        transient: true, area: 'tw-plus-duplicate-code',
        mount(element, close) {
            setTabElement(element);
            return {
                requestClose: close,
                dispose() {
                    setTabElement(current => current === element ? null : current);
                    search.cancel();
                }
            };
        }
    });

    const start = (conditions: DuplicateConditions) => {
        writeDuplicateDisplay(conditions.display, storage);
        setNotice(undefined);
        search.start(conditions, vm.editingTarget?.id);
        if (conditions.display === 'tab' && openTab()) setDialogOpen(false);
    };

    const reveal = (targetId: string, blockId: string) => {
        const navigation = connectionFor(project).navigation;
        const target = navigation?.getTarget(targetId) ?? project.targets.find(item => item.id === targetId);
        if (!navigation || !target?.blocks.getBlock(blockId)) {
            setNotice('gone');
            return false;
        }
        const moved = activateTargetView(navigation, targetId, 0);
        if (!moved) return false;
        setNotice(undefined);
        const show = () => {
            if (navigation.getEditingTarget()?.id !== targetId || !target.blocks.getBlock(blockId)) return;
            navigation.centerBlock(blockId);
            latest.current.getScratchBlocks?.()?.getMainWorkspace?.()?.getBlockById(blockId)?.select?.();
        };
        // The code area loads the target's workspace on the next frame.
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(show);
        else show();
        return true;
    };

    const panel = (place: PanelProps['place']) => <DuplicateCodePanel {...{search, texts, place, notice,
        project, getMessages: () => latest.current.getScratchBlocks?.()?.Msg ?? {}}}
        initial={search.state.conditions ?? {...duplicateConditionDefaults, display: readDuplicateDisplay(storage)}}
        onSearch={start}
        onReveal={(targetId, blockId) => {
            if (!reveal(targetId, blockId) || place !== 'dialog') return;
            setDialogOpen(false);
        }} />;
    const showResultsInDialog = !tabElement || search.state.conditions?.display !== 'tab';

    return <>
        {dialogOpen && createPortal(<PlusDialogFrame title={texts.title} closeLabel={dialogTexts(locale).close}
            className={`${workbenchDialogClass} tw-duplicate-code-dialog`} size="medium"
            onRequestClose={() => {
                // Closing the dialog ends a search that shows its results there; a tab keeps its own.
                if (showResultsInDialog) search.cancel();
                setDialogOpen(false);
            }}>
            {panel(showResultsInDialog ? 'dialog' : 'conditions')}
        </PlusDialogFrame>, document.body)}
        {tabElement && createPortal(panel('tab'), tabElement)}
    </>;
}

type PanelProps = {
    search: DuplicateCodeSearch;
    texts: Texts;
    /** `conditions` shows the form alone, while the results are in a tab. */
    place: DuplicateDisplay | 'conditions';
    notice?: 'gone';
    project: SearchProject & {getTargetById?(id: string): Target | undefined};
    getMessages(): Record<string, string>;
    initial: DuplicateConditions;
    onSearch(conditions: DuplicateConditions): void;
    onReveal(targetId: string, blockId: string): void;
};

const strictnessChoices: DuplicateStrictness[] = ['structure', 'renamed', 'exact'];

function DuplicateCodePanel({search, texts, place, notice, project, getMessages, initial, onSearch, onReveal}: PanelProps) {
    const [conditions, setConditions] = React.useState(initial);
    const {state} = search;
    const searching = state.status === 'searching';
    const update = (next: Partial<DuplicateConditions>) => setConditions(value => ({...value, ...next}));
    const targetOf = (id: string) => project.getTargetById?.(id) ?? project.targets.find(target => target.id === id);
    const nameOf = (id: string) => {
        const target = targetOf(id);
        return !target ? '' : target.isStage ? texts.stage : target.getName();
    };
    const messages = getMessages();
    const idPrefix = `tw-duplicate-code-${place}`;
    const showResults = place !== 'conditions' && state.status !== 'idle';

    return <div className="tw-duplicate-code" data-place={place}>
        <form className="tw-duplicate-code__conditions" onSubmit={event => {
            event.preventDefault();
            const minBlocks = Math.max(1, Math.floor(Number(conditions.minBlocks) || duplicateCodeDefaults.minBlocks));
            onSearch({...conditions, minBlocks, display: place === 'tab' ? 'tab' : conditions.display});
        }}>
            <label>
                <span>{texts.strictness}</span>
                <select value={conditions.strictness}
                    onChange={event => update({strictness: event.currentTarget.value as DuplicateStrictness})}>
                    {strictnessChoices.map(choice => <option key={choice} value={choice}>{texts[choice]}</option>)}
                </select>
            </label>
            <label>
                <span>{texts.minBlocks}</span>
                <input type="number" min={1} step={1} required value={conditions.minBlocks}
                    onChange={event => update({minBlocks: event.currentTarget.valueAsNumber})} />
            </label>
            <fieldset>
                <legend>{texts.scope}</legend>
                {(['project', 'target'] as const).map(scope => <label key={scope}>
                    <input type="radio" name={`${idPrefix}-scope`} checked={conditions.scope === scope}
                        onChange={() => update({scope})} />
                    {texts[scope]}
                </label>)}
            </fieldset>
            {place !== 'tab' && <fieldset>
                <legend>{texts.display}</legend>
                {(['dialog', 'tab'] as const).map(display => <label key={display}>
                    <input type="radio" name={`${idPrefix}-display`} checked={conditions.display === display}
                        onChange={() => update({display})} />
                    {texts[display]}
                </label>)}
            </fieldset>}
            <div className="tw-duplicate-code__buttons tw-plus-dialog-actions">
                {searching && <button type="button" data-dialog-action="cancel" onClick={() => search.cancel()}>{texts.cancel}</button>}
                <button type="submit" data-dialog-action="confirm" data-initial-focus="">
                    {state.status === 'idle' ? texts.search : texts.searchAgain}
                </button>
            </div>
        </form>
        {showResults && <div className="tw-duplicate-code__status" role="status">
            {searching ? <>
                <progress aria-label={texts.progress} max={Math.max(1, state.progress.total)}
                    value={state.progress.done} />
                <span>{texts.searching(state.progress.done, state.progress.total)}</span>
            </> : <span>{state.status === 'cancelled' ? texts.cancelled(state.groups.length) :
                state.status === 'failed' ? texts.failed :
                    state.groups.length ? texts.complete(state.groups.length) : texts.none}</span>}
        </div>}
        {showResults && state.stale && <p className="tw-duplicate-code__notice" data-kind="stale">{texts.stale}</p>}
        {notice && <p className="tw-duplicate-code__notice" data-kind={notice} role="alert">{texts[notice]}</p>}
        {showResults && state.groups.length > 0 && <ol className="tw-duplicate-code__results" aria-label={texts.results}
            data-partial={state.status === 'cancelled' ? '' : undefined} data-stale={state.stale ? '' : undefined}>
            {state.groups.map(group => {
                const first = group.occurrences[0];
                const names = [...new Set(group.occurrences.map(occurrence => nameOf(occurrence.targetId)))];
                const firstBlock = describeBlock(project, targetOf(first.targetId), first.topBlockId, messages);
                return <li key={group.id} className="tw-duplicate-code__group" data-group={group.id}>
                    <div className="tw-duplicate-code__summary">
                        <span className="tw-duplicate-code__targets">{names.join(', ')}</span>
                        <span className="tw-duplicate-code__block">{firstBlock}</span>
                        <span className="tw-duplicate-code__count">{texts.blocks(group.blockCount)}</span>
                        <span className="tw-duplicate-code__count">{texts.occurrences(group.occurrences.length)}</span>
                    </div>
                    <ol className="tw-duplicate-code__places">
                        {group.occurrences.map((occurrence, index) => {
                            const name = nameOf(occurrence.targetId);
                            const block = describeBlock(project, targetOf(occurrence.targetId), occurrence.topBlockId, messages);
                            return <li key={`${occurrence.targetId}:${occurrence.topBlockId}`}>
                                <button type="button" aria-label={texts.occurrence(index + 1, name, block)}
                                    onClick={() => onReveal(occurrence.targetId, occurrence.topBlockId)}>
                                    <span>{name}</span><span>{block}</span>
                                </button>
                            </li>;
                        })}
                    </ol>
                </li>;
            })}
        </ol>}
    </div>;
}
