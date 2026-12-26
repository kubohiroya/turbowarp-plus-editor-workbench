// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {installTutorialSession, tutorialSource} from '../src/tutorial-session.ts';

const base = 'https://example.org/';
const player = new URL('editor/embed.html', base);
const pair = new URL('editor/editor.html?lang=ja&project_url=https://example.org/work.sb3&tutorial_url=https://example.org/talk.sb3', base);

test('the exercise and lesson use separate launch options and a fixed player', () => {
    const source = tutorialSource(pair, player);
    assert.equal(source.pathname, player.pathname);
    assert.equal(source.searchParams.get('autoplay'), '1');
    assert.equal(source.searchParams.get('project_url'), base + 'talk.sb3');
    assert.equal(source.searchParams.has('tutorial_url'), false);
    assert.equal(pair.searchParams.get('project_url'), base + 'work.sb3');
    for (const value of ['', 'javascript:alert(1)', 'https://example.net/a.sb3', base + 'work.sb3', base + 'page.html']) {
        const invalid = new URL(pair);
        invalid.searchParams.set('tutorial_url', value);
        assert.equal(tutorialSource(invalid, player), undefined);
    }
    assert.equal(tutorialSource(new URL(pair + '&tutorial_url=' + base + 'other.sb3'), player), undefined);
    assert.equal(tutorialSource(source, player), undefined);
});

function fixture(locale = 'ja') {
    const {window} = new JSDOM('<div id="app"></div>', {url: pair.href});
    const doc = window.document;
    const listeners = new Set<() => void>();
    let state = {phase: 'loading', sequence: 1};
    let stops = 0;
    const dispose = installTutorialSession(doc, player.href, {
        loadState: () => state,
        subscribe(listener) {listeners.add(listener); return () => {listeners.delete(listener);};}
    }, {stopAll() {stops++;}, runtime: {}}, locale);
    const update = (phase: string, sequence = 1) => {
        state = {phase, sequence};
        for (const f of listeners) f();
    };
    assert.equal(doc.querySelector('iframe'), null);
    update('loaded');
    const frame = doc.querySelector('iframe')!;
    assert.ok(frame);
    return {window, doc, frame, update, dispose, stops: () => stops, listeners};
}

test('ending a lesson stops once and leaves the exercise editor in place', () => {
    const {doc, update, stops, listeners, dispose, window} = fixture();
    update('loaded');
    assert.equal(doc.querySelectorAll('iframe').length, 1);
    doc.querySelector('button')!.click();
    assert.equal(doc.querySelector('iframe'), null);
    assert.ok(doc.getElementById('app'));
    assert.equal(doc.querySelector('[data-tutorial-exercise]'), null);
    assert.equal(listeners.size, 0);
    dispose!();
    assert.equal(stops(), 1);
    window.close();
});

test('the panel names the lesson and the exercise instead of numbering them', () => {
    // The exercise itself carries no number, so ② would point at nothing on screen.
    for (const [locale, name, hint] of [
        ['ja', '講座の会話', /^左の画面は練習作品です。.*練習作品だけに効きます。$/],
        ['en', 'Lesson', /^Your practice project is on the left\..*only that project\.$/]
    ] as const) {
        const {doc, frame, dispose, window} = fixture(locale);
        const panel = doc.querySelector('.plus-tutorial-panel')!;
        assert.equal(panel.getAttribute('aria-label'), name);
        assert.equal(frame.title, name);
        assert.equal(panel.querySelector('header')!.firstChild!.textContent, name);
        assert.match(panel.querySelector('p')!.textContent!, hint);
        assert.doesNotMatch(panel.textContent!, /[①②]/);
        dispose!();
        window.close();
    }
});

test('a new project cannot be stopped by the previous lesson', () => {
    const {doc, update, stops, dispose, window} = fixture();
    update('loading', 2);
    update('loaded', 2);
    assert.equal(doc.querySelector('iframe'), null);
    dispose!();
    assert.equal(stops(), 0);
    window.close();
});

test('only this player can end the session and removal also stops execution', async () => {
    for (const removed of [false, true]) {
        const {frame, stops, window} = fixture();
        const notify = (source, origin = player.origin) => window.dispatchEvent(new window.MessageEvent('message',
            {data: 'tw-plus-tutorial-ended', source, origin}));
        notify(window);
        notify(frame.contentWindow, 'https://example.net');
        assert.equal(stops(), 0);
        if (removed) frame.remove();
        else notify(frame.contentWindow);
        await Promise.resolve();
        assert.equal(stops(), 1);
        window.close();
    }
});

test('a failed lesson is unloaded and the exercise is kept', () => {
    const {window, frame, doc, stops} = fixture();
    window.dispatchEvent(new window.MessageEvent('message', {source: frame.contentWindow,
        origin: player.origin, data: 'tw-plus-tutorial-failed'}));
    assert.ok(doc.querySelector('[role=alert]'));
    assert.equal(frame.isConnected, false);
    assert.equal(stops(), 1);
    doc.querySelector('button')!.click();
    assert.equal(stops(), 1);
    assert.equal(doc.querySelector('aside'), null);
    window.close();
});

