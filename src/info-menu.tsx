import React from 'react';
import {PlusDialogActions, PlusDialogFrame} from '@kubohiroya/turbowarp-plus-editor-windows';
import type {ProjectFormatSource} from './project-tools/format-source.js';
import {requestTutorialLayout, useLayoutPreference, type LayoutPreference} from './layout-preference.js';

export const projectTitleFieldClassName = 'tw-info-menu__project-title-field';
export const projectTitleGroupClassName = 'tw-info-menu__project-title-group';

type MenuAction = {
    /** An image URL, or an inline icon such as an SVG drawn with `currentColor`. */
    icon: string | React.ReactNode;
    onClick: React.MouseEventHandler<HTMLButtonElement>;
};

type RuntimeItemProps = {
    children: React.ReactNode;
    className?: string;
    closeOnSelect?: boolean;
    onClick: React.MouseEventHandler<HTMLButtonElement>;
};

export interface ProjectSettingsMenuProps {
    leading?: boolean;
    displaySettings?: {
        items: React.ReactNode;
        open: boolean;
        onOpen(): void;
        onClose(): void;
    };
    renderRuntimeSettings?: (Item: React.ComponentType<RuntimeItemProps>) => React.ReactNode;
    addons?: MenuAction;
    advanced?: MenuAction;
    /** Opens the AI agent settings; listed right after the advanced settings. */
    aiAgents?: MenuAction;
    /** Opens the cache management screen (see `./cache-manager`); listed after the AI agent settings. */
    cacheManager?: Pick<MenuAction, 'onClick'>;
}

interface ProjectInfoMenuProps extends ProjectSettingsMenuProps {
    locale: string;
    version: string;
    logo: string;
    projectFormat?: ProjectFormatSource;
    layoutPreference?: LayoutPreference;
    beforeLayoutChange?(enabled: boolean): Promise<boolean>;
    openAbout?(): void;
    openPrivacy?(): void;
    coursesUrl?: string;
    sourceUrl?: string;
    githubConnection?: MenuAction;
}

type Submenu = 'display' | 'runtime';

// Octicons mark-github-16 and law-16. See the distribution's NOTICE.
const githubPath = 'M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656';
const licensePath = 'M8.75.75V2h.985c.304 0 .603.08.867.231l1.29.736c.038.022.08.033.124.033h2.234a.75.75 0 0 1 0 1.5h-.427l2.111 4.692a.75.75 0 0 1-.154.838l-.53-.53.529.531-.001.002-.002.002-.006.006-.006.005-.01.01-.045.04c-.21.176-.441.327-.686.45C14.556 10.78 13.88 11 13 11a4.498 4.498 0 0 1-2.023-.454 3.544 3.544 0 0 1-.686-.45l-.045-.04-.016-.015-.006-.006-.004-.004v-.001a.75.75 0 0 1-.154-.838L12.178 4.5h-.162c-.305 0-.604-.079-.868-.231l-1.29-.736a.245.245 0 0 0-.124-.033H8.75V13h2.5a.75.75 0 0 1 0 1.5h-6.5a.75.75 0 0 1 0-1.5h2.5V3.5h-.984a.245.245 0 0 0-.124.033l-1.289.737c-.265.15-.564.23-.869.23h-.162l2.112 4.692a.75.75 0 0 1-.154.838l-.53-.53.529.531-.001.002-.002.002-.006.006-.016.015-.045.04c-.21.176-.441.327-.686.45C4.556 10.78 3.88 11 3 11a4.498 4.498 0 0 1-2.023-.454 3.544 3.544 0 0 1-.686-.45l-.045-.04-.016-.015-.006-.006-.004-.004v-.001a.75.75 0 0 1-.154-.838L2.178 4.5H1.75a.75.75 0 0 1 0-1.5h2.234a.249.249 0 0 0 .125-.033l1.288-.737c.265-.15.564-.23.869-.23h.984V.75a.75.75 0 0 1 1.5 0Zm2.945 8.477c.285.135.718.273 1.305.273s1.02-.138 1.305-.273L13 6.327Zm-10 0c.285.135.718.273 1.305.273s1.02-.138 1.305-.273L3 6.327Z';

