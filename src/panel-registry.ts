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
    /** A setting of the view, with a check mark below its places. */
    option?: {label(japanese: boolean): string; checked(): boolean; toggle(): void};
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
