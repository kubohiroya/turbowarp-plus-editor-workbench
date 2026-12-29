// SPDX-License-Identifier: MPL-2.0
/**
 * Chat with collaborators elsewhere as a panel: in the drawer, in a tab or in a separate window. The chat package owns
 * the conversation and what the panel shows. The connection goes on while the panel is closed; what arrives then is
 * told in a notice and marked in the Panels menu.
 */
import {Chat, createPlaces, invitedRoom, mountChatPanel, type CodeWorkspace, type PlacesHost} from '@kubohiroya/turbowarp-plus-editor-chat';
import {activateTargetView, connectionFor} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import type {SearchProject} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search';
import {createPanelHost, type PanelPopup, type Presentation} from './panel-host.ts';
import {panelViews} from './panel-icons.ts';
import {markPanelUnread, registerPanel} from './panel-registry.ts';
import {showNotice} from './project-notice.ts';

export interface ChatPanelOptions {
    /** The relay's address, such as `wss://chat.example.workers.dev`. */
    relay: string;
    popup?: PanelPopup;
    decorate?(doc: Document): (() => void) | void;
    getLocale(): string;
}
interface ChatVm {
    runtime: PlacesHost['project'];
    editingTarget?: {id: string} | null;
    setEditingTarget(id: string): void;
}
type BlocksWindow = Window & {ScratchBlocks?: {getMainWorkspace?(): CodeWorkspace | null; selected?: {id: string} | null}};

const id = 'chat';

/** The page an invitation opens: this editor, with the project when it came from a public address. */
export function invitationPage(address: string) {
    const page = new URL(address), project = page.searchParams.get('project_url');
    page.search = '';
    page.hash = '';
    if (project) page.searchParams.set('project_url', project);
    return page.href;
}

export function connectChatPanel(vm: ChatVm, doc: Document, {relay, popup, decorate, getLocale}: ChatPanelOptions) {
    const view = doc.defaultView as BlocksWindow;
    const japanese = () => /^ja(?:-|$)/i.test(getLocale());
    let storage: Storage | undefined;
    try {storage = view.localStorage;} catch { /* storage disabled */ }
    const chat = new Chat({relay, storage});
    const invited = invitedRoom(view.location.href);
    const places = createPlaces({
        project: vm.runtime,
        editingTargetId: () => vm.editingTarget?.id,
        // The sprite tabs, when the editor has them, open the target the way the project search does.
        openTarget: target => {
            const {navigation} = connectionFor(vm.runtime as unknown as SearchProject);
            if (!navigation || !activateTargetView(navigation, target, 0)) vm.setEditingTarget(target);
        },
        workspace: () => view.ScratchBlocks?.getMainWorkspace?.() ?? undefined,
        selectedBlock: () => view.ScratchBlocks?.selected
    });
    const content = doc.createElement('div');
    content.style.cssText = 'flex:1;min-height:0;display:flex;flex-direction:column';
    let host: ReturnType<ReturnType<typeof createPanelHost>> | undefined;
    let mounted: ReturnType<typeof mountChatPanel> | undefined;
    const unmount = () => {
        mounted?.dispose();
        mounted = undefined;
    };
    const show = (mode?: Presentation) => {
        const ja = japanese();
        host ??= createPanelHost(vm, doc, popup)({id, title: panelViews[id][ja ? 'ja' : 'en'], content, japanese: ja,
            avoidStage: true, decorate, onChange: tell, onClose() {
                unmount();
                tell();
            }});
        mounted ??= mountChatPanel(content, {chat, locale: getLocale(), page: invitationPage(view.location.href), invited, places});
        host.show(mode);
    };
    let unread = 0;
    let knocks = new Set<string>();
    let withdrawNotice: (() => void) | undefined;
    function tell() {
        const state = chat.snapshot(), hidden = !host?.mode();
        const asking = state.knocks.find(knock => !knocks.has(knock.id));
        const news = state.unread > unread;
        unread = state.unread;
        knocks = new Set(state.knocks.map(knock => knock.id));
        markPanelUnread(vm, id, unread > 0 || (hidden && knocks.size > 0));
        if (!hidden || (!unread && !knocks.size)) {
            withdrawNotice?.();
            withdrawNotice = undefined;
        }
        if (!hidden || (!asking && !news)) return;
        const ja = japanese(), last = state.messages.at(-1);
        const text = asking ? (ja ? `「${asking.name}」さんがチャットへの参加を申し込んでいます。` : `“${asking.name}” asks to join the chat.`) :
            (ja ? `チャットに「${last?.from.name}」さんからメッセージがあります。` : `There is a chat message from “${last?.from.name}”.`);
        withdrawNotice = showNotice(doc, text, {locale: getLocale(), action: {label: ja ? 'チャットを開く' : 'Open the chat', run: () => show()},
            onDismiss: () => {withdrawNotice = undefined;}});
    }
    const unsubscribe = chat.subscribe(tell);
    const unregister = registerPanel(vm, {
        id, order: 95, label: ja => panelViews[id][ja ? 'ja' : 'en'], icon: panelViews[id].icon,
        mode: () => host?.mode() ?? null, show, hide: () => host?.close()
    });
    // Whoever follows an invitation came for the chat. A window would need a click, so it opens in the drawer.
    if (invited) show('drawer');
    return {show, dispose() {
        unsubscribe();
        unregister();
        markPanelUnread(vm, id, false);
        withdrawNotice?.();
        host?.dispose();
        unmount();
        chat.dispose();
    }};
}
