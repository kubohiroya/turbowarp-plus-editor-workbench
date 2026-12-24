// SPDX-License-Identifier: MPL-2.0
/**
 * The Code menu of the menu bar: how the scripts of the code area are laid out, how they are shown, the
 * clean-up of blocks and variables that do nothing, and the search for code written more than once. The
 * commands come from the code area (`getCode`) and from the project (`./duplicate-code`), so this menu holds
 * only the labels and their order. It keeps its own open state: clicking elsewhere, another menu
 * included, closes it through the GUI's `MenuLabel`.
 */
import {modes, presentationLabels, type Presentation} from './panel-host.ts';
import React from 'react';
import type {SearchProject} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search';
import {duplicateCodeOpener} from './duplicate-code.js';

export type CodeLayoutView = 'free' | 'z' | 'n';

/** What the code area beside the menu bar offers. Code Views' docked script layout has this shape. */
export interface CodeCommands {
    canArrange(): boolean;
    cleanUp(): void;
    /** Opens the dialog that arranges scripts in a single row or column. */
    open(locale: string): void;
    view: {
        readonly view: CodeLayoutView;
        chooseView(view: CodeLayoutView): void;
        canRelate(): boolean;
        openRelationLayout(): void;
        openInteractiveLayout?(): void;
        canFoldAll(value: boolean): boolean;
        foldAll(value: boolean): void;
    };
    unattachedBlocks(): number;
    deleteUnattachedBlocks(): number;
    unusedVariables(): string[];
    deleteUnusedVariables(): number;
}

export type CodeMenuIcon = 'cleanup' | 'calls' | 'collapse' | 'expand' | 'delete' | 'findAndReplace';

export interface CodeMenuProps {
    inspectData?(mode: Presentation): void;
    locale: string;
    /** The project's VM. "Find Duplicate Code…" opens what the editor tabs connected for `vm.runtime`. */
    vm?: {runtime?: SearchProject};
    getCode(): CodeCommands | undefined;
    MenuLabel: React.ComponentType<{open: boolean; onOpen(): void; onClose(): void; children: React.ReactNode}>;
    MenuBarMenu: React.ComponentType<{className?: string; open: boolean; place?: 'left' | 'right'; children: React.ReactNode}>;
    MenuSection: React.ComponentType<{children: React.ReactNode}>;
    MenuItem: React.ComponentType<{className?: string; children: React.ReactNode}>;
    renderIcon(icon: CodeMenuIcon): React.ReactNode;
    /** The GUI's classes and caret, so the label looks like the menu bar's other menus. */
    menuClassName?: string;
    labelClassName?: string;
    caret?: string;
    place?: 'left' | 'right';
}

const text = {
    en: {
        menu: 'Code', cleanUp: 'Align scripts in columns', rearrange: 'Arrange scripts in one row or column…',
        relation: 'Arrange scripts by calls and messages…',
        interactive: 'Arrange scripts interactively…',
        free: 'Show actual positions', z: 'View by row (Z)', n: 'View by column (N)',
        foldAll: 'Fold all', unfoldAll: 'Unfold all',
        unattached: (count: number) => count === 1 ? 'Delete 1 block not under a hat' : `Delete ${count} blocks not under a hat`,
        unused: (count: number) => count === 1 ? 'Delete 1 unused variable or list' : `Delete ${count} unused variables and lists`,
        duplicates: 'Find Duplicate Code…'
    },
    ja: {
        menu: 'コード', cleanUp: 'スクリプトを列にそろえる', rearrange: 'スクリプトを一列に並べる…',
        relation: '呼び出しやメッセージに沿って並べる…',
        interactive: 'スクリプトを動かしながら配置する…',
        free: '配置どおりに表示', z: '行順で縦に表示（Z）', n: '列順で縦に表示（N）',
        foldAll: 'すべて折りたたむ', unfoldAll: '折りたたみをすべて解除',
        unattached: (count: number) => `ハットにつながっていないブロックを削除（${count}個）`,
        unused: (count: number) => `使われていない変数とリストを削除（${count}個）`,
        duplicates: '重複コードの検索…'
    }
};

const views: CodeLayoutView[] = ['free', 'z', 'n'];

// A pair of angle brackets, drawn with the label's color.
const codeIcon = (
    <svg className="tw-code-menu__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m7 5-5 5 5 5m6-10 5 5-5 5" />
    </svg>
);

