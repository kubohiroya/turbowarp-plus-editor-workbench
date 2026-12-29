// SPDX-License-Identifier: MPL-2.0
/**
 * Chat with collaborators elsewhere as a panel: in the drawer, in a tab or in a separate window. The chat package owns
 * the conversation and what the panel shows. The connection goes on while the panel is closed; what arrives then is
 * told in a notice and marked in the Panels menu.
 */
import {createPlaces, drawIcon, invitedRoom, mountChatPanel, openProfileDialog, Profile, Rooms, type Chat, type CodeWorkspace, type PlacesHost} from '@kubohiroya/turbowarp-plus-editor-chat';
import {registerPairAccountItem, watchPairAccount} from '@kubohiroya/turbowarp-plus-editor-pair-programming';
import {activateTargetView, connectionFor} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search-connections';
import type {SearchProject} from '@kubohiroya/turbowarp-plus-editor-project-model/project-search';
import {createPanelHost, type PanelPopup, type Presentation} from './panel-host.ts';
import {panelViews} from './panel-icons.ts';
import {markPanelUnread, registerPanel} from './panel-registry.ts';
import {showNotice} from './project-notice.ts';

export interface ChatPanelOptions {
    /** The relay's address, such as `wss://chat.example.workers.dev`. */
    relay: string;
    /** The page an invitation opens, when others cannot open the address of this one: the desktop application's own. */
    page?: string;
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

export function connectChatPanel(vm: ChatVm, doc: Document, {relay, page, popup, decorate, getLocale}: ChatPanelOptions) {
    const view = doc.defaultView as BlocksWindow;
    const japanese = () => /^ja(?:-|$)/i.test(getLocale());
    let storage: Storage | undefined;
    try {storage = view.localStorage;} catch { /* storage disabled */ }
    const profile = new Profile(storage);
    const stopAccount = watchPairAccount(vm, account => profile.setAccount(account?.id));
    const rooms = new Rooms({relay, storage, profile});
    const removeAccountItem = registerPairAccountItem(vm, {
        label: locale => /^ja(?:-|$)/i.test(locale) ? 'チャットの名前とアイコン' : 'Name and icon for chats',
        run: () => {openProfileDialog(doc, {profile, locale: getLocale()});},
        portrait(target) {
            const {name} = profile.get(), icon = profile.icon();
            if (!name && !icon) return undefined;
            const node = target.createElement('span');
            node.className = 'tw-chat-avatar';
            node.style.cssText = 'inline-size:28px;block-size:28px;line-height:28px;font-size:14px';
            node.setAttribute('aria-hidden', 'true');
            drawIcon(node, name, icon);
            return node;
        },
        subscribe: listener => profile.subscribe(listener)
    });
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
        mounted ??= mountChatPanel(content, {rooms, locale: getLocale(), page: page ?? invitationPage(view.location.href), invited, places, profile});
        host.show(mode);
    };
    /** What was already told of each room. */
    let told = new Map<Chat, {unread: number; knocks: Set<string>}>();
    let withdrawNotice: (() => void) | undefined;
    function tell() {
        const hidden = !host?.mode(), before = told;
        const states = rooms.list().map(chat => ({chat, state: chat.snapshot()}));
        told = new Map(states.map(({chat, state}) => [chat, {unread: state.unread, knocks: new Set(state.knocks.map(knock => knock.id))}]));
        const unread = states.some(({state}) => state.unread > 0), knocking = states.some(({state}) => state.knocks.length > 0);
        markPanelUnread(vm, id, unread || (hidden && knocking));
        if (!hidden || (!unread && !knocking)) {
            withdrawNotice?.();
            withdrawNotice = undefined;
        }
        if (!hidden) return;
        const asked = states.map(({chat, state}) => ({chat, title: state.title, knock: state.knocks.find(knock => !before.get(chat)?.knocks.has(knock.id))}))
            .find(({knock}) => knock);
        const said = states.find(({chat, state}) => state.unread > (before.get(chat)?.unread ?? 0));
        const from = asked?.chat ?? said?.chat;
        if (!from) return;
        const ja = japanese(), last = said?.state.messages.at(-1), title = asked?.title ?? said?.state.title;
        const chatName = title ? (ja ? `チャット「${title}」` : `the chat “${title}”`) : (ja ? 'チャット' : 'the chat');
        const text = asked ? (ja ? `「${asked.knock!.name}」さんが${chatName}への参加を申し込んでいます。` : `“${asked.knock!.name}” asks to join ${chatName}.`) :
            (ja ? `${chatName}に「${last?.from.name}」さんからメッセージがあります。` : `There is a message from “${last?.from.name}” in ${chatName}.`);
        withdrawNotice = showNotice(doc, text, {locale: getLocale(), action: {label: ja ? 'チャットを開く' : 'Open the chat', run: () => {
            rooms.select(from);
            show();
        }}, onDismiss: () => {withdrawNotice = undefined;}});
    }
    const unsubscribe = rooms.subscribe(tell);
    const unregister = registerPanel(vm, {
        id, order: 95, label: ja => panelViews[id][ja ? 'ja' : 'en'], icon: panelViews[id].icon,
        mode: () => host?.mode() ?? null, show, hide: () => host?.close()
    });
    // Whoever follows an invitation came for the chat. A window would need a click, so it opens in the drawer.
    if (invited) show('drawer');
    return {show, dispose() {
        stopAccount();
        removeAccountItem();
        unsubscribe();
        unregister();
        markPanelUnread(vm, id, false);
        withdrawNotice?.();
        host?.dispose();
        unmount();
        rooms.dispose();
    }};
}
