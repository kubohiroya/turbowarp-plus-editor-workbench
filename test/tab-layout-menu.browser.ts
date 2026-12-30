import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {build} from 'esbuild';
import {chromium, expect} from '@playwright/test';

// The run view and a panel each stand in a real Dockview tab. The tab strip has the only layout and close buttons.
const bundle = await build({stdin: {resolveDir: process.cwd(), contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {createPortal, flushSync} from 'react-dom';
    import {useSpriteTabs, useDockviewStage} from './dist/sprite-tabs.js';
    import {createSpriteLayoutMenu} from './dist/sprite-layout-menu.js';
    window.mountMenu = () => {
        const noop = () => {};
        const menu = createSpriteLayoutMenu(document, 'ja', {
            splitRight: noop, splitBelow: noop, close: noop, canClose: () => true,
            toggleMaximize: noop, toggleFullscreen: noop, openPanel: noop,
            openPalette: () => document.body.dataset.opened = 'palette',
            verticalTabs: () => false, setVerticalTabs: noop
        });
        document.querySelector('main').append(menu.element);
    };
    import {createStageDisplayMenu} from './dist/stage-display-menu.js';
    import {createPanelHost} from './dist/panel-host.js';
    import styles from './src/editor.css';
    import './src/sprite-layout-menu.css';
    import 'dockview/dist/styles/dockview.css';
    const h = React.createElement;
    window.mount = () => {
        const target = {id: 'sprite', isStage: false, isOriginal: true, getName: () => 'Sprite'};
        const vm = {editingTarget: target, runtime: {targets: [target]}, on() {}, removeListener() {}, setEditingTarget() {}};
        const WindowLayoutContext = React.createContext({plusLayout: true, stageDrawer: true, stageHidden: false,
            setStageVisible() {}, setStageDrawerPinned() {}});
        const StageDisplayMenuContext = React.createContext(null);
        window.fullscreens = 0;
        const icon = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>';
        const {StageDisplayMenu} = createStageDisplayMenu({WindowLayoutContext, StageDisplayMenuContext,
            layoutFlags: {stageDisplayMenu: true}, styles: {}, workbenchStyles: {}, fullscreenIcon: icon,
            exitFullscreenIcon: icon, connectFullscreen: component => component, fullscreenMount: () => null});
        const viewAdapter = {capture: () => '', restore() {}, renderInactive() {}};
        const resize = () => {};
        const dockAction = {kind: 'docked', external: true, undock() {}};
        function Host() {
            const stage = useDockviewStage(true, 'ja');
            window.stage = stage;
            const tabs = useSpriteTabs({vm, multiView: true, locale: 'ja', enabled: true, available: true, activeSection: 0,
                className: styles['sprite-tabs'], resize, viewAdapter, stagePane: stage.pane});
            return h(StageDisplayMenuContext.Provider, {value: {vm, stage, dockAction, launcher: {}}},
                tabs.renderEditorTabRow(h('textarea')), h('aside', {ref: stage.inlineRef}),
                createPortal(h('div', {id: 'stage-header'}, h(StageDisplayMenu, {locale: 'ja',
                    presets: ['small', 'full'].map(title => ({title, handleClick() {}, icon})),
                    fullscreen: {title: 'Full', handleClick() {window.fullscreens++;}}})), stage.surface));
        }
        const root = createRoot(document.querySelector('main'));
        flushSync(() => root.render(h(Host)));
        const content = document.createElement('textarea');
        content.id = 'panel-content';
        window.panelCloses = 0;
        const panel = createPanelHost(vm, document)({id: 'data-inspector', title: 'データ構造の観察', content, japanese: true,
            onClose: () => window.panelCloses++});
        window.showPanel = mode => panel.show(mode);
        window.dispose = () => flushSync(() => root.unmount());
    };
`}, bundle: true, write: false, outdir: '/virtual', format: 'iife', target: 'es2022',
plugins: [{name: 'css-modules', setup(build) {
    build.onLoad({filter: /\/src\/editor\.css$/}, async args => ({contents: await readFile(args.path, 'utf8'), loader: 'local-css'}));
}}]});

test('a run view or panel in a tab has one layout button and one close button', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1200, height: 700}});
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<style>body {margin:0} main {position:absolute;inset:0;display:flex} textarea {width:100%;height:80%}</style><main></main>');
    await page.addStyleTag({content: bundle.outputFiles.find(file => file.path.endsWith('.css'))!.text});
    await page.addScriptTag({content: bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text});
    await page.evaluate(() => (window as any).mount());
    const stageButton = page.locator('#stage-header button');
    const stageTab = page.locator('.dv-tab').filter({hasText: '実行画面'});
    const panelTab = page.locator('.dv-tab').filter({hasText: 'データ構造の観察'});
    const group = (text: string) => page.locator('.dv-groupview').filter({has: page.locator('.dv-tab', {hasText: text})});
    const menu = page.locator('.tw-plus-sprite-layout-menu-popup');
    const open = async (text: string) => {
        await group(text).locator('.tw-plus-sprite-layout-menu-trigger').click();
        return menu.locator('button:visible').allTextContents();
    };

    // Outside the workspace the run view keeps its button.
    await expect(stageButton).toHaveCount(1);
    await page.evaluate(() => (window as any).stage.commands.open());
    await expect(stageTab).toHaveCount(1);
    await expect(stageButton).toHaveCount(0);
    await expect(group('実行画面').locator('button[aria-haspopup=menu]')).toHaveCount(1);
    const stageItems = await open('実行画面');
    assert.deepEqual(stageItems.slice(0, 6), ['別ウィンドウで表示', 'タブで表示', '引出しで表示', '全画面表示にする',
        'ステージ設定…', '端末プレビュー…']);
    assert.equal(new Set(stageItems).size, stageItems.length);
    assert.ok(!stageItems.includes('パネルを全画面で開く') && !stageItems.includes('タブを閉じる'));
    await expect(menu.locator('[aria-current=true]')).toHaveText('タブで表示');
    if (process.env.SCREENSHOT_DIR) await page.screenshot({path: `${process.env.SCREENSHOT_DIR}/stage.png`});
    await menu.getByRole('menuitem', {name: '全画面表示にする'}).click();
    assert.equal(await page.evaluate(() => (window as any).fullscreens), 1);

    await page.evaluate(() => (window as any).showPanel('tab'));
    await expect(panelTab).toHaveCount(1);
    const inspector = group('データ構造の観察');
    await expect(inspector.locator('button[aria-haspopup=menu]')).toHaveCount(1);
    await expect(inspector.locator('[data-panel-host] button:visible')).toHaveCount(0);
    // The tab names the panel, so no heading repeats it.
    await expect(inspector.getByText('データ構造の観察').filter({visible: true})).toHaveCount(1);
    await inspector.locator('.tw-plus-sprite-layout-menu-trigger').focus();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', {name: 'タブで表示'})).toBeFocused();
    if (process.env.SCREENSHOT_DIR) await page.screenshot({path: `${process.env.SCREENSHOT_DIR}/panel.png`});
    await menu.getByRole('menuitem', {name: '引出しで表示'}).click();
    await expect(panelTab).toHaveCount(0);
    await expect(page.locator('[data-panel-drawer] button:visible')).toHaveCount(3);
    await expect(page.locator('[data-panel-drawer] strong')).toBeVisible();
    assert.equal(await page.evaluate(() => (window as any).panelCloses), 0);

    // The close button of the tab ends the panel, as the removed button did.
    await page.evaluate(() => (window as any).showPanel('tab'));
    await panelTab.hover();
    await panelTab.locator('.dv-default-tab-action').click();
    await expect(panelTab).toHaveCount(0);
    assert.equal(await page.evaluate(() => (window as any).panelCloses), 1);

    // A sprite tab still has only the menu's own items.
    const spriteItems = await open('Sprite');
    assert.ok(spriteItems.includes('パネルを全画面で開く') && !spriteItems.includes('引出しで表示'));
    await page.keyboard.press('Escape');

    await stageTab.hover();
    await stageTab.locator('.dv-default-tab-action').click();
    await expect(stageTab).toHaveCount(0);
    await expect(stageButton).toHaveCount(1);
    await page.evaluate(() => (window as any).dispose());
    assert.deepEqual(errors, []);
});

test('the Japanese layout menu fits after resizing and scrolls to keyboard focus', async t => {
    const browser = await chromium.launch({headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1360, height: 900}});
    await page.setContent('<main style="position:fixed;right:8px;top:48px"></main>');
    await page.addStyleTag({content: bundle.outputFiles.find(file => file.path.endsWith('.css'))!.text});
    await page.addScriptTag({content: bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text});
    await page.evaluate(() => (window as any).mountMenu());
    const trigger = page.getByRole('button', {name: '編集パネルのレイアウト'});
    const menu = page.locator('.tw-plus-sprite-layout-menu-popup');
    const palette = menu.getByText('ブロックパレットを別画面で開く');
    await trigger.click();
    await expect(palette).toBeInViewport({ratio: 1});
    await page.setViewportSize({width: 320, height: 170});
    await expect(menu).toBeInViewport({ratio: 1});
    await page.keyboard.press('End');
    const last = menu.getByText('タブを垂直に並べて表示');
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ratio: 1});
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await trigger.press('ArrowUp');
    await expect(last).toBeInViewport({ratio: 1});
    await page.keyboard.press('Home');
    await expect(menu.getByText('パネルを横に分割')).toBeInViewport({ratio: 1});
    await page.keyboard.press('Escape');
    await page.setViewportSize({width: 1024, height: 768});
    await trigger.click();
    await expect(palette).toBeInViewport({ratio: 1});
    await palette.click();
    await expect(page.locator('body')).toHaveAttribute('data-opened', 'palette');
});
