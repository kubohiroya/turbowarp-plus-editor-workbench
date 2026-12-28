// SPDX-License-Identifier: MPL-2.0
import React from 'react';
import {createPortal, flushSync} from 'react-dom';
import {createSurface, pendingSurfaceEdits, recordSurface} from '@kubohiroya/turbowarp-plus-editor-windows/surfaces';
import type {SurfaceHost, SurfaceRecovery} from '@kubohiroya/turbowarp-plus-editor-windows/surfaces';
import type {SurfaceState} from '@kubohiroya/turbowarp-plus-editor-windows/surfaces';
import {DockablePanel, OpenWindowButton, useWindowHost} from '@kubohiroya/turbowarp-plus-editor-windows';

import {getDocumentWorkspace} from './document-workspace.js';
import type {DrawerViewId} from './drawer-views.js';
import {drawerIcons} from './panel-icons.js';
import type {Presentation} from './panel-host.js';
import {registerPanel} from './panel-registry.js';
import {showBlockedWindowNotice} from './project-notice.js';
import {stagePresentationItems} from './stage-launcher.js';

/** The views of the left drawer, by panel id. The Panels menu lists them after the views for running a project. */
const drawerPanels: Record<string, {view: DrawerViewId; order: number}> = {
    'sprite-list': {view: 'sprites', order: 50},
    project: {view: 'project', order: 60},
    'git-history': {view: 'git-history', order: 70},
    agents: {view: 'agents', order: 80}
};

export interface PanelMount {
        mount: HTMLElement;
        presentation?: 'internal' | 'external';
    }
export interface PanelRequest {
        id: string;
        title: string;
        rememberPlacement: boolean;
        presentation: 'internal';
        layer?: 'utility';
        openExternal?: () => void;
        /** Opens in a tab of the workspace instead of an internal window. */
        tab?: boolean;
    }
export interface PanelProps {
        id: string;
        title: string;
        children?: React.ReactNode;
        render?: (floating: boolean, mount?: HTMLElement | null) => React.ReactNode;
        actionMount?: HTMLElement | null;
        dockHeight?: number;
        className?: string;
        externalOnly?: boolean;
        externalHost?: SurfaceHost<undefined, PanelMount>;
        decorate?: (document: Document) => () => void;
        renderInExternalDocument?: boolean;
        onDockActionChange?: (actions: {kind: SurfaceState<PanelMount>['kind']; dock(): void;
            undock(): void; external: boolean; mount?: HTMLElement} | null) => void;
        alwaysShowUndock?: boolean;
        openLabel?: string;
        dockRequest?: number;
        renderDockHeading?: (action: React.ReactNode) => React.ReactNode;
        layer?: 'utility';
    }

