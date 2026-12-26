// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {holdEmbeddedAutoplay, installProjectStartup, isTutorialProject, outsideProjectHost, readProjectStartup, startupPage} from '../src/project-startup.ts';

function harness(search: string, embedded = false, beforePresentation?: () => Promise<boolean>, outside = false) {
    const loadListeners = new Set<() => void>(), viewListeners = new Set<() => void>();
    const frames = new Set<() => void>();
    const calls: string[] = [];
    let load = {phase: 'idle', sequence: 0}, view = 'NOT_LOADED';
    const notify = (listeners: Set<() => void>) => [...listeners].forEach(listener => listener());
    const vm = Object.assign(new EventEmitter(), {
        runtime: new EventEmitter(),
        start() {calls.push('start');},
        greenFlag() {calls.push('greenFlag'); vm.runtime.emit('PROJECT_STOP_ALL');}
    });
    const dispose = installProjectStartup({search, vm, embedded, beforePresentation,
        refuseAutoplay: outside ? () => {calls.push('refused');} : undefined,
        loadState: () => load, viewState: () => view,
        subscribeLoad(listener) {loadListeners.add(listener); return () => {loadListeners.delete(listener);};},
        subscribeView(listener) {viewListeners.add(listener); return () => {viewListeners.delete(listener);};},
        setScreenMode(mode) {calls.push(mode); notify(viewListeners);},
        nextFrame(callback) {frames.add(callback); return () => {frames.delete(callback);};}
    });
    return {
        calls, vm, dispose,
        load(phase: string, sequence = 1) {load = {phase, sequence}; notify(loadListeners);},
        view(value: string) {view = value; notify(viewListeners);},
        frame() {const pending = [...frames]; frames.clear(); pending.forEach(callback => callback());},
        listeners() {return loadListeners.size + viewListeners.size + vm.runtime.listenerCount('PROJECT_STOP_ALL');},
        frames() {return frames.size;}
    };
}

test('startup options accept explicit values and ignore invalid or ambiguous values', () => {
    for (const search of ['', '?autoplay=0', '?autoplay=false', '?autoplay=oops', '?autoplay=1&autoplay=0']) {
        assert.equal(readProjectStartup(search).autoplay, false, search);
    }
    for (const search of ['?autoplay', '?autoplay=1', '?autoplay=true']) {
        assert.equal(readProjectStartup(search).autoplay, true, search);
    }
    assert.equal(readProjectStartup('?screen=fullscreen').screen, 'fullscreen');
    assert.equal(readProjectStartup('?screen=window').screen, undefined);
    assert.equal(readProjectStartup('?screen=editor&screen=player').screen, undefined);
});

test('normal and explicitly disabled starts add no observers or playback', () => {
    for (const query of ['', '?autoplay=0', '?autoplay=invalid&screen=invalid']) {
        const h = harness(query);
        h.load('loaded'); h.view('SHOWING_WITHOUT_ID'); h.frame();
        assert.deepEqual(h.calls, []);
        assert.equal(h.listeners(), 0);
    }
});
test('the embedded player retains its existing autoplay owner', () => {
    const h = harness('?autoplay=1&screen=fullscreen', true);
    h.load('loaded'); h.view('SHOWING_WITH_ID'); h.frame(); h.frame();
    assert.deepEqual(h.calls, []);
    assert.equal(h.listeners(), 0);
});

test('each mode is applied before playback, after successful loading and host readiness, only once', () => {
    for (const mode of ['editor', 'player', 'fullscreen']) {
        const h = harness(`?autoplay=1&screen=${mode}`);
        h.vm.runtime.emit('PROJECT_STOP_ALL'); // Clearing the VM during initial loading is not a user stop.
        h.load('loading'); h.view('LOADING_VM_WITH_ID'); h.frame();
        assert.deepEqual(h.calls, []);
        h.load('loaded'); h.frame();
        assert.deepEqual(h.calls, []);
        h.view('SHOWING_WITH_ID');
        assert.deepEqual(h.calls, [mode]);
        assert.equal(h.frames(), 1); // Reentrant mode dispatch did not schedule another run.
        h.frame(); assert.deepEqual(h.calls, [mode]);
        h.frame(); assert.deepEqual(h.calls, [mode, 'start', 'greenFlag']);
        assert.equal(h.listeners(), 0);
        h.vm.runtime.emit('PROJECT_STOP_ALL'); h.load('loaded', 2); h.view('SHOWING_WITHOUT_ID'); h.frame();
        assert.deepEqual(h.calls, [mode, 'start', 'greenFlag']);
        h.dispose();
    }
});

