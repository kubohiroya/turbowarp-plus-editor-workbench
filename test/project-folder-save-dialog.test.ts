import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {test, type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import type {GitHubCreationAccount} from '@kubohiroya/turbowarp-plus-editor-git/project-repository-creation';
import {renderSaveAsForm, type ProjectFileStorage, type SaveAsFormOptions,
    type SaveAsRequest} from '../dist/project-file-dialogs.js';

const account: GitHubCreationAccount = {
    account: {login: 'octocat'},
    owners: [
        {login: 'octocat', type: 'User', canCreate: {private: true, public: true}},
        {login: 'Team', type: 'Organization', canCreate: {private: false, public: true}}
    ]
};

function fixture(t: TestContext, options: SaveAsFormOptions = {}, hasPicker = true) {
    const dom = new JSDOM('<body></body>');
    t.after(() => dom.window.close());
    if (hasPicker) Object.assign(dom.window, {showDirectoryPicker() {throw new Error('Only the host opens the picker');}});
    const {document} = dom.window;
    const requests: SaveAsRequest[] = [];
    const storage: ProjectFileStorage = {
        filename: 'Project.sb3', canSave: true,
        async write() {throw new Error('unused');}, async download() {throw new Error('unused');},
        finish() {throw new Error('unused');}, fail() {throw new Error('unused');}
    };
    const form = renderSaveAsForm(document, 'en', storage, async (request, open) => {
        assert.ok(open());
        requests.push(request);
        return true;
    }, () => form.remove(), options);
    document.body.append(form);
    const field = <T extends HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(name: string) =>
        form.querySelector<T>(`[name="${name}"]`);
    const submit = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const change = (element: HTMLElement) => element.dispatchEvent(new dom.window.Event('change'));
    const chooseFormat = (value: string) => {
        const format = field<HTMLSelectElement>('format');
        format.value = value;
        change(format);
    };
    const radio = (value: string, group = 'destination') =>
        form.querySelector<HTMLInputElement>(`input[name="${group}"][value="${value}"]`);
    const choose = (value: string) => {
        radio(value).checked = true;
        // A radio's change bubbles to its fieldset, as in a browser.
        radio(value).dispatchEvent(new dom.window.Event('change', {bubbles: true}));
    };
    // The only folder place a single-location host offers.
    const chooseFolder = () => choose(form.querySelector<HTMLInputElement>(
        'input[name="destination"][value="browser"], input[name="destination"][value="device"]').value);
    const enableGit = () => choose('github');
    const destinations = () => [...form.querySelectorAll<HTMLInputElement>('input[name="destination"]')]
        .map(input => [input.value, input.closest('label').textContent, input.disabled]);
    const next = async () => {submit.click(); await setImmediate();};
    return {form, requests, field, chooseFormat, choose, chooseFolder, radio, destinations, enableGit, next, submit,
        message: () => form.querySelector('[role="alert"]').textContent};
}

test('folder format requires both the host and picker, and the current SB3 form keeps its save request', async t => {
    const withoutPicker = fixture(t, {folder: {}}, false);
    const withoutHost = fixture(t);
    for (const dialog of [withoutPicker, withoutHost]) {
        assert.deepEqual([...dialog.field<HTMLSelectElement>('format').options].map(option => option.value), ['current', 'embedded']);
        assert.deepEqual(dialog.destinations(), [['file', 'SB3 file', false]]);
    }
    await withoutPicker.next();
    assert.deepEqual(withoutPicker.requests, [{name: 'Project', format: 'current'}]);
    withoutHost.chooseFormat('embedded');
    withoutHost.field('title').value = ' Renamed.sb3 ';
    await withoutHost.next();
    assert.deepEqual(withoutHost.requests, [{name: 'Renamed', format: 'embedded'}]);
});

test('a folder kept in the browser needs no picker, keeps the name, and has no overwrite warning', async t => {
    const dialog = fixture(t, {folder: {location: 'browser', overwriteWarning: 'Contents will be overwritten.'}}, false);
    assert.deepEqual(dialog.destinations(), [['file', 'SB3 file', false], ['browser', 'Project folder in this browser', false]]);
    dialog.choose('browser');
    assert.equal(dialog.field('format').closest('label').hidden, true);
    const title = dialog.field<HTMLInputElement>('title');
    assert.equal(title.closest('label, div').hidden, false);
    assert.equal(title.disabled, false);
    const warning = [...dialog.form.querySelectorAll('p')].find(element => element.textContent === 'Contents will be overwritten.');
    assert.equal(warning.hidden, true);
    assert.equal(dialog.submit.textContent, 'Save in This Browser…');
    title.value = 'Cat Adventure';
    await dialog.next();
    assert.deepEqual(dialog.requests, [{name: 'Cat Adventure', format: 'folder'}]);
});

test('a folder on the device still hides the name and shows the overwrite warning', async t => {
    const dialog = fixture(t, {folder: {overwriteWarning: 'Contents will be overwritten.'}});
    dialog.choose('device');
    assert.equal(dialog.field<HTMLInputElement>('title').disabled, true);
    const warning = [...dialog.form.querySelectorAll('p')].find(element => element.textContent === 'Contents will be overwritten.');
    assert.equal(warning.hidden, false);
    assert.equal(dialog.submit.textContent, 'Choose Where to Save…');
});

test('saving a local folder has no authentication step', async t => {
    let auth = 0;
    const dialog = fixture(t, {folder: {github: {async connectForCreation() {auth++; return account;}}}});
    assert.deepEqual(dialog.destinations().map(([value]) => value), ['file', 'device', 'github']);
    dialog.chooseFolder();
    assert.equal(dialog.field('github-name').closest('fieldset').disabled, true);
    await dialog.next();
    assert.deepEqual(dialog.requests, [{name: 'Project', format: 'folder'}]);
    assert.equal(auth, 0);
});

test('keeps the draft across GitHub sign-in and creates only on confirmed submit', async t => {
    let attempts = 0;
    const dialog = fixture(t, {folder: {github: {
        async connectForCreation() {return attempts++ ? account : null;}, licenses: [{id: 'MIT', label: 'MIT'}]
    }}});
    dialog.enableGit();
    dialog.field('title').value = 'My Project';
    dialog.field('github-url').value = 'https://github.com/OCTOCAT/my-project.git';
    dialog.field('github-description').value = 'A demo';
    dialog.field('github-topics').value = 'scratch, app-2, scratch';
    dialog.field('github-license').value = 'MIT';
    await dialog.next();
    assert.equal(dialog.submit.textContent, 'Connect to GitHub…');
    assert.equal(dialog.field('github-name').value, 'my-project');
    assert.equal(dialog.field('github-description').value, 'A demo');
    await dialog.next();
    assert.equal(dialog.submit.textContent, 'Review Repository');
    assert.match(dialog.form.textContent, /GitHub account octocat/);
    assert.equal(dialog.field('github-visibility').value, 'private');
    await dialog.next();
    assert.equal(dialog.submit.textContent, 'Create Repository');
    assert.match(dialog.form.querySelector('dl').textContent, /https:\/\/github\.com\/octocat\/my-project/);
    assert.match(dialog.form.querySelector('dl').textContent, /Private/);
    assert.deepEqual(dialog.requests, []);
    await dialog.next();
    assert.deepEqual(dialog.requests, [{name: 'My Project', format: 'folder', git: {
        account: 'octocat', owner: 'octocat', name: 'my-project', title: 'My Project', description: 'A demo',
        topics: ['scratch', 'app-2'], license: 'MIT', visibility: 'private'
    }}]);
});

test('rejects unsafe URLs, unavailable owners, and invalid topics before confirmation', async t => {
    let auth = 0;
    const dialog = fixture(t, {folder: {github: {async connectForCreation() {auth++; return account;}}}});
    dialog.enableGit();
    for (const value of ['https://github.com@evil.test/octocat/app', 'https://github.com/octocat/../app',
        'https://github.com/octocat/app/issues', 'http://github.com/octocat/app', 'https://github.com/octocat/app?new=1']) {
        dialog.field('github-url').value = value;
        await dialog.next();
        assert.match(dialog.message(), /Enter a URL/);
    }
    assert.equal(auth, 0);
    dialog.field('github-url').value = 'https://github.com/elsewhere/app';
    await dialog.next();
    assert.equal(auth, 1);
    await dialog.next();
    assert.match(dialog.message(), /Choose an owner/);
    dialog.field('github-url').value = 'https://github.com/Team/app/';
    await dialog.next();
    assert.match(dialog.message(), /visibility is unavailable/);
    dialog.field('github-visibility').value = 'public';
    for (const value of ['Uppercase', 'a'.repeat(51), Array.from({length: 21}, (_, i) => `topic-${i}`).join(',')]) {
        dialog.field('github-topics').value = value;
        await dialog.next();
        assert.match(dialog.message(), /at most 20 topics/);
    }
    assert.equal(dialog.submit.textContent, 'Review Repository');
    assert.deepEqual(dialog.requests, []);
    dialog.field('github-topics').value = 'project';
    await dialog.next();
    assert.match(dialog.form.querySelector('dl').textContent, /https:\/\/github\.com\/Team\/app/);
    assert.match(dialog.form.querySelector('dl').textContent, /Public/);
});

test('a host with both places lists the same destinations as Create New Project, in Japanese', async t => {
    const dom = new JSDOM('<body></body>');
    t.after(() => dom.window.close());
    Object.assign(dom.window, {showDirectoryPicker() {throw new Error('unused');}});
    const storage = {filename: 'Project.sb3', canSave: true} as unknown as ProjectFileStorage;
    const form = renderSaveAsForm(dom.window.document, 'ja', storage, async () => true, () => {}, {folder: {
        locations: {browser: true, device: true}, gitFolders: true,
        github: {async connectForCreation() {return account;}}}});
    assert.deepEqual([...form.querySelectorAll<HTMLInputElement>('input[name="destination"]')]
        .map(input => [input.value, input.closest('label').textContent]), [
        ['file', 'SB3 ファイル'],
        ['browser', 'ブラウザー内のプロジェクトフォルダ'],
        ['browser-git', 'ブラウザー内のプロジェクトフォルダ（Git 有効化）'],
        ['device', 'デバイス内のプロジェクトフォルダ'],
        ['device-git', 'デバイス内のプロジェクトフォルダ（Git 有効化）'],
        ['github', 'Git のリモートリポジトリ（Git 有効化）']
    ]);
    assert.equal(form.querySelector('[name="git"]'), null);
    assert.equal(form.textContent.includes('手元'), false);
});

test('each folder destination asks for its place, and Git-enabled ones for an empty repository', async t => {
    const save = async (value: string, check?: (dialog: ReturnType<typeof fixture>) => void) => {
        const dialog = fixture(t, {folder: {locations: {browser: true, device: true}, gitFolders: true}});
        dialog.choose(value);
        dialog.field('title').value = 'Cat';
        check?.(dialog);
        await dialog.next();
        return dialog.requests;
    };
    assert.deepEqual(await save('browser-git', dialog => {
        assert.equal(dialog.field('format').closest('label').hidden, true);
        assert.equal(dialog.submit.textContent, 'Save in This Browser…');
    }), [{name: 'Cat', format: 'folder', location: 'browser', initializeGit: true}]);
    assert.deepEqual(await save('device-git', dialog => {
        assert.equal(dialog.submit.textContent, 'Choose Where to Save…');
    }), [{name: 'Cat', format: 'folder', location: 'device', initializeGit: true}]);
    assert.deepEqual(await save('device'), [{name: 'Cat', format: 'folder', location: 'device'}]);
    assert.deepEqual(await save('file', dialog => {
        assert.equal(dialog.field('format').closest('label').hidden, false);
    }), [{name: 'Cat', format: 'current'}]);
});

test('without the folder picker, the device destinations a host lists are disabled with one shared reason', t => {
    const dialog = fixture(t, {folder: {locations: {browser: true, device: true}, gitFolders: true}}, false);
    assert.deepEqual(dialog.destinations().map(([value, , disabled]) => [value, disabled]), [
        ['file', false], ['browser', false], ['browser-git', false], ['device', true], ['device-git', true]]);
    assert.equal(dialog.radio('device-git').getAttribute('aria-describedby'),
        dialog.radio('device').getAttribute('aria-describedby'));
});

test('a GitHub repository from a host with both places asks where its working copy goes', async t => {
    const dialog = fixture(t, {folder: {locations: {browser: true, device: true},
        github: {async connectForCreation() {return account;}}}});
    dialog.choose('github');
    assert.equal(dialog.radio('device', 'working-copy').checked, true);
    dialog.radio('browser', 'working-copy').checked = true;
    dialog.field('title').value = 'Cat';
    dialog.field('github-url').value = 'https://github.com/octocat/cat';
    await dialog.next();
    await dialog.next();
    await dialog.next();
    assert.equal(dialog.requests.length, 1);
    assert.equal(dialog.requests[0].format === 'folder' && dialog.requests[0].workingCopy, 'browser');
});

test('a copy for starting Git offers only the places that can use Git, and asks for it', async t => {
    const options = {folder: {location: 'device' as const, locations: {browser: true, device: true}, gitFolders: true}, gitOnly: true};
    const dialog = fixture(t, options);
    assert.deepEqual(dialog.destinations().map(([value]) => value), ['browser-git', 'device-git']);
    assert.equal(dialog.radio('device-git').checked, true);
    assert.match(dialog.form.textContent, /opens that copy/);
    await dialog.next();
    assert.deepEqual(dialog.requests, [{name: 'Project', format: 'folder', location: 'device', initializeGit: true}]);
    // Without the folder picker, the browser's own storage is the place.
    assert.equal(fixture(t, options, false).radio('browser-git').checked, true);
});
