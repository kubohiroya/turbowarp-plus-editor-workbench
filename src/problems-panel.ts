// SPDX-License-Identifier: MPL-2.0
/**
 * The errors and warnings of the project as a panel: in the drawer, in a tab or in a separate window. Choosing one shows
 * its block in the code area. The marks on the blocks and the reasons come from others; see `project-problems.ts`.
 */
import {activateTargetView, connectionFor} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import {createPanelHost, type PanelPopup, type Presentation} from './panel-host.ts';
import {panelViews} from './panel-icons.ts';
import {markPanelUnread, registerPanel} from './panel-registry.ts';
import {watchProjectProblems, type ProblemLevel, type ProblemRuntime, type ProjectProblem} from './project-problems.ts';
import {trackSearchMatches} from './project-search-box.tsx';

export interface ProblemsPanelOptions {
    popup?: PanelPopup;
    decorate?(doc: Document): (() => void) | void;
    getLocale(): string;
    /** The names of the blocks, the `Msg` of Scratch Blocks. */
    getMessages(): Record<string, string>;
}

const id = 'problems';
const pageSize = 100;
/** Editing reports each change, and a large project takes a moment to read. */
const settle = 200;

const css = `
.tw-problems{flex:1;min-height:0;display:flex;flex-direction:column}
.tw-problems__filters{display:flex;flex-wrap:wrap;gap:6px;padding:8px;border-bottom:1px solid light-dark(#cdd6e1,#555)}
.tw-problems button{font:inherit;color:inherit;cursor:pointer}
.tw-problems button:focus-visible{outline:2px solid #227eb0;outline-offset:-2px}
.tw-problems :is(.tw-problems__filters button,.tw-problems__more){display:inline-flex;align-items:center;gap:6px;padding:4px 10px;
    border:1px solid light-dark(#8a99ab,#777);border-radius:14px;background:transparent}
.tw-problems .tw-problems__filters button[aria-pressed=true]{background:light-dark(#e1effc,#3a4552);font-weight:600}
.tw-problems__list{flex:1;min-height:0;overflow:auto;padding-bottom:8px}
.tw-problems h3{margin:0;padding:10px 8px 4px;font-size:13px}
.tw-problems ul{margin:0;padding:0;list-style:none}
.tw-problems__item{display:grid;grid-template-columns:18px minmax(0,1fr);gap:2px 8px;width:100%;padding:8px;border:0;
    background:transparent;text-align:start;box-sizing:border-box}
.tw-problems button.tw-problems__item:hover{background:light-dark(#eaf2fb,#333d48)}
.tw-problems button.tw-problems__item[data-current]{background:light-dark(#fff4cc,#4a4320)}
.tw-problems__item strong{font-weight:600;overflow-wrap:anywhere}
.tw-problems__item>span:last-child{grid-column:2;color:light-dark(#4d6078,#b4bdc8);white-space:pre-line;overflow-wrap:anywhere}
.tw-problems__mark{flex:none;width:16px;height:16px;border-radius:50%;box-sizing:border-box;border:2px solid light-dark(#b3261e,#f2867f);
    font:bold 11px/12px system-ui;text-align:center;color:light-dark(#b3261e,#f2867f)}
.tw-problems__mark[data-level=error]{background:#b3261e;border-color:#b3261e;color:#fff}
.tw-problems__empty{margin:0;padding:16px 12px;color:light-dark(#4d6078,#b4bdc8)}
.tw-problems__more{margin:8px}`;

const texts = (ja: boolean) => ja ? {
    error: 'エラー', warning: '警告', stage: 'ステージ', show: '表示する種類', script: 'スクリプト（場所は不明）',
    none: 'エラー・警告はありません。',
    hint: 'ブロックに付いた「!」や「⚠」と、作品の実行中に見つかったコンパイルエラーを、ここに並べます。',
    filtered: '選んだ種類のものはありません。', more: (count: number) => `さらに表示（残り${count}件）`,
    gone: 'このブロックを表示できませんでした。'
} : {
    error: 'Errors', warning: 'Warnings', stage: 'Stage', show: 'Kinds to show', script: 'A script (place unknown)',
    none: 'There are no errors or warnings.',
    hint: 'The blocks marked “!” or “⚠” and the compile errors found while the project runs are listed here.',
    filtered: 'There are none of the chosen kind.', more: (count: number) => `Show more (${count} left)`,
    gone: 'This block could not be shown.'
};

