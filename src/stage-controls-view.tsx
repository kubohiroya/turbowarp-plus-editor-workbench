import React from 'react';
import {IconMenuButton} from '@kubohiroya/turbowarp-plus-editor-windows';
import type {createStageControlsService} from './stage-controls.js';

/** The distribution owns both the registered controls and the view of their service. */
type Service = ReturnType<typeof createStageControlsService>;
interface StageControlsProps {
    service: Service;
    isSmall?: boolean;
    menuLocale?: string;
    children?: React.ReactNode;
}
interface StageControlsState {
    controls: ReturnType<Service['snapshot']>;
    panel: HTMLElement | null;
    recordButton: ReturnType<Service['recordButton']>;
    recordActions: ReturnType<Service['recordActionsSnapshot']>;
}

/**
 * Every way to record, behind one icon button on the menu bar, outside the extension tray: the stage recorder
 * add-on and the recorders the editor registered. With one way the button starts it; with more it
 * opens a menu of them.
 *
 * The add-on's own element stays out of the document: it keeps its click handler and writes its state
 * into its text, which this button reads. Unless that is the idle text, the state ("Stop recording", a
 * countdown, ...) is shown beside the icon and the button goes straight to the add-on, so it is clear
 * that recording is in progress and stopping takes one press.
 */
function RecordControl ({recordButton, actions, japanese}: {
    recordButton: StageControlsState['recordButton'];
    actions: StageControlsState['recordActions'];
    japanese: boolean;
}) {
    const element = recordButton?.element;
    const idleText = recordButton?.idleText || (japanese ? '録画' : 'Record');
    const read = () => ({text: (element?.textContent || '').trim(), title: element?.title || ''});
    const [state, setState] = React.useState(read);
    const root = React.useRef<HTMLDivElement>(null);
    React.useEffect(() => {
        setState(read());
        if (!element) return;
        const Observer = element.ownerDocument.defaultView?.MutationObserver ?? MutationObserver;
        const observer = new Observer(() => setState(read()));
        observer.observe(element, {childList: true, characterData: true, subtree: true, attributes: true,
            attributeFilter: ['title']});
        return () => observer.disconnect();
    }, [element]);
    // A recorder that closes its panel gives the focus back to the button it was started from.
    React.useLayoutEffect(() => {
        const button = root.current?.querySelector('button') ?? null;
        actions.forEach(action => action.ref(button));
        return () => actions.forEach(action => action.ref(null));
    });
    const busy = !!element && state.text !== '' && state.text !== idleText;
    let content: React.ReactNode;
    if (element && (busy || !actions.length)) {
        const label = state.text || idleText;
        content = <button
            aria-label={label}
            aria-pressed={busy}
            className="tw-stage-controls__record-button"
            data-addon-stage-control="mediarecorder"
            title={state.title || label}
            type="button"
            onClick={() => element.click()}
        >
            <span aria-hidden="true" className="tw-stage-controls__icon">🎥</span>
            {busy && <span className="tw-stage-controls__label">{state.text}</span>}
        </button>;
    } else if (!element && actions.length === 1) {
        const [action] = actions;
        content = <button
            aria-expanded={action.expanded}
            aria-haspopup="dialog"
            aria-label={action.label}
            className="tw-stage-controls__record-button"
            title={action.label}
            type="button"
            onClick={action.onClick}
        >
            <span aria-hidden="true" className="tw-stage-controls__icon">🎥</span>
        </button>;
    } else {
        content = <IconMenuButton
            className="tw-stage-controls__record-menu"
            icon="🎥"
            label={idleText}
            items={[
                ...(element ? [{id: 'stage', icon: '🎥', label: japanese ? 'ステージを録画' : 'Record the stage',
                    onSelect: () => element.click()}] : []),
                ...actions.map(({id, icon, label, expanded, onClick}) =>
                    ({id: `action:${id}`, icon, label, current: expanded, onSelect: onClick}))
            ]}
        />;
    }
    return <div className="tw-stage-controls__record" ref={root}>{content}</div>;
}

class StageControlsView extends React.PureComponent<StageControlsProps, StageControlsState> {
    declare unsubscribe?: () => void;
    declare panelRoot?: HTMLElement | null;
    declare mountedPanel?: HTMLElement | null;

    constructor (props: StageControlsProps) {
        super(props);
        this.state = this.readService();
        this.handleChange = this.handleChange.bind(this);
        this.mountPanel = this.mountPanel.bind(this);
    }
    readService () {
        const {service} = this.props;
        return {controls: service.snapshot(), panel: service.panel?.() || null,
            recordButton: service.recordButton?.() || null,
            recordActions: (service.recordActionsSnapshot?.() || []).filter(action => action.visible)};
    }
    bindService () {
        this.unsubscribe?.();
        this.unsubscribe = this.props.service.subscribe(this.handleChange);
        this.handleChange();
    }
    componentDidMount () {
        this.bindService();
    }
    componentDidUpdate (previous: StageControlsProps) {
        if (previous.service !== this.props.service) this.bindService();
        this.mountPanel(this.panelRoot);
    }
    componentWillUnmount () {
        this.unsubscribe?.();
        this.mountPanel(null);
    }
    handleChange () {
        this.setState(this.readService());
    }
    mountPanel (node: HTMLElement | null) {
        const panel = node ? this.state.panel : null;
        if (this.mountedPanel && this.mountedPanel !== panel && this.mountedPanel.parentNode === this.panelRoot) {
            this.panelRoot.removeChild(this.mountedPanel);
        }
        this.panelRoot = node;
        this.mountedPanel = panel;
        if (node && panel && panel.parentNode !== node) node.appendChild(panel);
    }
    render () {
        const {isSmall, menuLocale, children} = this.props;
        const {panel, recordButton, recordActions} = this.state;
        const records = !!recordButton || recordActions.length > 0;
        // On the menu bar a control is its icon alone, to keep the tray narrow; its label is the
        // tooltip and the accessible name. Beside the stage, where there is room, the text shows too.
        const showText = !isSmall && menuLocale === undefined;
        const buttons = this.state.controls.filter(control => control.visible).map(control => (
            <button
                aria-expanded={control.expanded}
                aria-haspopup="dialog"
                aria-label={control.label}
                className="tw-stage-controls__control"
                data-extension-stage-control={control.id}
                data-runtime-dock-control={control.id}
                key={control.id}
                ref={control.ref}
                title={control.label}
                type="button"
                onClick={control.onClick}
            >
                <span aria-hidden="true" className="tw-stage-controls__icon">{control.icon}</span>
                {showText && control.text !== '' && <span className="tw-stage-controls__label">{control.text}</span>}
            </button>
        ));
        if (menuLocale === undefined) return <>
            {buttons}
            {panel && <div className="tw-stage-controls__panel" ref={this.mountPanel} />}
        </>;
        if (!buttons.length && !records && !panel && !children) return null;
        const japanese = /^ja(?:-|$)/i.test(menuLocale);
        return <>
            {records && <RecordControl recordButton={recordButton} actions={recordActions} japanese={japanese} />}
            {children}
            {(buttons.length > 0 || panel) && <div className="tw-stage-controls__menu-dock">
                {buttons.length > 0 && <div
                    className="tw-stage-controls__control-group"
                    role="group"
                    aria-label={japanese ? '機能拡張コントロールボタン領域' : 'Extension controls'}
                >
                    {buttons}
                </div>}
                {panel && <div className="tw-stage-controls__menu-panel" ref={this.mountPanel} />}
            </div>}
        </>;
    }
}

export default StageControlsView;
