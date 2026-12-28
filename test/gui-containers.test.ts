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

// The GUI's own stage, as far as its pointer and its updates go.
const plainStage = (React, log) => class extends React.Component {
    declare props: any;
    declare setState: any;
    state: any = {mouseDown: true, isDragging: true};
    canvas = document.createElement('canvas');
    rect = {width: 480, height: 360};
    constructor(props) {
        super(props);
        for (const name of ['onMouseMove', 'onMouseUp', 'onStopDrag']) this[name] = this[name].bind(this);
        props.expose(this);
    }
    componentDidMount() {
        document.addEventListener('mousemove', this.onMouseMove);
        log.push('mount');
    }
    componentWillUnmount() {
        document.removeEventListener('mousemove', this.onMouseMove);
        log.push('unmount');
    }
    shouldComponentUpdate(next) {return next.size !== this.props.size;}
    componentDidUpdate() {log.push('update');}
    updateRect() {log.push('rect');}
    onMouseMove() {log.push('move');}
    onMouseUp() {log.push('up');}
    handleDoubleClick() {log.push('double');}
    onStartDrag(...at) {log.push(['drag', ...at]);}
    onStopDrag(...at) {log.push(['drop', ...at]);}
    cancelMouseDownTimeout() {}
    render() {
        const {expose, vm, size, stageDisplayWidth, ...props} = this.props;
        return React.createElement('i', props, `${size} ${stageDisplayWidth}`);
    }
};

test('a stage in another window takes its pointer from there, and goes back to its own', async t => {
    const {React, act, render, text, extendStage} = await mount(t);
    const log: any[] = [];
    const io: any[] = [];
    const allowed = {select: false, drag: false};
    const Stage: any = extendStage(plainStage(React, log) as any,
        {canSelectSprite: () => allowed.select, canStartDrag: () => allowed.drag});
    const vm = {postIOData: (...args) => io.push(args)};
    let stage: any;
    const show = props => {
        render(React.createElement(Stage, {vm, size: 'full', expose: value => {stage = value;}, ...props}));
        return log.splice(0);
    };
    const taken = action => {act(action); return log.splice(0);};
    const move = target => taken(() => target.dispatchEvent(new target.defaultView.Event('mousemove', {bubbles: true})));

    assert.deepEqual(show({}), ['mount']);
    assert.deepEqual(move(document), ['move'], 'the GUI alone measures nothing more');
    assert.deepEqual(show({}), []);
    assert.deepEqual(show({stageDisplayWidth: 300}), ['update']);
    assert.equal(text(), 'full 300');
    assert.deepEqual(show({stageDisplayWidth: 300, stageInput: {refreshBounds: true}}), ['update']);
    assert.deepEqual(show({stageDisplayWidth: 300, stageInput: {refreshBounds: true}}), [], 'the same values in a new object');
    assert.equal(document.querySelector('i')!.attributes.length, 0);
    assert.deepEqual(move(document), ['rect', 'move']);
    stage.rect = {width: 0, height: 0};
    assert.deepEqual(move(document), ['rect'], 'a hidden stage has no position');
    stage.rect = {width: 480, height: 360};

    const popup = new JSDOM('').window.document;
    show({stageInput: {refreshBounds: true, document: popup}});
    assert.deepEqual(move(document), []);
    assert.deepEqual(move(popup), ['rect', 'move']);
    assert.deepEqual(show({stageInput: {refreshBounds: true}}), [['drop', -1, -1], 'update'], 'a held sprite is let go');
    assert.deepEqual(io, [['mouse', {isDown: false, button: 0, wasDragged: true}]]);
    assert.equal(stage.state.mouseDown, false);
    assert.deepEqual(move(popup), []);
    assert.deepEqual(move(document), ['rect', 'move']);

    assert.deepEqual(taken(() => {stage.handleDoubleClick({}); stage.onStartDrag(1, 2);}), []);
    allowed.select = allowed.drag = true;
    assert.deepEqual(taken(() => {stage.handleDoubleClick({}); stage.onStartDrag(1, 2);}), ['double', ['drag', 1, 2]]);

    show({stageInput: {refreshBounds: true, document: popup}});
    render(null);
    assert.deepEqual(log.splice(0), ['unmount']);
    assert.deepEqual(move(popup), []);
});

