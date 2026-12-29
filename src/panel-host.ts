import {createElement as element} from 'react';
import {render, unmountComponentAtNode} from 'react-dom';
import {IconMenuButton} from '@kubohiroya/turbowarp-plus-editor-windows';
import {stagePresentationItems} from './stage-launcher.ts';
import {panelLayoutIconPath} from './sprite-layout-menu.ts';
import {getDocumentWorkspace} from './document-workspace.ts';
import {paintIcon, panelViews} from './panel-icons.ts';
import {claimDrawer} from './drawer-owner.ts';
import {showNotice} from './project-notice.ts';
import type {SurfaceHost, MountedSurface, OpenRequest} from '@kubohiroya/turbowarp-plus-editor-windows/surfaces';

export type Presentation = 'tab' | 'window' | 'drawer';
export const modes: Presentation[] = ['tab', 'window', 'drawer'];
export const presentationLabels = (ja: boolean) => ja ?
    {tab: 'タブで表示', window: '別ウィンドウで表示', drawer: '引出しで表示'} :
    {tab: 'Show in a tab', window: 'Show in a separate window', drawer: 'Show in the drawer'};

export interface PanelReveal {
    mode: Presentation;
    fallback?: boolean;
    besideStage?: boolean;
}
type Report = (result: PanelReveal) => void;
interface Placement {mode: Presentation; reveal(): void; release(): void; besideStage?(): boolean}
export const showPanelNotice = (doc: Document, text: string, ja: boolean) =>
    showNotice(doc, text, {locale: ja ? 'ja' : 'en'});

// A drawer can occupy the free side of the viewport instead of covering the run view.
// Keep the requested drawer mode, even if the window is too narrow to avoid overlap.
export function drawerPlacement(width: number, stage?: Pick<DOMRect, 'left' | 'right' | 'width' | 'height'>) {
    const max = Math.min(420, Math.floor(width * .96));
    if (stage && stage.width > 0 && stage.height > 0) {
        const left = Math.max(0, Math.min(width, stage.left));
        const right = Math.max(0, Math.min(width, width - stage.right));
        // Prefer the right edge unless the stage occupies it. On small screens
        // leave the user's explicit layout choice intact.
        if (right >= 260) return {right: 0, width: Math.min(right, max), edge: 'right', besideStage: true};
        if (left >= 260) return {right: width - left, width: Math.min(left, max), edge: 'left', besideStage: true};
        return {right: 0, width: max, edge: 'left', besideStage: false};
    }
    return {right: 0, width: max, edge: 'right', besideStage: false};
}
/** Narrower than this, the left drawer is always open. A drawer has to be above it, or it would be partly hidden. */
const phoneWidth = 600;
const zIndex = {drawer: '90', aboveLeftDrawer: '130'};
interface Panel {
    id: string;
    title: string;
    content: HTMLElement;
    japanese: boolean;
    avoidStage?: boolean;
    /** Where it opens until the user chooses a place. The default is the drawer. */
    initial?: Presentation;
    /** The tab's icon, and its identity when it is not the utility tab named by `id`. */
    icon?: string;
    reference?: {providerId: string; documentId: string};
    /** Prepares a separate window, such as by copying the editor's styles. Returns what undoes it. */
    decorate?(doc: Document): (() => void) | void;
    /** On a phone the drawer is a sheet at the bottom, so that the code stays in view above a low one. */
    sheet?: 'low' | (() => 'low' | 'tall');
    /** Called when the panel is moved, hidden or shown again. */
    onChange?(): void;
    onClose(): void;
}

/** What the Panels menu needs from a panel that a panel host shows. */
export interface HostedPanel {
    /** Where the panel is on show now, or null while it is closed or hidden. */
    mode(): Presentation | null;
    show(mode?: Presentation, report?: Report): void;
    close(): void;
}
const hosted = new WeakMap<object, Map<string, HostedPanel>>();
export const hostedPanel = (vm: object, id: string) => hosted.get(vm)?.get(id);

