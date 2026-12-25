// SPDX-License-Identifier: MPL-2.0
/**
 * The variable panel: the variables and lists the user picked, with their values as the project runs. It takes the
 * place of the monitors that cover the stage, and opens in the drawer, a tab or a separate window.
 *
 * The choice is saved in the project (`project-screen-state`), so a lesson can open with its variables listed. A
 * variable is remembered by its sprite and its id, since a duplicated sprite keeps the ids of its variables.
 */
import {createPanelHost, showPanelNotice, type PanelPopup, type Presentation} from './panel-host.ts';
import {variablesIcon} from './panel-icons.ts';
import {registerPanel} from './panel-registry.ts';
import type {ProjectScreenState} from './project-screen-state.ts';

interface Variable {id: string; name: string; type: string; value: unknown}
interface Target {
    id: string;
    isStage: boolean;
    isOriginal?: boolean;
    getName(): string;
    variables: Record<string, Variable>;
}
interface VM {
    runtime: {
        targets: Target[];
        getTargetById(id: string): Target | undefined;
        emitProjectChanged?(): void;
    };
}

export interface VariablePanelOptions {
    popup?: PanelPopup;
    decorate?(doc: Document): (() => void) | void;
    getLocale(): string;
    /** Where the choice is saved. Without it the choice lasts until the page closes. */
    screenState?: Pick<ProjectScreenState, 'register'>;
}

export interface VariablePanel {
    isShown(targetId: string, variableId: string): boolean;
    setShown(targetId: string, variableId: string, shown: boolean): void;
    show(mode?: Presentation): void;
    /** Called when the choice of variables changes. */
    subscribe(listener: () => void): () => void;
    dispose(): void;
}

const panels = new WeakMap<object, VariablePanel>();
export const variablePanel = (vm: object) => panels.get(vm);

const rowHeight = 24;
/** The longest text of one value that is drawn. */
const maxText = 2000;
/** On narrower screens the drawer covers the list of variables, so checking one does not open it. */
const wideScreen = 760;
const slice = 'variablePanel';

/** A value as the stage monitors write it. */
export function formatValue(value: unknown): string {
    const text = typeof value === 'number' ? String(Number(value.toFixed(6))) : String(value ?? '');
    return text.length > maxText ? text.slice(0, maxText) + '…' : text;
}

const text = (ja: boolean) => ja ? {
    title: '変数一覧', stage: 'ステージ（すべてのスプライト用）', remove: (name: string) => `「${name}」をパネルから外す`,
    items: (count: number) => `${count}個`, noItems: '（空）',
    empty: 'まだ変数が選ばれていません。スプライトやステージの「変数」で、[x] の列にチェックを付けると、ここに値が表示されます。',
    added: '変数パネルに追加しました。メニューバーの「パネル」→「変数」で開けます。'
} : {
    title: 'Variable list', stage: 'Stage (for all sprites)', remove: (name: string) => `Remove ${name} from the panel`,
    items: (count: number) => count === 1 ? '1 item' : `${count} items`, noItems: '(empty)',
    empty: 'No variables are chosen yet. Check the [x] column in the variables of a sprite or the stage to show its value here.',
    added: 'Added to the variable panel. Open it from Panels → Variables in the menu bar.'
};

const css = `
.tw-variable-panel{flex:1;min-height:0;overflow:auto;padding:8px 12px 16px;background:white;color:#233853;font:14px/1.4 system-ui,sans-serif}
.tw-variable-panel h3{margin:12px 0 4px;font-size:13px;color:#4d6078}
.tw-variable-panel h3:first-child{margin-top:4px}
.tw-variable-panel__empty{color:#4d6078}
.tw-variable-panel__row{display:flex;align-items:flex-start;gap:8px;padding:5px 0;border-top:1px solid #e3e9f0}
.tw-variable-panel__name{flex:0 1 auto;min-width:5em;max-width:50%;font-weight:600;overflow-wrap:anywhere}
.tw-variable-panel__value{margin-inline-start:auto;min-width:2.5em;max-width:60%;padding:1px 8px;border-radius:4px;background:#ff8c1a;
    color:#231000;font-weight:600;text-align:center;overflow-wrap:anywhere;white-space:pre-wrap;font-variant-numeric:tabular-nums}
.tw-variable-panel__value:empty::before{content:"\\00a0"}
.tw-variable-panel__count{margin-inline-start:auto;color:#4d6078}
.tw-variable-panel__row button{flex:none;width:24px;height:24px;margin:0;padding:0;border:0;border-radius:4px;background:transparent;
    color:#4d6078;font-size:16px;line-height:1;cursor:pointer}
.tw-variable-panel__row button:is(:hover,:focus-visible){background:#e1effc;color:#233853}
.tw-variable-panel__list{position:relative;max-height:${rowHeight * 10}px;margin:0 0 8px;overflow:auto;border:1px solid #cdd6e1;border-radius:4px}
.tw-variable-panel__item{position:absolute;inset-inline:0;display:flex;gap:8px;height:${rowHeight}px;line-height:${rowHeight}px;padding:0 8px;box-sizing:border-box}
.tw-variable-panel__item span:first-child{flex:none;min-width:2em;color:#4d6078;text-align:end;font-variant-numeric:tabular-nums}
.tw-variable-panel__item span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:pre}
.tw-variable-panel__item:nth-child(even){background:#fff4e8}`;