test('a touch on a stage in another window is a touch, and leaves the input of that window', async t => {
    const {React, render, extendStage} = await mount(t);
    const OwnTouch = (globalThis as any).TouchEvent = class extends window.Event {};
    t.after(() => { delete (globalThis as any).TouchEvent; });
    const log: any[] = [];
    // As the GUI's stage does it.
    class Touched extends (plainStage(React, []) as any) {
        onMouseDown (event) {
            const isTouch = event instanceof OwnTouch;
            log.push([isTouch, event.button, event.touches?.[0].clientX]);
            if (isTouch && event.preventDefault) {
                event.preventDefault();
                (document.activeElement as HTMLElement).blur();
            }
        }
    }
    const Stage: any = extendStage(Touched as any, {canSelectSprite: () => true, canStartDrag: () => true});
    let stage: any;
    const show = props => render(React.createElement(Stage, {vm: {postIOData () {}}, expose: value => {stage = value;}, ...props}));
    show({});
    const focus = target => {
        const input = target.body.appendChild(target.createElement('input'));
        input.focus();
        assert.equal(target.activeElement, input);
        return () => target.activeElement === input;
    };
    const popup = new JSDOM('').window.document;
    const touch = view => Object.assign(new view.Event('touchstart', {cancelable: true}), {touches: [{clientX: 7}], changedTouches: []});
    const own = Object.assign(new OwnTouch('touchstart', {cancelable: true}), {touches: [{clientX: 5}]});
    let focused = focus(document);
    stage.onMouseDown(own);
    assert.deepEqual([log.splice(0), own.defaultPrevented, focused()], [[[true, undefined, 5]], true, false]);

    popup.adoptNode(stage.canvas);
    const kept = focus(document);
    focused = focus(popup);
    const event = touch(popup.defaultView);
    stage.onMouseDown(event);
    assert.deepEqual([log.splice(0), event.defaultPrevented, focused(), kept()], [[[true, undefined, 7]], true, false, true]);

    show({isColorPicking: true});
    focused = focus(popup);
    const picking = touch(popup.defaultView);
    stage.onMouseDown(picking);
    assert.deepEqual([picking.defaultPrevented, focused()], [false, true], 'picking a colour only moves the picker');
    const mouse = new popup.defaultView!.Event('mousedown');
    log.length = 0;
    stage.onMouseDown(Object.assign(mouse, {button: 0}));
    assert.deepEqual(log, [[false, 0, undefined]]);
});

