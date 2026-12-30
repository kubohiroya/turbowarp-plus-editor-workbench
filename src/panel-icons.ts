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
/** A magnifier over a tree of values, for the data structure inspector. */
export const inspectorIcon = line('<path d="M4 1.8v8.4M4 4h3M4 10.2h1.5"/><circle cx="4" cy="1.8" r=".6"/>' +
    '<circle cx="9.8" cy="8.8" r="3.4"/><path d="m12.4 11.4 2.1 2.1"/>');

/** The ladybug that marks debugging in the editor. */
export const debuggerIcon = image('<text x="8" y="13" font-size="13" text-anchor="middle">\u{1F41E}</text>');

/** A painter's palette, for the block palette. */
export const paletteIcon = line('<path d="M8 1.8C4.4 1.8 1.6 4.5 1.6 8s2.8 6.2 6.2 6.2c1 0 1.5-.7 1.5-1.4 0-1.1-1-1.3-1-2.2 0-.8.7-1.3 1.6-1.3' +
    'h1.9c1.6 0 2.6-1 2.6-2.6C14.4 3.9 11.6 1.8 8 1.8Z"/><g fill="#000" stroke="none"><circle cx="4.4" cy="8.2" r="1"/>' +
    '<circle cx="5.6" cy="5" r="1"/><circle cx="8.6" cy="4.1" r="1"/><circle cx="11.5" cy="5.6" r="1"/></g>');

/** Two people, for pair programming. */
export const pairIcon = line('<circle cx="5.5" cy="5" r="2.4"/><path d="M1.2 13.5c0-2.6 1.8-4.3 4.3-4.3s4.3 1.7 4.3 4.3"/>' +
    '<path d="M10.2 2.8a2.4 2.4 0 0 1 0 4.4M11.8 9.6c1.8.5 3 2 3 3.9"/>');

/** A speech bubble with lines of text, for the chat. */
export const chatIcon = line('<path d="M3.2 2.5h9.6a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H7.4L4.2 14v-2.5h-1A1.5 1.5 0 0 1 1.7 10V4a1.5 1.5 0 0 1 1.5-1.5Z"/>' +
    '<path d="M4.8 5.6h6.4M4.8 8.4h4"/>');

/** An exclamation mark in a triangle, for the errors and warnings. */
export const problemsIcon = line('<path d="M8 2 14.6 13.6H1.4Z"/><path d="M8 6.4v3.4M8 11.7v.1"/>');

/** A cloud over a server, for converting the project into a program for a server. */
export const serverCompilerIcon = line('<path d="M4.5 7.5a2.7 2.7 0 0 1 .3-5.4 3.6 3.6 0 0 1 6.8 1 2.3 2.3 0 0 1 0 4.4Z"/>' +
    '<rect x="2.5" y="10" width="11" height="4.2" rx="1"/><path d="M5 12.1h.01M8 12.1h3"/>');

/** Two screens joined by a line, for making a project together. */
export const coCreationIcon = line('<rect x="1.3" y="2.5" width="5.4" height="6.5" rx="1"/><rect x="9.3" y="2.5" width="5.4" height="6.5" rx="1"/>' +
    '<path d="M4 9v3.2a1.3 1.3 0 0 0 1.3 1.3h5.4a1.3 1.3 0 0 0 1.3-1.3V9"/>');

/** The name and icon of each view that runs or checks a project: the same in the Panels menu, its tab and its heading. */
export const panelViews = {
    stage: {ja: '実行画面', en: 'Run view', icon: stageIcon},
    variables: {ja: '変数一覧', en: 'Variable list', icon: variablesIcon},
    debugger: {ja: 'デバッガー', en: 'Debugger', icon: debuggerIcon},
    problems: {ja: 'エラー・警告', en: 'Errors and warnings', icon: problemsIcon},
    'data-inspector': {ja: 'データ構造の観察', en: 'Data Structure Inspector', icon: inspectorIcon},
    'server-compiler': {ja: 'サーバー用プログラム', en: 'Server program', icon: serverCompilerIcon},
    'block-palette': {ja: 'ブロックパレットエディタ', en: 'Block palette editor', icon: paletteIcon},
    'co-creation': {ja: '友だちといっしょに作る', en: 'Make together with a friend', icon: coCreationIcon},
    'pair-programming': {ja: 'ペアプログラミング', en: 'Pair programming', icon: pairIcon},
    chat: {ja: 'チャット', en: 'Chat', icon: chatIcon}
} as const;

const accented = new Set([variablesIcon, inspectorIcon, paletteIcon, pairIcon, chatIcon, problemsIcon, serverCompilerIcon, coCreationIcon, ...Object.values(drawerIcons)]);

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