interface Row {update(variable: Variable): void; node: HTMLElement}

/** The rows of one list, drawing only the items in sight, since a list can hold 200,000 of them. */
function createList(doc: Document, empty: string) {
    const node = doc.createElement('div');
    node.className = 'tw-variable-panel__list';
    node.tabIndex = 0;
    const space = doc.createElement('div');
    node.append(space);
    let items: readonly unknown[] = [];
    let drawn = '';
    const draw = () => {
        const first = Math.max(0, Math.floor(node.scrollTop / rowHeight) - 2);
        const visible = items.slice(first, first + 15).map(formatValue);
        const key = JSON.stringify([first, items.length, visible]);
        if (key === drawn) return;
        drawn = key;
        space.style.height = Math.max(1, items.length) * rowHeight + 'px';
        space.replaceChildren(...(items.length ? visible : [empty]).map((value, index) => {
            const item = node.ownerDocument.createElement('div');
            item.className = 'tw-variable-panel__item';
            item.style.top = (first + index) * rowHeight + 'px';
            const number = node.ownerDocument.createElement('span');
            number.textContent = items.length ? String(first + index + 1) : '';
            const content = node.ownerDocument.createElement('span');
            content.textContent = value;
            item.append(number, content);
            return item;
        }));
    };
    node.addEventListener('scroll', draw);
    return {node, update(next: readonly unknown[]) {items = next; draw();}};
}

