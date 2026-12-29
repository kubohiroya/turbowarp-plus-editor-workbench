// SPDX-License-Identifier: MPL-2.0
/**
 * The variable panel: the variables and lists the user picked, with their values as the project runs. It takes the
 * place of the monitors that cover the stage, and opens in the drawer, a tab or a separate window.
 *
 * The choice is saved in the project (`project-screen-state`), so a lesson can open with its variables listed. A
 * variable is remembered by its sprite and its id, since a duplicated sprite keeps the ids of its variables.
 */
import {createPanelHost, showPanelNotice, type PanelPopup, type Presentation} from './panel-host.ts';
import {panelViews} from './panel-icons.ts';
import {getDocumentWorkspace} from './document-workspace.ts';
import {assetImage, type CostumeAsset} from './costume-image.ts';
import {registerPanel} from './panel-registry.ts';
import {openScreenSheet, screenWidth} from './screen-sheet.ts';
import type {ProjectScreenState} from './project-screen-state.ts';

interface Variable {id: string; name: string; type: string; value: unknown}
interface Target {
    id: string;
    isStage: boolean;
    isOriginal?: boolean;
    getName(): string;
    getCurrentCostume?(): {asset?: CostumeAsset} | undefined;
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
    /**
     * Shows one list for editing inside a tab, such as `mountVariableTable` of
     * `@kubohiroya/turbowarp-plus-editor-variable-table`. With it each list gets a button that opens that tab,
     * or the same over the whole screen where a tab has no room.
     * Call `onGone` when the list no longer exists, which closes the tab.
     */
    mountList?(element: HTMLElement, list: {targetId: string; variableId: string; onGone(): void}): {dispose(): void};
}

export interface VariablePanel {
    isShown(targetId: string, variableId: string): boolean;
    setShown(targetId: string, variableId: string, shown: boolean): void;
    show(mode?: Presentation): void;
    /** Where the panel is on show now, or null while it is not, or while a lesson shows its content. */
    mode(): Presentation | null;
    /** Whether any variable that still exists is chosen. */
    hasVariables(): boolean;
    /**
     * Show the content inside `parent`, as a lesson does beside its conversation. Opening the panel elsewhere takes
     * the content back and calls `taken`. Returns what takes it back without that call.
     */
    embed(parent: HTMLElement, taken: () => void): () => void;
    /** Called when the choice of variables changes. */
    subscribe(listener: () => void): () => void;
    dispose(): void;
}

const panels = new WeakMap<object, VariablePanel>();
export const variablePanel = (vm: object) => panels.get(vm);