test('the host becoming ready first still waits for the load promise to succeed', () => {
    const h = harness('?autoplay=1');
    h.load('loading'); h.view('SHOWING_WITHOUT_ID'); h.frame();
    assert.deepEqual(h.calls, []);
    h.load('loaded'); h.frame(); h.frame();
    assert.deepEqual(h.calls, ['start', 'greenFlag']);
    assert.equal(h.listeners(), 0);
});

test('a project from another site gets its screen mode but waits for the green flag', () => {
    const h = harness('?autoplay=1&screen=player', false, undefined, true);
    h.load('loaded'); h.view('SHOWING_WITH_ID'); h.frame(); h.frame();
    assert.deepEqual(h.calls, ['player', 'refused']);
    assert.equal(h.listeners(), 0);
    // Without autoplay there is nothing to refuse.
    const quiet = harness('?screen=player', false, undefined, true);
    quiet.load('loaded'); quiet.view('SHOWING_WITH_ID'); quiet.frame(); quiet.frame();
    assert.deepEqual(quiet.calls, ['player']);
});

test('only this site, or loopback during development, may start a project from a link', () => {
    const host = (query: string, page = 'https://example.org/editor/editor.html') => outsideProjectHost(new URL(query, page));
    const link = (value: string) => '?autoplay=1&project_url=' + encodeURIComponent(value);
    for (const own of ['?autoplay=1', '?autoplay=1#editor', link('https://example.org/other/a.sb3'),
        link('https://example.org/a.sb3') + '#123']) assert.equal(host(own), undefined, own);
    for (const [query, expected] of [
        [link('https://other.example/a.sb3'), 'other.example'], [link('http://example.org/a.sb3'), 'example.org'],
        [link('https://example.org:8443/a.sb3'), 'example.org:8443'], [link('https://example.org.other.example/a'), 'example.org.other.example'],
        [link('https://example.org@other.example/a'), 'other.example'], [link('//other.example/a.sb3'), 'other.example'],
        // The loader reads these as host names, not as paths on this site.
        [link('samples/a.sb3'), 'samples'], [link('/a.sb3'), 'a.sb3'], [link('HTTPS://example.org/a.sb3'), 'https'],
        [link('data:application/zip,a'), 'URL'], [link('https://'), 'URL'], ['?autoplay=1#123', 'scratch.mit.edu'],
        // The loader opens the first of repeated addresses.
        [link('https://other.example/a.sb3') + '&project_url=https://example.org/a.sb3', 'other.example']
    ]) assert.equal(host(query), expected, query);
    // The play and view pages resolve the same addresses against themselves.
    const viewer = (value: string) => outsideProjectHost(new URL(link(value), 'https://example.org/editor/editor.html'), true);
    for (const own of ['sample.sb3', '/a.sb3', '../a.sb3', 'https://example.org/a.sb3']) assert.equal(viewer(own), undefined, own);
    for (const other of ['//other.example/a.sb3', 'https://other.example/a.sb3', '\\\\other.example/a.sb3']) {
        assert.equal(viewer(other), 'other.example', other);
    }
    assert.equal(host(link('http://127.0.0.1:8000/a.sb3'), 'http://localhost:8601/editor.html'), undefined);
    assert.equal(host(link('http://localhost:8000/a.sb3')), 'localhost:8000');
});

test('a mode can be requested without playing the project', () => {
    const h = harness('?autoplay=0&screen=fullscreen');
    h.load('loaded'); h.view('SHOWING_WITHOUT_ID'); h.frame(); h.frame();
    assert.deepEqual(h.calls, ['fullscreen']);
    assert.equal(h.listeners(), 0);
});

test('failed or cancelled loading and download errors do not play a later replacement', () => {
    for (const fail of [(h: ReturnType<typeof harness>) => h.load('failed'),
        (h: ReturnType<typeof harness>) => h.view('ERROR')]) {
        const h = harness('?autoplay=1&screen=fullscreen');
        fail(h);
        h.load('loaded', 2); h.view('SHOWING_WITHOUT_ID'); h.frame(); h.frame();
        assert.deepEqual(h.calls, []);
        assert.equal(h.listeners(), 0);
    }
});

