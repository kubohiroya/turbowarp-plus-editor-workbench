import type {IconMenuItem} from '@kubohiroya/turbowarp-plus-editor-windows';

interface SpriteLayoutCommands {
    /** Items the active panel adds at the top, so that a panel in a tab needs no layout button of its own. */
    panelItems?(): IconMenuItem[];
    /** Draws an icon of `panelItems` and returns its cleanup. The host supplies it, as this module loads without React. */
    renderIcon?(icon: IconMenuItem['icon'], element: HTMLElement): () => void;
    splitRight(): void;
    splitBelow(): void;
    close(): void;
    canClose(): boolean;
    canSplit?(): boolean;
    toggleMaximize?(): void;
    maximized?(): boolean;
    canMaximize?(): boolean;
    toggleFullscreen?(): void;
    fullscreen?(): boolean;
    canFullscreen?(): boolean;
    openPanel?(): void;
    canOpenPanel?(): boolean;
    openPalette?(): void;
    canOpenPalette?(): boolean;
    /** Whether the tabs stand in a column at the left of each split panel instead of a row above it. */
    verticalTabs?(): boolean;
    setVerticalTabs?(vertical: boolean): void;
    /** Whether the column of section buttons at the left of each sprite tab is hidden. */
    sectionsHidden?(): boolean;
    setSectionsHidden?(hidden: boolean): void;
    /** Whether the costume thumbnail at the bottom right of each code area is hidden. */
    thumbnailHidden?(): boolean;
    setThumbnailHidden?(hidden: boolean): void;
}

export const panelLayoutIconPath = 'M2.5 3.5h11v9h-11zM2.5 6.5h11m-7 0v6';
const checkIconPath = 'm3.5 8.5 3 3 6-7';

const labels = {
    ja: ['編集パネルのレイアウト', 'パネルを横に分割', 'パネルを縦に分割', 'この分割パネルを閉じる',
        'パネルを別画面で開く', 'ブロックパレットを別画面で開く', 'タブを垂直に並べて表示', 'タブを水平に並べて表示',
        'パネル切り替えボタンを表示', 'サムネイルを表示', 'パネルを全画面で開く', 'パネルをタブ列に戻す', 'パネルを最大化して開く'],
    en: ['Editor panel layout', 'Split right', 'Split below', 'Close this split',
        'Open panel in another window', 'Open block palette in another window', 'Show tabs vertically', 'Show tabs horizontally',
        'Show panel switch buttons', 'Show thumbnail', 'Open panel fullscreen', 'Return panel to tab strip', 'Maximize panel']
};

function createIcon(document: Document, path: string) {
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('viewBox', '0 0 16 16');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('fill', 'none');
    icon.setAttribute('stroke', 'currentColor');
    icon.setAttribute('stroke-width', '1.4');
    icon.setAttribute('stroke-linejoin', 'round');
    icon.setAttribute('stroke-linecap', 'round');
    const shape = document.createElementNS(ns, 'path');
    shape.setAttribute('d', path);
    icon.append(shape);
    return icon;
}