let groupSerial = 0;
/** A scratch id, which can hold any character, inside a quoted attribute selector. */
const quote = (id: string) => id.replace(/["\\]/g, '\\$&');
const rowHeight = 24;
/** The longest text of one value that is drawn. */
const maxText = 2000;
/** On narrower screens the drawer covers the list of variables, so checking one does not open it. */
const wideScreen = 760;
/** On narrower screens a tab beside the code would be out of view or cut off, so a list opens over the whole screen. */
const tabScreen = 900;
const slice = 'variablePanel';

/** A value as the stage monitors write it. */
export function formatValue(value: unknown): string {
    const text = typeof value === 'number' ? String(Number(value.toFixed(6))) : String(value ?? '');
    return text.length > maxText ? text.slice(0, maxText) + '…' : text;
}

const text = (ja: boolean) => ja ? {
    title: panelViews.variables.ja, stage: 'ステージ（すべてのスプライト用）', remove: (name: string) => `「${name}」をパネルから外す`,
    move: (name: string) => `「${name}」を並べ替える（ドラッグ、または上下の矢印キー）`,
    toggle: (name: string) => `「${name}」の変数を表示`,
    edit: (name: string) => `「${name}」をタブで編集`, editHere: (name: string) => `「${name}」を編集`, close: '閉じる',
    items: (count: number) => `${count}個`, noItems: '（空）',
    empty: 'まだ変数が選ばれていません。スプライトやステージの「プロパティ」で、[x] の列にチェックを付けると、ここに値が表示されます。',
    saved: 'この作品の変数の値は、メニューバーの「パネル」→「変数一覧」で見られます。',
    added: '「変数一覧」に追加しました。メニューバーの「パネル」→「変数一覧」で開けます。'
} : {
    title: panelViews.variables.en, stage: 'Stage (for all sprites)', remove: (name: string) => `Remove ${name} from the panel`,
    move: (name: string) => `Reorder ${name} (drag, or the up and down arrow keys)`,
    toggle: (name: string) => `Show the variables of ${name}`,
    edit: (name: string) => `Edit ${name} in a tab`, editHere: (name: string) => `Edit ${name}`, close: 'Close',
    items: (count: number) => count === 1 ? '1 item' : `${count} items`, noItems: '(empty)',
    empty: 'No variables are chosen yet. Check the [x] column in the “Properties” of a sprite or the stage to show its value here.',
    saved: 'See the values of this project’s variables from Panels → Variable list in the menu bar.',
    added: 'Added to the variable list. Open it from Panels → Variable list in the menu bar.'
};

// The light colors stay as they are; the dark ones follow the theme that the editor sets on the page.
const css = `
.tw-variable-panel{color-scheme:var(--color-scheme,light);flex:1;min-height:0;overflow:auto;padding:8px 12px 16px;background:light-dark(white,var(--ui-white,#111));color:light-dark(#233853,var(--text-primary,#eee));font:14px/1.4 system-ui,sans-serif}
.tw-variable-panel__group{position:relative;margin-bottom:10px}
.tw-variable-panel__heading{display:flex;align-items:center;gap:6px;min-height:32px}
.tw-variable-panel__heading h3{flex:1;min-width:0;margin:0;font-size:13px;color:light-dark(#4d6078,#b4bdc8);overflow-wrap:anywhere;cursor:pointer}
.tw-variable-panel__heading img{flex:none;width:24px;height:24px;object-fit:contain;cursor:pointer}
.tw-variable-panel__heading img[data-backdrop]{width:32px;border:1px solid light-dark(#cdd6e1,#555);border-radius:3px;background:white;box-sizing:border-box}
.tw-variable-panel__toggle svg{display:block;width:12px;height:12px;margin:auto;fill:currentColor;pointer-events:none}
.tw-variable-panel__toggle[aria-expanded=true] svg{transform:rotate(90deg)}
.tw-variable-panel__content{padding-inline-start:20px}
.tw-variable-panel__empty{color:light-dark(#4d6078,#b4bdc8)}
.tw-variable-panel__row{display:flex;align-items:flex-start;gap:8px;padding:5px 0;border-top:1px solid light-dark(#e3e9f0,#3a3a3a)}
.tw-variable-panel [data-variable-id]{position:relative}
.tw-variable-panel [data-dragging]{opacity:.45}
.tw-variable-panel [data-drop]::before{content:"";position:absolute;z-index:1;inset-inline:0;height:3px;border-radius:2px;
    background:var(--looks-secondary,#855cd6);pointer-events:none}
.tw-variable-panel [data-drop=before]::before{top:-1px}
.tw-variable-panel [data-drop=after]::before{bottom:-2px}
.tw-variable-panel :is(.tw-variable-panel__row,.tw-variable-panel__heading) .tw-variable-panel__handle{width:16px;margin-inline-start:-4px;cursor:grab;touch-action:none}
.tw-variable-panel [data-dragging] button.tw-variable-panel__handle{cursor:grabbing}
.tw-variable-panel__handle svg{display:block;width:10px;height:16px;margin:auto;fill:currentColor;pointer-events:none}
.tw-variable-panel__edit svg{display:block;width:16px;height:16px;margin:auto;fill:none;stroke:currentColor;stroke-width:1.3;pointer-events:none}
.tw-variable-panel__name{flex:0 1 auto;min-width:5em;max-width:50%;font-weight:600;overflow-wrap:anywhere}
.tw-variable-panel__value{margin-inline-start:auto;min-width:2.5em;max-width:60%;padding:1px 8px;border-radius:4px;background:#ff8c1a;
    color:#231000;font-weight:600;text-align:center;overflow-wrap:anywhere;white-space:pre-wrap;font-variant-numeric:tabular-nums}
.tw-variable-panel__value:empty::before{content:"\\00a0"}
.tw-variable-panel__count{margin-inline-start:auto;color:light-dark(#4d6078,#b4bdc8)}
.tw-variable-panel :is(.tw-variable-panel__row,.tw-variable-panel__heading) button{flex:none;width:24px;height:24px;margin:0;padding:0;border:0;border-radius:4px;background:transparent;
    color:light-dark(#4d6078,#b4bdc8);font-size:16px;line-height:1;cursor:pointer}
.tw-variable-panel :is(.tw-variable-panel__row,.tw-variable-panel__heading) button:is(:hover,:focus-visible){background:light-dark(#e1effc,#3a4552);color:inherit}
.tw-variable-panel__list{position:relative;max-height:${rowHeight * 10}px;margin:0 0 8px;overflow:auto;border:1px solid light-dark(#cdd6e1,#555);border-radius:4px}
.tw-variable-panel__item{position:absolute;inset-inline:0;display:flex;gap:8px;height:${rowHeight}px;line-height:${rowHeight}px;padding:0 8px;box-sizing:border-box}
.tw-variable-panel__item span:first-child{flex:none;min-width:2em;color:light-dark(#4d6078,#b4bdc8);text-align:end;font-variant-numeric:tabular-nums}
.tw-variable-panel__item span:last-child{overflow:hidden;text-overflow:ellipsis;white-space:pre}
.tw-variable-panel__item:nth-child(even){background:light-dark(#fff4e8,#33271c)}`;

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

export function connectVariablePanel(vm: VM, doc: Document, {popup, decorate, getLocale, screenState, mountList}: VariablePanelOptions) {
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

    /** The sprites and the stage whose variables are folded away. */
    const collapsed = new Set<string>();

    /** The chosen variables that still exist, in the order of the panel. */
    const groups = () => [...chosen].flatMap(([id, ids]) => {
        const target = runtime.targets.find(item => item.id === id);
        const variables = target ? [...ids].flatMap(item => {
            const variable = target.variables[item];
            return variable && (variable.type === '' || variable.type === 'list') ? [variable] : [];
        }) : [];
        return variables.length ? [{target: target!, variables}] : [];
    });
    /** The chosen ids of one owner. A new owner goes to the end, and the stage to the top. */
    const chosenOf = (target: Pick<Target, 'id' | 'isStage'>) => {
        const known = chosen.get(target.id);
        if (known) return known;
        const ids = new Set<string>();
        const others = [...chosen];
        if (target.isStage) chosen.clear();
        chosen.set(target.id, ids);
        if (target.isStage) for (const [id, value] of others) chosen.set(id, value);
        return ids;
    };

    const moved = <T>(all: Iterable<T>, item: T, other: T, after: boolean) => {
        const list = [...all].filter(value => value !== item);
        list.splice(list.indexOf(other) + (after ? 1 : 0), 0, item);
        return list;
    };
    const changed = () => {
        runtime.emitProjectChanged?.();
        refresh();
    };
    /**
     * The handle that reorders `node` among `siblings`, by drag or with the arrow keys. `drop` moves it before or
     * after another one and draws the panel again; `find` is the node after that.
     */
    const createHandle = (name: string, node: HTMLElement, siblings: () => HTMLElement[],
        drop: (other: HTMLElement, after: boolean) => void, find: () => HTMLElement | null) => {
        const handle = doc.createElement('button');
        handle.type = 'button';
        handle.className = 'tw-variable-panel__handle';
        handle.title = text(ja()).move(name);
        handle.setAttribute('aria-label', handle.title);
        const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 10 16');
        svg.setAttribute('aria-hidden', 'true');
        for (const cx of [2.5, 7.5]) {
            for (const cy of [3, 8, 13]) {
                const dot = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
                for (const [name, value] of Object.entries({cx, cy, r: 1.4})) dot.setAttribute(name, String(value));
                svg.append(dot);
            }
        }
        handle.append(svg);
        handle.onkeydown = event => {
            const step = {ArrowUp: -1, ArrowDown: 1}[event.key];
            if (!step) return;
            event.preventDefault();
            const all = siblings();
            const other = all[all.indexOf(node) + step];
            if (!other) return;
            drop(other, step > 0);
            find()?.querySelector<HTMLElement>('.tw-variable-panel__handle')?.focus();
        };
        handle.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            event.preventDefault();
            handle.focus();
            // The panel can be in a separate window.
            const page = node.ownerDocument;
            let target: {row: HTMLElement; after: boolean} | undefined;
            const mark = (next?: typeof target) => {
                if (target) delete target.row.dataset.drop;
                target = next;
                if (target) target.row.dataset.drop = target.after ? 'after' : 'before';
            };
            const move = (current: PointerEvent) => {
                if (current.pointerId !== event.pointerId) return;
                if (!node.isConnected) return finish();
                const bounds = view.getBoundingClientRect();
                if (current.clientY < bounds.top + 24) view.scrollTop -= 12;
                else if (current.clientY > bounds.bottom - 24) view.scrollTop += 12;
                const all = siblings();
                const from = all.indexOf(node);
                // The row under the pointer, or the nearest end when the pointer is outside them.
                let index = all.findIndex(row => current.clientY < row.getBoundingClientRect().bottom);
                if (index < 0) index = all.length - 1;
                const box = all[index].getBoundingClientRect();
                const after = current.clientY > box.top + box.height / 2;
                const to = index + (after ? 1 : 0);
                mark(to === from || to === from + 1 ? undefined : {row: all[index], after});
            };
            const finish = (commit = false) => {
                const result = target;
                mark();
                delete node.dataset.dragging;
                page.removeEventListener('pointermove', move);
                page.removeEventListener('pointerup', up);
                page.removeEventListener('pointercancel', cancel);
                page.removeEventListener('keydown', escape, true);
                if (commit && result) drop(result.row, result.after);
            };
            const up = (current: PointerEvent) => {
                if (current.pointerId === event.pointerId) finish(true);
            };
            const cancel = (current: PointerEvent) => {
                if (current.pointerId === event.pointerId) finish();
            };
            const escape = (current: KeyboardEvent) => {
                if (current.key !== 'Escape') return;
                current.preventDefault();
                current.stopPropagation();
                finish();
            };
            node.dataset.dragging = '';
            page.addEventListener('pointermove', move);
            page.addEventListener('pointerup', up);
            page.addEventListener('pointercancel', cancel);
            page.addEventListener('keydown', escape, true);
        });
        return handle;
    };

    const workspace = getDocumentWorkspace(vm);
    /** A tab opens only where the workspace has tabs. */
    const canEdit = () => Boolean(mountList) && workspace.available;
    let host: ReturnType<ReturnType<typeof createPanelHost>> | undefined;
    let closeSheet: (() => void) | undefined;
    const editList = (target: Target, variable: Variable, opener: HTMLElement) => {
        const title = target.isStage ? variable.name : `${variable.name} (${target.getName()})`;
        const mount = (element: HTMLElement, close: () => void) =>
            mountList!(element, {targetId: target.id, variableId: variable.id, onGone: close});
        if (screenWidth(doc) < tabScreen) {
            closeSheet?.();
            closeSheet = openScreenSheet(doc, {title, closeLabel: text(ja()).close, opener, mount});
            return;
        }
        workspace.open({
            reference: {providerId: 'variable-list', documentId: JSON.stringify([target.id, variable.id])},
            // The ids of the sprites change on the next load, so the tab is not restored.
            filename: variable.name, title, icon: panelViews.variables.icon, transient: true, area: 'variables',
            mount(element, close) {
                const list = mount(element, close);
                return {requestClose: close, dispose: () => list.dispose()};
            }
        });
        // The drawer would cover the tab. The Panels menu brings it back.
        host?.hideDrawer();
    };

    let drawn: string | undefined;
    let rows = new Map<string, Row>();
    let headings: {update(): void}[] = [];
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
        // The variables stay with their owner, so only its rows take part.
        const siblings = () => [...node.parentElement?.children ?? []] as HTMLElement[];
        const find = () => view.querySelector<HTMLElement>(
            `[data-target-id="${quote(target.id)}"] [data-variable-id="${quote(variable.id)}"]`);
        const handle = createHandle(variable.name, node, siblings, (other, after) => {
            chosen.set(target.id, new Set(moved(chosen.get(target.id)!, variable.id, other.dataset.variableId!, after)));
            changed();
        }, find);
        line.append(handle, name, value, remove);
        if (isList && canEdit()) {
            const edit = doc.createElement('button');
            edit.type = 'button';
            edit.className = 'tw-variable-panel__edit';
            edit.title = screenWidth(doc) < tabScreen ? labels.editHere(variable.name) : labels.edit(variable.name);
            edit.setAttribute('aria-label', edit.title);
            const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 0 16 16');
            svg.setAttribute('aria-hidden', 'true');
            const table = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
            table.setAttribute('d', 'M2 3h12v10H2ZM2 6.5h12M2 9.8h12M6.5 3v10');
            svg.append(table);
            edit.append(svg);
            edit.onclick = () => editList(target, variable, edit);
            remove.before(edit);
        }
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
    const createGroup = (target: Target) => {
        const labels = text(ja());
        const title = target.isStage ? labels.stage : target.getName();
        const node = doc.createElement('section');
        node.className = 'tw-variable-panel__group';
        node.dataset.targetId = target.id;
        const heading = doc.createElement('div');
        heading.className = 'tw-variable-panel__heading';
        const content = doc.createElement('div');
        content.className = 'tw-variable-panel__content';
        content.id = `tw-variable-panel-group-${++groupSerial}`;
        const toggle = doc.createElement('button');
        toggle.type = 'button';
        toggle.className = 'tw-variable-panel__toggle';
        toggle.title = labels.toggle(title);
        toggle.setAttribute('aria-label', toggle.title);
        toggle.setAttribute('aria-controls', content.id);
        const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 12 12');
        svg.setAttribute('aria-hidden', 'true');
        const arrow = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
        arrow.setAttribute('d', 'M3 1.5 10 6l-7 4.5Z');
        svg.append(arrow);
        toggle.append(svg);
        const showContent = () => {
            content.hidden = collapsed.has(target.id);
            toggle.setAttribute('aria-expanded', String(!content.hidden));
        };
        const flip = () => {
            if (!collapsed.delete(target.id)) collapsed.add(target.id);
            showContent();
            changed();
        };
        const image = doc.createElement('img');
        image.alt = '';
        image.draggable = false;
        image.hidden = true;
        if (target.isStage) image.dataset.backdrop = '';
        const name = doc.createElement('h3');
        name.textContent = title;
        for (const part of [toggle, image, name]) part.addEventListener('click', flip);
        const siblings = () => [...view.children] as HTMLElement[];
        const handle = createHandle(title, node, siblings, (other, after) => {
            const order = moved(chosen.keys(), target.id, other.dataset.targetId!, after);
            const entries = order.map(id => [id, chosen.get(id)!] as const);
            chosen.clear();
            for (const [id, ids] of entries) chosen.set(id, ids);
            changed();
        }, () => view.querySelector<HTMLElement>(`[data-target-id="${quote(target.id)}"]`));
        heading.append(handle, toggle, image, name);
        node.append(heading, content);
        showContent();
        return {node, content, update() {
            // The costume or backdrop on show now, as on the sprite tabs.
            const source = assetImage(target.getCurrentCostume?.()?.asset);
            if (source && image.getAttribute('src') !== source) image.src = source;
            image.hidden = !source;
        }};
    };
    const refresh = () => {
        const current = groups();
        const key = JSON.stringify([ja(), canEdit(), current.map(({target, variables}) =>
            [target.id, target.getName(), variables.map(({id, name, type}) => [id, name, type])])]);
        if (key !== drawn) {
            drawn = key;
            rows = new Map();
            const labels = text(ja());
            const nodes: HTMLElement[] = [];
            headings = current.map(({target, variables}) => {
                const group = createGroup(target);
                nodes.push(group.node);
                for (const variable of variables) {
                    const row = createRow(target, variable);
                    rows.set(target.id + '\0' + variable.id, row);
                    group.content.append(row.node);
                }
                return group;
            });
            if (!nodes.length) {
                const empty = doc.createElement('p');
                empty.className = 'tw-variable-panel__empty';
                empty.textContent = labels.empty;
                nodes.push(empty);
            }
            view.replaceChildren(...nodes);
        }
        for (const heading of headings) heading.update();
        for (const {target, variables} of current) {
            if (collapsed.has(target.id)) continue;
            for (const variable of variables) rows.get(target.id + '\0' + variable.id)?.update(variable);
        }
    };

    // Values change without an event. A timer also runs while a separate window covers the editor.
    let timer: ReturnType<typeof setInterval> | undefined;
    const watch = (on: boolean) => {
        clearInterval(timer);
        timer = on ? setInterval(() => {if (host?.mode() || embedded) refresh();}, 100) : undefined;
    };
    let embedded: {taken(): void} | undefined;
    const open = (mode?: Presentation) => {
        // The title and the menu of the panel follow the language it was first opened in.
        host ??= createPanelHost(vm, doc, popup)({id: 'variables', title: text(ja()).title, content, japanese: ja(),
            icon: panelViews.variables.icon,
            avoidStage: true, decorate, onClose: () => watch(false)});
        dismissNotice?.();
        dismissNotice = undefined;
        const lesson = embedded;
        embedded = undefined;
        if (lesson) host.adopt();
        if (!timer) watch(true);
        refresh();
        host.show(mode);
        lesson?.taken();
    };
    const mode = () => host?.mode() ?? null;
    let dismissNotice: (() => void) | undefined;
    const notify = () => {
        if (timer) refresh();
        listeners.forEach(listener => listener());
    };

    const unregister = registerPanel(vm, {
        id: 'variables', order: 30, label: japanese => panelViews.variables[japanese ? 'ja' : 'en'],
        icon: panelViews.variables.icon,
        mode, show: open, hide: () => host?.close()
    });
    const stopSaving = screenState?.register(slice, {
        capture() {
            const variables = groups().flatMap(({target, variables: list}) =>
                list.map(({id}) => ({sprite: target.isStage ? null : target.getName(), id})));
            const folded = groups().filter(({target}) => collapsed.has(target.id))
                .map(({target}) => target.isStage ? null : target.getName());
            return variables.length ? {variables, open: mode() !== null, ...(folded.length && {collapsed: folded})} : undefined;
        },
        apply(value) {
            const saved = value as {variables?: unknown; open?: unknown; collapsed?: unknown} | null;
            if (!Array.isArray(saved?.variables)) return;
            chosen.clear();
            collapsed.clear();
            const find = (sprite: unknown) => runtime.targets.find(candidate => candidate.isOriginal !== false &&
                (sprite === null ? candidate.isStage : !candidate.isStage && candidate.getName() === sprite));
            for (const entry of saved.variables) {
                if (!entry || typeof entry.id !== 'string') continue;
                const target = find(entry.sprite);
                if (!target || !Object.hasOwn(target.variables, entry.id)) continue;
                if (!chosen.has(target.id)) chosen.set(target.id, new Set());
                chosen.get(target.id)!.add(entry.id);
            }
            for (const sprite of Array.isArray(saved.collapsed) ? saved.collapsed : []) {
                const target = find(sprite);
                if (target) collapsed.add(target.id);
            }
            if (saved.open === true && chosen.size) {
                if (screenWidth(doc) >= wideScreen) open();
                else dismissNotice = showPanelNotice(doc, text(ja()).saved, ja());
            }
            notify();
        }
    });

    const panel: VariablePanel = {
        isShown: (targetId, variableId) => Boolean(chosen.get(targetId)?.has(variableId)),
        setShown(targetId, variableId, shown) {
            if (panel.isShown(targetId, variableId) === shown) return;
            if (shown) {
                chosenOf(runtime.getTargetById(targetId) ?? {id: targetId, isStage: false}).add(variableId);
            } else {
                chosen.get(targetId)!.delete(variableId);
                if (!chosen.get(targetId)!.size) chosen.delete(targetId);
            }
            runtime.emitProjectChanged?.();
            if (shown && !mode()) {
                if (screenWidth(doc) >= wideScreen) open();
                else dismissNotice = showPanelNotice(doc, text(ja()).added, ja());
            }
            notify();
        },
        show: open,
        mode,
        hasVariables: () => groups().length > 0,
        embed(parent, taken) {
            if (mode()) host!.close();
            const mine = embedded = {taken};
            parent.append(content);
            watch(true);
            refresh();
            return () => {
                if (embedded !== mine) return;
                embedded = undefined;
                watch(false);
                content.remove();
                host?.adopt();
            };
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => {listeners.delete(listener);};
        },
        dispose() {
            watch(false);
            closeSheet?.();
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
