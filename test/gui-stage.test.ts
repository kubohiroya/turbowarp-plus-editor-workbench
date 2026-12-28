import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {extendControls, extendMonitor, extendStageSize, resizeStage} from '../dist/gui-stage.js';

const h = React.createElement as any;
const seen: Record<string, any> = {};
/** Keeps the props that it was given, so that a test can read them. */
const part = (name: string) => ({children, ...props}: any) => {
    seen[name] = props;
    return h('div', {id: name}, children);
};
const [Frame, StageBox, Canvas, Extensions, Monitors, Highlight, Loupe, Overlays, Bottom, Microphone, Question, Dragged, Flag, Picker] =
    ['frame', 'stage', 'canvas', 'extensions', 'monitors', 'highlight', 'loupe', 'overlays', 'bottom', 'microphone',
        'question', 'dragged', 'flag', 'picker'].map(part);

// The GUI's own stage, as far as the order of its parts goes. Its own sizes are all 'own'.
const StageComponent: any = ({isFullScreen, isPlayerOnly, isPicking, asks, listens, isStarted, customStageSize, ...rest}: any) =>
    h(React.Fragment, null,
        h(Frame, {style: isPlayerOnly ? null : {minWidth: 'own'}},
            h(StageBox, {className: 'stage', style: {height: 'own', width: 'own', transform: 'own'}},
                h(Canvas, {style: {height: 'own', width: 'own'}, ...rest}),
                h('p', null, h(Extensions)),
                h('p', null, h(Monitors, {draggable: true, stageSize: 'own'})),
                h('p', null, h(Highlight, {stageHeight: 'own', stageWidth: 'own'})),
                isPicking ? h(Loupe) : null),
            h(Overlays, {style: {transform: 'own'}},
                h(Bottom, {style: {height: 'own', width: 'own'}},
                    listens ? h(Microphone, {stageSize: 'own'}) : null,
                    asks ? h(Question, {className: 'question', style: {width: 'own'}}) : null),
                h(Dragged)),
            isStarted ? null : h(Flag)),
        isPicking ? h(Picker) : null);
const Resized = resizeStage(StageComponent);
const all = {isPicking: true, asks: true, listens: true, customStageSize: {width: 480, height: 360}};
const draw = (props: object) => {
    for (const name of Object.keys(seen)) delete seen[name];
    return renderToStaticMarkup(h(Resized, {...all, ...props}));
};

test('each part of the stage gets the size of the layout, and the project keeps its own', () => {
    const html = draw({stageDisplayWidth: 333.4, tabIndex: 0});
    assert.equal(html, renderToStaticMarkup(h(StageComponent, all)), 'the parts stay in their places');
    draw({stageDisplayWidth: 333.4, tabIndex: 0});
    const size = {height: 250, width: 333};
    const stageSize = {...size, widthDefault: 480, heightDefault: 360, scale: 333.4 / 480};
    assert.deepEqual(seen, {
        frame: {style: {minWidth: '335px', width: 335}},
        stage: {className: 'stage', 'data-gui-stage': 'true', style: size},
        canvas: {style: size, tabIndex: 0},
        extensions: {}, monitors: {draggable: true, stageSize}, highlight: {stageHeight: 250, stageWidth: 333}, loupe: {},
        overlays: {style: {}}, bottom: {style: size}, microphone: {stageSize},
        question: {className: 'question', style: {width: 333}}, dragged: {}, flag: {}, picker: {}
    });
    draw({stageDisplayWidth: 300, customStageSize: {width: 640, height: 360}, isPicking: false, asks: false, listens: false,
        isStarted: true, isPlayerOnly: true});
    assert.deepEqual([seen.stage.style, seen.monitors.stageSize.scale], [{height: 169, width: 300}, 300 / 640]);
    assert.equal(seen.frame.style, null, 'the player gives its frame no width');
    for (const name of ['loupe', 'microphone', 'question', 'flag', 'picker']) assert.equal(name in seen, false, name);
});

test('without a width and in the full screen, the stage only gets its mark', () => {
    for (const [props, mark] of [[{}, 'true'], [{isFullScreen: true, stageDisplayWidth: 300}, 'fullscreen']] as const) {
        draw(props);
        const resized = {...seen};
        renderToStaticMarkup(h(StageComponent, all));
        assert.deepEqual(resized, {...seen, stage: {...seen.stage, 'data-gui-stage': mark}});
    }
});

test('the stage container keeps one component for its stage', () => {
    class Stage extends React.Component<any> {
        render () { return h(StageComponent, {...all, ...this.props}); }
    }
    const Extended: any = extendStageSize(Stage);
    const [first, second] = [{stageDisplayWidth: 300}, {}].map(props => new Extended(props).render());
    assert.equal(first.type, second.type);
    renderToStaticMarkup(first);
    assert.equal(seen.stage.style.width, 300);
});

test('the host\'s controls follow the Stop button, with the VM and the size', () => {
    const Controls: any = ({turbo}: any) => h('div', null, h('i', null, 'flag'), h('i', null, 'stop'), turbo ? h('i', null, 'turbo') : null);
    Controls.propTypes = {turbo: () => null};
    let vm: any = {id: 1};
    const contexts: any[] = [];
    const host: any = {connect: (read: any) => (Component: any) => (props: any) =>
        h(Component, {...props, ...read({scratchGui: {vm}}), dispatch () {}})};
    const Extended = extendControls(Controls, host);
    const show = (props: object) => renderToStaticMarkup(h(Extended, props));
    assert.equal(Extended.propTypes, Controls.propTypes);
    assert.equal(show({turbo: true}), '<div><i>flag</i><i>stop</i><i>turbo</i></div>', 'a host may have none');
    host.renderStageControls = (context: any) => {
        contexts.push(context);
        return h('b', null, 'host');
    };
    assert.equal(show({turbo: true, isSmall: true}), '<div><i>flag</i><i>stop</i><b>host</b><i>turbo</i></div>');
    vm = {id: 2};
    assert.equal(show({}), '<div><i>flag</i><i>stop</i><b>host</b></div>');
    assert.deepEqual(contexts, [{vm: {id: 1}, isSmall: true}, {vm: {id: 2}, isSmall: undefined}]);
});

test('a monitor lets go of its element before it takes another, and when it goes', () => {
    const log: string[] = [];
    let drag: any;
    class Monitor {
        props: any;
        element: any;
        constructor (props: any) {
            this.props = props;
            // As the GUI does it: React gets the bound method.
            this.setElement = this.setElement.bind(this);
        }
        setElement (element: any) {
            log.push(`set ${element}`);
            this.element = element;
        }
        handleDragEnd () {}
    }
    const Extended: any = extendMonitor(Monitor as any, (element: any, onMove, isDraggable) => {
        log.push(`attach ${element}`);
        drag = {onMove, isDraggable};
        return () => { log.push(`detach ${element}`); };
    });
    const monitor = new Extended({draggable: false});
    const {setElement} = monitor;
    setElement('a');
    assert.equal(drag.onMove, monitor.handleDragEnd);
    assert.equal(drag.isDraggable(), false);
    monitor.props = {draggable: true};
    assert.equal(drag.isDraggable(), true, 'asked at the time of the drag');
    setElement('b');
    setElement(null);
    assert.deepEqual(log, ['set a', 'attach a', 'detach a', 'set b', 'attach b', 'detach b', 'set null']);
    assert.equal(monitor.element, null);
});
