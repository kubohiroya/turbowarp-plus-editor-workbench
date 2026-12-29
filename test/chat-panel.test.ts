// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

const room = 'A'.repeat(22);
/** A page with a chat panel, whose relay is played by the test. */
async function setup(t, hash = '', options = {}) {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true, url: `https://example.com/editor.html?project_url=https%3A%2F%2Fexample.com%2Fa.sb3&other=1${hash}`});
    const sockets: any[] = [];
    class Socket {
        readyState = 1; sent: any[] = []; onopen; onmessage; onclose; url;
        constructor(url) {this.url = url; sockets.push(this);}
        send(text) {this.sent.push(JSON.parse(text));}
        close() {}
        tell(message) {this.onmessage({data: JSON.stringify(message)});}
    }
    // jsdom draws no modal dialogs.
    dom.window.HTMLDialogElement.prototype.showModal = function() {this.open = true;};
    dom.window.HTMLDialogElement.prototype.close = function() {this.open = false; this.dispatchEvent(new dom.window.Event('close'));};
    const globals = {window: dom.window, document: dom.window.document, WebSocket: Socket,
        ResizeObserver: class {observe() {} disconnect() {}},
        // This relay permits no encryption, so the test can play it in plain words.
        fetch: async () => ({json: async () => ({encryption: 'plain-required'})})};
    for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    const {connectChatPanel} = await import('../dist/chat-panel.js');
    const {panelEntries, onPanelUnread} = await import('../dist/panel-registry.js');
    const block = {id: 'walk', toString: () => '10 歩動かす', select() {}};
    const target = (id, name) => ({id, isStage: false, isOriginal: true, getName: () => name,
        blocks: {getScripts: () => ['walk'], getBlock: key => key === 'walk' ? {id: key, opcode: 'x'} : undefined}});
    const vm: any = {runtime: {targets: [target('a', 'ネコ'), target('b', 'ボール')]}, setEditingTarget(id) {vm.editingTarget = vm.runtime.targets.find(item => item.id === id);}};
    vm.setEditingTarget('a');
    const centered: string[] = [];
    (dom.window as any).ScratchBlocks = {selected: block, getMainWorkspace: () => ({getBlockById: id => id === 'walk' ? block : null, centerOnBlock: id => centered.push(id)})};
    const panel = connectChatPanel(vm, dom.window.document, {relay: 'wss://relay.example', getLocale: () => 'ja', ...options});
    let marked: string[] = [];
    onPanelUnread(vm, ids => {marked = [...ids];});
    t.after(() => {
        panel.dispose();
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    const document = dom.window.document;
    const find = (text: string) => [...document.querySelectorAll('button')].find(button => button.textContent === text);
    return {document, vm, panel, sockets, centered, find, marked: () => marked, entries: () => panelEntries(vm),
        entry: panelEntries(vm).find(({id}) => id === 'chat')!, notice: () => document.querySelector('.tw-project-notice [role=status]')?.textContent,
        async enter(name: string, submit: string) {
            document.querySelector<HTMLInputElement>('.tw-chat input')!.value = name;
            find(submit)!.click();
            await new Promise(resolve => setTimeout(resolve));
            sockets.at(-1).onopen();
        }};
}
const members = [{id: 'me', name: 'さくら', color: 0, online: true}, {id: 'you', name: 'そら', color: 1, online: true}];
const said = (seq: number, place?: object) => ({type: 'said', message: {seq, id: `m${seq}`, from: members[1], at: 0, text: 'やあ', place}});

test('the chat opens from the Panels menu without connecting until a room is made', async t => {
    const {document, entry, sockets, enter} = await setup(t);
    assert.equal(entry.label(true), 'チャット');
    assert.equal(entry.mode(), null);
    entry.show('drawer');
    assert.equal(entry.mode(), 'drawer');
    assert.equal(document.querySelectorAll('.tw-chat').length, 1);
    assert.equal(sockets.length, 0);
    await enter('さくら', '新しい部屋を作る');
    assert.match(sockets[0].url, /^wss:\/\/relay\.example\/v1\/rooms\/[\w-]{22}$/);
    entry.hide();
    assert.equal(entry.mode(), null);
    assert.equal(document.querySelectorAll('.tw-chat').length, 0);
});

test('while the panel is closed, requests and messages are told and marked until it opens', async t => {
    const {entry, sockets, enter, notice, marked, find, document} = await setup(t);
    entry.show('drawer');
    await enter('さくら', '新しい部屋を作る');
    sockets[0].tell({type: 'welcome', self: 'me', token: 't', members, knocks: [], messages: []});
    sockets[0].tell({type: 'knocks', knocks: [{id: 'k', name: 'うみ'}]});
    assert.equal(notice(), undefined, 'the open panel shows the request itself');
    entry.hide();
    assert.deepEqual(marked(), ['chat']);
    sockets[0].tell({type: 'knocks', knocks: []});
    assert.deepEqual(marked(), []);
    sockets[0].tell({type: 'knocks', knocks: [{id: 'k2', name: 'やま'}]});
    assert.match(notice()!, /「やま」さんがチャット「さくらの部屋」への参加を申し込んでいます/);
    sockets[0].tell({type: 'knocks', knocks: []});
    assert.equal(notice(), undefined, 'someone else answered');
    sockets[0].tell(said(1));
    assert.match(notice()!, /「そら」さんからメッセージ/);
    assert.deepEqual(marked(), ['chat']);
    find('チャットを開く')!.click();
    assert.equal(entry.mode(), 'drawer');
    assert.equal(notice(), undefined);
    assert.equal(document.querySelectorAll('.tw-chat-message').length, 1);
});

test('a notice names its room, and opens that one among several', async t => {
    const {entry, sockets, enter, notice, find, document} = await setup(t);
    entry.show('drawer');
    await enter('さくら', '新しい部屋を作る');
    sockets[0].tell({type: 'welcome', self: 'me', token: 't', title: '一つ目', members, knocks: [], messages: []});
    find('＋ 部屋を追加')!.click();
    await enter('さくら', '新しい部屋を作る');
    sockets[1].tell({type: 'welcome', self: 'me', token: 't', title: '二つ目', members, knocks: [], messages: []});
    entry.hide();
    sockets[0].tell(said(1));
    assert.equal(notice(), 'チャット「一つ目」に「そら」さんからメッセージがあります。');
    sockets[1].tell({type: 'knocks', knocks: [{id: 'k', name: 'うみ'}]});
    assert.equal(notice(), '「うみ」さんがチャット「二つ目」への参加を申し込んでいます。');
    sockets[0].tell(said(2));
    find('チャットを開く')!.click();
    assert.equal(document.querySelector('.tw-chat h2')!.textContent, '一つ目');
    assert.equal(document.querySelectorAll('.tw-chat-message').length, 2);
});

test('a place in a message opens the sprite and its block', async t => {
    const {entry, sockets, enter, vm, centered, find, document} = await setup(t);
    entry.show('drawer');
    await enter('さくら', '新しい部屋を作る');
    sockets[0].tell({type: 'welcome', self: 'me', token: 't', members, knocks: [], messages: []});
    document.querySelector<HTMLButtonElement>('.tw-chat-form > button[type=button]')!.click();
    assert.equal(document.querySelector('.tw-chat-attached span')!.textContent, '📍 ネコ: 10 歩動かす');
    sockets[0].tell(said(1, {target: 'ボール', block: 'walk', label: 'ボール'}));
    find('📍 ボール')!.click();
    await new Promise(resolve => setTimeout(resolve));
    assert.equal(vm.editingTarget.id, 'b');
    assert.deepEqual(centered, ['walk']);
});

test('the avatar menu opens the name and icon, and the signed-in GitHub account supplies the icon', async t => {
    const {entry, sockets, enter, vm, document} = await setup(t);
    const pair = await import('@kubohiroya/turbowarp-plus-editor-pair-programming');
    const element = document.createElement('div');
    document.body.append(element);
    t.after(pair.mountPairAccountControls(element, vm, 'ja'));
    const trigger = element.querySelector('button')!;
    trigger.click();
    await new Promise(resolve => setTimeout(resolve));
    const item = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find(node => node.textContent === 'チャットの名前とアイコン')!;
    item.click();
    const dialog = document.querySelector('dialog')!;
    assert.match(dialog.textContent!, /本当の名前、学校の名前/);
    const name = dialog.querySelector<HTMLInputElement>('input:not([type])')!;
    name.value = 'さくら';
    dialog.querySelector('form')!.dispatchEvent(new document.defaultView!.Event('submit', {cancelable: true}));
    assert.equal(trigger.textContent, 'さ');
    entry.show('drawer');
    assert.equal(document.querySelector<HTMLInputElement>('.tw-chat-entrance input')!.value, 'さくら');
    await enter('さくら', '新しい部屋を作る');
    sockets[0].tell({type: 'welcome', self: 'me', token: 't', members, knocks: [], messages: [], icons: {}});
    const accounts = {list: () => [{id: 'a', state: {status: 'connected', account: {id: 7, login: 'sakura'}}}]};
    t.after(pair.registerPairController(vm, {host: {accounts}, selectedAccount: () => undefined, subscribe: () => () => {},
        signingOut: new Set(), canSelectAccount: () => true} as never));
    assert.deepEqual(sockets[0].sent.at(-1), {type: 'icon', icon: {github: 7}});
});

test('an invitation opens the panel by itself, and asks before connecting', async t => {
    const {entry, sockets, enter, entries, panel} = await setup(t, `#twPlusChat=${room}`);
    assert.equal(entry.mode(), 'drawer');
    assert.equal(sockets.length, 0);
    await enter('そら', '参加を申し込む');
    assert.equal(sockets[0].url, `wss://relay.example/v1/rooms/${room}`);
    panel.dispose();
    assert.equal(entries().length, 0);
});

test('the desktop application invites to the page it names, not to its own address', async t => {
    const {entry, sockets, enter, find, document} = await setup(t, '', {page: 'https://web.example/editor.html'});
    entry.show('drawer');
    await enter('さくら', '新しい部屋を作る');
    sockets[0].tell({type: 'welcome', self: 'me', token: 't', members, knocks: [], messages: []});
    find('招待リンクをコピー')!.click();
    await new Promise(resolve => setTimeout(resolve));
    // jsdom has no clipboard, so the link is shown.
    assert.match(document.querySelector<HTMLInputElement>('.tw-chat-question input')!.value,
        /^https:\/\/web\.example\/editor\.html#twPlusChat=[\w-]{22}$/);
});

test('an invitation link keeps the public project and nothing else of the address', async () => {
    const {invitationPage} = await import('../dist/chat-panel.js');
    assert.equal(invitationPage('https://example.com/editor.html?project_url=https%3A%2F%2Fexample.com%2Fa.sb3&ticket=secret#12'),
        'https://example.com/editor.html?project_url=https%3A%2F%2Fexample.com%2Fa.sb3');
});