export function connectVariablePanel(vm: VM, doc: Document, {popup, decorate, getLocale, screenState}: VariablePanelOptions) {
    const {runtime} = vm;
    /** The chosen variable ids by target id, in the order they were chosen. */
    const chosen = new Map<string, Set<string>>();
    const listeners = new Set<() => void>();
    const ja = () => /^ja(?:-|$)/i.test(getLocale());
    const content = doc.createElement('div');
    content.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
    const style = doc.createElement('style');
    style.textContent = css;
    const view = doc.createElement('div');
    view.className = 'tw-variable-panel';
    content.append(style, view);

    /** The chosen variables that still exist, the stage's first. */
    const groups = () => runtime.targets.filter(target => target.isOriginal !== false && chosen.has(target.id))
        .sort((a, b) => Number(b.isStage) - Number(a.isStage))
        .map(target => ({target, variables: [...chosen.get(target.id)!].flatMap(id => {
            const variable = target.variables[id];
            return variable && (variable.type === '' || variable.type === 'list') ? [variable] : [];
        })}))
        .filter(group => group.variables.length);

    let drawn: string | undefined;
    let rows = new Map<string, Row>();
    const createRow = (target: Target, variable: Variable): Row => {
        const labels = text(ja());
        const node = doc.createElement('div');
        node.dataset.variableId = variable.id;
        const line = doc.createElement('div');
        line.className = 'tw-variable-panel__row';
        const name = doc.createElement('span');
        name.className = 'tw-variable-panel__name';
        name.textContent = variable.name;
        const value = doc.createElement('span');
        const isList = variable.type === 'list';
        value.className = isList ? 'tw-variable-panel__count' : 'tw-variable-panel__value';
        const remove = doc.createElement('button');
        remove.type = 'button';
        remove.textContent = '×';
        remove.title = labels.remove(variable.name);
        remove.setAttribute('aria-label', remove.title);
        remove.onclick = () => panel.setShown(target.id, variable.id, false);
        line.append(name, value, remove);
        node.append(line);
        const list = isList ? createList(doc, labels.noItems) : undefined;
        if (list) {
            list.node.setAttribute('aria-label', variable.name);
            node.append(list.node);
        }
        return {node, update(current) {
            const items = Array.isArray(current.value) ? current.value : [];
            const next = list ? labels.items(items.length) : formatValue(current.value);
            if (value.textContent !== next) value.textContent = next;
            list?.update(items);
        }};
    };
    const refresh = () => {
        const current = groups();
        const key = JSON.stringify([ja(), current.map(({target, variables}) =>
            [target.id, target.getName(), variables.map(({id, name, type}) => [id, name, type])])]);
        if (key !== drawn) {
            drawn = key;
            rows = new Map();
            const labels = text(ja());
            const nodes: HTMLElement[] = [];
            for (const {target, variables} of current) {
                const heading = doc.createElement('h3');
                heading.textContent = target.isStage ? labels.stage : target.getName();
                nodes.push(heading);
                for (const variable of variables) {
                    const row = createRow(target, variable);
                    rows.set(target.id + '\0' + variable.id, row);
                    nodes.push(row.node);
                }
            }
            if (!nodes.length) {
                const empty = doc.createElement('p');
                empty.className = 'tw-variable-panel__empty';
                empty.textContent = labels.empty;
                nodes.push(empty);
            }
            view.replaceChildren(...nodes);
        }
        for (const {target, variables} of current) {
            for (const variable of variables) rows.get(target.id + '\0' + variable.id)?.update(variable);
        }
    };

    // Values change without an event. A timer also runs while a separate window covers the editor.
    let timer: ReturnType<typeof setInterval> | undefined;
    const watch = (on: boolean) => {
        clearInterval(timer);
        timer = on ? setInterval(() => {if (host?.mode()) refresh();}, 100) : undefined;
    };
    let host: ReturnType<ReturnType<typeof createPanelHost>> | undefined;
    const open = (mode?: Presentation) => {
        // The title and the menu of the panel follow the language it was first opened in.
        host ??= createPanelHost(vm, doc, popup)({id: 'variables', title: text(ja()).title, content, japanese: ja(),
            icon: variablesIcon,
            avoidStage: true, decorate, onClose: () => watch(false)});
        dismissNotice?.();
        dismissNotice = undefined;
        if (!timer) watch(true);
        refresh();
        host.show(mode);
    };
    const mode = () => host?.mode() ?? null;
    let dismissNotice: (() => void) | undefined;
    const notify = () => {
        if (timer) refresh();
        listeners.forEach(listener => listener());
    };

    const unregister = registerPanel(vm, {
        id: 'variables', order: 20, label: japanese => japanese ? '変数' : 'Variables',
        mode, show: open, hide: () => host?.close()
    });
    const stopSaving = screenState?.register(slice, {
        capture() {
            const variables = groups().flatMap(({target, variables: list}) =>
                list.map(({id}) => ({sprite: target.isStage ? null : target.getName(), id})));
            return variables.length ? {variables, open: mode() !== null} : undefined;
        },
        apply(value) {
            const saved = value as {variables?: unknown; open?: unknown} | null;
            if (!Array.isArray(saved?.variables)) return;
            chosen.clear();
            for (const entry of saved.variables) {
                if (!entry || typeof entry.id !== 'string') continue;
                const target = runtime.targets.find(candidate => candidate.isOriginal !== false &&
                    (entry.sprite === null ? candidate.isStage : !candidate.isStage && candidate.getName() === entry.sprite));
                if (!target || !Object.hasOwn(target.variables, entry.id)) continue;
                if (!chosen.has(target.id)) chosen.set(target.id, new Set());
                chosen.get(target.id)!.add(entry.id);
            }
            if (saved.open === true && chosen.size) open();
            notify();
        }
    });

    const panel: VariablePanel = {
        isShown: (targetId, variableId) => Boolean(chosen.get(targetId)?.has(variableId)),
        setShown(targetId, variableId, shown) {
            if (panel.isShown(targetId, variableId) === shown) return;
            if (shown) {
                if (!chosen.has(targetId)) chosen.set(targetId, new Set());
                chosen.get(targetId)!.add(variableId);
            } else {
                chosen.get(targetId)!.delete(variableId);
                if (!chosen.get(targetId)!.size) chosen.delete(targetId);
            }
            runtime.emitProjectChanged?.();
            if (shown && !mode()) {
                if (doc.defaultView.innerWidth >= wideScreen) open();
                else dismissNotice = showPanelNotice(doc, text(ja()).added, ja());
            }
            notify();
        },
        show: open,
        subscribe(listener) {
            listeners.add(listener);
            return () => {listeners.delete(listener);};
        },
        dispose() {
            watch(false);
            dismissNotice?.();
            stopSaving?.();
            unregister();
            host?.dispose();
            listeners.clear();
            if (panels.get(vm) === panel) panels.delete(vm);
        }
    };
    panels.set(vm, panel);
    return panel;
}
