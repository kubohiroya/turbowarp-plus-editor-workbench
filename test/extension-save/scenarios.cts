const {readFile} = require('node:fs/promises');
const {expect} = require('@playwright/test');
const Zip = require('@turbowarp/jszip');
const {fixture, disconnected, embedded, all, required, custom, customURL} = require('./projects.cts');

const button = (root, name) => root.getByRole('button', {name, exact: true});
const file = page => page.getByText('ファイル', {exact: true}).click();
const setting = project => project.turboWarpPlusProject?.includeUnusedExtensions;

async function settings(page) {
    await file(page);
    await button(page, '作品の設定').hover();
    await button(page, '機能拡張…').click();
    const form = page.getByTestId('project-extension-updates');
    await expect(form).toBeVisible();
    return form;
}

async function mode(page, expected, change?: boolean, cancel = false) {
    const form = await settings(page);
    const box = form.getByTestId('include-unused-extensions');
    const read = () => box.evaluate(el => el.indeterminate ? 'legacy' : el.checked);
    await expect(box).toBeVisible();
    await expect(form).toContainText('ブロックを使用していない機能拡張も作品に含める');
    await expect(form).toContainText('パレットに追加しただけの機能拡張も保存され');
    expect(await read()).toBe(expected);
    if (expected === 'legacy') await expect(form).toContainText('従来の保存方法');
    if (change !== undefined) {
        await box.click();
        if (expected === 'legacy' && await read() !== change) await box.click();
        expect(await read()).toBe(change);
    }
    await button(form, change === undefined || cancel ? 'キャンセル' : '適用').click();
    await expect(form).toBeHidden();
}

async function palette(page, id, present) {
    await expect.poll(() => page.evaluate(key => ({
        loaded: vm.extensionManager.isExtensionLoaded(key),
        category: ScratchBlocks.getMainWorkspace().getToolbox().categoryMenu_.categories_.some(c => c.id_ === key)
    }), id), {message: `Extension and palette category: ${id}`}).toEqual({loaded: present, category: present});
}

async function addPen(page) {
    const form = await settings(page);
    await form.getByText('機能拡張の追加', {exact: true}).click();
    await page.getByText('ペン', {exact: true}).click();
    await palette(page, 'pen', true);
}

async function ready(page, title?: string) {
    // A file opens in a new tab which briefly shows the default project first.
    await page.waitForFunction(name => window.vm?.editingTarget && window.ScratchBlocks?.getMainWorkspace()?.getToolbox() &&
        window.ReduxStore?.getState().scratchGui.projectState.loadingState.startsWith('SHOWING') &&
        (!name || ReduxStore.getState().scratchGui.projectTitle === name), title);
}

async function start(page, errors) {
    page.context().on('weberror', event => errors.push(event.error().message));
    await page.context().addInitScript(() => {
        // Exercise browser downloads and file inputs, including in newly opened tabs.
        delete window.showSaveFilePicker;
        delete window.showOpenFilePicker;
    });
    await page.goto('editor.html?lang=ja', {waitUntil: 'domcontentloaded'});
    await ready(page);
}

