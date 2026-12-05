// SPDX-License-Identifier: MPL-2.0
/**
 * Opens the project a page was linked to with one of its blocks shown: the target's code, the block
 * centred, selected and outlined until the person next clicks. The link names the block with the
 * `focus_*` query parameters that `project-model/project-focus` reads. Only the first project the
 * page loads is focused; a link that no longer matches the project shows a notice and leaves the
 * project as it opened.
 */
import {isProjectFocusError, parseProjectFocus, projectFocusErrorText, resolveProjectFocus,
    type FocusProject, type ProjectFocusError} from '@kubohiroya/turbowarp-plus-editor-project-model/project-focus';
import {activateTargetView, connectionFor} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import type {SearchProject} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search';

type FocusBlock = {getSvgRoot(): Element | null; select?(): void};
export type ProjectFocusWorkspace = {getBlockById(id: string): FocusBlock | null; centerOnBlock(id: string): void};
type LoadState = {phase: string; sequence: number};

export interface ProjectFocusPorts {
    /** The page's query. */
    search: string;
    /** The running project (`vm.runtime`). */
    project: FocusProject;
    loadState(): LoadState;
    subscribeLoad(listener: () => void): (() => void) | undefined;
    /** Switches the code area to a target when the editor has no sprite tabs. */
    setEditingTarget(id: string): void;
    editingTargetId(): string | undefined;
    workspace(): ProjectFocusWorkspace | undefined;
    notify(text: string): void;
    locale(): string;
    document?: Document;
    /** Frames to wait for the code area to show the target; default 120. */
    frames?: number;
    nextFrame?(callback: () => void): () => void;
}

export const projectFocusBlockClass = 'twpe-project-focus-block';
const styleId = 'twpe-project-focus-style';
const style = `.${projectFocusBlockClass} > .blocklyPath, .${projectFocusBlockClass} > .blocklyBlockBackground {
    stroke: #ff8c1a; stroke-width: 4px; filter: drop-shadow(0 0 6px #ffbf00);
}`;

function defaultNextFrame(callback: () => void) {
    if (typeof requestAnimationFrame === 'function') {
        const frame = requestAnimationFrame(callback);
        return () => cancelAnimationFrame(frame);
    }
    const timer = setTimeout(callback, 16);
    return () => clearTimeout(timer);
}

function addStyle(document: Document) {
    if (document.getElementById(styleId)) return;
    const element = document.createElement('style');
    element.id = styleId;
    element.textContent = style;
    document.head?.append(element);
}

/** Outline `root` until the next pointer press in the page. */
function outline(root: Element, document: Document | undefined) {
    root.classList.add(projectFocusBlockClass);
    if (!document) return () => root.classList.remove(projectFocusBlockClass);
    addStyle(document);
    const clear = () => {
        root.classList.remove(projectFocusBlockClass);
        document.removeEventListener('pointerdown', clear, true);
    };
    document.addEventListener('pointerdown', clear, true);
    return clear;
}

/** Focus the block the page's query names once the first project has loaded. Returns a function that stops it. */
export function installProjectFocus(ports: ProjectFocusPorts): () => void {
    const request = parseProjectFocus(ports.search);
    if (!request) return () => {};
    const nextFrame = ports.nextFrame ?? defaultNextFrame;
    let stopped = false;
    let unsubscribe: (() => void) | undefined;
    let cancelFrame: (() => void) | undefined;
    let clearOutline: (() => void) | undefined;
    const stop = () => {
        stopped = true;
        unsubscribe?.();
        unsubscribe = undefined;
        cancelFrame?.();
    };
    const fail = (error: ProjectFocusError) => ports.notify(projectFocusErrorText(error, ports.locale()));

    // The sprite tabs, when the editor has them, open the target the way the project search does.
    const open = (targetId: string) => {
        const navigation = connectionFor(ports.project as unknown as SearchProject).navigation;
        if (!navigation || !activateTargetView(navigation, targetId, 0)) ports.setEditingTarget(targetId);
    };

    const show = (targetId: string, blockId: string) => {
        let frame = 0;
        const frames = ports.frames ?? 120;
        const attempt = () => {
            cancelFrame = undefined;
            if (stopped) return;
            const workspace = ports.workspace();
            const editing = ports.editingTargetId() === targetId;
            const block = editing ? workspace?.getBlockById(blockId) : null;
            if (!workspace || !block) {
                if (frame++ >= frames) return fail({error: 'block-not-found', detail: blockId});
                // The GUI may still switch to the project's first sprite as it finishes showing the project.
                if (!editing && frame % 10 === 0) open(targetId);
                cancelFrame = nextFrame(attempt);
                return;
            }
            stop();
            workspace.centerOnBlock(blockId);
            block.select?.();
            const root = block.getSvgRoot();
            if (root) clearOutline = outline(root, ports.document);
        };
        attempt();
    };

    const focus = () => {
        if (isProjectFocusError(request)) return fail(request);
        const location = resolveProjectFocus(ports.project, request);
        if (isProjectFocusError(location)) return fail(location);
        open(location.targetId);
        // The code area loads the target's workspace on a later frame.
        cancelFrame = nextFrame(() => show(location.targetId, location.blockId));
    };

    const check = () => {
        if (stopped) return;
        const state = ports.loadState();
        if (state.phase === 'failed') return stop();
        if (state.phase !== 'loaded') return;
        unsubscribe?.();
        unsubscribe = undefined;
        focus();
    };
    unsubscribe = ports.subscribeLoad(check);
    check();
    return () => {
        stop();
        clearOutline?.();
    };
}