// The editor owns content. A surface owns only its frame, never the VM or the recording.
export type PanelPopup = SurfaceHost<OpenRequest, MountedSurface> | null;
export function createPanelHost(vm: object, doc: Document, popup?: PanelPopup) {
    const workspace = getDocumentWorkspace(vm);
    return ({id, title, content, japanese: ja, avoidStage = false, initial = 'drawer', icon: tabIcon = panelViews[id as keyof typeof panelViews]?.icon,
        reference = {providerId: 'utility', documentId: id}, sheet, decorate, onChange, onClose}: Panel) => {
        const key = 'tw-plus.panel.' + id;
        let preferred: Presentation = initial;
        try {
            const saved = doc.defaultView.localStorage.getItem(key) as Presentation;
            if (modes.includes(saved)) preferred = saved;
        } catch { /* storage disabled */ }
        let current: Placement | undefined;
        let pending: (() => void) | undefined;
        const frame = doc.createElement('section');
        frame.dataset.panelHost = id;
        // A separate window that does not copy the editor's theme stays light.
        frame.style.cssText = 'color-scheme:var(--color-scheme,light);display:flex;flex-direction:column;height:100%;min-height:0;' +
            'background:light-dark(white,var(--ui-white,#111));color:light-dark(#233853,var(--text-primary,#eee));font:14px system-ui';
        const bar = doc.createElement('div');
        bar.style.cssText = 'position:relative;z-index:1;display:flex;align-items:center;gap:6px;padding:8px;' +
            'background:light-dark(#edf3fa,var(--ui-tertiary,#2e2e2e));flex-wrap:wrap';
        const heading = doc.createElement('strong');
        heading.textContent = title;
        heading.style.flex = '1 1 120px';
        if (tabIcon) {
            const image = doc.createElement('img');
            image.alt = '';
            image.style.cssText = 'width:16px;height:16px;margin-inline-end:6px;vertical-align:-3px';
            paintIcon(image, tabIcon);
            heading.prepend(image);
        }
        const menu = doc.createElement('div');
        const icon = element('svg', {viewBox: '-4 -4 24 24', fill: 'none', stroke: 'currentColor',
            strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true},
        element('path', {d: panelLayoutIconPath}));
        const label = ja ? title + '（レイアウト）' : title + ' layout';
        // The popout page only loads the surface shell. Keep its menu styles local to the frame.
        const style = doc.createElement('style');
        style.textContent = `
        .tw-panel-layout.tw-icon-menu{position:relative;color:inherit}
        .tw-panel-layout .tw-icon-menu__trigger{display:grid;place-items:center;width:32px;height:32px;padding:4px;
            color:inherit;background:transparent;border:0;border-radius:4px;cursor:pointer}
        .tw-panel-layout .tw-icon-menu__trigger-icon,.tw-panel-layout svg{display:block;width:24px;height:24px}
        .tw-panel-layout .tw-icon-menu__menu{position:absolute;top:100%;right:0;z-index:5;width:max-content;
            max-width:min(240px,75vw);padding:4px;border:1px solid light-dark(#cdd6e1,#555);
            background:light-dark(white,var(--ui-secondary,#1e1e1e));color:light-dark(#233853,var(--text-primary,#eee));
            border-radius:5px;box-shadow:0 2px 8px #30364d45}
        .tw-panel-layout .tw-icon-menu__menu button{display:flex;align-items:center;gap:8px;width:100%;
            padding:8px 12px;text-align:start;font:inherit;color:inherit;border:0;background:transparent;cursor:pointer}
        .tw-panel-layout .tw-icon-menu__item-icon svg{width:20px;height:20px}
        .tw-panel-layout button[aria-current=true]{font-weight:bold;background:light-dark(#e1effc,#3a4552)}
        .tw-panel-layout button[aria-current=true]::after{content:'✓';margin-inline-start:auto}
        .tw-panel-layout button:hover,.tw-panel-layout button:focus-visible{background:light-dark(#d7e7f9,#4a5868)}
        .tw-panel-layout button:focus-visible{outline:2px solid #227eb0}`;
        const layoutItems = (mode: Presentation) => stagePresentationItems(ja ? 'ja' : 'en', mode, {
            tab: () => show('tab'), drawer: () => show('drawer'),
            window: popup ? () => show('window') : undefined
        });
        function mountMenu(mode: Presentation) {
            render(element(IconMenuButton, {label, icon, items: layoutItems(mode), className: 'tw-panel-layout'}), menu);
        }
        const button = (label: string, text: string, action: () => void) => {
            const node = doc.createElement('button');
            node.type = 'button';
            node.title = label;
            node.setAttribute('aria-label', label);
            node.textContent = text;
            node.onclick = action;
            node.style.cssText = 'background:transparent;border:0;color:inherit;font-size:18px;cursor:pointer';
            return node;
        };
        const hide = button(ja ? '隠す' : 'Hide', '−', () => conceal());
        const status = doc.createElement('small');
        status.setAttribute('role', 'status');
        bar.append(heading, menu, hide, button(ja ? '閉じる' : 'Close', '×', () => close()));
        // Isolate content that carries a standalone overlay z-index from the layout menu.
        const body = doc.createElement('div');
        body.style.cssText = 'isolation:isolate;display:flex;flex-direction:column;flex:1;min-height:0';
        body.append(content);
        frame.append(style, bar, status, body);
        let releaseSlot: (() => void) | undefined;
        let layout: (() => void) | undefined;
        function conceal() {
            frame.parentElement.hidden = true;
            releaseSlot?.();
            onChange?.();
        }
        function close(notify = true) {
            pending?.();
            pending = undefined;
            const previous = current;
            current = undefined;
            unmountComponentAtNode(menu);
            frame.remove();
            doc.adoptNode(frame);
            previous?.release();
            if (notify && previous) onClose();
        }
        function place(next: Placement, parent: HTMLElement, tabStrip = false) {
            const previous = current;
            current = next;
            // React 16 delegates to the owning document. Rebind just the menu when moving windows.
            const restore = menu.contains(menu.ownerDocument.activeElement);
            unmountComponentAtNode(menu);
            parent.append(frame);
            // The tab strip has the title, the layout menu and the close button of a panel in a tab.
            if (!tabStrip) mountMenu(next.mode);
            bar.style.display = tabStrip ? 'none' : 'flex';
            if (restore) menu.querySelector('button')?.focus({preventScroll: true});
            hide.hidden = next.mode !== 'drawer';
            frame.dataset.panelPresentation = next.mode;
            preferred = next.mode;
            previous?.release();
            try { doc.defaultView.localStorage.setItem(key, preferred); } catch { /* session only */ }
            next.reveal();
            onChange?.();
        }
        function result(placement: Placement): PanelReveal {
            return {mode: placement.mode, ...(placement.besideStage ? {besideStage: placement.besideStage()} : {})};
        }
        function fallback(report?: Report) {
            if (!current) show('drawer', opened => report?.({...opened, fallback: true}));
            else {
                current.reveal();
                report?.({...result(current), fallback: true});
            }
            status.textContent = ja ? '表示先を開けませんでした。別の表示先を選んでください。' :
                'Unable to open this view. Choose another location.';
        }
        function show(mode: Presentation = current?.mode ?? preferred, report?: Report) {
            pending?.();
            pending = undefined;
            status.textContent = '';
            if (current?.mode === mode) {
                current.reveal();
                onChange?.();
                report?.(result(current));
                return;
            }
            if (mode === 'window') {
                try {
                    const connection = popup?.open({});
                    if (!connection) return fallback(report);
                    const cancel = () => connection.close();
                    pending = cancel;
                    connection.ready.then(({mount}) => {
                        if (pending !== cancel) return;
                        pending = undefined;
                        mount.ownerDocument.title = title;
                        const undecorate = decorate?.(mount.ownerDocument) || undefined;
                        const next: Placement = {mode, release() {undecorate?.(); cancel();},
                            reveal: () => mount.ownerDocument.defaultView?.focus()};
                        connection.disconnected.addEventListener('abort', () => {
                            if (current === next) close();
                        }, {once: true});
                        place(next, mount);
                        report?.(result(next));
                    }, () => {
                        if (pending !== cancel) return;
                        pending = undefined;
                        cancel();
                        fallback(report);
                    });
                } catch { fallback(report); }
            } else if (mode === 'tab') {
                const request = {
                    reference, icon: tabIcon, filename: title, title, transient: true, area: id,
                    layoutItems: () => layoutItems('tab'),
                    mount(parent: HTMLElement, remove: () => void, _onSaveAvailable?: () => void, host?: {tabStrip: boolean}) {
                        if (pending !== cancel) {
                            remove();
                            return {requestClose: remove, dispose() {}};
                        }
                        pending = undefined;
                        const next: Placement = {mode, release: remove, reveal: () => workspace.open(request)};
                        place({...next, reveal() {}}, parent, host?.tabStrip);
                        current = next;
                        onChange?.();
                        report?.(result(next));
                        return {requestClose: remove, dispose() {if (current === next) {
                            current = undefined;
                            unmountComponentAtNode(menu);
                            frame.remove();
                            onClose();
                        }}};
                    }
                };
                const cancel = () => {};
                pending = cancel;
                if (!workspace.open(request)) {
                    pending = undefined;
                    fallback(report);
                }
            } else {
                const drawer = doc.createElement('aside');
                drawer.dataset.panelDrawer = id;
                drawer.style.cssText = `position:fixed;inset:48px 0 0 auto;width:min(420px,96vw);z-index:${zIndex.drawer};box-shadow:-3px 2px 14px #132b4833;` +
                    'color-scheme:var(--color-scheme,light);border-left:1px solid light-dark(#bcccdc,#444)';
                doc.body.append(drawer);
                const win = doc.defaultView;
                let edge: string | undefined, besideStage = false;
                let observer: ResizeObserver | undefined;
                let stage: HTMLElement | null;
                function position() {
                    if (drawer.hidden) return;
                    // The page is wider than a phone's screen, and what is fixed to its right or bottom edge is out of view.
                    const {clientWidth, clientHeight} = doc.documentElement;
                    const width = Math.min(win.innerWidth, clientWidth || win.innerWidth);
                    const height = Math.min(win.innerHeight, clientHeight || win.innerHeight);
                    if (sheet && width < phoneWidth) {
                        const tall = typeof sheet === 'function' && sheet() === 'tall';
                        const sheetHeight = tall ? Math.max(0, height - 88) : Math.min(330, Math.round(height * .45));
                        drawer.style.inset = `${height - sheetHeight}px auto auto 0`;
                        drawer.style.width = width + 'px';
                        drawer.style.height = sheetHeight + 'px';
                        drawer.style.zIndex = zIndex.aboveLeftDrawer;
                        if (edge !== 'bottom') {
                            releaseSlot?.();
                            edge = 'bottom';
                            releaseSlot = claimDrawer(doc, edge, conceal);
                        }
                        return;
                    }
                    if (sheet) {
                        drawer.style.inset = '48px 0 0 auto';
                        drawer.style.height = '';
                    }
                    const nextStage = avoidStage ? doc.querySelector<HTMLElement>('[data-plus-stage-frame]') : null;
                    if (stage !== nextStage) {
                        if (stage) observer?.unobserve(stage);
                        stage = nextStage;
                        if (stage) observer?.observe(stage);
                    }
                    const geometry = drawerPlacement(width, stage?.getBoundingClientRect());
                    drawer.style.right = win.innerWidth - width + geometry.right + 'px';
                    drawer.style.bottom = win.innerHeight - height + 'px';
                    drawer.style.width = geometry.width + 'px';
                    besideStage = geometry.besideStage;
                    // A drawer that has no room beside the stage stays where it was, so that it does not cover the run view.
                    drawer.style.zIndex = width < phoneWidth && (besideStage || geometry.edge === 'right') ? zIndex.aboveLeftDrawer : zIndex.drawer;
                    drawer.dataset.besideStage = String(besideStage);
                    if (edge !== geometry.edge) {
                        releaseSlot?.();
                        edge = geometry.edge;
                        releaseSlot = claimDrawer(doc, edge, conceal);
                    }
                }
                if (avoidStage && win.ResizeObserver) {
                    observer = new win.ResizeObserver(position);
                    observer.observe(doc.documentElement);
                }
                win.addEventListener('resize', position);
                layout = position;
                if (avoidStage) win.addEventListener('pointerup', position);
                const next: Placement = {mode, besideStage: () => besideStage, reveal() {
                    drawer.hidden = false;
                    edge = undefined; // Claim the visible edge again, after another drawer hid us.
                    position();
                }, release() {
                    observer?.disconnect();
                    win.removeEventListener('resize', position);
                    layout = undefined;
                    win.removeEventListener('pointerup', position);
                    releaseSlot?.(); drawer.remove();
                }};
                place(next, drawer);
                report?.(result(next));
            }
        }
        const panel: HostedPanel = {
            mode: () => current && !(current.mode === 'drawer' && frame.parentElement?.hidden) ? current.mode : null,
            show, close: () => close()
        };
        const panels = hosted.get(vm) ?? new Map<string, HostedPanel>();
        hosted.set(vm, panels);
        panels.set(id, panel);
        /** Take content back that was lent out while the panel was closed. */
        const adopt = () => body.append(content);
        return {...panel, adopt,
            /** Takes up another height of the sheet. */
            layout: () => layout?.(),
            /** Puts the drawer away, as its − button does, so that it does not cover what opens behind it. */
            hideDrawer() {if (panel.mode() === 'drawer') conceal();},
            dispose() {
            close(false);
            if (panels.get(id) === panel) panels.delete(id);
        }};
    };
}
