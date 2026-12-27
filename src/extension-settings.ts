// SPDX-License-Identifier: MPL-2.0
/** What opens the settings of one extension, as `extensionSettings` of the stage controls lists them. */
export interface ExtensionSettings {
    settingsFor: string;
    label: string;
    icon: string;
    onClick(): void;
}

/** One button per setting of an extension. The dialog closes first, so that the settings open over the editor. */
export function extensionSettingsButtons(document: Document, locale: string, close: () => void,
    settings: readonly ExtensionSettings[]) {
    const ja = locale.startsWith('ja');
    const row = document.createElement('div');
    row.className = 'tw-workbench-dialog__links';
    for (const {label, icon, onClick} of settings) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.extensionSettings = '';
        button.textContent = `${icon} ${ja ? '設定' : 'Settings'}: ${label}`;
        button.onclick = () => {
            close();
            onClick();
        };
        row.append(button);
    }
    return row;
}

/** The settings of extensions a list does not show, by extension ID. */
export const unlistedExtensionSettings = (settings: readonly ExtensionSettings[], listed: readonly string[]) =>
    [...new Set(settings.map(entry => entry.settingsFor))].filter(id => !listed.includes(id))
        .map(id => [id, settings.filter(entry => entry.settingsFor === id)] as const);

/** The settings of extensions the list does not show, so that none becomes unreachable. */
export function remainingExtensionSettings(document: Document, locale: string, close: () => void,
    settings: readonly ExtensionSettings[], listed: readonly string[]) {
    return unlistedExtensionSettings(settings, listed).map(([id, own]) => {
        const item = document.createElement('li');
        const title = document.createElement('h3');
        title.textContent = id;
        item.append(title, extensionSettingsButtons(document, locale, close, own));
        return item;
    });
}
