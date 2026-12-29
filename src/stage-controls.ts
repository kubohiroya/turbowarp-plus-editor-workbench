/**
 * The stage controls an extension registered, which this distribution owns.
 *
 * The distribution's view subscribes to the service and is placed in the GUI's optional slot.
 * Extensions describe controls; the view owns their markup, styling and DOM lifetime.
 *
 * One service per VM, because two callers need the same one. The controls bar reads the snapshot
 * and `Scratch.gui.stageControls` hands the API to extensions: if those were different services, a
 * control registered through the API would never appear in the bar.
 */

import * as stageRuntime from './stage-runtime.ts';
export {stageRuntime};

interface StageControlOptions {
    id: string;
    label: string;
    text?: string;
    icon?: string;
    /**
     * The id of the extension whose settings this control opens. Such a control is not a button on the menu bar:
     * File → Project Settings → Extensions… offers it with that extension, so it never piles up on the bar.
     */
    settingsFor?: string;
    onClick(): void;
}
interface StageControl extends Required<StageControlOptions> {
    visible: boolean;
    expanded: boolean;
    element: HTMLButtonElement | null;
    ref(element: HTMLButtonElement | null): void;
}

export interface RecordButton {
    element: HTMLElement;
    idleText: string;
}

// The add-on marks its button with this class while it has logs that nobody has seen.
const unreadSelector = '.sa-debugger-unread';

const services = new WeakMap<object, ReturnType<typeof createStageControlsService>>();

/** Named controls with a handle each. Registering an id again replaces the control and leaves the old handle inert. */
const createControlRegistry = (notify: () => void) => {
    const entries = new Map<string, StageControl>();
    const api = Object.freeze({
        addButton ({id, label, text = '', icon = '↻', settingsFor = '', onClick}: StageControlOptions) {
            if (typeof id !== 'string' || !id || typeof label !== 'string' || !label ||
                typeof onClick !== 'function' || typeof text !== 'string' ||
                typeof icon !== 'string' || typeof settingsFor !== 'string') throw new TypeError('Invalid stage control');
            const entry: StageControl = {
                id, label, text, icon, settingsFor, onClick, visible: false, expanded: false, element: null,
                ref(element) {entry.element = element;}
            };
            entries.set(id, entry);
            notify();
            return Object.freeze({
                update (state: Partial<Pick<StageControl, 'label' | 'text' | 'visible' | 'expanded'>>) {
                    if (entries.get(id) !== entry) return;
                    for (const key of ['label', 'text'] as const) {
                        if (typeof state[key] === 'string') entry[key] = state[key];
                    }
                    for (const key of ['visible', 'expanded'] as const) {
                        if (typeof state[key] === 'boolean') entry[key] = state[key];
                    }
                    notify();
                },
                focus () {
                    if (entries.get(id) === entry && entry.visible && entry.element) entry.element.focus();
                },
                dispose () {
                    if (entries.get(id) !== entry) return;
                    entries.delete(id);
                    notify();
                }
            });
        }
    });
    return {entries, api, snapshot: () => Array.from(entries.values()).map(entry => ({...entry}))};
};

export const createStageControlsService = () => {
    const listeners = new Set<() => void>();
    const notify = () => listeners.forEach(listener => listener());
    const {entries, api, snapshot} = createControlRegistry(notify);
    const recordActions = createControlRegistry(notify);
    // What a control shows while it is expanded. The element belongs to whoever registered the
    // control; this only carries it to the host, which mounts it and nothing more.
    let panel: HTMLElement | null = null;
    // The editor add-ons belong to the VM across project loads.
    let debuggerButton: HTMLElement | null = null;
    let recordButton: RecordButton | null = null;
    return {
        api,
        /**
         * The debugger add-on's button. It is not shown: the debugger opens from the Panels menu, which
         * reads from this element whether the add-on has logs nobody has seen (`onDebuggerUnread`).
         * The add-on puts it in the stage header each time that is drawn, and it is taken out again here.
         */
        setDebuggerButton (element: HTMLElement | null) {
            element?.remove();
            if (debuggerButton === element) return;
            debuggerButton = element;
            notify();
        },
        debuggerButton: () => debuggerButton,
        /** Report whether the debugger has unread logs, now and whenever that changes. */
        onDebuggerUnread (listener: (unread: boolean) => void) {
            let element: HTMLElement | null = null;
            let observer: MutationObserver | undefined;
            const read = () => listener(Boolean(element?.querySelector(unreadSelector)));
            const follow = () => {
                if (element === debuggerButton && observer) return;
                observer?.disconnect();
                observer = undefined;
                element = debuggerButton;
                const Observer = element?.ownerDocument.defaultView?.MutationObserver;
                if (Observer) {
                    observer = new Observer(read);
                    observer.observe(element, {attributes: true, attributeFilter: ['class'], subtree: true});
                }
                read();
            };
            listeners.add(follow);
            follow();
            return () => {
                listeners.delete(follow);
                observer?.disconnect();
            };
        },
        /**
         * The stage recorder add-on's control. The add-on keeps the element and writes its state
         * into the element's text; the view shows it as an icon and forwards clicks to it. The add-on
         * puts the element in the menu bar each time that is drawn, and it is taken out again here.
         * @param element The add-on's element, or null to remove the control.
         * @param idleText What the element reads while nothing is being recorded.
         */
        setRecordButton (element: HTMLElement | null, idleText = '') {
            element?.remove();
            if (recordButton?.element === element && (!element || recordButton.idleText === idleText)) return;
            recordButton = element ? {element, idleText} : null;
            notify();
        },
        recordButton: () => recordButton,
        /**
         * Further ways to record, which the editor's own recorders register. They share the one
         * record button with the add-on and stay out of the extension tray. They belong to the
         * editor, so loading a project keeps them.
         */
        recordActions: recordActions.api,
        recordActionsSnapshot: recordActions.snapshot,
        placePanel (element: HTMLElement | null) {
            if (panel === element) return;
            panel = element || null;
            notify();
        },
        panel: () => panel,
        /** The controls shown as buttons. Those that open an extension's settings are in `extensionSettings`. */
        snapshot: () => snapshot().filter(control => !control.settingsFor),
        /** The visible controls that open the settings of an extension, for the Extensions… screen. */
        extensionSettings: () => snapshot().filter(control => control.settingsFor && control.visible),
        subscribe (listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        clear () {
            entries.clear();
            panel = null;
            notify();
        }
    };
};

const getStageControls = (vm: {on(event: string, listener: () => void): void}) => {
    if (!services.has(vm)) {
        const service = createStageControlsService();
        vm.on('PROJECT_LOADED', service.clear);
        services.set(vm, service);
    }
    return services.get(vm);
};

export default getStageControls;