function register(test, {reopenSB3, dismissDownloadNotice}) {
    async function save(page, title, copy = true) {
        await file(page);
        const label = copy ? 'プロジェクトのコピーを保存' : 'プロジェクトを保存';
        await button(page, copy ? label + '…' : /^プロジェクトを保存/).click();
        const dialog = page.getByRole('dialog', {name: label, exact: true});
        await dialog.locator('input[name=title]').fill(title);
        const [download] = await Promise.all([page.waitForEvent('download'), button(dialog, '保存').click()]);
        const bytes = await readFile(await download.path());
        if (copy) await dismissDownloadNotice(page);
        const zip = await Zip.loadAsync(bytes);
        const project = JSON.parse(await zip.file('project.json').async('string'));
        return {title, bytes, project, zip};
    }

    async function open(page, {title, bytes}, review = false) {
        const tab = await reopenSB3(page, bytes, title + '.sb3');
        if (review) await tab.getByTestId('twextsec-enable-all').click();
        await ready(tab, title);
        // The default palette shows standard blocks only. Inspect the project's
        // extension palette without adding or activating any extension.
        await button(tab, 'パレットのメニュー').click();
        await tab.getByRole('menuitem', {name: 'ブロックパレットを切り替える', exact: true}).hover();
        await tab.getByRole('menuitemradio', {name: '機能拡張', exact: true}).click();
        return tab;
    }

    const errors: string[] = [];
    test.beforeEach(async ({page}) => {
        errors.length = 0;
        await start(page, errors);
    });
    test.afterEach(() => expect(errors, 'Uncaught browser errors').toEqual([]));

    for (const copy of [true, false]) {
        test(`${copy ? 'Save a copy' : 'Save'} preserves the per-project choice for palette-only pen`, async ({page}) => {
            await mode(page, false);
            await addPen(page);
            const off = await save(page, 'pen-off', copy);
            expect(setting(off.project)).toBe(false);
            expect(off.project.extensions).not.toContain('pen');
            await palette(page, 'pen', true);
            const withoutPen = await open(page, off);
            await mode(withoutPen, false);
            await palette(withoutPen, 'pen', false);

            // Normal Save can bind a destination. Start the second save in an unbound tab.
            const source = copy ? page : withoutPen;
            if (!copy) await addPen(source);
            await mode(source, false, true);
            const on = await save(source, 'pen-on', copy);
            expect(setting(on.project)).toBe(true);
            expect(on.project.extensions).toContain('pen');
            const restored = await open(source, on);
            await mode(restored, true, false);
            await palette(restored, 'pen', true);
            const reset = await save(restored, 'pen-reset', copy);
            expect(setting(reset.project)).toBe(false);
            expect(reset.project.extensions).not.toContain('pen');
            await palette(restored, 'pen', true);
            if (copy) {
                await source.bringToFront();
                await mode(source, true);
                await withoutPen.bringToFront();
                await mode(withoutPen, false);
                await palette(withoutPen, 'pen', false);
            }
        });
    }

    test('legacy projects stay unspecified until Apply', async ({page}) => {
        const seed = await save(page, 'seed');
        const legacy = await open(page, await fixture(seed.bytes, 'legacy', p => delete p.turboWarpPlusProject));
        await mode(legacy, 'legacy', true, true);
        await mode(legacy, 'legacy');
        await addPen(legacy);
        const cancelled = await save(legacy, 'cancelled');
        expect(setting(cancelled.project)).toBeUndefined();
        expect(cancelled.project.extensions).not.toContain('pen');
        await mode(legacy, 'legacy', false);
        const explicit = await save(legacy, 'explicit');
        expect(setting(explicit.project)).toBe(false);
        await mode(await open(page, explicit), false);
    });

    for (const id of ['pen', 'music']) {
        const usage = id === 'pen' ? 'a disconnected block' : 'a visible monitor';
        test(`off keeps ${id} used only by ${usage}`, async ({page}) => {
            const seed = await save(page, 'seed');
            const project = await fixture(seed.bytes, id, p => {
                p.extensions = [id];
                if (id === 'pen') p.targets.find(t => !t.isStage).blocks.one = disconnected('pen_clear');
                else p.monitors = [{id: 'music_getTempo', mode: 'default', opcode: 'music_getTempo',
                    params: {}, spriteName: null, value: 0, width: 0, height: 0, x: 5, y: 8, visible: true,
                    sliderMin: 0, sliderMax: 100, isDiscrete: true}];
            });
            const input = await open(page, project);
            await mode(input, false);
            const saved = await save(input, id + '-out');
            expect(saved.project.extensions).toContain(id);
            if (id === 'pen') expect(Object.values(saved.project.targets.find(t => !t.isStage).blocks))
                .toContainEqual(expect.objectContaining({opcode: 'pen_clear', topLevel: true, parent: null}));
            else expect(saved.project.monitors).toContainEqual(expect.objectContaining({opcode: 'music_getTempo', visible: true}));
            await palette(await open(page, saved), id, true);
        });
    }

    for (const plus of [true, false]) {
        test(`${plus ? 'Embedded Plus' : 'Custom URL'} extensions respect the choice across review and reload`, async ({page, browser}) => {
            const seed = await save(page, 'seed');
            const input = await open(page, await fixture(seed.bytes, 'input', plus ? embedded : custom), true);
            const idle = plus ? 'testidle' : 'testcustom';
            await palette(input, idle, true);
            if (plus) {
                await mode(input, 'legacy');
                const original = await save(input, 'legacy-plus');
                expect(setting(original.project)).toBeUndefined();
                expect(original.project.extensions.sort()).toEqual([...all].sort());
                expect(original.zip.file('extensions/testidle.js')).toBeTruthy();
            }
            for (const enabled of [false, true]) {
                await mode(input, enabled ? false : (plus ? 'legacy' : true), enabled);
                const saved = await save(input, enabled ? 'included' : 'excluded');
                const {project, zip} = saved;
                expect(setting(project)).toBe(enabled);
                await palette(input, idle, true);
                if (plus) {
                    const ids = [...(enabled ? all : required)].sort();
                    expect(project.extensions.sort()).toEqual(ids);
                    expect(project.turboWarpPlus.extensions.map(ext => ext.id).sort()).toEqual(ids);
                    expect(Object.keys(zip.files).filter(name => name.endsWith('.js')).sort())
                        .toEqual(ids.map(id => `extensions/${id}.js`));
                    expect(project.extensionStorage.testdata.count).toBe(7);
                    expect(project.targets.find(t => !t.isStage).extensionStorage.testlocal.note).toBe('keep');
                } else {
                    expect(project.extensions.includes(idle)).toBe(enabled);
                    expect(project.extensionURLs?.testcustom).toBe(enabled ? customURL : undefined);
                }

                // Prior approval or an already running extension must not mask a missing file.
                const fresh = await browser.newPage();
                try {
                    await start(fresh, errors);
                    const restored = await open(fresh, saved, plus || enabled);
                    await mode(restored, enabled);
                    await palette(restored, idle, enabled);
                    if (plus) {
                        for (const id of required) await palette(restored, id, true);
                        expect(await restored.evaluate(() => [
                            vm.runtime.extensionStorage.testdata.count,
                            vm.runtime.targets.find(t => !t.isStage).extensionStorage.testlocal.note
                        ])).toEqual([7, 'keep']);
                    }
                } finally {
                    await fresh.context().close();
                }
            }
        });
    }
}

module.exports = {register};
