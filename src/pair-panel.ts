// SPDX-License-Identifier: MPL-2.0
/**
 * Pair programming as a panel: the roles and the timeline in the drawer, in a tab or in a separate window. The
 * pair-programming package owns what the panel shows; its button on the menu bar and the account menu open it here.
 */
import {mountPairPanel, registerPairPanel} from '@kubohiroya/turbowarp-plus-editor-pair-programming';
import {createPanelHost, type PanelPopup, type Presentation} from './panel-host.ts';
import {panelViews} from './panel-icons.ts';
import {registerPanel} from './panel-registry.ts';

export interface PairPanelOptions {
    /** Opens the project folder chooser. The panel offers it while no Git project folder is open. */
    openFolder?(vm: object, locale: string): void;
    popup?: PanelPopup;
    decorate?(doc: Document): (() => void) | void;
    getLocale(): string;
}

const id = 'pair-programming';

export function connectPairPanel(vm: object, doc: Document, {openFolder, popup, decorate, getLocale}: PairPanelOptions) {
    const content = doc.createElement('div');
    content.dataset.pairPanel = '';
    content.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column';
    let host: ReturnType<ReturnType<typeof createPanelHost>> | undefined;
    // It stays mounted while another drawer hides it, so that a note being written is kept.
    let mounted: ReturnType<typeof mountPairPanel> | undefined;
    const unmount = () => {
        mounted?.dispose();
        mounted = undefined;
    };
    const show = (mode?: Presentation) => {
        const locale = getLocale(), ja = /^ja(?:-|$)/i.test(locale);
        host ??= createPanelHost(vm, doc, popup)({id, title: panelViews[id][ja ? 'ja' : 'en'], content, japanese: ja,
            avoidStage: true, decorate, onClose: unmount});
        mounted ??= mountPairPanel(content, vm, locale, openFolder && {openFolder: () => openFolder(vm, getLocale())});
        host.show(mode);
    };
    const unregister = registerPanel(vm, {
        id, order: 90, label: japanese => panelViews[id][japanese ? 'ja' : 'en'], icon: panelViews[id].icon,
        mode: () => host?.mode() ?? null, show, hide: () => host?.close()
    });
    const withdraw = registerPairPanel(vm, request => {
        show();
        mounted?.show(request);
        return true;
    });
    return {show, dispose() {
        withdraw();
        unregister();
        host?.dispose();
        unmount();
    }};
}
