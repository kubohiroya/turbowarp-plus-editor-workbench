// SPDX-License-Identifier: MPL-2.0
// Images for the tabs and headings of the panels. An image takes no color from the page, so they suit both themes.
const image = (content: string) => 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${content}</svg>`);

/** `[x]`, as the Variables section of a sprite. */
export const variablesIcon = image('<path d="M5 2H3v12h2m6-12h2v12h-2M6 6l4 4m0-4-4 4" fill="none" stroke="#6b7280" ' +
    'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>');

/** A green flag, which starts the project on the stage. */
export const stageIcon = image('<path d="M3.5 2.5C6 .8 8.5 4.5 13.5 2.5v7C8.5 11.5 6 7.8 3.5 9.5Z" fill="#4cbf56"/>' +
    '<path d="M3.5 1.5v13" fill="none" stroke="#3a9143" stroke-width="1.6" stroke-linecap="round"/>');
