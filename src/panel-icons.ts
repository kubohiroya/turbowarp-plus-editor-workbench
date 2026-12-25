// SPDX-License-Identifier: MPL-2.0
import {agentsIconPath, projectFolderIconPath, type DrawerViewId} from './drawer-views.ts';

// Images for the tabs and headings of the panels.
const image = (content: string) => 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${content}</svg>`);

/** `[x]`, as the Variables section of a sprite. `paintIcon` gives it the accent color. */
export const variablesIcon = image('<path d="M5 2H3v12h2m6-12h2v12h-2M6 6l4 4m0-4-4 4" fill="none" stroke="#000" ' +
    'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>');

/** A green flag, which starts the project on the stage. */
export const stageIcon = image('<path d="M3.5 2.5C6 .8 8.5 4.5 13.5 2.5v7C8.5 11.5 6 7.8 3.5 9.5Z" fill="#4cbf56"/>' +
    '<path d="M3.5 1.5v13" fill="none" stroke="#3a9143" stroke-width="1.6" stroke-linecap="round"/>');

const line = (content: string) => image(`<g fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round" ` +
    `stroke-linejoin="round">${content}</g>`);
/** The views of the left drawer, drawn as on its row of buttons. */
export const drawerIcons: Record<DrawerViewId, string> = {
    sprites: line('<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/>' +
        '<rect x="2" y="9" width="12" height="5" rx="1"/>'),
    project: line(`<path d="${projectFolderIconPath}"/>`),
    'git-history': line('<circle cx="5" cy="3.5" r="1.5"/><circle cx="5" cy="12.5" r="1.5"/><circle cx="11" cy="6.5" r="1.5"/>' +
        '<path d="M5 5v6M11 8c0 2.5-6 1.5-6 3"/>'),
    agents: line(`<path d="${agentsIconPath}"/>`)
};
const accented = new Set([variablesIcon, ...Object.values(drawerIcons)]);

const empty = image('');

/** Show `icon` in an image element: the line icons in the editor's accent color, others as they are. */
export function paintIcon(element: HTMLImageElement, icon: string) {
    const accent = accented.has(icon);
    // An image takes no color from the page, so the accent color shows through the shape of the icon instead.
    element.src = accent ? empty : icon;
    element.style.maskImage = accent ? `url("${icon}")` : '';
    element.style.maskSize = accent ? '100% 100%' : '';
    element.style.backgroundColor = accent ? 'var(--looks-secondary, #855cd6)' : '';
}