test('a project file opens in a new tab, or replaces the project only once it has loaded', async t => {
    const {React, render, extendFileUploader} = await mount(t);
    const log: any[] = [];
    let uploader: any;
    // The GUI's own uploader: it stores a handle at once, and reports each step of a load through its props.
    class Uploader extends React.Component<any> {
        static defaultProps = {showOpenFilePicker: async options => options};
        expectingFileUploadFinish = true;
        fileToUpload: any;
        constructor(props) {
            super(props);
            this.handleChange = this.handleChange.bind(this);
            uploader = this;
        }
        handleChange({target: {files, handle}}) {
            this.fileToUpload = files[0];
            if (handle) this.props.onSetFileHandle(handle);
            log.push('request');
        }
        removeFileObjects() {this.fileToUpload = undefined;}
        load(error?: Error) {
            this.props.onLoadingStarted();
            if (error) this.props.onLoadingFailed(error);
            else this.props.onSetProjectTitle(this.fileToUpload.name.replace(/\.sb3$/, ''));
            this.props.onLoadingFinished('LOADING', !error);
            this.removeFileObjects();
        }
        render() {return null;}
    }
    let newTab = false;
    let title: string | undefined;
    const vm = {};
    const fileTypes = [{description: 'Project'}];
    const Host: any = extendFileUploader(Uploader as any, {fileTypes, loadedTitle: () => title,
        openInNewTab: (_vm, request) => {log.push(['tab', request.file.name, request.handle]); return newTab;},
        fileOpened: (_vm, file) => log.push(['opened', file?.name]), recoverLoad: error => (error as Error).message === 'refused'});
    const report = name => (...args) => {log.push([name, ...args]);};
    const props = {vm, closeFileMenu: report('close'), onLoadingStarted: report('start'), onLoadingFinished: report('finish'),
        onSetFileHandle: report('handle'), onSetProjectTitle: report('title'),
        onLoadingFailed: error => {log.push(['failed', error.message]); return error.message === 'cancelled' || undefined;}};
    const seen = action => {action(); return log.splice(0);};
    render(React.createElement(Host, props));
    assert.deepEqual(await uploader.props.showOpenFilePicker({multiple: false, types: []}), {multiple: false, types: fileTypes});

    const handle = {kind: 'file'};
    const choose = (name, own?) => seen(() => uploader.handleChange({target: {files: [{name}], handle: own}}));
    assert.deepEqual(choose('Cat.SB3', handle), [['tab', 'Cat.SB3', handle], 'request'], 'the previous handle stays');
    assert.deepEqual(seen(() => uploader.load()), [['start'], ['handle', handle], ['title', 'Cat.SB3'], ['opened', 'Cat.SB3'],
        ['finish', 'LOADING', true]]);
    title = 'Named inside';
    choose('old.sb2', handle);
    assert.deepEqual(seen(() => uploader.load()).slice(1, 3), [['handle', null], ['title', 'Named inside']]);

    choose('broken.sb3', handle);
    assert.deepEqual(seen(() => uploader.load(new Error('broken'))), [['start'], ['failed', 'broken'], ['finish', 'LOADING', false]]);
    choose('unsafe.sb3', handle);
    assert.deepEqual(seen(() => uploader.load(new Error('cancelled'))), [['start'], ['failed', 'cancelled']]);
    choose('refused.sb3', handle);
    assert.deepEqual(seen(() => uploader.load(new Error('refused'))), [['start'], ['close']], 'the host ended the load');
    choose('next.sb3');
    assert.deepEqual(seen(() => uploader.load()).at(-1), ['finish', 'LOADING', true], 'a later load finishes again');

    newTab = true;
    assert.deepEqual(choose('other.sb3', handle), [['tab', 'other.sb3', handle], ['close']]);
    assert.deepEqual([uploader.expectingFileUploadFinish, uploader.fileToUpload], [false, undefined]);
    render(React.createElement(Host, {...props, showOpenFilePicker: null}));
    assert.equal(uploader.props.showOpenFilePicker, null, 'without the picker the GUI uses its own input');
});

