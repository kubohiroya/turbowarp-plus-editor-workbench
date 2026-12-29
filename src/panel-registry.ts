// SPDX-License-Identifier: MPL-2.0
import type {Presentation} from './panel-host.ts';

/** A view that the Panels menu can place, such as the stage, the variables or the debugger. */
export interface PanelEntry {
    id: string;
    /** The place in the menu, from the top. The views for running and checking come before 50, those for editing after. */
    order: number;
    label(japanese: boolean): string;
    /** An image, the same as on the view's tab. */
    icon?: string;
    /** Where the view is on show now, or null while it is not. */
    mode(): Presentation | null;
    /** The places it can go to now. Without it, all of them. */
    can?(mode: Presentation): boolean;
    show(mode: Presentation): void;
    hide(): void;
}

const registries = new WeakMap<object, Map<string, PanelEntry>>();

/** Offer a view in the Panels menu of one project. Returns what withdraws it. */
export function registerPanel(vm: object, entry: PanelEntry) {
    const entries = registries.get(vm) ?? new Map<string, PanelEntry>();
    registries.set(vm, entries);
    entries.set(entry.id, entry);
    return () => {
        if (entries.get(entry.id) === entry) entries.delete(entry.id);
    };
}

export const panelEntries = (vm: object): PanelEntry[] =>
    [...registries.get(vm)?.values() ?? []].sort((a, b) => a.order - b.order);

const unread = new WeakMap<object, {ids: ReadonlySet<string>; listeners: Set<(ids: ReadonlySet<string>) => void>}>();
const unreadOf = (vm: object) => {
    const state = unread.get(vm) ?? {ids: new Set<string>(), listeners: new Set<(ids: ReadonlySet<string>) => void>()};
    unread.set(vm, state);
    return state;
};

/** Mark in the Panels menu that a view has something new, or take the mark away. */
export function markPanelUnread(vm: object, id: string, on: boolean) {
    const state = unreadOf(vm);
    if (state.ids.has(id) === on) return;
    const ids = new Set(state.ids);
    if (on) ids.add(id);
    else ids.delete(id);
    state.ids = ids;
    state.listeners.forEach(listener => listener(ids));
}

/** Follow the marked views, starting with those marked now. Returns what stops it. */
export function onPanelUnread(vm: object, listener: (ids: ReadonlySet<string>) => void) {
    const {ids, listeners} = unreadOf(vm);
    listeners.add(listener);
    listener(ids);
    return () => {listeners.delete(listener);};
}
