import React from 'react';
import {hasProjectViews, openProjectView} from './project-view-mode.js';
import {isMacPlatform} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import {openNewProjectDialog} from './project-file-dialogs.js';
import type {Action, FolderActions, NewProjectChoices, NewProjectRequest, NewProjectResult,
    ProjectFileStorage} from './project-file-dialogs.js';

type Entry = [command: string, label: string, action: Action | undefined, showShortcut?: boolean, unavailable?: string];
interface SaveWorkspace {
    saveScope: 'project' | 'tab';
    canSaveActive: boolean;
    saveActive(): void | Promise<void>;
    subscribeSave(listener: () => void): () => void;
}

type SaveEntries = {storage: ProjectFileStorage; folder?: FolderActions; saveNew?: Action; saveAs?: Action;
    saveCommit?: Action};

function saveEntries(locale: string, {storage, folder, saveNew, saveAs, saveCommit}: SaveEntries): Entry[] {
    const ja = locale.startsWith('ja');
    return [
        // Overwrites the file or saves into the folder; with no target yet, saveNew picks one that becomes the target.
        ['save', ja ? 'プロジェクトを保存' : 'Save Project',
            storage.canSave ? storage.overwrite || folder?.save || saveNew : undefined],
        // Saves a copy and leaves the project where it is; the command id stays `save-as` for icons and hosts.
        ['save-as', ja ? 'プロジェクトのコピーを保存…' : 'Save a Copy of the Project…', storage.canSave ? saveAs : undefined],
        ...(saveCommit ? [['save-commit', ja ? '保存してコミット…' : 'Save and Commit…', saveCommit] as Entry] : [])
    ];
}

export function ProjectSaveMenu({locale, entries}: {locale: string; entries: SaveEntries}) {
    const label = locale.startsWith('ja') ? '未保存の変更があります。保存メニューを開く' :
        'Unsaved changes. Open the save menu';
    const [open, setOpen] = React.useState(false);
    const trigger = React.useRef<HTMLButtonElement>(null);
    const root = React.useRef<HTMLDivElement>(null);
    const close = () => {
        setOpen(false);
        trigger.current?.focus();
    };
    React.useEffect(() => {
        if (!open || !root.current) return;
        const node = root.current;
        const dismiss = (event: PointerEvent) => {
            if (!node.contains(event.target as Node)) setOpen(false);
        };
        node.ownerDocument.addEventListener('pointerdown', dismiss, true);
        return () => node.ownerDocument.removeEventListener('pointerdown', dismiss, true);
    }, [open]);
    const actions = saveEntries(locale, entries).filter(([, , action]) => action);
    return <div className="tw-project-file-menu__save-menu" ref={root}
        onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
        }} onKeyDown={event => {
            if (open && event.key === 'Escape') {
                event.stopPropagation();
                close();
            }
        }}>
        <button type="button" ref={trigger} className="tw-project-file-menu__save-marker" data-tw-plus-unsaved-marker aria-label={label}
            aria-expanded={actions.length ? open : undefined} disabled={!actions.length}
            onClick={() => setOpen(previous => !previous)}>*</button>
        {!open && <span className="tw-project-file-menu__save-hint" aria-hidden="true">{label}</span>}
        {open && actions.length > 0 && <div className="tw-project-file-menu__save-actions">
            {actions.map(([command, name, action]) => <button type="button" key={command} onClick={() => {
                close();
                action();
            }}>{name}</button>)}
        </div>}
    </div>;
}

type Submenu = 'open-other' | 'export-publish' | 'project-settings';
type SubmenuOpening = 'hover' | 'press';
let submenuSerial = 0;

function placeFileSubmenu(trigger: HTMLButtonElement, panel: HTMLUListElement, parent: Element) {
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

function FileSubmenu({command, label, MenuItem, opening, onOpen, onClose, className, children}: {
    command: Submenu;
    label: string;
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
        const place = () => placeFileSubmenu(button, panel, parent);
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
                }}>{label}</button>
            <ul id={id} className="tw-project-file-menu__submenu-items" ref={list} hidden={!open}>{children}</ul>
        </div>
    </MenuItem>;
}

