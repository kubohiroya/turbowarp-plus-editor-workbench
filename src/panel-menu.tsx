// SPDX-License-Identifier: MPL-2.0
/**
 * The Panels menu of the menu bar: one submenu for each view that can be moved (the stage, the variables, the
 * debugger, the data inspector), which chooses the drawer, a tab, a separate window or not showing it.
 */
import React from 'react';
import {hostedPanel, presentationLabels, type Presentation} from './panel-host.js';
import {onPanelUnread, panelEntries, type PanelEntry} from './panel-registry.js';
import {paintIcon, panelViews} from './panel-icons.js';
import {MenuSubmenu, type SubmenuOpening} from './menu-submenu.js';
import type {CodeMenuProps} from './code-menu.js';
import type {createStageControlsService} from './stage-controls.js';

export interface PanelMenuProps extends Pick<CodeMenuProps, 'locale' | 'MenuLabel' | 'MenuBarMenu' |
    'MenuSection' | 'MenuItem' | 'menuClassName' | 'labelClassName' | 'caret' | 'place'> {
    vm: object;
    /** Opens the data inspector. Without it the menu does not list the inspector. */
    inspectData?(mode: Presentation): void;
    /** Tells whether the debugger has unread logs, which the menu marks with a dot. */
    stageControls?: Pick<ReturnType<typeof createStageControlsService>, 'onDebuggerUnread'> | null;
}

const choices: Presentation[] = ['drawer', 'tab', 'window'];

// A window with a column at its right edge.
const panelIcon = (
    <svg className="tw-code-menu__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2.5 4h15v12h-15zM12.5 4v12" />
    </svg>
);

function EntryIcon({icon}: {icon: string}) {
    const image = React.useRef<HTMLImageElement>(null);
    React.useLayoutEffect(() => paintIcon(image.current, icon), [icon]);
    return <img ref={image} className="tw-panel-menu__icon" width={18} height={18} alt="" draggable={false} />;
}

function UnreadDot({label}: {label: string}) {
    return <span className="tw-panel-menu__unread" role="img" aria-label={label} />;
}

export function PanelMenu({vm, locale, inspectData, stageControls, MenuLabel, MenuBarMenu, MenuSection, MenuItem,
    menuClassName, labelClassName, caret, place = 'right'}: PanelMenuProps) {
    const [open, setOpen] = React.useState(false);
    const [submenu, setSubmenu] = React.useState<{id: string; opening: SubmenuOpening} | null>(null);
    const [unread, setUnread] = React.useState(false);
    React.useEffect(() => stageControls?.onDebuggerUnread(setUnread), [stageControls]);
    const [marked, setMarked] = React.useState<ReadonlySet<string>>(new Set());
    React.useEffect(() => onPanelUnread(vm, setMarked), [vm]);
    const ja = /^ja(?:-|$)/i.test(locale);
    const logs = ja ? '未読のログがあります' : 'Unread logs';
    const news = ja ? '新しいお知らせがあります' : 'Something new';
    const close = () => {setSubmenu(null); setOpen(false);};
    const start = React.useRef<HTMLSpanElement>(null);
    // The button is near the right edge of a phone's screen. Move the menu back onto the screen.
    React.useLayoutEffect(() => {
        const list = open ? start.current?.parentElement : undefined;
        if (!list) return;
        const beyond = list.getBoundingClientRect().right - list.ownerDocument.documentElement.clientWidth + 4;
        // Not a transform, which would become the origin of the submenus.
        if (beyond > 0) list.style.marginLeft = `${-beyond}px`;
        return () => {list.style.marginLeft = '';};
    }, [open]);
    const entries = open ? panelEntries(vm) : [];
    if (open && inspectData) {
        // The sprite panes own the inspector; its panel host tells where it is.
        const inspector = () => hostedPanel(vm, 'data-inspector');
        entries.push({id: 'data-inspector', order: 40, label: () => panelViews['data-inspector'][ja ? 'ja' : 'en'],
            icon: panelViews['data-inspector'].icon,
            mode: () => inspector()?.mode() ?? null, show: inspectData, hide: () => inspector()?.close()});
    }
    const labels = presentationLabels(ja);
    const choice = (entry: PanelEntry, mode: Presentation | null, current: Presentation | null) => {
        const checked = mode === current;
        const enabled = checked || !mode || !entry.can || entry.can(mode);
        return <MenuItem key={mode ?? 'none'}>
            <button className="tw-edit-menu__command" type="button" role="menuitemradio" aria-checked={checked}
                disabled={!enabled} onClick={() => {
                    close();
                    if (mode) entry.show(mode);
                    else if (current) entry.hide();
                }}>
                <span className="tw-code-menu__check" aria-hidden="true">{checked ? '✓' : ''}</span>
                <span>{mode ? labels[mode] : (ja ? '表示しない' : 'Do not show')}</span>
            </button>
        </MenuItem>;
    };
    return <MenuLabel open={open} onOpen={() => setOpen(true)} onClose={close}>
        {panelIcon}
        <span className={labelClassName}>{ja ? 'パネル' : 'Panels'}</span>
        {(unread || marked.size > 0) && <UnreadDot label={unread ? logs : news} />}
        {caret && <img src={caret} draggable={false} width={8} height={5} alt="" />}
        <MenuBarMenu className={menuClassName} open={open} place={place}>
            <span ref={start} hidden />
            {[entries.filter(entry => entry.order < 50), entries.filter(entry => entry.order >= 50)].map((group, index) =>
                group.length > 0 && <MenuSection key={index}>
                {group.map(entry => {
                    const current = entry.mode();
                    const opening = submenu?.id === entry.id ? submenu.opening : undefined;
                    return <MenuSubmenu key={entry.id} command={entry.id} label={entry.label(ja)}
                        icon={entry.icon && <EntryIcon icon={entry.icon} />} MenuItem={MenuItem}
                        badge={unread && entry.id === 'debugger' ? <UnreadDot label={logs} /> :
                            marked.has(entry.id) && <UnreadDot label={news} />}
                        opening={opening} onOpen={next => setSubmenu(value =>
                            value?.id === entry.id && value.opening === 'press' ? value : {id: entry.id, opening: next})}
                        onClose={from => setSubmenu(value =>
                            value?.id === entry.id && (!from || value.opening === from) ? null : value)}>
                        {choices.map(mode => choice(entry, mode, current))}
                        {choice(entry, null, current)}
                    </MenuSubmenu>;
                })}
            </MenuSection>)}
        </MenuBarMenu>
    </MenuLabel>;
}

export const renderPanelMenu = (props: PanelMenuProps) => <PanelMenu {...props} />;
