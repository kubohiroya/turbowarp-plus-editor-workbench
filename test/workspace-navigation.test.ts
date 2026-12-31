import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {attachReviewNavigation, attachWorkspaceNavigation} from '../dist/workspace-navigation.js';
import {attachHorizontalWorkspaceZoom} from '../dist/workspace-zoom.js';

const workspace = (document: Document) => {
    const frame = document.createElement('div');
    const outer = document.createElement('div');
    const container = document.createElement('div');
    frame.append(outer);
    outer.append(container);
    document.body.append(frame);
    return {frame, workspace: {getInjectionDiv: () => container}};
};

test('a review preview marks its frame and thumbnail for hovering and clears them when disposed', () => {
    const {window} = new JSDOM('<!doctype html><body></body>');
    const {frame, workspace: ws} = workspace(window.document);
    const watermark = window.document.createElement('img');
    const navigation = attachReviewNavigation(ws, {}, watermark, {horizontalZoom: false, minimap: false});
    assert.equal(frame.hasAttribute('data-code-hover-surface'), true);
    assert.equal(watermark.hasAttribute('data-code-hover-thumbnail'), true);
    navigation.dispose();
    assert.equal(frame.hasAttribute('data-code-hover-surface'), false);
    assert.equal(watermark.hasAttribute('data-code-hover-thumbnail'), false);
    // Without a thumbnail only the frame is marked.
    attachReviewNavigation(ws, {}, undefined, {horizontalZoom: false, minimap: false}).dispose();
});

test('navigation adds nothing when neither zoom nor the minimap is wanted', () => {
    const {window} = new JSDOM('<!doctype html><body></body>');
    const {frame, workspace: ws} = workspace(window.document);
    const before = frame.outerHTML;
    const navigation = attachWorkspaceNavigation(ws, {}, {horizontalZoom: false, minimap: false});
    assert.equal(frame.outerHTML, before);
    navigation.dispose();
});

test('zoom placement follows the minimap across resize and returns to the host on disposal', () => {
    const {window} = new JSDOM('<!doctype html><body><div class="injectionDiv"><svg><g></g></svg></div></body>');
    const surface = window.document.querySelector('.injectionDiv');
    const group = window.document.querySelector('g');
    for (const action of ['out', 'in', 'reset']) {
        const button = window.document.createElementNS('http://www.w3.org/2000/svg', 'image');
        button.setAttributeNS('http://www.w3.org/1999/xlink', 'href', `/zoom-${action}.svg`);
        button.setAttribute('width', '32');
        button.setAttribute('x', '0');
        button.setAttribute('y', '48');
        group.append(button);
    }
    let restored = 0;
    const original = () => {restored++;};
    const controls = {svgGroup_: group, left_: 0, top_: 0, position: original};
    const ws = {zoomControls_: controls, getMetrics: () => ({}), getInjectionDiv: () => window.document.body};
    const zoom = attachHorizontalWorkspaceZoom(ws as any, {} as any, () => ({right: 600, bottom: 400}));
    assert.equal(zoom.width, 112);
    assert.ok(surface.hasAttribute('data-plus-zoom-row'));
    assert.equal(group.getAttribute('transform'), 'translate(488,368)');
    zoom.setPosition({left: 12, top: 200});
    window.dispatchEvent(new window.Event('resize'));
    controls.position();
    assert.equal(group.getAttribute('transform'), 'translate(12,200)');
    assert.deepEqual([controls.left_, controls.top_], [12, 200]);
    zoom.setPosition(null);
    assert.equal(group.getAttribute('transform'), 'translate(488,368)');
    zoom.setPosition({left: 400, top: 80});
    zoom.dispose();
    assert.equal(controls.position, original);
    assert.equal(restored, 1);
    assert.equal(group.hasAttribute('data-plus-horizontal-zoom'), false);
    assert.equal(surface.hasAttribute('data-plus-zoom-row'), false);
    assert.ok([...group.children].every(button => button.getAttribute('x') === '0' && button.getAttribute('y') === '48'));
    window.dispatchEvent(new window.Event('resize'));
    assert.equal(restored, 1);
    window.close();
});


test('navigation follows the layout preference and disconnects its subscription on dispose', async () => {
    const {createLayoutPreference} = await import('../dist/layout-preference.js');
    const choice = createLayoutPreference({search: '?newbie=1', storage: () => undefined});
    const {window} = new JSDOM('<!doctype html><body></body>');
    const {frame, workspace: ws} = workspace(window.document);
    const navigation = attachReviewNavigation(ws, {}, undefined,
        {horizontalZoom: false, minimap: false, layoutPreference: choice});
    assert.equal(frame.hasAttribute('data-code-hover-surface'), false);
    choice.setEnabled(true);
    assert.equal(frame.hasAttribute('data-code-hover-surface'), true);
    choice.setEnabled(false);
    assert.equal(frame.hasAttribute('data-code-hover-surface'), false);
    navigation.dispose();
    choice.setEnabled(true);
    assert.equal(frame.hasAttribute('data-code-hover-surface'), false);
    window.close();
});
