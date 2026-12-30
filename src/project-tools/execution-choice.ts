// SPDX-License-Identifier: MPL-2.0
import type {ProjectExtension} from './extension-updates.js';

export type ExecutionMode = ProjectExtension['execution'];

/**
 * Ask how to run a release that works in both modes, for a project that does not record which one
 * it uses. Neither is preselected: choosing for the person could silently turn features off.
 */
export function executionChoice(document: Document, locale: string, id: string, chosen: ExecutionMode | undefined,
    choose: (mode: ExecutionMode) => void) {
    const label = (jp: string, en: string) => locale.startsWith('ja') ? jp : en;
    const box = document.createElement('fieldset');
    box.setAttribute('data-extension-execution-choice', '');
    const legend = document.createElement('legend');
    legend.textContent = label('実行モードの選択', 'Choose the execution mode');
    const note = document.createElement('p');
    note.textContent = label(
        'この機能拡張はサンドボックスの内でも外でも動きますが、どちらで使っていたかが作品に記録されていません。サンドボックス外でだけ使える機能があります。これまで外で使っていた作品では「サンドボックス外」を選んでください。実行の許可は、作品を読み込むときに改めて確認します。',
        'This extension runs both sandboxed and unsandboxed, and the project does not record which one it used. Some features work only unsandboxed. If the project has been running it unsandboxed, choose Unsandboxed. Permission is asked again when the project loads.');
    box.append(legend, note);
    for (const [mode, text] of [
        ['sandboxed', label('サンドボックス内', 'Sandboxed')],
        ['unsandboxed', label('サンドボックス外', 'Unsandboxed')]
    ] as const) {
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = `extension-execution-mode-${id}`;
        input.id = `${input.name}-${mode}`;
        input.value = mode;
        input.checked = chosen === mode;
        input.onchange = () => { if (input.checked) choose(mode); };
        const row = document.createElement('label');
        row.htmlFor = input.id;
        row.append(input, ` ${text}`);
        const line = document.createElement('div');
        line.append(row);
        box.append(line);
    }
    return box;
}
