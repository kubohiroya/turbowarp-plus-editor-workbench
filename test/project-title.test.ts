import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {projectTitleFieldClassName} from '../dist/info-menu.js';
import {followProjectTitleCommits, reflectProjectTitle, type ProjectTitleNoticeAction, type ProjectTitleRepository,
    type ReflectProjectTitleOptions, type RepositoryRenameOutcome} from '../dist/project-title.js';

function dom(t: TestContext) {
    const window = new JSDOM(`<body><input class="${projectTitleFieldClassName}"><input id="other"></body>`).window;
    t.after(() => window.close());
    return window;
}

const tick = () => new Promise(resolve => setTimeout(resolve, 5));

function watch(t: TestContext) {
    const window = dom(t);
    const field = window.document.querySelector<HTMLInputElement>(`.${projectTitleFieldClassName}`);
    const state = {title: 'Cat'};
    const commits: string[] = [];
    const stop = followProjectTitleCommits(window.document, {readTitle: () => state.title, onCommit: title => commits.push(title)});
    t.after(stop);
    const enter = (isComposing = false) => field.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'Enter', isComposing, bubbles: true}));
    return {window, field, state, commits, stop, enter};
}

test('a title committed with Enter is reported once, even when the field then loses focus', async t => {
    const {field, state, commits, enter} = watch(t);
    field.focus();
    state.title = 'Dog';
    enter();
    field.blur();
    await tick();
    assert.deepEqual(commits, ['Dog']);
    field.focus();
    state.title = 'Bird';
    enter();
    await tick();
    field.blur();
    await tick();
    assert.deepEqual(commits, ['Dog', 'Bird']);
});

test('a title committed by leaving the field is reported once', async t => {
    const {field, state, commits} = watch(t);
    field.focus();
    state.title = 'Dog';
    field.dispatchEvent(new field.ownerDocument.defaultView.Event('change', {bubbles: true}));
    field.blur();
    await tick();
    assert.deepEqual(commits, ['Dog']);
});

test('Enter during IME composition, other keys, other fields and unchanged titles are not reported', async t => {
    const {window, field, state, commits, enter, stop} = watch(t);
    field.focus();
    state.title = '猫';
    enter(true);
    field.dispatchEvent(new window.KeyboardEvent('keydown', {key: 'a', bubbles: true}));
    await tick();
    assert.deepEqual(commits, []);
    field.blur();
    await tick();
    assert.deepEqual(commits, ['猫']);
    field.focus();
    field.blur();
    await tick();
    assert.deepEqual(commits, ['猫']);
    const other = window.document.querySelector<HTMLInputElement>('#other');
    other.focus();
    state.title = 'Set by loading';
    other.blur();
    await tick();
    assert.deepEqual(commits, ['猫']);
    stop();
    field.focus();
    state.title = 'After stop';
    field.blur();
    await tick();
    assert.deepEqual(commits, ['猫']);
});

function reflect(t: TestContext, options: Partial<ReflectProjectTitleOptions>) {
    const window = dom(t);
    const calls = {renamed: [] as string[], saveNames: [] as string[], notices: [] as string[], actions: [] as string[]};
    const done = reflectProjectTitle({
        document: window.document, locale: 'ja', title: 'cat', saveName: '', location: 'browser', gitBound: false,
        async renameBrowserFolder(title) {calls.renamed.push(title);},
        setSaveName: name => calls.saveNames.push(name),
        notify: (text, action) => {
            calls.notices.push(text);
            for (const item of action === undefined ? [] : Array.isArray(action) ? action : [action])
                calls.actions.push((item as ProjectTitleNoticeAction).label);
        },
        ...options
    });
    return {window, calls, done};
}

test('a browser folder is renamed to the title without a notice', async t => {
    const {calls, done} = reflect(t, {});
    await done;
    assert.deepEqual(calls, {renamed: ['cat'], saveNames: [], notices: [], actions: []});
});

test('a renaming failure is ignored', async t => {
    const {calls, done} = reflect(t, {renameBrowserFolder: () => Promise.reject(new Error('no'))});
    await done;
    assert.deepEqual(calls.notices, []);
});

test('a device folder keeps its name and says so', async t => {
    const {calls, done} = reflect(t, {location: 'device', locale: 'en'});
    await done;
    assert.deepEqual(calls.renamed, []);
    assert.deepEqual(calls.notices, ['This project folder is on your device, so its name stays as it is ' +
        '(the browser version cannot rename folders on your device).']);
});

