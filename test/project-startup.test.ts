// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';
import {installProjectStartup, isTutorialProject, readProjectStartup} from '../src/project-startup.ts';

function harness(search: string, embedded = false, beforePresentation?: () => Promise<boolean>) {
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