export function connectProblemsPanel(vm: {runtime: ProblemRuntime}, doc: Document, {popup, decorate, getLocale, getMessages}: ProblemsPanelOptions) {
    const {runtime} = vm, win = doc.defaultView!;
    const japanese = () => /^ja(?:-|$)/i.test(getLocale());
    const content = doc.createElement('div');
    content.className = 'tw-problems';
    const style = doc.createElement('style');
    style.textContent = css;
    const filters = doc.createElement('div'), status = doc.createElement('div'), list = doc.createElement('div');
    filters.className = 'tw-problems__filters';
    filters.setAttribute('role', 'group');
    status.setAttribute('role', 'status');
    list.className = 'tw-problems__list';
    content.append(style, filters, status, list);

    const hidden = new Set<ProblemLevel>();
    let limit = pageSize;
    /** The block shown last, and what takes its marks away from the code area. */
    let current: string | undefined;
    let unmark: (() => void) | undefined;
    let frame: number | undefined, timer: number | undefined;
    const clearMarks = () => {
        if (frame !== undefined) win.cancelAnimationFrame(frame);
        frame = undefined;
        unmark?.();
        unmark = undefined;
    };
    const keyOf = ({target, result, messages}: ProjectProblem) => JSON.stringify([target.id, result?.block.id ?? messages[0]]);

    const reveal = (problem: ProjectProblem, problems: readonly ProjectProblem[]) => {
        const {target, result} = problem, {navigation} = connectionFor(runtime as never);
        clearMarks();
        const block = result?.block;
        if (!navigation || navigation.getTarget(target.id) !== target || (block && target.blocks.getBlock(block.id) !== block) ||
            !activateTargetView(navigation, target.id, 0)) return false;
        // The code area loads the blocks of the sprite before the next frame.
        if (result) frame = win.requestAnimationFrame(() => {
            frame = undefined;
            if (navigation.getEditingTarget() !== target || target.blocks.getBlock(result.block.id) !== result.block) return;
            navigation.centerBlock(result.block.id);
            unmark = trackSearchMatches(navigation, result, problems.flatMap(item => item.result ?? []), clearMarks);
        });
        return true;
    };

    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
        const node = content.ownerDocument.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    };
    const mark = (level: ProblemLevel, label?: string) => {
        const node = make('span', 'tw-problems__mark', '!');
        node.dataset.level = level;
        // A filter says its level next to the mark.
        if (label) {
            node.setAttribute('role', 'img');
            node.setAttribute('aria-label', label);
        } else node.setAttribute('aria-hidden', 'true');
        return node;
    };

    function draw() {
        const text = texts(japanese()), problems = watch.read(getMessages(), getLocale());
        const active = content.ownerDocument.activeElement as HTMLElement | null;
        const focused = active && content.contains(active) ? active.dataset.key : undefined;
        const {scrollTop} = list;
        status.className = '';
        status.textContent = '';
        filters.hidden = !problems.length;
        filters.style.display = problems.length ? '' : 'none';
        filters.setAttribute('aria-label', text.show);
        filters.replaceChildren(...(['error', 'warning'] as const).map(level => {
            const button = make('button');
            button.type = 'button';
            button.dataset.key = level;
            button.setAttribute('aria-pressed', String(!hidden.has(level)));
            button.append(mark(level), `${text[level]} ${problems.filter(problem => problem.level === level).length}`);
            button.onclick = () => {
                if (!hidden.delete(level)) hidden.add(level);
                limit = pageSize;
                draw();
            };
            return button;
        }));
        const chosen = problems.filter(problem => !hidden.has(problem.level));
        const nodes: HTMLElement[] = [];
        if (!problems.length) nodes.push(make('p', 'tw-problems__empty', `${text.none}\n${text.hint}`));
        else if (!chosen.length) nodes.push(make('p', 'tw-problems__empty', text.filtered));
        if (nodes[0]) nodes[0].style.whiteSpace = 'pre-line';
        let owner: ProjectProblem['target'] | undefined, items: HTMLElement | undefined;
        for (const problem of chosen.slice(0, limit)) {
            const {target, result, level, messages} = problem, key = keyOf(problem);
            if (target !== owner) {
                owner = target;
                items = make('ul');
                nodes.push(make('h3', undefined, target.isStage ? text.stage : target.getName()), items);
            }
            const button = make('button', 'tw-problems__item');
            button.type = 'button';
            button.dataset.key = key;
            if (key === current) button.dataset.current = '';
            button.append(mark(level, text[level]), make('strong', undefined, result?.label ?? text.script), make('span', undefined, messages.join('\n')));
            button.onclick = () => {
                const shown = reveal(problem, chosen);
                current = shown ? key : undefined;
                for (const item of list.querySelectorAll<HTMLElement>('.tw-problems__item')) {
                    item.toggleAttribute('data-current', item.dataset.key === current);
                }
                status.className = shown ? '' : 'tw-problems__empty';
                status.textContent = shown ? '' : text.gone;
            };
            const row = make('li');
            row.append(button);
            items!.append(row);
        }
        if (chosen.length > limit) {
            const more = make('button', 'tw-problems__more', text.more(chosen.length - limit));
            more.type = 'button';
            more.dataset.key = 'more';
            more.onclick = () => {
                limit += pageSize;
                draw();
            };
            nodes.push(more);
        }
        list.replaceChildren(...nodes);
        list.scrollTop = scrollTop;
        if (focused) [...content.querySelectorAll<HTMLElement>('[data-key]')].find(node => node.dataset.key === focused)?.focus({preventScroll: true});
    }

    let host: ReturnType<ReturnType<typeof createPanelHost>> | undefined;
    const visible = () => Boolean(host?.mode());
    const update = () => {
        if (timer !== undefined) return;
        timer = win.setTimeout(() => {
            timer = undefined;
            if (visible()) draw();
            else if (!watch.hasCompileErrors()) markPanelUnread(vm, id, false);
        }, settle);
    };
    const watch = watchProjectProblems(runtime, {
        onChange: update,
        onCompileError() {if (!visible()) markPanelUnread(vm, id, true);}
    });
    const show = (mode?: Presentation) => {
        const ja = japanese();
        host ??= createPanelHost(vm, doc, popup)({id, title: panelViews[id][ja ? 'ja' : 'en'], content, japanese: ja,
            avoidStage: true, sheet: 'low', decorate, onClose: clearMarks, onChange() {
                if (!visible()) return clearMarks();
                markPanelUnread(vm, id, false);
                draw();
            }});
        host.show(mode);
    };
    const unregister = registerPanel(vm, {
        id, order: 25, label: ja => panelViews[id][ja ? 'ja' : 'en'], icon: panelViews[id].icon,
        mode: () => host?.mode() ?? null, show, hide: () => host?.close()
    });
    return {show, dispose() {
        if (timer !== undefined) win.clearTimeout(timer);
        watch.dispose();
        unregister();
        clearMarks();
        markPanelUnread(vm, id, false);
        host?.dispose();
    }};
}
