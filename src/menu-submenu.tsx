// SPDX-License-Identifier: MPL-2.0
/** A cascading submenu of a menu bar menu, by pointer, touch and keyboard. The File and Panels menus use it. */
import React from 'react';

export type SubmenuOpening = 'hover' | 'press';
let submenuSerial = 0;

function placeSubmenu(trigger: HTMLButtonElement, panel: HTMLUListElement, parent: Element) {
    const {ownerDocument: document} = trigger;
    const view = document.defaultView;
    const viewportWidth = document.documentElement.clientWidth || view.innerWidth;
    const viewportHeight = document.documentElement.clientHeight || view.innerHeight;
    const margin = 4;
    const maxWidth = Math.max(0, viewportWidth - 2 * margin);
    const bounds = parent.getBoundingClientRect();
    const row = trigger.getBoundingClientRect();
    const room = {left: Math.max(0, bounds.left - margin), right: Math.max(0, viewportWidth - bounds.right - margin)};
    const preferred = view.getComputedStyle(trigger).direction === 'rtl' ? 'left' : 'right';
    const opposite = preferred === 'left' ? 'right' : 'left';

    panel.style.width = '';
    const naturalWidth = Math.min(maxWidth, Math.max(186, panel.getBoundingClientRect().width));
    const side = room[preferred] >= naturalWidth || (room[opposite] < naturalWidth && room[preferred] >= room[opposite]) ?
        preferred : opposite;
    // Keep the lists adjacent when possible. Only overlap the parent when neither side has a readable width.
    const width = Math.min(naturalWidth, Math.max(152, room[side]));
    panel.style.width = `${width}px`;
    const left = side === 'left' ? bounds.left - width : bounds.right;
    const height = panel.getBoundingClientRect().height;
    panel.style.left = `${Math.max(margin, Math.min(left, viewportWidth - width - margin))}px`;
    panel.style.top = `${Math.max(margin, Math.min(Math.max(row.top, bounds.top), viewportHeight - height - margin))}px`;
    trigger.dataset.side = side;
}

export function MenuSubmenu({command, label, icon, badge, MenuItem, opening, onOpen, onClose, className, children}: {
    command: string;
    label: string;
    /** Shown before the label. */
    icon?: React.ReactNode;
    /** Shown after the label. */
    badge?: React.ReactNode;
    MenuItem: React.ElementType;
    opening?: SubmenuOpening;
    onOpen(opening: SubmenuOpening): void;
    onClose(opening?: SubmenuOpening): void;
    className?: string;
    children: React.ReactNode;
}) {
    const open = Boolean(opening);
    const trigger = React.useRef<HTMLButtonElement>(null);
    const list = React.useRef<HTMLUListElement>(null);
    const hoverTimer = React.useRef<ReturnType<typeof setTimeout>>();
    const focusFirstOnOpen = React.useRef(false);
    const [id] = React.useState(() => `tw-project-file-submenu-${++submenuSerial}`);
    const items = () => [...list.current.querySelectorAll<HTMLElement>(
        'a[href], button, [tabindex]')].filter(item => item.tabIndex >= 0 && !item.matches(':disabled,[aria-disabled="true"]'));

    React.useEffect(() => () => clearTimeout(hoverTimer.current), []);
    React.useLayoutEffect(() => {
        if (!open) return;
        const button = trigger.current;
        const panel = list.current;
        const view = button.ownerDocument.defaultView;
        const parent = button.closest('li')?.parentElement ?? button;
        const place = () => placeSubmenu(button, panel, parent);
        place();
        if (focusFirstOnOpen.current) {
            focusFirstOnOpen.current = false;
            items()[0]?.focus();
        }
        view.addEventListener('resize', place);
        parent.addEventListener('scroll', place);
        return () => {
            view.removeEventListener('resize', place);
            parent.removeEventListener('scroll', place);
            delete button.dataset.side;
        };
    }, [open]);

    const hover = (event: React.PointerEvent, entering: boolean) => {
        if (event.pointerType !== 'mouse') return;
        clearTimeout(hoverTimer.current);
        hoverTimer.current = setTimeout(() => {
            if (entering) onOpen('hover');
            else onClose('hover');
        }, entering ? 120 : 180);
    };

    const navigate = (event: React.KeyboardEvent) => {
        const button = trigger.current;
        const rtl = button.ownerDocument.defaultView.getComputedStyle(button).direction === 'rtl';
        const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
        const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
        if (event.target === button && event.key === forward) {
            event.preventDefault();
            event.stopPropagation();
            focusFirstOnOpen.current = !open;
            onOpen('press');
            if (open) items()[0]?.focus();
            return;
        }
        if (!open) return;
        if (event.key === 'Escape' || event.key === backward) {
            event.preventDefault();
            event.stopPropagation();
            clearTimeout(hoverTimer.current);
            onClose();
            button.focus();
            return;
        }
        if (!list.current.contains(event.target as Node)) return;
        const available = items();
        const index = available.indexOf(event.target as HTMLElement);
        const next = {ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: available.length - 1}[event.key];
        if (next === undefined || !available.length) return;
        event.preventDefault();
        event.stopPropagation();
        available[(next + available.length) % available.length].focus();
    };

    return <MenuItem command={command} className={className} expanded={open}>
        <div className="tw-project-file-menu__submenu" onKeyDown={navigate}
            onPointerEnter={event => hover(event, true)} onPointerLeave={event => hover(event, false)}>
            <button type="button" className="tw-project-file-menu__submenu-trigger" ref={trigger}
                aria-expanded={open} aria-controls={id} onClick={event => {
                    clearTimeout(hoverTimer.current);
                    event.currentTarget.focus({preventScroll: true});
                    if (opening === 'press') onClose();
                    else onOpen('press');
                }}>{icon}{label}{badge}</button>
            <ul id={id} className="tw-project-file-menu__submenu-items" ref={list} hidden={!open}>{children}</ul>
        </div>
    </MenuItem>;
}
