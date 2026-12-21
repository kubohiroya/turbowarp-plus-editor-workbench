// SPDX-License-Identifier: MPL-2.0
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {allowedProjectURL, installNextWorkTabs, nextWorkEvent, nextWorkURL} from '../src/next-work.ts';

const location = new URL('https://example.org/editor/editor.html?lang=ja&mode=play&project_url=https://example.org/works/part-1.sb3');
const current = 'https://example.org/works/part-1.sb3';
const offer = (next: unknown) => ({next, accept: () => () => {}});

test('the next work resolves against the current work and keeps launch URL rules', () => {
    assert.equal(nextWorkURL(offer('part-2.sb3'), current, location)?.href, 'https://example.org/works/part-2.sb3');
    assert.equal(nextWorkURL(offer('../other/start.sb3'), current, location)?.href, 'https://example.org/other/start.sb3');
    for (const next of ['https://example.net/a.sb3', 'javascript:alert(1)', 'part-2.html', 'part-1.sb3',
        'part-2.sb3?x=1', 'https://user:pw@example.org/a.sb3', 1]) {
        assert.equal(nextWorkURL(offer(next), current, location), undefined, String(next));
    }
    assert.equal(nextWorkURL({next: 'part-2.sb3'}, current, location), undefined);
    assert.equal(nextWorkURL(offer('part-2.sb3'), undefined, location), undefined);
    const dev = new URL('http://localhost:8601/editor.html');
    assert.equal(allowedProjectURL('http://127.0.0.1:8000/a.sb3', dev, dev)?.port, '8000');
});

function fixture(url: string, open: (href: string) => unknown, phase = 'loaded') {
    const {window} = new JSDOM('<div id="app"></div>', {url});
    Object.assign(window, {BroadcastChannel: globalThis.BroadcastChannel});
    window.open = ((href: string) => open(href)) as typeof window.open;
    let closed = 0;
    window.close = () => {closed++;};
    const listeners = new Map<string, Set<(payload?: unknown) => void>>();
    const runtime = {
        on(name: string, f: (payload?: unknown) => void) {(listeners.get(name) ?? listeners.set(name, new Set()).get(name)!).add(f);},
        off(name: string, f: (payload?: unknown) => void) {listeners.get(name)?.delete(f);},
        emit(name: string, payload?: unknown) {for (const f of listeners.get(name) ?? []) f(payload);}
    };
    let stops = 0;
    let state = {phase, sequence: 1};
    const subscribers = new Set<() => void>();
    const dispose = installNextWorkTabs(window.document, {
        loadState: () => state,
        subscribe(f) {subscribers.add(f); return () => subscribers.delete(f);}
    }, {stopAll() {stops++;}, runtime}, () => 'ja');
    const setState = (phase: string, sequence = 1) => {state = {phase, sequence}; for (const f of subscribers) f();};
    return {window, runtime, dispose, setState, stops: () => stops, closed: () => closed};
}

test('a play-mode tab starts the next work in a new tab and closes once it has started', async () => {
    let opened: URL | undefined;
    const parent = fixture(location.href, href => {opened = new URL(href); return {closed: false, close() {}};});
    let failed = 0;
    parent.runtime.emit(nextWorkEvent, {next: 'part-2.sb3', accept: () => () => {failed++;}});
    assert.ok(opened);
    assert.equal(opened.searchParams.get('project_url'), 'https://example.org/works/part-2.sb3');
    assert.equal(opened.searchParams.get('autoplay'), '1');
    assert.equal(opened.searchParams.get('mode'), 'play');
    assert.equal(parent.closed(), 0);

    // The child reports only after its project has loaded and started to run.
    const child = fixture(opened.href, () => null, 'idle');
    assert.equal(child.window.location.search.includes('twPlusNextWork'), false);
    child.setState('loading', 2);
    child.setState('loaded', 2);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(parent.closed(), 0);
    child.runtime.emit('PROJECT_RUN_START');
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(parent.stops(), 1);
    assert.equal(parent.closed(), 1);
    assert.equal(failed, 0);
    parent.dispose!(); child.dispose!();
    parent.window.close(); child.window.close();
});

test('a child that fails to load returns the parent to its title', async () => {
    let opened: URL | undefined;
    const parent = fixture(location.href, href => {opened = new URL(href); return {closed: false, close() {}};});
    let failed = 0;
    parent.runtime.emit(nextWorkEvent, {next: 'part-2.sb3', accept: () => () => {failed++;}});
    const child = fixture(opened!.href, () => null, 'idle');
    child.setState('loading', 2);
    child.setState('failed', 2);
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(failed, 1);
    assert.equal(parent.closed(), 0);
    assert.equal(parent.stops(), 0);
    parent.dispose!(); child.dispose!();
    parent.window.close(); child.window.close();
});

test('a blocked tab continues in place, and an editing tab is never taken over', () => {
    // jsdom cannot navigate; the blocked tab stops this work and moves on in place.
    const blocked = fixture(location.href, () => null);
    blocked.runtime.emit(nextWorkEvent, offer('part-2.sb3'));
    assert.equal(blocked.stops(), 1);
    assert.equal(blocked.closed(), 0);
    blocked.dispose!(); blocked.window.close();

    const editing = new URL(location);
    editing.searchParams.delete('mode');
    let opens = 0;
    let accepted = 0;
    const editor = fixture(editing.href, () => {opens++; return null;});
    editor.runtime.emit(nextWorkEvent, {next: 'part-2.sb3', accept: () => {accepted++; return () => {};}});
    assert.equal(accepted, 0);
    assert.equal(opens, 0);
    assert.match(editor.window.document.body.textContent!, /part-2\.sb3/);
    editor.dispose!(); editor.window.close();
});
