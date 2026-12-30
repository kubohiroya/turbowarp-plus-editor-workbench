// SPDX-License-Identifier: MPL-2.0
/**
 * Making a project together with a friend in the same room, as a panel in the drawer or in a tab. The host supplies
 * what the panel shows (`createCoCreationHome` of turbowarp-plus-editor-co-creation), and keeps the connection, which
 * goes on while the panel is closed.
 *
 * There is no separate window: the two screens are turned to each other, and the codes are shown in the editor's window.
 */
import {createPanelHost, type Presentation} from './panel-host.ts';
import {panelViews} from './panel-icons.ts';
import {registerPanel} from './panel-registry.ts';

export interface CoCreationPanelOptions {
    mountCoCreation(element: HTMLElement): {dispose(): void};
    getLocale(): string;
}

const id = 'co-creation';

export function connectCoCreationPanel(vm: object, doc: Document, {mountCoCreation, getLocale}: CoCreationPanelOptions) {
    const content = doc.createElement('div');
    content.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column';
    let host: ReturnType<ReturnType<typeof createPanelHost>> | undefined;
    let mounted: {dispose(): void} | undefined;
    const unmount = () => {
        mounted?.dispose();
        mounted = undefined;
    };
    const show = (mode?: Presentation) => {
        const ja = /^ja(?:-|$)/i.test(getLocale());
        host ??= createPanelHost(vm, doc)({id, title: panelViews[id][ja ? 'ja' : 'en'], content, japanese: ja,
            avoidStage: true, onClose: unmount});
        mounted ??= mountCoCreation(content);
        host.show(mode);
    };
    const unregister = registerPanel(vm, {
        id, order: 85, label: japanese => panelViews[id][japanese ? 'ja' : 'en'], icon: panelViews[id].icon,
        mode: () => host?.mode() ?? null, can: mode => mode !== 'window', show, hide: () => host?.close()
    });
    return {show, dispose() {
        unregister();
        host?.dispose();
        unmount();
    }};
}
