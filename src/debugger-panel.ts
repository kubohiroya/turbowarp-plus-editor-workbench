/**
 * Show the editor add-on's debugger as a workspace tab, in the drawer or in a separate window, rather
 * than as a card floating over the editor.
 *
 * The add-on builds the debugger, keeps its state, and opens or closes it by setting the element's
 * inline `display`; it appends that element to the body, then hands it and its own visibility setter
 * to the host. This module decides where the element lives:
 *
 * - While the workspace accepts a panel, opening the debugger opens it where the user last put it, a tab at
 *   first, and the element moves there. Closing the panel closes the debugger through the add-on, and closing
 *   the debugger (its own button, or a mode switch) closes the panel, so the two never disagree.
 * - Otherwise it stays the add-on's floating card in the body, as it was before.
 *
 * Its looks follow the editor's theme in both places; `debugger-panel.css` owns that. The host imports
 * it as a global stylesheet, since it restyles the add-on's own class names.
 */
import {getDocumentWorkspace} from './document-workspace.ts';
import {createPanelHost, type PanelPopup, type Presentation} from './panel-host.ts';
import {panelViews} from './panel-icons.ts';
import {panelEntries, registerPanel} from './panel-registry.ts';

export interface DebuggerInterface {
    element: HTMLElement;
    setVisible(visible: boolean): void;
    /** The GUI's language. The page's `lang` is not kept up to date in every layout. */
    getLocale?(): string | undefined;
}

interface DebuggerPanelOptions {
    document: Document;
    /** The project whose workspace takes the tab. */
    vm: object & {getLocale?(): string | undefined};
    getLocale?(): string | undefined;
    /** Opens the separate window. Without it the debugger stays in the editor's window. */
    popup?: PanelPopup;
    /** Copies the editor's styles into the separate window. */
    decorate?(doc: Document): (() => void) | void;
}

export const dockedClass = 'tw-plus-debugger-docked';
export const debuggerReference = Object.freeze({providerId: 'turbowarp-plus', documentId: 'debugger'});
const buttonSelector = '.sa-debugger-container';
// The add-on shows its Continue button only while the project is paused.
const unpauseSelector = '.sa-debugger-unpause-container';

export const debuggerTabIcon = panelViews.debugger.icon;

export const debuggerTitle = (locale: string) => panelViews.debugger[/^ja(?:-|$)/i.test(locale) ? 'ja' : 'en'];

const debuggerEntry = {
    id: 'debugger',
    order: 20,
    label: (ja: boolean) => panelViews.debugger[ja ? 'ja' : 'en'],
    icon: panelViews.debugger.icon
};
const logOpeners = new WeakMap<object, () => void>();
/** Bring the debugger of a project forward with its logs, where the user last put it. Does nothing while the add-on is off. */
export const openDebuggerLogs = (vm: object) => logOpeners.get(vm)?.();

/** Where the Panels menu asked a debugger that is still loading to open. */
const requested = new WeakMap<object, Presentation>();

/**
 * Offer the debugger in the Panels menu while its add-on is turned off. Choosing a place calls `enable`, which
 * turns the add-on on, and the debugger opens there once it is attached.
 */
export function offerDebugger(vm: object, enable: () => void) {
    if (panelEntries(vm).some(entry => entry.id === debuggerEntry.id)) return () => undefined;
    return registerPanel(vm, {
        ...debuggerEntry,
        mode: () => null,
        show(mode) {
            requested.set(vm, mode);
            enable();
        },
        hide() {}
    });
}