test('the code area works through the code views, and lets go of everything before its workspace goes', async t => {
    const {React, render, extendBlocks} = await mount(t);
    const log: any[] = [];
    const listeners: any[] = [];
    const workspace = {addChangeListener: f => listeners.push(f), dispose: () => log.push('disposed'),
        removeChangeListener: f => {if (listeners.includes(f)) listeners.splice(listeners.indexOf(f), 1);}};
    const vm = {blockListener() {}};
    const blocks = {svgResize: of => log.push(['resize', of === workspace])};
    let area: any;
    // The GUI's own code area, as far as its workspace, its listener and its props go.
    class Blocks extends React.Component<any> {
        static defaultOptions = {zoom: {controls: true, startScale: 0.675}, grid: {spacing: 40}};
        workspace: any;
        ScratchBlocks = blocks;
        constructor(props) {
            super(props);
            this.attachVM = this.attachVM.bind(this);
            this.onWorkspaceUpdate = this.onWorkspaceUpdate.bind(this);
            area = this;
        }
        componentDidMount() {this.workspace = workspace; this.attachVM(); log.push('mounted');}
        componentWillUnmount() {this.detachVM(); this.workspace.dispose();}
        attachVM() {workspace.addChangeListener(vm.blockListener); log.push('attach');}
        detachVM() {log.push('detach');}
        onWorkspaceUpdate({xml}) {
            workspace.removeChangeListener(vm.blockListener);
            log.push(['load', xml, listeners.length]);
            if (xml === 'broken') throw new Error(xml);
            workspace.addChangeListener(vm.blockListener);
        }
        render() {
            const {vm: _vm, isVisible, anyModalVisible, options, theme, isRtl, locale, stageSize, ...props} = this.props;
            return React.createElement('i', props);
        }
    }
    const code = {blockListener() {}, beforeReload: () => log.push('before'), afterReload: () => log.push('after'),
        load: action => {log.push('quiet'); action(); log.push('loud');}, dispose: () => log.push('code gone')};
    let context: any;
    let tools: any;
    const ready = Promise.resolve();
    const Area: any = extendBlocks(Blocks as any, {startupReady: () => ready, onError: assert.fail,
        attachCodeWorkspace: value => {context = value; log.push('code'); return code;},
        attachScriptTools: value => {tools = value; log.push('tools'); return {dispose: () => log.push('tools gone')};}});
    const props = {vm, isVisible: true, anyModalVisible: false, isRtl: false, locale: 'ja', stageSize: 'full', layoutWidth: 500,
        options: {media: 'static/'}, theme: {getBlockColors: () => ({gridColor: '#ddd'})},
        onWorkspaceReady: (...args) => log.push(['ready', args[0] === workspace, args[1] === blocks, args[2] === ready]),
        onWorkspaceWillDispose: () => log.push('will dispose')};
    const show = update => {render(React.createElement(Area, Object.assign(props, update))); return log.splice(0);};

    assert.deepEqual(show({}), ['code', 'attach', 'tools', ['ready', true, true, true], 'mounted']);
    assert.deepEqual(context.options, {media: 'static/', rtl: false, colours: {gridColor: '#ddd'},
        zoom: {controls: true, startScale: 0.675}, grid: {spacing: 40, colour: '#ddd'}});
    assert.deepEqual([context.vm === vm, context.workspace === workspace, tools.locale], [true, true, 'ja']);
    assert.equal(document.querySelector('i')!.attributes.length, 0);
    const throughCode = () => listeners.length === 1 && listeners[0] === code.blockListener;
    assert.ok(throughCode());

    area.onWorkspaceUpdate({xml: 'cat'});
    assert.deepEqual(log.splice(0), ['before', 'quiet', ['load', 'cat', 0], 'loud', 'after']);
    assert.ok(throughCode());
    assert.throws(() => area.onWorkspaceUpdate({xml: 'broken'}), /broken/);
    assert.ok(throughCode(), 'edits still reach the project after a failed load');
    log.length = 0;

    assert.deepEqual(show({layoutWidth: 600}), [['resize', true]]);
    assert.deepEqual(show({}), []);
    assert.deepEqual(show({layoutWidth: 700, stageSize: 'small'}), [], 'the GUI resizes with the stage');
    assert.equal(tools.canUse(), true);
    show({anyModalVisible: true});
    assert.equal(tools.canUse(), false);
    assert.deepEqual(show({isVisible: false, layoutWidth: 800}), []);
    render(null);
    assert.deepEqual(log, ['detach', 'code gone', 'tools gone', 'will dispose', 'disposed']);
});

test('without the code views, the code area keeps the listener of the GUI', async t => {
    const {React, render, extendBlocks} = await mount(t);
    const listeners: any[] = [];
    const vm = {blockListener() {}};
    let area: any;
    class Blocks extends React.Component<any> {
        workspace = {addChangeListener: f => listeners.push(f), removeChangeListener: () => assert.fail()};
        loaded: any;
        componentDidMount() {area = this; this.attachVM();}
        attachVM() {this.workspace.addChangeListener(vm.blockListener);}
        detachVM() {}
        onWorkspaceUpdate(data) {this.loaded = data;}
        render() {return null;}
    }
    const Area: any = extendBlocks(Blocks as any, {startupReady: () => Promise.resolve(), onError: assert.fail});
    render(React.createElement(Area, {vm, theme: {getBlockColors: () => ({})}}));
    assert.deepEqual(listeners, [vm.blockListener]);
    const data = {xml: ''};
    area.onWorkspaceUpdate(data);
    assert.equal(area.loaded, data);
});