test('a Git repository keeps its name, and both notes are joined for a device folder', async t => {
    const {calls, done} = reflect(t, {location: 'device', gitBound: true});
    await done;
    assert.deepEqual(calls.notices, ['Git のリポジトリの名前は変わりません。 この作品のフォルダは手元のフォルダなので、' +
        'フォルダ名は変わりません（ブラウザー版では手元のフォルダ名を変えられません）。']);
    const browser = reflect(t, {gitBound: true, locale: 'en'});
    await browser.done;
    assert.deepEqual(browser.calls.renamed, ['cat']);
    assert.deepEqual(browser.calls.notices, ['The Git repository keeps its name.']);
});

test('an empty title or a project outside folders changes nothing', async t => {
    for (const options of [{title: '  '}, {location: 'none' as const, title: '猫'}]) {
        const {window, calls, done} = reflect(t, options);
        await done;
        assert.deepEqual(calls, {renamed: [], saveNames: [], notices: [], actions: []});
        assert.equal(window.document.querySelector('[data-save-name-dialog]'), null);
    }
});

test('a title that cannot be a save name asks for one when the project has none', async t => {
    const {window, calls, done} = reflect(t, {title: 'Cat Adventure!', locale: 'en'});
    await new Promise(resolve => setImmediate(resolve));
    const dialog = window.document.querySelector('[data-save-name-dialog]');
    const input = dialog.querySelector<HTMLInputElement>('input[name="save-name"]');
    assert.equal(input.value, 'cat-adventure');
    input.value = 'cat-story';
    input.dispatchEvent(new window.Event('input'));
    dialog.querySelector<HTMLButtonElement>('button[type="submit"]').click();
    await done;
    assert.deepEqual(calls, {renamed: ['Cat Adventure!'], saveNames: ['cat-story'], notices: [], actions: []});
});

test('the save name question is skipped with a save name, and a cancel or a closed project sets none', async t => {
    const named = reflect(t, {title: '猫の冒険', saveName: 'neko'});
    await named.done;
    assert.equal(named.window.document.querySelector('[data-save-name-dialog]'), null);
    const cancelled = reflect(t, {title: '猫の冒険', location: 'device'});
    await new Promise(resolve => setImmediate(resolve));
    const dialog = cancelled.window.document.querySelector('[data-save-name-dialog]');
    dialog.dispatchEvent(new cancelled.window.Event('cancel', {cancelable: true}));
    await cancelled.done;
    assert.deepEqual(cancelled.calls.saveNames, []);
    assert.equal(cancelled.calls.notices.length, 1);
    let open = true;
    const closed = reflect(t, {title: '猫の冒険', current: () => open});
    await new Promise(resolve => setImmediate(resolve));
    const input = closed.window.document.querySelector<HTMLInputElement>('[data-save-name-dialog] input');
    input.value = 'neko';
    input.dispatchEvent(new closed.window.Event('input'));
    open = false;
    closed.window.document.querySelector<HTMLButtonElement>('[data-save-name-dialog] button[type="submit"]').click();
    await closed.done;
    assert.deepEqual(closed.calls.saveNames, []);
});

/**
 * A repository named `work` whose `follow` answers the queued outcomes, and a notice that keeps its buttons and
 * dismissal so a test can press them.
 */
function github(outcomes: RepositoryRenameOutcome[], name = 'work') {
    const followed: string[] = [];
    const opened: string[] = [];
    const notices: string[] = [];
    let buttons: ProjectTitleNoticeAction[] = [];
    let dismiss: (() => void) | undefined;
    const shown = () => new Promise<void>(resolve => setTimeout(resolve, 5));
    const repository: ProjectTitleRepository = {name, settingsUrl: 'https://github.com/fixture/work/settings',
        async follow(next) {followed.push(next); return outcomes.shift() ?? 'failed';}};
    const options: Partial<ReflectProjectTitleOptions> = {
        gitBound: true, title: 'my-urashima',
        repository: async () => repository,
        openUrl: url => opened.push(url),
        notify(text, action, onDismiss) {
            notices.push(text);
            buttons = action === undefined ? [] : Array.isArray(action) ? [...action] : [action as ProjectTitleNoticeAction];
            dismiss = onDismiss;
        }
    };
    const press = async (label: string) => {
        await shown();
        buttons.find(button => button.label === label)!.run();
    };
    return {options, followed, opened, notices, press, shown, dismiss: async () => {await shown(); dismiss?.();},
        labels: () => buttons.map(button => button.label)};
}

