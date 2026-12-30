// SPDX-License-Identifier: MPL-2.0
/**
 * Converting the project into a program for a server, as a panel: in the drawer, in a tab or in a separate window. The
 * host supplies what the panel shows (`mountServerCompiler` of turbowarp-plus-editor-server-compiler); a block that
 * cannot be converted is shown in the code area here.
 */
import {activateTargetView, connectionFor} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import {createPanelHost, type PanelPopup, type Presentation} from './panel-host.ts';
import {panelViews} from './panel-icons.ts';
import {registerPanel} from './panel-registry.ts';
import {trackSearchMatches} from './project-search-box.tsx';

export interface ServerCompilerPanelOptions<VM extends object> {
    mountCompiler(element: HTMLElement, ports: {
        vm: VM;
        locale: string;
        title?: string;
        showBlock(place: {targetId: string; blockId: string}): void;
    }): {dispose(): void};
    /** The project's title. It suggests the name of the program. */
    getTitle?(): string | undefined;
    popup?: PanelPopup;
    decorate?(doc: Document): (() => void) | void;
    getLocale(): string;
}

const id = 'server-compiler';

export function connectServerCompilerPanel<VM extends {runtime: object}>(vm: VM, doc: Document,
    {mountCompiler, getTitle, popup, decorate, getLocale}: ServerCompilerPanelOptions<VM>) {
    const win = doc.defaultView!;
    const content = doc.createElement('div');
    content.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column';
    let host: ReturnType<ReturnType<typeof createPanelHost>> | undefined;
    // It stays mounted while another drawer hides it, so that the result is kept.
    let mounted: {dispose(): void} | undefined;
    let frame: number | undefined;
    let unmark: (() => void) | undefined;
    const clearMarks = () => {
        if (frame !== undefined) win.cancelAnimationFrame(frame);
        frame = undefined;
        unmark?.();
        unmark = undefined;
    };
    const unmount = () => {
        clearMarks();
        mounted?.dispose();
        mounted = undefined;
    };
    const showBlock = ({targetId, blockId}: {targetId: string; blockId: string}) => {
        clearMarks();
        const {navigation} = connectionFor(vm.runtime as never);
        const target = navigation?.getTarget(targetId), block = target?.blocks.getBlock(blockId);
        if (!block || !activateTargetView(navigation, targetId, 0)) return;
        // The code area loads the blocks of the sprite before the next frame.
        frame = win.requestAnimationFrame(() => {
            frame = undefined;
            if (navigation.getEditingTarget() !== target || target.blocks.getBlock(blockId) !== block) return;
            navigation.centerBlock(blockId);
            const result = {target, block} as Parameters<typeof trackSearchMatches>[1];
            unmark = trackSearchMatches(navigation, result, [result], clearMarks);
        });
    };
    const show = (mode?: Presentation) => {
        const locale = getLocale(), ja = /^ja(?:-|$)/i.test(locale);
        host ??= createPanelHost(vm, doc, popup)({id, title: panelViews[id][ja ? 'ja' : 'en'], content, japanese: ja,
            avoidStage: true, decorate, onClose: unmount, onChange() {
                if (!host?.mode()) clearMarks();
            }});
        mounted ??= mountCompiler(content, {vm, locale, title: getTitle?.(), showBlock});
        host.show(mode);
    };
    const unregister = registerPanel(vm, {
        id, order: 45, label: japanese => panelViews[id][japanese ? 'ja' : 'en'], icon: panelViews[id].icon,
        mode: () => host?.mode() ?? null, show, hide: () => host?.close()
    });
    return {show, dispose() {
        unregister();
        host?.dispose();
        unmount();
    }};
}
