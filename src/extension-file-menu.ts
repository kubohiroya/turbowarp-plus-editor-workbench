import React from 'react';

interface ExtensionMenuOptions {
    locale?: string;
    MenuSection: React.ElementType;
    MenuItem: React.ElementType;
    onAddExtension?: () => void;
    onRequestClose(): void;
}

export function renderExtensionFileMenu({locale = 'en', MenuSection, MenuItem, onAddExtension, onRequestClose}:
    ExtensionMenuOptions) {
    if (!onAddExtension) return null;
    function open() {
        onRequestClose();
        onAddExtension();
    }
    return React.createElement(MenuSection, null, React.createElement(MenuItem, {command: 'extension', onClick: open},
        React.createElement('span', {
            role: 'button',
            tabIndex: 0,
            onKeyDown(event: React.KeyboardEvent) {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                event.stopPropagation();
                open();
            }
        }, /^ja(?:-|$)/i.test(locale) ? '機能拡張の追加' : 'Add Extension')));
}

/**
 * The GUI's extension library title, worded for adding extensions to the open project.
 * The host merges these into the GUI's translations.
 */
export const extensionLibraryTranslations: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    en: {'gui.extensionLibrary.chooseAnExtension': 'Add Extensions to the Project'},
    ja: {'gui.extensionLibrary.chooseAnExtension': '機能拡張を作品に追加する'},
    'ja-hira': {'gui.extensionLibrary.chooseAnExtension': 'かくちょうきのうをさくひんについかする'}
};

const glyphs = {
    new: 'M5 3h9l5 5v13H5z M14 3v5h5 M9 14h6 M12 11v6',
    window: 'M3 5h18v14H3z M3 9h18 M9 14h6 M12 11v6',
    save: 'M4 3h13l3 3v15H4z M8 3v6h8V3 M8 21v-7h8v7',
    copy: 'M8 8h12v13H8z M16 8V3H3v13h5',
    remix: 'M18 8a7 7 0 1 0 0 8 M18 3v5h-5 M18 8l2-2',
    // An SB3 file is one file: a page with an arrow, set apart from the folder of Open Folder….
    open: 'M5 3h9l5 5v13H5z M14 3v5h5 M12 18v-7 M9 14l3-3 3 3',
    'open-view': 'M2 12Q12 -1 22 12Q12 25 2 12Z M15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
    'open-play': 'M5 3L20 12L5 21Z',
    openability: 'M3 4h18v13H3z M12 17v4 M8 21h8 M8 10l3 3 5-6',
    'open-url': 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',
    projects: 'M4 4h16v16H4z M4 9h16 M9 9v11 M12 13h5 M12 17h5',
    'project-folder-open': 'M3 6h7l2 2h9l-2 11H3z M3 11h16',
    'project-folder-open-browser': 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M3 9h18 M6 6.5h.01 M8.5 6.5h.01 M11 6.5h.01',
    // GitHub is the supported remote provider.
    'git-open-remote': 'M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.86c-2.78.6-3.37-1.18-3.37-1.18-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.99 1.03-2.69-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.03A9.58 9.58 0 0 1 12 6.82c.85 0 1.71.11 2.51.34 1.91-1.3 2.75-1.03 2.75-1.03.55 1.38.2 2.4.1 2.65.64.7 1.03 1.6 1.03 2.69 0 3.84-2.34 4.69-4.57 4.94.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2Z',
    'save-as': 'M4 3h13l3 3v15H4z M8 3v6h8V3 M9 17h6 M12 14v6',
    download: 'M12 3v12 M7 10l5 5 5-5 M4 17v4h16v-4',
    package: 'm12 3 8 4v10l-8 4-8-4V7z M4 7l8 4 8-4 M12 11v10 M8 5l8 4',
    restore: 'M4 10a8 8 0 1 1 2 8 M4 4v6h6 M12 7v5l3 2',
    properties: 'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',
    payloads: 'M9 5 4 12l5 7 M15 5l5 7-5 7 M14 4l-4 16',
    'bundle-assets': 'M4 5h16v14H4z M12 8v8 M8 12h8',
    diagnostics: 'M3 12h4l2-5 4 10 2-5h6',
    'extension-upgrade': 'M12 19V6 M6 11l6-6 6 6 M5 21h14'
};

const iconSize = 16;
const iconStyle = {width: iconSize, height: iconSize, flex: 'none'};
const rowStyle = {display: 'inline-flex', alignItems: 'center', gap: 8, verticalAlign: 'middle'};

export function createFileMenuItem(MenuItem: React.ElementType, extensionIcon: string) {
    return function FileMenuItem({command, children, ...props}: {
        command?: keyof typeof glyphs | 'extension';
        children: React.ReactNode;
        [prop: string]: unknown;
    }) {
        let icon: React.ReactNode;
        if (command === 'extension') {
            icon = React.createElement('span', {'aria-hidden': true, 'data-file-menu-icon': command, style: {
                ...iconStyle, backgroundColor: 'currentColor', mask: `url("${extensionIcon}") center / contain no-repeat`
            }});
        } else if (command && glyphs[command]) {
            icon = React.createElement('svg', {'aria-hidden': true, 'data-file-menu-icon': command,
                viewBox: '0 0 24 24', style: iconStyle,
                fill: command === 'git-open-remote' ? 'currentColor' : 'none',
                stroke: command === 'git-open-remote' ? 'none' : 'currentColor', strokeWidth: 1.7,
                strokeLinecap: 'round', strokeLinejoin: 'round'}, React.createElement('path', {d: glyphs[command]}));
        }
        return React.createElement(MenuItem, props, icon ?
            React.createElement('span', {style: rowStyle}, icon, React.createElement('span', null, children)) : children);
    };
}