export function CodeMenu(props: CodeMenuProps) {
    const {locale, vm, getCode, MenuLabel, MenuBarMenu, MenuSection, MenuItem, renderIcon,
        menuClassName, labelClassName, caret, place = 'right'} = props;
    const [open, setOpen] = React.useState(false);
    const t = /^ja(?:-|$)/i.test(locale) ? text.ja : text.en;
    const code = open ? getCode() : undefined;
    const usable = Boolean(code?.canArrange());
    const [expanded, expand] = React.useState(false);
    const close = () => {expand(false); setOpen(false);};
    const run = (action: (commands: CodeCommands) => void) => () => {
        const current = getCode();
        close();
        if (current?.canArrange()) action(current);
    };
    const item = (key: string, label: string, enabled: boolean, onClick: () => void, icon?: CodeMenuIcon,
        checked?: boolean) => <MenuItem key={key}>
        <button className="tw-edit-menu__command" type="button" disabled={!enabled} onClick={onClick}
            role={checked === undefined ? undefined : 'menuitemradio'} aria-checked={checked}>
            {checked === undefined ? icon && renderIcon(icon) :
                <span className="tw-code-menu__check" aria-hidden="true">{checked ? '✓' : ''}</span>}
            <span>{label}</span>
        </button>
    </MenuItem>;
    const unattached = usable ? code!.unattachedBlocks() : 0;
    const unused = usable ? code!.unusedVariables().length : 0;
    const view = code?.view.view;
    const openDuplicates = open ? duplicateCodeOpener(vm?.runtime) : undefined;
    return <MenuLabel open={open} onOpen={() => setOpen(true)} onClose={close}>
        {codeIcon}
        <span className={labelClassName}>{t.menu}</span>
        {caret && <img src={caret} draggable={false} width={8} height={5} alt="" />}
        <MenuBarMenu className={menuClassName} open={open} place={place}>
            <MenuSection>
                {item('cleanUp', t.cleanUp, usable && view === 'free', run(commands => commands.cleanUp()), 'cleanup')}
                {item('rearrange', t.rearrange, usable, run(commands => commands.open(locale)), 'cleanup')}
                {item('relation', t.relation, usable && Boolean(code?.view.canRelate()),
                    run(commands => commands.view.openRelationLayout()), 'calls')}
                {item('interactive', t.interactive, usable && Boolean(code?.view.canRelate() && code.view.openInteractiveLayout),
                    run(commands => commands.view.openInteractiveLayout?.()), 'calls')}
            </MenuSection>
            <MenuSection>
                {views.map(choice => item(choice, t[choice], Boolean(code), () => {
                    const current = getCode();
                    close();
                    current?.view.chooseView(choice);
                }, undefined, view === choice))}
                {item('foldAll', t.foldAll, usable && Boolean(code?.view.canFoldAll(true)),
                    run(commands => commands.view.foldAll(true)), 'collapse')}
                {item('unfoldAll', t.unfoldAll, usable && Boolean(code?.view.canFoldAll(false)),
                    run(commands => commands.view.foldAll(false)), 'expand')}
            </MenuSection>
            <MenuSection>
                {item('unattached', t.unattached(unattached), unattached > 0,
                    run(commands => commands.deleteUnattachedBlocks()), 'delete')}
                {item('unused', t.unused(unused), unused > 0,
                    run(commands => commands.deleteUnusedVariables()), 'delete')}
            </MenuSection>
            <MenuSection>
                {item('duplicates', t.duplicates, Boolean(openDuplicates), () => {
                    const current = duplicateCodeOpener(vm?.runtime);
                    close();
                    current?.();
                }, 'findAndReplace')}
            </MenuSection>
            {props.inspectData && <MenuSection>
                <MenuItem><button type="button" className="tw-edit-menu__command" aria-expanded={expanded}
                    onClick={() => expand(!expanded)}>
                    {t === text.ja ? 'データ構造の観察' : 'Data Structure Inspector'} {expanded ? '▾' : '▸'}
                </button></MenuItem>
                {expanded && modes.map(mode => item(mode, presentationLabels(t === text.ja)[mode], true, () => {
                    close();
                    props.inspectData(mode);
                }))}
            </MenuSection>}
        </MenuBarMenu>
    </MenuLabel>;
}

export function renderCodeMenu(props: CodeMenuProps) {
    return <CodeMenu {...props} />;
}