export function attachDebuggerPanel (debuggerInterface: DebuggerInterface, options: DebuggerPanelOptions) {
    const {element, setVisible} = debuggerInterface;
    const {document} = options;
    const workspace = getDocumentWorkspace(options.vm);
    const getLocale = () => debuggerInterface.getLocale?.() || options.getLocale?.() ||
        options.vm.getLocale?.() || document.documentElement.lang || 'en';
    let docked = false;
    let opening = false;
    const isVisible = () => element.style.display !== '' && element.style.display !== 'none';

    const panel = createPanelHost(options.vm, document, options.popup)({
        id: 'debugger',
        title: debuggerTitle(getLocale()),
        content: element,
        japanese: /^ja(?:-|$)/i.test(getLocale()),
        initial: 'tab',
        icon: debuggerTabIcon,
        reference: debuggerReference,
        decorate: options.decorate,
        onClose: undock
    });
    // The host takes the element when it shows the panel; until then the add-on's card floats.
    element.remove();

    function undock() {
        if (!docked) return;
        docked = false;
        element.classList.remove(dockedClass);
        document.body.append(element);
        if (isVisible()) setVisible(false);
    }

    /** Bring the debugger forward, or move it to `mode`. */
    const dock = (mode?: Presentation) => {
        if (opening || (!mode && !workspace.available && !docked)) return;
        opening = true;
        try {
            if (!docked) {
                docked = true;
                element.classList.add(dockedClass);
                panel.adopt();
            }
            if (!isVisible()) setVisible(true);
            panel.show(mode);
        } finally {
            opening = false;
        }
    };

    const unregister = registerPanel(options.vm, {
        ...debuggerEntry,
        mode: panel.mode,
        show: dock,
        hide: panel.close
    });

    const openLogs = () => {
        // The logs are the add-on's first tab. Only showing them marks them as read.
        element.querySelector<HTMLElement>('.sa-debugger-tabs li')?.click();
        if (docked || workspace.available) dock();
        else setVisible(true);
    };
    logOpeners.set(options.vm, openLogs);

    const observer = new document.defaultView.MutationObserver(() => {
        if (isVisible()) {
            if (!docked) dock();
        } else if (docked) {
            panel.close();
        }
    });
    observer.observe(element, {attributes: true, attributeFilter: ['style']});

    // A pause (a breakpoint, the breakpoint block, or Step) makes the add-on show the debugger, but
    // when the tab is already open behind another one nothing changes on screen. Bring it forward
    // when the Continue button appears, so the person sees why the project stopped.
    const isPausedShown = () => {
        const unpause = element.querySelector<HTMLElement>(unpauseSelector);
        return Boolean(unpause) && unpause.style.display !== 'none';
    };
    let pausedShown = isPausedShown();
    const pauseObserver = new document.defaultView.MutationObserver(() => {
        const shown = isPausedShown();
        if (shown && !pausedShown && docked) dock();
        pausedShown = shown;
    });
    pauseObserver.observe(element, {attributes: true, attributeFilter: ['style'], subtree: true, childList: true});

    // Opening an already open debugger leaves its style as it is, so the tab is brought forward here.
    const handleButton = (event: Event) => {
        if (docked && (event.target as Element | null)?.closest?.(buttonSelector)) dock();
    };
    document.addEventListener('click', handleButton);

    // The add-on drags its card by the header. In a tab there is nothing to drag, and the drag would
    // write a stale position onto the element.
    const handlePointerDown = (event: Event) => {
        const header = element.firstElementChild;
        if (docked && header?.contains(event.target as Node)) event.stopPropagation();
    };
    element.addEventListener('pointerdown', handlePointerDown, {capture: true});

    document.body.append(element);
    if (isVisible()) dock();
    const wanted = requested.get(options.vm);
    requested.delete(options.vm);
    if (wanted) {
        // The add-on hands over its element before it has made its tabs, and cannot be shown until then.
        const view = document.defaultView;
        let tries = 100;
        const openWhenReady = () => {
            if (element.querySelector('.sa-debugger-tab-selected') || !tries--) dock(wanted);
            else view.setTimeout(openWhenReady, 50);
        };
        openWhenReady();
    }

    return {
        dispose () {
            observer.disconnect();
            pauseObserver.disconnect();
            document.removeEventListener('click', handleButton);
            element.removeEventListener('pointerdown', handlePointerDown, {capture: true});
            unregister();
            if (logOpeners.get(options.vm) === openLogs) logOpeners.delete(options.vm);
            undock();
            panel.dispose();
        }
    };
}