test('a Git repository is renamed on GitHub’s settings page, then the editor follows the new name', async t => {
    const gh = github(['renamed']);
    const {done} = reflect(t, gh.options);
    await gh.press('GitHub の設定を開く');
    assert.deepEqual(gh.opened, ['https://github.com/fixture/work/settings']);
    assert.deepEqual(gh.labels(), ['GitHub の設定を開く', '変えました']);
    assert.match(gh.notices[0], /「my-urashima」にするには、GitHub の設定画面の Repository name/u);
    await gh.press('変えました');
    await done;
    assert.deepEqual(gh.followed, ['my-urashima']);
    assert.equal(gh.notices.at(-1), 'GitHub のリポジトリ名「my-urashima」に合わせて、手元のリポジトリの接続先を変えました。');
});

test('the request is shown again while GitHub does not have the name, and dismissing it ends quietly', async t => {
    const gh = github(['not-renamed', 'renamed']);
    const {done} = reflect(t, {...gh.options, locale: 'en'});
    await gh.press('Done');
    await gh.shown();
    assert.match(gh.notices[1], /^The GitHub repository is not named “my-urashima” yet\. To rename/u);
    await gh.press('Done');
    await done;
    assert.deepEqual(gh.followed, ['my-urashima', 'my-urashima']);
    assert.equal(gh.notices.length, 3);

    const skipped = github([]);
    const result = reflect(t, skipped.options);
    await skipped.dismiss();
    await result.done;
    assert.deepEqual(skipped.followed, []);
    assert.equal(skipped.notices.length, 1);
});

test('a repository that already has the name, or none, is not asked about', async t => {
    const same = github([], 'my-urashima');
    await reflect(t, same.options).done;
    assert.deepEqual(same.notices, []);
    const none = reflect(t, {gitBound: true, title: 'my-urashima', repository: async () => null, openUrl: () => {}});
    await none.done;
    assert.match(none.calls.notices[0], /反映できないので/u);
});

test('the outcome of following the rename is noted', async t => {
    for (const [outcome, text] of [['forbidden', /管理者ではない/u], ['not-connected', /書き込みできる接続/u],
        ['origin-failed', /origin を書き換えられませんでした/u], ['failed', /反映できませんでした/u]] as const) {
        const gh = github([outcome]);
        const {done} = reflect(t, gh.options);
        await gh.press('変えました');
        await done;
        assert.match(gh.notices.at(-1)!, text, outcome);
    }
});

test('a title that cannot be a save name asks for the save name on GitHub', async t => {
    const gh = github(['renamed']);
    const {calls, done} = reflect(t, {...gh.options, location: 'none', title: '浦島太郎', saveName: 'urashima'});
    await gh.press('変えました');
    await done;
    assert.deepEqual(gh.followed, ['urashima']);
    assert.deepEqual(calls.saveNames, []);
});

test('Desktop renames the device folder after the repository and offers to open it again', async t => {
    const order: string[] = [];
    let reopened = 0;
    const notices: string[] = [];
    const {done} = reflect(t, {location: 'device', gitBound: true, title: 'my-urashima', locale: 'en',
        repository: async () => ({name: 'work', settingsUrl: 'https://github.com/fixture/work/settings',
            async follow(name) {order.push('repository ' + name); return 'renamed';}}),
        openUrl: () => {},
        async renameDeviceFolder(name) {order.push('folder ' + name); return 'renamed';},
        reopenDeviceFolder: () => {reopened++;},
        notify: (text, action) => {
            notices.push(text);
            // Press the last button: “Done” on the GitHub request, “Open the folder again” at the end.
            (Array.isArray(action) ? action.at(-1) : action as ProjectTitleNoticeAction | undefined)?.run();
        }});
    await done;
    assert.deepEqual(order, ['repository my-urashima', 'folder my-urashima']);
    assert.deepEqual(notices.slice(1), ['The local repository now uses the GitHub repository’s new name “my-urashima”. ' +
        'Renamed the project folder to “my-urashima”. Open the folder again to keep working.']);
    assert.equal(reopened, 1);
    for (const [outcome, text] of [['unsaved', /保存していない変更/u], ['exists', /「cat」があるので/u],
        ['mismatch', /違うので/u], ['canceled', /変えませんでした/u]] as const) {
        const result = reflect(t, {location: 'device', renameDeviceFolder: async () => outcome, reopenDeviceFolder: () => {}});
        await result.done;
        assert.match(result.calls.notices[0], text, outcome);
        assert.deepEqual(result.calls.actions, []);
    }
});
