// SPDX-License-Identifier: MPL-2.0
/**
 * The block palette editor as a panel: in the drawer, in a tab or in a separate window. It arranges the palettes of the
 * project and lists the blocks of the chosen one, to be dragged into the code. The code areas keep their own palettes.
 */
import {createPanelHost, type PanelPopup, type Presentation} from './panel-host.ts';
import {panelViews} from './panel-icons.ts';
import {panelEntries, registerPanel} from './panel-registry.ts';
import {getDocumentWorkspace} from './document-workspace.ts';

export interface PalettePanelOptions {
    /** Draws the editor for the code in use in `mount`. `editing` tells whether palettes are arranged or only used. */
    mountPalette(mount: HTMLElement, options: {locale: string; editing: boolean; onEditing(editing: boolean): void}):
        {edit(editing: boolean): void; dispose(): void};
    popup?: PanelPopup;
    decorate?(doc: Document): (() => void) | void;
    getLocale(): string;
}

const id = 'block-palette';
/** Where the palette was when the editor was last used. Absent while the panel is closed. */
const storageKey = 'tw-plus.block-palette';
/** Set while the panel only shows the palette to use. */
const useKey = 'tw-plus.block-palette.use';

const narrow = (doc: Document) => (doc.documentElement.clientWidth || doc.defaultView.innerWidth) < 600;

export function connectPalettePanel(vm: object, doc: Document, {mountPalette, popup, decorate, getLocale}: PalettePanelOptions) {
    const ja = () => /^ja(?:-|$)/i.test(getLocale());
    const content = doc.createElement('div');
    content.dataset.palettePanel = '';
    content.style.cssText = 'flex:1;min-height:0;overflow:hidden';
    let host: ReturnType<ReturnType<typeof createPanelHost>> | undefined;
    let drawn: {document: Document; palette: ReturnType<PalettePanelOptions['mountPalette']>} | undefined;
    const undraw = () => {
        const previous = drawn;
        drawn = undefined;
        previous?.palette.dispose();
    };
    const mode = () => host?.mode() ?? null;
    const remember = (value: Presentation | null) => {
        try {
            if (value) doc.defaultView.localStorage.setItem(storageKey, value);
            else doc.defaultView.localStorage.removeItem(storageKey);
        } catch { /* this session only */ }
    };
    let place: Presentation | null = null;
    // Follow the panel: it is moved between windows, hidden by another drawer, or closed.
    const update = () => {
        if (!mode()) return undraw();
        place = mode();
        remember(place);
        // React 16 listens on the document it drew in, so the palette is drawn again in another window.
        if (drawn?.document === content.ownerDocument) return;
        undraw();
        const document = content.ownerDocument;
        drawn = {document, palette: mountPalette(content, {locale: getLocale(), editing, onEditing: setEditing})};
    };
    let leaving = false;
    // On a phone the sheet has little room, so the palette is there to use first.
    let editing = narrow(doc) ? false : true;
    try {if (doc.defaultView.localStorage.getItem(useKey) === '1') editing = false;} catch { /* storage disabled */ }
    const setEditing = (next: boolean) => {
        editing = next;
        try {
            if (next) doc.defaultView.localStorage.removeItem(useKey);
            else doc.defaultView.localStorage.setItem(useKey, '1');
        } catch { /* this session only */ }
        host?.layout();
    };
    const workspace = getDocumentWorkspace(vm);
    let unsubscribe: (() => void) | undefined;
    const stopWaiting = () => {
        unsubscribe?.();
        unsubscribe = undefined;
    };
    const reopen = (next: Presentation) => {
        stopWaiting();
        const open = () => {
            if (workspace.settled) show(next);
        };
        unsubscribe = workspace.subscribeSave(open);
        open();
    };
    const show = (next?: Presentation) => {
        stopWaiting();
        host ??= createPanelHost(vm, doc, popup)({id, title: panelViews[id][ja() ? 'ja' : 'en'], content, japanese: ja(),
            sheet: () => editing ? 'tall' : 'low', initial: narrow(doc) ? 'drawer' : 'tab', decorate, onChange: update, onClose() {
                undraw();
                if (leaving) return;
                // Another project replaces the tabs. Come back beside its tabs.
                if (place !== 'tab' || workspace.settled) remember(null);
                else reopen('tab');
            }});
        host.show(next);
    };
    const unregister = registerPanel(vm, {
        id, order: 55, label: japanese => panelViews[id][japanese ? 'ja' : 'en'], icon: panelViews[id].icon,
        mode, show, hide: () => host?.close()
    });

    // Bring back a drawer or a tab. The browser opens a separate window only for a click.
    let saved: string | null = null;
    try {saved = doc.defaultView.localStorage.getItem(storageKey);} catch { /* storage disabled */ }
    if (saved === 'tab' || saved === 'drawer') reopen(saved);
    const leave = () => {leaving = true;};
    doc.defaultView.addEventListener('pagehide', leave);
    return {show, mode,
        /** Shows the panel where it was last, ready to arrange the palettes. */
        edit() {
            setEditing(true);
            if (drawn) drawn.palette.edit(true);
            show();
        },
        dispose() {
            leaving = true;
            stopWaiting();
            doc.defaultView.removeEventListener('pagehide', leave);
            unregister();
            host?.dispose();
            undraw();
        }
    };
}

/** Open the palette in a separate window through its panel. False without one. */
export function openPaletteWindow(vm: object) {
    const entry = panelEntries(vm).find(candidate => candidate.id === id);
    entry?.show('window');
    return Boolean(entry);
}

/** The editor's artwork by category id, for the palette outside the code. */
export const paletteCategoryIcons = (artwork: Readonly<Record<string, string>>) => ({
    motion: artwork['icons/motion_icon.svg'],
    looks: artwork['icons/looks_icon.svg'],
    sound: artwork['icons/sound_icon.svg'],
    events: artwork['icons/events_icon.svg'],
    control: artwork['icons/control_icon.svg'],
    sensing: artwork['icons/sensing_icon.svg'],
    operators: artwork['icons/operators_icon.svg'],
    variables: artwork['icons/variables_icon.svg'],
    lists: artwork['icons/list_icon.svg'],
    myBlocks: artwork['icons/block_icon.svg']
});
