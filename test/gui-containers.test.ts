import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';

async function mount(t) {
    const dom = new JSDOM('<main></main>', {pretendToBeVisual: true});
    const globals = {window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true};
    for (const [key, value] of Object.entries(globals)) {
        Object.defineProperty(globalThis, key, {value, configurable: true, writable: true});
    }
    const React = await import('react');
    const {createRoot} = await import('react-dom/client');
    const parts = await import('../dist/gui-containers.js');
    const root = createRoot(dom.window.document.querySelector('main')!);
    t.after(() => {
        React.act(() => root.unmount());
        dom.window.close();
        for (const key of Object.keys(globals)) Reflect.deleteProperty(globalThis, key);
    });
    return {React, ...parts, act: React.act,
        render: element => React.act(() => root.render(element)), text: () => dom.window.document.querySelector('main')!.textContent};
}

// The GUI's own tab, as far as its selection goes: it follows the target's current costume.
const costumeTab = React => class extends React.Component {
    declare props: any;
    declare setState: any;
    state: any;
    constructor(props) {
        super(props);
        this.state = {selectedCostumeIndex: props.sprites[props.editingTarget].currentCostume};
        this.handleSelectCostume = this.handleSelectCostume.bind(this);
    }
    componentWillReceiveProps(next) {
        if (next.editingTarget !== this.props.editingTarget) {
            this.setState({selectedCostumeIndex: next.sprites[next.editingTarget].currentCostume});
        }
    }
    handleSelectCostume(index) {this.setState({selectedCostumeIndex: index});}
    render() {return String(this.state.selectedCostumeIndex);}
};

test('an asset tab restores the selection of its sprite tab, reports each change and falls back to the GUI', async t => {
    const {React, act, render, text, extendAssetTab} = await mount(t);
    const Tab: any = extendAssetTab(costumeTab(React) as any, 'costume');
    const costumes = [{}, {}, {}];
    const target = {id: 'cat', currentCostume: 1, costumes, getCostumes: () => costumes};
    const other = {...target, id: 'dog', currentCostume: 2};
    const vm = {editingTarget: target};
    const sprites = {cat: target, dog: other};
    const selection = (index?: number) => {
        const seen: any[] = [];
        return {seen, restore: (of, assets) => of === vm.editingTarget && assets === costumes ? index : undefined,
            remember: (...args) => {seen.push(args);}};
    };
    render(React.createElement(Tab, {vm, sprites, editingTarget: 'cat'}));
    assert.equal(text(), '1', 'without a sprite tab, the GUI decides');

    const first = selection(0);
    render(React.createElement(Tab, {vm, sprites, editingTarget: 'cat', assetSelection: first}));
    assert.equal(text(), '0');
    const [shown, asset, select] = first.seen.at(-1);
    assert.deepEqual([shown === target, asset === costumes[0]], [true, true]);
    act(() => select(2));
    assert.equal(text(), '2');
    assert.equal(first.seen.at(-1)[1], costumes[2]);
    render(React.createElement(Tab, {vm, sprites, editingTarget: 'cat', assetSelection: first}));
    assert.equal(text(), '2', 'an unrelated change keeps the selection');

    vm.editingTarget = other;
    render(React.createElement(Tab, {vm, sprites, editingTarget: 'dog', assetSelection: selection()}));
    assert.equal(text(), '2', 'nothing remembered: the current costume');
});

test('a sprite is renamed in the prompt of the GUI, unless it is gone by then', async t => {
    const {React, act, render, text, extendTargetPane} = await mount(t);
    let pane: any;
    let prompt: any;
    const Pane: any = extendTargetPane(props => {pane = props; return 'pane';},
        {Prompt: props => {prompt = props; return ' prompt';}});
    const cat = {id: 'cat', isStage: false, getName: () => 'Cat'};
    const targets = new Map<string, any>([['cat', cat], ['stage', {id: 'stage', isStage: true}]]);
    const renamed: string[][] = [];
    const vm = {runtime: {getTargetById: id => targets.get(id)}, renameSprite: (...args) => renamed.push(args)};
    const intl = {formatMessage: ({defaultMessage}) => defaultMessage};
    render(React.createElement(Pane, {vm, intl}));
    assert.equal(pane.onRenameSprite, undefined);

    render(React.createElement(Pane, {vm, intl, renameSpriteLabel: 'Rename'}));
    act(() => pane.onRenameSprite('stage'));
    assert.equal(text(), 'pane');
    act(() => pane.onRenameSprite('cat'));
    assert.equal(text(), 'pane prompt');
    assert.deepEqual([prompt.title, prompt.label, prompt.defaultValue], ['Rename', 'Name', 'Cat']);
    act(() => prompt.onOk(' Lion '));
    assert.deepEqual(renamed, [['cat', 'Lion']]);
    assert.equal(text(), 'pane');

    act(() => pane.onRenameSprite('cat'));
    targets.set('cat', {...cat});
    act(() => prompt.onOk('Tiger'));
    act(() => pane.onRenameSprite('cat'));
    act(() => prompt.onOk('  '));
    act(() => pane.onRenameSprite('cat'));
    act(() => prompt.onCancel());
    assert.equal(renamed.length, 1);
    assert.equal(text(), 'pane');
});
