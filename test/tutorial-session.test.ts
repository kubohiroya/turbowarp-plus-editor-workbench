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

function fixture() {
    const {window} = new JSDOM('<div id="app"></div>', {url: pair.href});
    const doc = window.document;
    const listeners = new Set<() => void>();
    let state = {phase: 'loading', sequence: 1};
    let stops = 0;
    const dispose = installTutorialSession(doc, player.href, {
        loadState: () => state,
        subscribe(listener) {listeners.add(listener); return () => {listeners.delete(listener);};}
    }, {stopAll() {stops++;}, runtime: {}}, 'ja');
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
