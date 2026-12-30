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
    legend.textContent = label('実行モード', 'Execution mode');
    const note = document.createElement('p');
    note.textContent = label(
        '作品にどちらで動かすかの記録がありません。サンドボックス外でだけ使える機能があるため、これまで外で使っていた作品では「サンドボックス外」を選んでください。',
        'The project does not record which one it used. Some features work only unsandboxed, so choose Unsandboxed if the project has been running it that way.');
    const modes = document.createElement('div');
    modes.className = 'tw-extension-modes';
    box.append(legend, note, modes);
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
        modes.append(row);
    }
    return box;
}