export default function ProjectFileMenu({locale, MenuItem, MenuSection, close, entries, workspace}: {
    locale: string;
    MenuItem: React.ElementType;
    MenuSection: React.ElementType;
    close: Action;
    workspace?: SaveWorkspace;
    entries: {
        /** Creates the default project in memory. Without `createIn`, Create New Project calls it directly. */
        create: Action;
        /**
         * With it, Create New Project… opens the dialog that chooses where to create the project, and calls this
         * for a folder or a GitHub repository (see `renderNewProjectForm`). The in-memory choice still calls `create`.
         */
        createIn?: (request: NewProjectRequest, signal: AbortSignal) => Promise<NewProjectResult>;
        /** What the Create New Project… dialog offers besides the in-memory project. */
        newProject?: NewProjectChoices;
        newWindow?: Action;
        open: Action;
        openURL?: Action;
        /** Receives the same creation command as Create New Project, including its destination choices. */
        catalog?: (createProject: Action) => void;
        externalYaml?: React.ReactNode;
        externalYamlAction?: {label: string; open: Action};
        folder?: FolderActions;
        openRemote?: Action;
        storage: ProjectFileStorage;
        /**
         * Save Project for a project with no save target (no file handle, no folder): opens the save form titled
         * `projectFileDialogTitle('save', locale)`, whose file or folder becomes the project's target.
         */
        saveNew?: Action;
        /** Save a Copy of the Project…: writes a copy and never changes the project's target. */
        saveAs?: Action;
        saveCommit?: Action;
        exportProject?: Action;
        properties?: Action;
        diagnostics?: Action;
        payloads?: Action;
        extensions?: Action;
        /** Upgrade every extension the project uses to its newest compatible release. */
        upgradeExtensions?: Action;
        restore: Action;
        git?: React.ReactNode;
    };
}) {
    const ja = locale.startsWith('ja');
    const [, redraw] = React.useReducer((version: number) => version + 1, 0);
    const [openSubmenu, setOpenSubmenu] = React.useState<{command: Submenu; opening: SubmenuOpening} | null>(null);
    React.useLayoutEffect(() => workspace?.subscribeSave(redraw), [workspace]);
    const tabShortcut = workspace?.saveScope === 'tab';
    const mac = isMacPlatform();
    const item = ([command, label, action, showShortcut, unavailable]: Entry) => {
        const run = action && (() => {close(); action();});
        return <MenuItem key={command} command={command} onClick={run}>
            <span className="tw-project-file-menu__item" role="button" aria-disabled={!run || undefined} tabIndex={run ? 0 : -1}
                title={!run ? unavailable : undefined}
                aria-keyshortcuts={showShortcut ? (mac ? 'Meta+S' : 'Control+S') : undefined}
                style={!run ? {opacity: 0.5, cursor: 'default'} : undefined} onKeyDown={event => {
                    if (!run || (event.key !== 'Enter' && event.key !== ' ')) return;
                    event.preventDefault();
                    event.stopPropagation();
                    run();
                }}>{label}{showShortcut && <kbd className="tw-project-file-menu__shortcut" aria-hidden="true">{mac ? '⌘S' : 'Ctrl+S'}</kbd>}</span>
        </MenuItem>;
    };
    const e = entries;
    const submenu = (command: Submenu, label: string, children: React.ReactNode) =>
        <FileSubmenu command={command} label={label} MenuItem={MenuItem}
            opening={openSubmenu?.command === command ? openSubmenu.opening : undefined}
            onOpen={opening => setOpenSubmenu(current => current?.command === command &&
                (opening === 'hover' || current.opening === opening) ? current : {command, opening})}
            onClose={opening => setOpenSubmenu(current => current?.command === command &&
                (!opening || current.opening === opening) ? null : current)}>{children}</FileSubmenu>;
    const createIn = e.createIn;
    const createNew: Action = createIn ? () => {
        if (typeof document === 'undefined') return;
        void openNewProjectDialog(document, locale, {...e.newProject, create: e.create, createIn});
    } : e.create;
    const settings = ([
        ['properties', ja ? '作品のプロパティ' : 'Project Properties', e.properties],
        ['payloads', ja ? '組み込みデータ…' : 'Project Data…', e.payloads],
        ['extension', ja ? '機能拡張…' : 'Extensions…', e.extensions],
        ['extension-upgrade', ja ? '機能拡張をアップグレードする…' : 'Upgrade Extensions…', e.upgradeExtensions],
        ['diagnostics', ja ? '作品の診断…' : 'Project Diagnostics…', e.diagnostics]
    ] as Entry[]).filter(([, , callback]) => callback);
    const externalYaml = e.externalYamlAction ?
        item(['open-external-yaml', e.externalYamlAction.label, e.externalYamlAction.open]) : e.externalYaml;
    return <>
        {item(['new', ja ? `新しいプロジェクトを作成${createIn ? '…' : ''}` : `Create New Project${createIn ? '…' : ''}`, createNew])}
        {e.newWindow && item(['window', ja ? '新しいウィンドウ' : 'New Window', e.newWindow])}
        <MenuSection>
            {e.catalog && item(['projects', ja ? 'プロジェクト一覧…' : 'Projects…', () => e.catalog!(createNew)])}
            {item(['open', ja ? 'SB3ファイルを開く…' : 'Open SB3 File…', e.open])}
            {hasProjectViews() && item(['open-view', ja ? '閲覧専用で開く…' : 'Open for viewing…',
                () => openProjectView('view', locale)])}
            {hasProjectViews() && item(['open-play', ja ? '再生専用で開く…' : 'Open for playback…',
                () => openProjectView('play', locale)])}
            {Boolean(e.openURL || e.folder || e.openRemote || externalYaml) &&
                submenu('open-other', ja ? '別の場所から開く' : 'Open from Another Location', <>
                    {e.openURL && item(['open-url', ja ? 'SB3ファイルのURLを開く…' : 'Open SB3 File URL…', e.openURL])}
                    {/* Safari and Firefox cannot pick folders on the device. */}
                    {e.folder && item(['project-folder-open', ja ? 'フォルダを開く…' : 'Open Folder…',
                        e.folder.deviceFolders === false ? undefined : e.folder.open, false,
                        ja ? 'このブラウザーでは端末のフォルダを開けません。Chrome か Edge を使うか、ブラウザーに保存したフォルダを開いてください。' :
                            'This browser cannot open folders on your device. Use Chrome or Edge, or open a folder saved in this browser.'])}
                    {e.folder?.openBrowser && item(['project-folder-open-browser',
                        ja ? 'ブラウザーに保存したフォルダを開く…' : 'Open Folder Saved in This Browser…', e.folder.openBrowser])}
                    {e.openRemote && item(['git-open-remote',
                        ja ? 'Git のリモートリポジトリを開く…' : 'Open Remote Git Repository…', e.openRemote])}
                    {externalYaml}
                </>)}
        </MenuSection>
        <MenuSection>
            {saveEntries(locale, e).map(([command, label, action]) => item([command, label, action,
                command === 'save' && !tabShortcut]))}
            {e.folder?.checkForExternalChanges && item(['project-folder-check-for-changes', e.folder.checkForExternalChanges.label,
                e.folder.checkForExternalChanges.run])}
            {tabShortcut && item(['save-tab', ja ? 'アクティブなタブを保存' : 'Save Active Tab',
                workspace.canSaveActive ? () => {void workspace.saveActive();} : undefined, true])}
        </MenuSection>
        <MenuSection>
            {Boolean(e.exportProject || e.git) &&
                submenu('export-publish', ja ? '書き出し・公開' : 'Export and Publish', <>
                    {e.exportProject && item(['package', ja ? '書き出し…' : 'Export…', e.exportProject])}
                    {e.git}
                </>)}
            {settings.length > 0 && submenu('project-settings', ja ? '作品の設定' : 'Project Settings', settings.map(item))}
            {item(['restore', ja ? '復元ポイント' : 'Restore Points', e.restore])}
        </MenuSection>
    </>;
}