test('the next lesson loads hidden and replaces the current one only once it has started', () => {
    const {window, frame, doc, stops} = fixture();
    const replies: unknown[] = [];
    frame.contentWindow!.postMessage = ((data: unknown) => {replies.push(data);}) as Window['postMessage'];
    const send = (source: Window | null, data: unknown) => window.dispatchEvent(new window.MessageEvent('message',
        {source, origin: player.origin, data}));
    send(frame.contentWindow, {type: 'tw-plus-tutorial-next', url: base + 'talk-2.sb3'});
    const frames = [...doc.querySelectorAll('iframe')];
    assert.equal(frames.length, 2);
    const next = frames[1];
    assert.equal(new URL(next.src).searchParams.get('project_url'), base + 'talk-2.sb3');
    assert.equal(next.getAttribute('aria-hidden'), 'true');
    assert.equal(next.style.visibility, 'hidden');
    next.dispatchEvent(new window.Event('tw-plus-tutorial-ended'));
    assert.equal(stops(), 0, 'the hidden player cannot close the exercise');
    // Only the hidden lesson can report that it started.
    send(frame.contentWindow, 'tw-plus-tutorial-started');
    assert.equal(frame.isConnected, true);
    send(next.contentWindow, 'tw-plus-tutorial-started');
    assert.equal(frame.isConnected, false);
    assert.equal(next.style.visibility, '');
    assert.equal(next.hasAttribute('aria-hidden'), false);
    assert.equal(stops(), 0);
    // The old lesson's closing message no longer ends the session; the new one's does.
    send(frame.contentWindow, 'tw-plus-tutorial-ended');
    frame.dispatchEvent(new window.Event('tw-plus-tutorial-ended'));
    assert.ok(doc.querySelector('aside'));
    send(next.contentWindow, 'tw-plus-tutorial-ended');
    assert.equal(doc.querySelector('aside'), null);
    assert.equal(stops(), 1);
    assert.deepEqual(replies, []);
    window.close();
});

test('a next lesson that fails or is not allowed returns the current lesson to its title', () => {
    for (const url of [base + 'talk-2.sb3', 'https://example.net/talk-2.sb3', base + 'work.sb3', base + 'page.html']) {
        const {window, frame, doc, stops} = fixture();
        const replies: unknown[] = [];
        frame.contentWindow!.postMessage = ((data: unknown) => {replies.push(data);}) as Window['postMessage'];
        const send = (source: Window | null, data: unknown) => window.dispatchEvent(new window.MessageEvent('message',
            {source, origin: player.origin, data}));
        send(frame.contentWindow, {type: 'tw-plus-tutorial-next', url});
        const next = doc.querySelectorAll('iframe')[1];
        if (next) send(next.contentWindow, 'tw-plus-tutorial-failed');
        assert.equal(doc.querySelectorAll('iframe').length, 1, url);
        assert.equal(frame.isConnected, true);
        assert.deepEqual(replies, ['tw-plus-tutorial-next-failed'], url);
        assert.equal(stops(), 0);
        window.close();
    }
});

test('a lesson player offers its next lesson to the panel and returns to its title if that fails', () => {
    const lesson = new URL(player);
    lesson.search = `?lang=ja&project_url=${encodeURIComponent(base + 'talk.sb3')}&autoplay=1&twPlusTutorialPanel=1`;
    const {window} = new JSDOM('<div data-gui-stage></div>', {url: lesson.href});
    const posted: unknown[] = [];
    const parent = {postMessage(data: unknown) {posted.push(data);}};
    Object.defineProperty(window, 'parent', {value: parent, configurable: true});
    const listeners = new Map<string, Set<(payload?: unknown) => void>>();
    const runtime = {
        on(name: string, f: (payload?: unknown) => void) {(listeners.get(name) ?? listeners.set(name, new Set()).get(name)!).add(f);},
        off(name: string, f: (payload?: unknown) => void) {listeners.get(name)?.delete(f);},
        emit(name: string, payload?: unknown) {for (const f of listeners.get(name) ?? []) f(payload);}
    };
    const dispose = installTutorialSession(window.document, player.href, {
        loadState: () => ({phase: 'loading', sequence: 1}),
        subscribe() {return () => {};}
    }, {stopAll() {}, runtime}, 'ja');
    assert.ok(dispose);
    let failures = 0;
    runtime.emit('KAMISHIBAI_NEXT_WORK', {next: 'talk-2.sb3', accept: () => () => {failures++;}});
    assert.deepEqual(posted, [{type: 'tw-plus-tutorial-next', url: base + 'talk-2.sb3'}]);
    // Only the panel can report that the next lesson failed.
    window.dispatchEvent(new window.MessageEvent('message', {source: window, origin: player.origin,
        data: 'tw-plus-tutorial-next-failed'}));
    assert.equal(failures, 0);
    window.dispatchEvent(new window.MessageEvent('message', {source: parent as unknown as Window, origin: player.origin,
        data: 'tw-plus-tutorial-next-failed'}));
    assert.equal(failures, 1);
    // A lesson outside the launch rules is not offered.
    runtime.emit('KAMISHIBAI_NEXT_WORK', {next: 'https://example.net/x.sb3', accept: () => () => {}});
    assert.equal(posted.length, 1);
    dispose!();
    window.close();
});