export function createBasicPanel({WindowLayoutContext, PopupLayout, surfaceRecovery, styles}: {
    WindowLayoutContext: React.Context<any>;
    PopupLayout: React.ComponentType<{window: Window; locale: string; onDock(): void}>;
    surfaceRecovery: SurfaceRecovery;
    styles: Record<string, string>;
}) {
    // React 16 needs an explicit subscription to the external layout state.
    function useLostWindow(recovery: SurfaceRecovery | null | undefined, id: string) {
        const [lost, setLost] = React.useState(() => Boolean(recovery?.isLost(id)));
        React.useEffect(() => {
            if (!recovery) return;
            const update = () => setLost(recovery.isLost(id));
            update();
            return recovery.subscribe(update);
        }, [recovery, id]);
        return Boolean(recovery) && lost;
    }
    // Inputs commit on blur, so blurring the external document collects an unfinished edit.
    const commitInput = (mount?: HTMLElement | null) => {
        const active = mount?.ownerDocument.activeElement as HTMLElement | null | undefined;
        if (active && active !== mount.ownerDocument.body) active.blur?.();
    };




    function DockableBasicPanel({host, id, title, children, render, actionMount, dockHeight, className,
        externalHost, externalOnly, decorate, renderInExternalDocument, onDockActionChange, alwaysShowUndock, openLabel, renderDockHeading, layer, dockRequest}: PanelProps & {host: NonNullable<ReturnType<typeof useWindowHost>>}) {
        const {showUndock, locale, plusLayout, vm, drawerView, selectDrawerView, targetsPinned, setTargetsPinned} =
            React.useContext(WindowLayoutContext);
        const drawerPanel = plusLayout && vm ? drawerPanels[id] : undefined;
        const folded = React.useRef(false);
        const openTab = React.useRef<(request: PanelRequest) => ReturnType<SurfaceHost<undefined, PanelMount>['open']>>();
        const canUndock = alwaysShowUndock || showUndock;
        const [state, setState] = React.useState<SurfaceState<PanelMount>>({kind: 'docked'});
        const action = React.useRef(null);
        const undecorate = React.useRef(null);
        const unmounting = React.useRef(false);
        const fallback = React.useRef<PanelRequest | null>(null);
        const openWindow = React.useRef<() => ReturnType<SurfaceHost<undefined, PanelMount>['open']>>();
        openWindow.current = () => {
            const opened = externalHost?.open(undefined) ?? null;
            if (externalHost && !opened) showBlockedWindowNotice(document, locale);
            return opened;
        };
        const surface = React.useMemo(() => createSurface<PanelRequest | undefined, PanelMount>({
            open: request => request?.tab ? openTab.current(request) :
                request?.presentation === 'internal' ? host.open(request) : openWindow.current()
        }, next => {
            if (externalHost) recordSurface(surfaceRecovery, id, next, target => target.presentation !== 'internal');
            if (next.kind === 'external' && next.target.presentation !== 'internal') {
                undecorate.current = decorate(next.target.mount.ownerDocument);
            }
            if (next.kind === 'docked' && fallback.current) {
                const retry = fallback.current;
                fallback.current = null;
                if (next.reason === 'blocked' || next.reason === 'failed') {
                    surface.undock(retry);
                    return;
                }
            }
            if (next.kind === 'docked' && undecorate.current) {
                if (!unmounting.current) flushSync(() => setState(next));
                undecorate.current();
                undecorate.current = null;
                return;
            }
            if (!unmounting.current) setState(next);
        }), [host, externalHost, decorate, id]);
        const lost = useLostWindow(externalHost ? surfaceRecovery : null, id);
        React.useLayoutEffect(() => {
            unmounting.current = false;
            return () => {
                unmounting.current = true;
                fallback.current = null;
                surface.dock();
            };
        }, [surface]);
        React.useLayoutEffect(() => {
            if (!canUndock || state.kind !== 'docked' || state.reason !== 'returned' && state.reason !== 'disconnected') return;
            const frame = requestAnimationFrame(() => action.current?.querySelector('button')?.focus({preventScroll: true}));
            return () => cancelAnimationFrame(frame);
        }, [canUndock, state]);

        const undock = React.useCallback(() => {
            // A window that was external when the editor closed reopens there, one panel per click.
            if (externalOnly || (externalHost && (!plusLayout || lost))) {
                surface.undock(undefined);
                return;
            }
            const request: PanelRequest = {id, title, rememberPlacement: true, presentation: 'internal', layer};
            if (externalHost) request.openExternal = () => {
                surface.dock();
                fallback.current = request;
                surface.undock(undefined);
            };
            surface.undock(request);
        }, [surface, id, title, externalHost, externalOnly, plusLayout, layer, lost]);
        const japanese = /^ja(?:-|$)/i.test(locale);
        const mount = state.kind === 'external' ? state.target.mount : undefined;
        const externalMount = state.kind === 'external' && state.target.presentation !== 'internal' ? state.target.mount : null;
        const returnHere = React.useCallback(() => {
            commitInput(externalMount);
            surface.dock();
        }, [surface, externalMount]);
        const inTab = state.kind === 'external' && state.target.presentation === 'internal';
        const panel = {
            mode: (state.kind === 'external' ? inTab ? 'tab' : 'window' :
                drawerPanel && drawerView === drawerPanel.view && targetsPinned ? 'drawer' : null) as Presentation | null,
            can: (mode: Presentation) => mode === 'drawer' || (mode === 'window' ? Boolean(externalHost) :
                Boolean(vm && getDocumentWorkspace(vm).available)),
            show(mode: Presentation) {
                if (mode === panel.mode) return;
                if (state.kind !== 'docked') returnHere();
                if (mode === 'drawer') {
                    selectDrawerView(drawerPanel.view);
                    setTargetsPinned(true);
                } else if (mode === 'window') surface.undock(undefined);
                else surface.undock({id, title, rememberPlacement: false, presentation: 'internal', tab: true});
            },
            hide() {
                folded.current = false;
                if (state.kind !== 'docked') returnHere();
                // The view comes back to the drawer, which folds away if it would show there.
                if (drawerView === drawerPanel.view) setTargetsPinned(false);
            }
        };
        const latest = React.useRef(panel);
        latest.current = panel;
        // A drawer that shows this view has nothing left in it while the view is in a tab or a window.
        const away = Boolean(drawerPanel) && state.kind === 'external';
        const drawerState = React.useRef({drawerView, targetsPinned, selectDrawerView, setTargetsPinned});
        drawerState.current = {drawerView, targetsPinned, selectDrawerView, setTargetsPinned};
        React.useLayoutEffect(() => {
            if (!away) return;
            const {drawerView, targetsPinned, setTargetsPinned} = drawerState.current;
            if (drawerView === drawerPanel.view && targetsPinned) {
                folded.current = true;
                setTargetsPinned(false);
            }
            return () => {
                if (!folded.current) return;
                folded.current = false;
                const current = drawerState.current;
                // The user may have opened the drawer with another view meanwhile.
                if (current.targetsPinned) return;
                current.selectDrawerView(drawerPanel.view);
                current.setTargetsPinned(true);
            };
        }, [away]);
        openTab.current = request => {
            const closed = new AbortController();
            let remove: (() => void) | undefined;
            let opened: (target: PanelMount) => void;
            const ready = new Promise<PanelMount>(resolve => {opened = resolve;});
            const available = getDocumentWorkspace(vm).open({
                reference: {providerId: 'drawer-view', documentId: request.id}, filename: request.title, title: request.title,
                icon: drawerIcons[drawerPanel.view], transient: true, area: request.id,
                layoutItems: () => stagePresentationItems(locale, 'tab', {
                    drawer: () => latest.current.show('drawer'),
                    window: latest.current.can('window') ? () => latest.current.show('window') : undefined
                }),
                mount(element, close) {
                    remove = close;
                    element.classList.add(styles.drawerViewTab);
                    opened({mount: element, presentation: 'internal'});
                    return {requestClose: close, dispose() {
                        // The tab is going away by itself.
                        remove = undefined;
                        closed.abort();
                    }};
                }
            });
            return available ? {ready, disconnected: closed.signal, close: () => remove?.()} : null;
        };
        const drawerViewId = drawerPanel?.view;
        React.useLayoutEffect(() => drawerViewId && registerPanel(vm, {
            id, order: drawerPanels[id].order, label: () => title,
            icon: drawerIcons[drawerViewId],
            mode: () => latest.current.mode,
            can: mode => latest.current.can(mode),
            show: mode => latest.current.show(mode),
            hide: () => latest.current.hide()
        }), [vm, id, drawerViewId, title]);
        const lastDockRequest = React.useRef(dockRequest);
        React.useEffect(() => {
            if (dockRequest === lastDockRequest.current) return;
            lastDockRequest.current = dockRequest;
            if (!dockRequest || state.kind === 'docked') return;
            // Returning an external panel flushes React before its document is closed.
            queueMicrotask(() => {
                if (!unmounting.current) returnHere();
            });
        }, [dockRequest, state.kind, returnHere]);
        React.useEffect(() => externalMount ? pendingSurfaceEdits.register(() => commitInput(externalMount)) : undefined,
            [externalMount]);
        React.useLayoutEffect(() => {
            if (!onDockActionChange) return;
            onDockActionChange({kind: state.kind, dock: returnHere, undock,
                external: Boolean(externalHost && (externalOnly || !plusLayout || lost)), mount: externalMount ?? undefined});
            return () => onDockActionChange(null);
        }, [onDockActionChange, state.kind, returnHere, undock, externalHost, externalOnly, plusLayout, externalMount, lost]);
        React.useLayoutEffect(() => {
            if (externalMount) externalMount.ownerDocument.title = title;
        }, [externalMount, title]);
        const content = render ? render(Boolean(mount), externalMount) : children;
        // Create target controls in the child document so React delegates input there.
        const nativeContent = externalMount && renderInExternalDocument ?
            createPortal(<div className={styles.externalPanel}>
                {plusLayout && <div className={styles.popupTools}>
                    <PopupLayout window={externalMount.ownerDocument.defaultView} locale={locale} onDock={returnHere} />
                </div>}
                {content}
            </div>, externalMount) : null;

        const openAction = canUndock && !mount && <span className={styles.openWindowAction} ref={action}>
            <OpenWindowButton
                disabled={state.kind === 'opening'}
                label={lost ? (japanese ? '別画面で開き直す' : 'Reopen in another window') :
                    openLabel ?? (japanese ? '別画面で開く' : 'Open in another window')}
                onOpen={undock}
            />
        </span>;
        const focusable = Boolean(openAction && actionMount === undefined);
        return <div className={className ? `${styles.basicPanel} ${className}` : styles.basicPanel}
            style={mount ? {minBlockSize: dockHeight} : undefined}
            tabIndex={focusable ? -1 : undefined}
            onClick={focusable ? event => {
                const node = event.currentTarget;
                const target = event.target as HTMLElement;
                if (node.contains(target) && !target.closest('button, input, a, select, textarea, [tabindex]') &&
                    !node.contains(node.ownerDocument.activeElement)) node.focus({preventScroll: true});
            } : undefined}>
            {actionMount === undefined ? (
                renderDockHeading ? !mount && renderDockHeading(openAction) : <div className={styles.basicPanelHeading}>
                    <h2>{title}</h2>
                    {openAction}
                </div>
            ) : (actionMount && openAction && createPortal(openAction, actionMount))}
            <DockablePanel
                dockLabel={japanese ? 'ここに戻す' : 'Return here'}
                mount={mount}
                onDock={returnHere}
            >{nativeContent ? null : content}</DockablePanel>
            {nativeContent}
        </div>;
    }

    function BasicPanel({children, ...options}: PanelProps) {
        const host = useWindowHost();
        return host ? <DockableBasicPanel {...options} host={host}>{children}</DockableBasicPanel> :
            <>{options.renderDockHeading?.(null)}{options.render ? options.render(false) : children}</>;
    }

    return {BasicPanel};
}