export function createSpriteLayoutMenu(document: Document, locale: string, commands: SpriteLayoutCommands) {
    const [title, right, below, closeLabel, panelLabel, paletteLabel, verticalLabel, horizontalLabel,
        sectionsLabel, thumbnailLabel, fullscreenLabel, restoreLabel, maximizeLabel] = /^ja(?:-|$)/i.test(locale) ? labels.ja : labels.en;
    const element = document.createElement('div');
    element.className = 'tw-plus-sprite-layout-menu';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'tw-plus-sprite-layout-menu-trigger';
    trigger.title = title;
    trigger.setAttribute('aria-label', title);
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.append(createIcon(document, panelLayoutIconPath));
    element.append(trigger);

    const popup = document.createElement('div');
    popup.className = 'tw-plus-sprite-layout-menu-popup';
    popup.setAttribute('role', 'menu');
    popup.setAttribute('aria-label', title);
    let panelItems: IconMenuItem[] = [];
    const items = [
        {label: right, run: commands.splitRight, enabled: commands.canSplit, path: 'M2.5 3.5h11v9h-11zM8 3.5v9'},
        {label: below, run: commands.splitBelow, enabled: commands.canSplit, path: 'M2.5 3.5h11v9h-11zM2.5 8h11'},
        {label: closeLabel, run: commands.close, enabled: commands.canClose, path: 'm4.5 4.5 7 7m0-7-7 7'},
        {label: maximizeLabel, run: commands.toggleMaximize, enabled: commands.canMaximize,
            path: 'M2.5 3.5h11v9h-11z', visible: () => !commands.fullscreen?.(),
            current: () => commands.maximized?.() ? {label: restoreLabel, path: panelLayoutIconPath} : undefined},
        {label: fullscreenLabel, run: commands.toggleFullscreen, enabled: commands.canFullscreen,
            path: 'M6 2.5H2.5V6m7-3.5H13V6m0 4v3.5H9.5m-3.5 0H2.5V10',
            // A panel with a full screen mode of its own offers that one. Leaving full screen always stays possible.
            visible: () => commands.fullscreen?.() || !panelItems.some(({id}) => id === 'fullscreen'),
            current: () => commands.fullscreen?.() ? {label: restoreLabel, path: panelLayoutIconPath} : undefined},
        {label: panelLabel, run: commands.openPanel, enabled: commands.canOpenPanel, path: 'M7 3H3v10h10V9m-5-1 5-5m-4 0h4v4',
            visible: () => !panelItems.length},
        {label: paletteLabel, group: 'palette', run: commands.openPalette, enabled: commands.canOpenPalette,
            path: 'M7 4H3v3h2v2H3v3h7v-2h2V9m-3-2 4-4m-3 0h3v3', visible: () => !panelItems.length},
        ...(commands.verticalTabs && commands.setVerticalTabs ? [{
            label: verticalLabel, group: 'tabs', run: () => commands.setVerticalTabs!(!commands.verticalTabs!()),
            path: 'M2.5 3.5h11v9h-11zM6 3.5v9M2.5 6h3.5m-3.5 2.5h3.5',
            // The item names the arrangement it switches to.
            current: () => commands.verticalTabs!() ?
                {label: horizontalLabel, path: 'M2.5 3.5h11v9h-11zM2.5 6.5h11M6 3.5v3m3.5-3v3'} : undefined
        }] : []),
        // These two say what is shown, with a check mark while it is.
        ...(commands.sectionsHidden && commands.setSectionsHidden ? [{
            label: sectionsLabel, group: 'shown', run: () => commands.setSectionsHidden!(!commands.sectionsHidden!()),
            path: '', checked: () => !commands.sectionsHidden!()
        }] : []),
        ...(commands.thumbnailHidden && commands.setThumbnailHidden ? [{
            label: thumbnailLabel, group: 'shown', run: () => commands.setThumbnailHidden!(!commands.thumbnailHidden!()),
            path: '', checked: () => !commands.thumbnailHidden!()
        }] : [])
    ];
    const entries = items.flatMap(({label, group, run, enabled, path, current, checked, visible}: typeof items[number] & {
        group?: string;
        visible?(): boolean;
        current?(): {label: string; path: string} | undefined;
        checked?(): boolean;
    }) => {
        if (!run) return [];
        const item = document.createElement('button');
        item.type = 'button';
        const render = () => {
            if (checked) {
                const on = checked();
                item.setAttribute('aria-checked', String(on));
                item.replaceChildren(createIcon(document, on ? checkIconPath : ''), label);
                return;
            }
            const shown = current?.() ?? {label, path};
            item.replaceChildren(createIcon(document, shown.path), shown.label);
        };
        render();
        item.tabIndex = -1;
        item.setAttribute('role', checked ? 'menuitemcheckbox' : 'menuitem');
        item.addEventListener('click', () => {
            close(true);
            run();
        });
        return [{item, group, enabled, visible, render: (current || checked) && render,
            divider: undefined as HTMLElement | undefined}];
    });
    const createDivider = () => {
        const divider = document.createElement('div');
        divider.className = 'tw-plus-sprite-layout-menu-divider';
        divider.setAttribute('role', 'separator');
        return divider;
    };
    // A divider stands between groups of items, so it never leads the menu or doubles up when a group is missing.
    entries.forEach((entry, index) => {
        if (index > 0 && entry.group !== entries[index - 1].group) popup.append(entry.divider = createDivider());
        popup.append(entry.item);
    });
    // The active panel's own items are read each time the menu opens.
    const panelSection = document.createElement('div');
    panelSection.setAttribute('role', 'none');
    const panelIcons: (() => void)[] = [];

    function fillPanelSection() {
        panelItems = commands.panelItems?.() ?? [];
        for (const {label, icon, checked, checkbox, current, disabled, separatorBefore, onSelect} of panelItems) {
            if (separatorBefore) panelSection.append(createDivider());
            const item = document.createElement('button');
            item.type = 'button';
            item.tabIndex = -1;
            item.disabled = Boolean(disabled);
            item.setAttribute('role', checkbox ? 'menuitemcheckbox' : checked === undefined ? 'menuitem' : 'menuitemradio');
            if (checked !== undefined) item.setAttribute('aria-checked', String(checked));
            if (current) item.setAttribute('aria-current', 'true');
            const image = document.createElement('span');
            image.className = 'tw-plus-sprite-layout-menu-icon';
            image.setAttribute('aria-hidden', 'true');
            if (icon && commands.renderIcon) panelIcons.push(commands.renderIcon(icon, image));
            item.append(image, label);
            item.addEventListener('click', () => {
                close(true);
                onSelect?.();
            });
            panelSection.append(item);
        }
        if (!panelItems.length) return;
        panelSection.append(createDivider());
        popup.prepend(panelSection);
    }

    function clearPanelSection() {
        for (const dispose of panelIcons.splice(0)) dispose();
        panelSection.replaceChildren();
        panelSection.remove();
        panelItems = [];
    }

    const enabledButtons = () => [...popup.querySelectorAll('button')].filter(button => !button.disabled && !button.hidden);
    let openedIn: Document | undefined;
    let topLayer = false;

    function close(restoreFocus = false) {
        if (!openedIn) return;
        openedIn.removeEventListener('pointerdown', dismiss, true);
        openedIn.defaultView?.removeEventListener('resize', position);
        openedIn = undefined;
        if (topLayer && popup.matches(':popover-open')) popup.hidePopover();
        popup.remove();
        clearPanelSection();
        trigger.setAttribute('aria-expanded', 'false');
        if (restoreFocus) trigger.focus({preventScroll: true});
    }

    function dismiss(event: PointerEvent) {
        const node = event.target as Node;
        if (!trigger.contains(node) && !popup.contains(node)) close();
    }

    function reveal(item: Element) {
        if (popup.scrollHeight > popup.clientHeight) item.scrollIntoView({block: 'nearest'});
    }

    function position() {
        if (!openedIn) return;
        const anchor = trigger.getBoundingClientRect();
        const viewport = openedIn.documentElement;
        const {width, height} = popup.getBoundingClientRect();
        popup.style.left = Math.max(4, Math.min(anchor.right - width, viewport.clientWidth - width - 4)) + 'px';
        popup.style.top = (anchor.bottom + height + 8 <= viewport.clientHeight ? anchor.bottom + 4 :
            Math.max(4, anchor.top - height - 4)) + 'px';
        const focused = openedIn.activeElement;
        if (focused && popup.contains(focused)) reveal(focused);
    }

    function open(last = false) {
        if (openedIn) return;
        openedIn = trigger.ownerDocument;
        fillPanelSection();
        let shownGroup: {name?: string} | undefined;
        for (const {item, group, enabled, render, visible, divider} of entries) {
            item.disabled = enabled?.() === false;
            item.hidden = visible?.() === false;
            item.style.display = item.hidden ? 'none' : '';
            if (divider) divider.hidden = item.hidden || !shownGroup || shownGroup.name === group;
            if (!item.hidden) shownGroup = {name: group};
            render?.();
        }
        topLayer = typeof popup.showPopover === 'function';
        if (topLayer) {
            popup.setAttribute('popover', 'manual');
            element.append(popup);
            popup.showPopover();
        } else {
            openedIn.body.append(popup);
        }
        position();
        openedIn.defaultView?.addEventListener('resize', position);
        trigger.setAttribute('aria-expanded', 'true');
        openedIn.addEventListener('pointerdown', dismiss, true);
        const enabled = enabledButtons();
        enabled[last ? enabled.length - 1 : 0]?.focus({preventScroll: true});
    }

    trigger.addEventListener('click', () => openedIn ? close(true) : open());
    trigger.addEventListener('keydown', event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        open(event.key === 'ArrowUp');
    });
    popup.addEventListener('focusin', event => reveal(event.target as Element));
    popup.addEventListener('focusout', event => {
        if (!popup.contains(event.relatedTarget as Node)) close();
    });
    popup.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            close(true);
            return;
        }
        const enabled = enabledButtons();
        const index = enabled.indexOf(event.target as HTMLButtonElement);
        const next = {ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: enabled.length - 1}[event.key];
        if (next === undefined) return;
        event.preventDefault();
        enabled[(next + enabled.length) % enabled.length]?.focus({preventScroll: true});
    });
    return {element, dispose: () => close()};
}