const cacheIcon = (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <ellipse cx="8" cy="3.5" rx="5.25" ry="2" />
        <path d="M2.75 3.5v9c0 1.1 2.35 2 5.25 2s5.25-.9 5.25-2v-9M2.75 8c0 1.1 2.35 2 5.25 2s5.25-.9 5.25-2" />
    </svg>
);

const newTabIcon = (
    <svg className="tw-info-menu__new-tab-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M8 3H3v10h10V8M10 3h3v3m0-3L7 9" />
    </svg>
);

let formatDescriptionSerial = 0;

export function ProjectInfoMenu({
    locale, version, logo, projectFormat, layoutPreference, beforeLayoutChange, leading, displaySettings, renderRuntimeSettings, addons, advanced, githubConnection, aiAgents, cacheManager,
    openAbout, openPrivacy, coursesUrl, sourceUrl = 'https://github.com/kubohiroya/turbowarp-plus-editor'
}: ProjectInfoMenuProps) {
    const newLayoutEnabled = useLayoutPreference(layoutPreference);
    const [changingLayout, setChangingLayout] = React.useState(false);
    // The layout the person is asked to switch to, while the confirmation is open.
    const [layoutQuestion, setLayoutQuestion] = React.useState<boolean | null>(null);
    const menu = React.useRef<HTMLDetailsElement>(null);
    const trigger = React.useRef<HTMLElement>(null);
    const displayTrigger = React.useRef<HTMLButtonElement>(null);
    const runtimeTrigger = React.useRef<HTMLButtonElement>(null);
    const displayList = React.useRef<HTMLUListElement>(null);
    const [open, setOpen] = React.useState(false);
    const [submenu, setSubmenu] = React.useState<Submenu>(null);
    const japanese = /^ja(?:-|$)/i.test(locale);
    const label = japanese ? 'TurboWarp Plus プロジェクト情報' : 'TurboWarp Plus project information';
    const format = projectFormat?.getSnapshot() ?? 'unknown';
    const [, refreshFormat] = React.useReducer((revision: number) => revision + 1, 0);
    React.useLayoutEffect(() => {
        if (!projectFormat) return;
        const refresh = () => { if (projectFormat.getSnapshot() !== format) refreshFormat(); };
        const unsubscribe = projectFormat.subscribe(refresh);
        refresh();
        return unsubscribe;
    }, [projectFormat, format]);
    const [formatDescriptionId] = React.useState(() => `tw-info-menu-format-${++formatDescriptionSerial}`);
    const formatName = format === 'plus' ? 'TurboWarp+' : format === 'standard' ?
        (japanese ? '標準' : 'Standard') : (japanese ? '未確認' : 'Unknown');
    // With a layout choice, the logo is in color while the Plus layout is on and gray while it is off.
    // Without one, it shows the project format as before: gray for a standard project.
    const grayLogo = layoutPreference ? !newLayoutEnabled : format === 'standard';
    const formatDescription = japanese ? `プロジェクト形式：${formatName}` : `Project format: ${formatName}`;
    const product = `TurboWarp Plus Editor ${version}`;
    const displayLabel = japanese ? '表示設定' : 'Display settings';
    const runtimeLabel = japanese ? '動作設定' : 'Runtime settings';
    const newTabLabel = japanese ? '別のタブで開きます' : 'Opens in a new tab';
    const aboutLabel = japanese ? `${product}について` : `About ${product}`;
    const layoutText = layoutQuestion === null ? null : layoutQuestion ? (japanese ? {
        title: 'TurboWarp Plus Editorレイアウトの有効化',
        message: 'TurboWarp Editorの標準的なレイアウトではなく、TurboWarp Plus Editorの使いやすく再編されたレイアウトと便利な機能を実現するアドオンを有効化します。もしも気に入らなかったら、いつでも元に戻すことができます。',
        confirm: '有効化する'
    } : {
        title: 'Enable the TurboWarp Plus Editor Layout',
        message: 'Instead of the standard TurboWarp Editor layout, this enables the addons that give TurboWarp Plus Editor its reorganized, easier-to-use layout and handy features. If you don’t like it, you can switch back at any time.',
        confirm: 'Enable'
    }) : (japanese ? {
        title: 'TurboWarp Plus Editorレイアウトの無効化',
        message: 'TurboWarp Plus Editorの使いやすく再編されたレイアウトと便利な機能を実現するアドオンを無効化し、TurboWarp Editorの標準的なレイアウトに戻します。なお、もしあなたが望むならば、いつでも再び有効化することができます。',
        confirm: '無効化する'
    } : {
        title: 'Disable the TurboWarp Plus Editor Layout',
        message: 'This disables the addons that give TurboWarp Plus Editor its reorganized, easier-to-use layout and handy features, and returns to the standard TurboWarp Editor layout. You can enable it again at any time if you wish.',
        confirm: 'Disable'
    });

    const closeDisplay = displaySettings?.onClose;
    const close = React.useCallback(() => {
        if (submenu === 'display') closeDisplay?.();
        setSubmenu(null);
        setOpen(false);
    }, [submenu, closeDisplay]);
    const closeAndFocus = React.useCallback(() => {
        close();
        trigger.current.focus({preventScroll: true});
    }, [close]);

    React.useEffect(() => {
        if (!open) return;
        const node = menu.current;
        const dismiss = (event: PointerEvent) => {
            if (!node.contains(event.target as Node)) close();
        };
        node.ownerDocument.addEventListener('pointerdown', dismiss, true);
        return () => node.ownerDocument.removeEventListener('pointerdown', dismiss, true);
    }, [open, close]);

    // The native theme and language actions close the GUI settings menu when selected.
    React.useEffect(() => {
        if (submenu === 'display' && !displaySettings?.open) closeAndFocus();
    }, [submenu, displaySettings?.open, closeAndFocus]);

    // Closing a modal dialog puts focus back where it was when the dialog opened, so the trigger takes the focus
    // only after the frame has unmounted.
    const focusTriggerAfterDialog = React.useRef(false);
    React.useEffect(() => {
        if (layoutQuestion !== null || !focusTriggerAfterDialog.current) return;
        focusTriggerAfterDialog.current = false;
        trigger.current?.focus({preventScroll: true});
    }, [layoutQuestion]);

    const answerLayoutQuestion = async (confirmed: boolean) => {
        const enabled = layoutQuestion;
        if (enabled === null || changingLayout) return;
        focusTriggerAfterDialog.current = true;
        setLayoutQuestion(null);
        if (confirmed) {
            setChangingLayout(true);
            try {
                if (!beforeLayoutChange || await beforeLayoutChange(enabled)) layoutPreference.setEnabled(enabled);
            } finally {
                setChangingLayout(false);
            }
        }
        trigger.current?.focus({preventScroll: true});
    };

    React.useLayoutEffect(() => {
        if (!displayList.current) return;
        // The reused GUI settings are list items whose click handlers live on the item or its content.
        for (const item of displayList.current.querySelectorAll('li')) item.tabIndex = 0;
    }, [submenu]);

    const RuntimeItem = React.useCallback(function RuntimeItem({children, className, closeOnSelect, onClick}: RuntimeItemProps) {
        return <button className={className ? `tw-info-menu__entry ${className}` : 'tw-info-menu__entry'} type="button"
            onClick={event => {
                if (closeOnSelect) close();
                onClick(event);
            }}>
            {children}
        </button>;
    }, [close]);

    const toggleSubmenu = (name: Submenu) => {
        if (submenu === 'display') closeDisplay?.();
        if (submenu === name) {
            setSubmenu(null);
            return;
        }
        if (name === 'display') displaySettings.onOpen();
        setSubmenu(name);
    };
    const action = (label: string, item: MenuAction, opensInNewTab = false) => item && (
        <button className="tw-info-menu__entry" type="button" title={opensInNewTab ? newTabLabel : undefined} onClick={event => {
            close();
            item.onClick(event);
        }}>
            {typeof item.icon === 'string' ? <img src={item.icon} alt="" draggable={false} /> : item.icon}
            {label}
            {opensInNewTab && newTabIcon}
        </button>
    );
    const activateDisplayItem = (event: React.KeyboardEvent<HTMLUListElement>) => {
        if ((event.key !== 'Enter' && event.key !== ' ') || !(event.target instanceof HTMLLIElement)) return;
        event.preventDefault();
        const content = event.target.firstElementChild;
        (content instanceof HTMLElement ? content : event.target).click();
    };

    const className = leading ? `tw-info-menu tw-info-menu__leading` : 'tw-info-menu';
    return <><details className={className} ref={menu} open={open} onKeyDown={event => {
        if (event.key === ' ' &&
                (event.target instanceof HTMLButtonElement || event.target === trigger.current)) {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) (event.target as HTMLElement).click();
            return;
        }
        if (event.key !== 'Escape' || !open) return;
        event.preventDefault();
        event.stopPropagation();
        if (submenu) {
            const button = submenu === 'display' ? displayTrigger : runtimeTrigger;
            toggleSubmenu(submenu);
            button.current.focus({preventScroll: true});
            return;
        }
        closeAndFocus();
    }}>
        <summary ref={trigger} aria-label={label} aria-describedby={projectFormat ? formatDescriptionId : undefined}
            title={projectFormat ? formatDescription : label} onClick={event => {
            event.preventDefault();
            if (open) close();
            else setOpen(true);
        }}>
            <img src={logo} alt="" draggable={false} className={grayLogo ? 'tw-info-menu__standard-logo' : undefined} />
            {projectFormat && <span id={formatDescriptionId} hidden>{formatDescription}</span>}
        </summary>
        <nav aria-label={label}>
            {layoutPreference && <button className="tw-info-menu__entry" type="button" role="menuitemcheckbox"
                aria-checked={newLayoutEnabled} disabled={changingLayout} onClick={() => {
                    if (changingLayout) return;
                    close();
                    setLayoutQuestion(!newLayoutEnabled);
                }}>
                <span className="tw-info-menu__check" aria-hidden="true">{newLayoutEnabled ? '☑️' : ''}</span>
                {japanese ? '新レイアウトを有効化' : 'Enable new layout'}
            </button>}
            {openPrivacy && <button className={`tw-info-menu__entry tw-info-menu__indented`} type="button" onClick={() => {
                close();
                openPrivacy();
            }}>{japanese ? 'プライバシー' : 'Privacy'}</button>}
            {displaySettings && <div className="tw-info-menu__branch">
                <button className={`tw-info-menu__entry tw-info-menu__indented`} type="button" ref={displayTrigger}
                    aria-expanded={submenu === 'display'} onClick={() => toggleSubmenu('display')}>
                    {displayLabel}<span className="tw-info-menu__caret" aria-hidden="true" />
                </button>
                {submenu === 'display' && <ul className={`tw-info-menu__flyout tw-info-menu__display`} ref={displayList}
                    aria-label={displayLabel} onKeyDown={activateDisplayItem}>
                    {displaySettings.items}
                </ul>}
            </div>}
            {renderRuntimeSettings && <div className="tw-info-menu__branch">
                <button className={`tw-info-menu__entry tw-info-menu__indented`} type="button" ref={runtimeTrigger}
                    aria-expanded={submenu === 'runtime'} onClick={() => toggleSubmenu('runtime')}>
                    {runtimeLabel}<span className="tw-info-menu__caret" aria-hidden="true" />
                </button>
                {submenu === 'runtime' && <div className="tw-info-menu__flyout" role="group" aria-label={runtimeLabel}>
                    {renderRuntimeSettings(RuntimeItem)}
                </div>}
            </div>}
            {action(japanese ? 'アドオン' : 'Addons', addons, true)}
            {action(japanese ? '高度な設定' : 'Advanced Settings', advanced)}
            {action(japanese ? 'GitHub 接続設定…' : 'GitHub Connection Settings…', githubConnection)}
            {action(japanese ? 'AI エージェント設定…' : 'AI agent settings…', aiAgents)}
            {action(japanese ? 'キャッシュ管理…' : 'Cache management…', cacheManager && {icon: cacheIcon, onClick: cacheManager.onClick})}
            <hr className="tw-info-menu__divider" />
            {openAbout ? <button className="tw-info-menu__entry" type="button" onClick={() => {
                close();
                openAbout();
            }}><img src={logo} alt="" draggable={false} />{aboutLabel}</button> :
                <a className="tw-info-menu__entry" href="./" target="_blank" rel="noreferrer"
                    title={newTabLabel} onClick={close}>
                    <img src={logo} alt="" draggable={false} />
                    {aboutLabel}
                    {newTabIcon}
                </a>}
            {coursesUrl && <a className="tw-info-menu__entry" href={coursesUrl}
                target="_blank" rel="noopener noreferrer" title={newTabLabel} onClick={event => {
                    closeAndFocus();
                    if (!layoutPreference || layoutPreference.read()) return;
                    event.preventDefault();
                    const document = event.currentTarget.ownerDocument;
                    void requestTutorialLayout(layoutPreference, document, locale, beforeLayoutChange).then(accepted => {
                        if (accepted) document.defaultView?.open(coursesUrl, '_blank', 'noopener,noreferrer');
                    });
                }}>
                <span className="tw-info-menu__tutorial-icon" aria-hidden="true" />
                {japanese ? 'TurboWarp Plus Editorチュートリアル' : 'TurboWarp Plus Editor tutorial'}
                {newTabIcon}
            </a>}
            <a className="tw-info-menu__entry" href={sourceUrl}
                target="_blank" rel="noreferrer" title={newTabLabel} onClick={close}>
                <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d={githubPath} /></svg>
                {japanese ? 'TurboWarp Plus Editorのソースコード' : 'TurboWarp Plus Editor source code'}
                {newTabIcon}
            </a>
            <a className="tw-info-menu__entry" href="credits.html" target="_blank" rel="noreferrer"
                title={newTabLabel} onClick={close}>
                <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d={licensePath} /></svg>
                {japanese ? 'TurboWarpのライセンスとクレジット' : 'TurboWarp licenses and credits'}
                {newTabIcon}
            </a>
        </nav>
    </details>
    {layoutText && <PlusDialogFrame title={layoutText.title} size="small" className="tw-info-menu__layout-dialog"
        closeLabel={japanese ? '閉じる' : 'Close'} onRequestClose={() => void answerLayoutQuestion(false)}
        actions={<PlusDialogActions>
            {/* The safe answer has the focus, so Enter alone does not change the layout. */}
            <button type="button" data-dialog-action="cancel" data-initial-focus=""
                onClick={() => void answerLayoutQuestion(false)}>{japanese ? 'キャンセル' : 'Cancel'}</button>
            <button type="button" data-dialog-action="confirm"
                onClick={() => void answerLayoutQuestion(true)}>{layoutText.confirm}</button>
        </PlusDialogActions>}>
        <p className="tw-plus-dialog__message">{layoutText.message}</p>
    </PlusDialogFrame>}
    </>;
}
