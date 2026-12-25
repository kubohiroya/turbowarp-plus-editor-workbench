/**
 * Show the editor add-on's debugger as a workspace tab, in the drawer or in a separate window, rather
 * than as a card floating over the editor.
 *
 * The add-on builds the debugger, keeps its state, and opens or closes it by setting the element's
 * inline `display`; the build hands that element and the add-on's own visibility setter to the
 * host instead of appending it to the body. This module decides where the element lives:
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
    vm: object;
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

/** The ladybug that marks debugging in the editor, as an image for the tab. */
export const debuggerTabIcon = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><text x="8" y="13" font-size="13" ' +
    'text-anchor="middle">\u{1F41E}</text></svg>');

export const debuggerTitle = (locale: string) => (/^ja(?:-|$)/i.test(locale) ? 'デバッガー' : 'Debugger');

const debuggerEntry = {
    id: 'debugger',
    order: 30,
    label: (ja: boolean) => ja ? 'デバッグ' : 'Debugger'
};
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
        document.documentElement.lang || 'en';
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
            undock();
            panel.dispose();
        }
    };
}