test('manual stop, replacement and disposal cancel playback waiting for the view to paint', () => {
    for (const cancel of [(h: ReturnType<typeof harness>) => h.vm.runtime.emit('PROJECT_STOP_ALL'),
        (h: ReturnType<typeof harness>) => h.load('loading', 2),
        (h: ReturnType<typeof harness>) => h.dispose()]) {
        const h = harness('?autoplay=1');
        h.load('loaded'); h.view('SHOWING_WITHOUT_ID'); h.frame();
        cancel(h);
        h.frame(); h.load('loaded', 2); h.view('SHOWING_WITHOUT_ID'); h.frame(); h.frame();
        assert.deepEqual(h.calls, []);
        assert.equal(h.listeners(), 0);
        assert.equal(h.frames(), 0);
    }
});

test('only marked tutorials and the earlier direct-start courses request a switch', () => {
    const runtime = (controlProfile: string, actors: string[] = []) => ({
        extensionStorage: {kubohiroyakamishibai4: {components: {kubohiroyakamishibairuntime4: {
            application: {startup: 'story'}, artifact: {controlProfile, resolvedKeymap: {}}
        }}}},
        targets: actors.map(name => ({getName: () => name}))
    });
    assert.equal(isTutorialProject(), false);
    assert.equal(isTutorialProject(runtime('production', ['Pura', 'Moko'])), false);
    assert.equal(isTutorialProject(runtime('production', ['Pura', 'Moko', 'Heading'])), true);
    assert.equal(isTutorialProject(runtime('tutorial')), true);
});

test('a tutorial waits for consent, and cancellation, stop or replacement prevents autoplay', async () => {
    for (const result of ['approve', 'cancel', 'stop', 'replace', 'dispose']) {
        const decision = Promise.withResolvers<boolean>();
        let prompts = 0;
        const h = harness('?autoplay=1&screen=player', false, () => { prompts++; return decision.promise; });
        h.load('loaded'); h.view('SHOWING_WITH_ID'); h.view('SHOWING_WITH_ID'); h.frame(); h.frame();
        assert.equal(prompts, 1);
        assert.deepEqual(h.calls, []);
        if (result === 'stop') h.vm.runtime.emit('PROJECT_STOP_ALL');
        if (result === 'replace') h.load('loaded', 2);
        if (result === 'dispose') h.dispose();
        decision.resolve(result !== 'cancel');
        await decision.promise;
        h.frame(); h.frame();
        assert.deepEqual(h.calls, result === 'approve' ? ['player', 'start', 'greenFlag'] : []);
        assert.equal(h.listeners(), 0);
    }
});

test('a page without an address of its own still starts, and every project is from outside', () => {
    assert.equal(startupPage('', {href: 'https://example.org/editor.html?old=1#7', hash: '#7'}).href, 'https://example.org/editor.html?#7');
    for (const href of ['about:blank', 'blob:https://example.org/1']) {
        const host = (search: string) => outsideProjectHost(startupPage(search, {href, hash: ''}));
        assert.equal(host(''), undefined, href);
        assert.equal(host('?autoplay=1&project_url=https://example.org/a.sb3'), 'example.org', href);
    }
});

test('an embedded project from another site runs only once the person clicks or presses a key', () => {
    const make = (search: string) => {
        const calls: string[] = [];
        let event: unknown;
        const vm = {start() {calls.push('start');}, greenFlag() {calls.push('greenFlag');}};
        holdEmbeddedAutoplay(search, vm, () => event as Event | undefined);
        return {calls, run(during?: {type: string; isTrusted: boolean}) {event = during; vm.start(); vm.greenFlag(); event = undefined;}};
    };
    // The embed page takes any value of autoplay, even 0.
    for (const search of ['?autoplay', '?autoplay=1', '?autoplay=0', '?autoplay=1&autoplay=1']) {
        const h = make(search);
        h.run();
        h.run({type: 'load', isTrusted: true}); h.run({type: 'message', isTrusted: true}); h.run({type: 'click', isTrusted: false});
        assert.deepEqual(h.calls, [], search);
        h.run({type: 'click', isTrusted: true});
        assert.deepEqual(h.calls, ['start', 'greenFlag'], search);
        h.run(); // Later runs, such as from an addon, are the person's session.
        assert.equal(h.calls.length, 4, search);
    }
    const plain = make('?addons=pause');
    plain.run();
    assert.deepEqual(plain.calls, ['start', 'greenFlag']);
});
