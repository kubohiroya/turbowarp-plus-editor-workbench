// SPDX-License-Identifier: MPL-2.0
/** The host's parts in the GUI's stage: its width in a layout, the controls beside its Stop button, and its monitors. */
import React from 'react';
import {childrenOf, drawnBy, withChildren, type Element} from './gui-elements.js';

type Component = React.FunctionComponent<any>;
type ContainerClass<Parts = object> = new (props: any) => React.Component<any, any> & Parts;

/**
 * Draw the stage at `stageDisplayWidth`, where the layout gives one, instead of at one of the GUI's sizes. The project
 * keeps its own size, so the monitors are scaled to the width. The full screen has its own size.
 */
export function resizeStage (StageComponent: Component) {
    const change = (element: Element | null, props: object) => element && React.cloneElement(element, props);
    const inside = (box: Element, props: object) => withChildren(box, [change(childrenOf(box)[0], props)]);
    return drawnBy(StageComponent, ({stageDisplayWidth, ...props}: any) => {
        const drawn = StageComponent(props) as Element;
        const [frame, pickerBackground] = childrenOf(drawn);
        const [stage, overlays, greenFlag] = childrenOf(frame);
        const mark = {'data-gui-stage': props.isFullScreen ? 'fullscreen' : 'true'};
        if (props.isFullScreen || typeof stageDisplayWidth !== 'number') {
            return withChildren(drawn, [withChildren(frame, [change(stage, mark), overlays, greenFlag]), pickerBackground]);
        }
        const {width: widthDefault, height: heightDefault} = props.customStageSize;
        const scale = stageDisplayWidth / widthDefault;
        // Whole pixels, so that the canvas is not blurred.
        const width = Math.round(stageDisplayWidth);
        const height = Math.round(scale * heightDefault);
        const stageSize = {heightDefault, widthDefault, height, width, scale};
        const [canvas, extensionOverlay, monitors, highlight, loupe] = childrenOf(stage);
        const [bottom, draggedSprite] = childrenOf(overlays);
        const [microphone, question] = childrenOf(bottom);
        // The frame has a border of one pixel on each side. The player's has no width of its own.
        const frameStyle = frame.props.style && {minWidth: `${width + 2}px`, width: width + 2};
        return withChildren(drawn, [
            withChildren(frame, [
                withChildren(stage, [
                    change(canvas, {style: {height, width}}),
                    extensionOverlay,
                    inside(monitors, {stageSize}),
                    inside(highlight, {stageHeight: height, stageWidth: width}),
                    loupe
                ], {...mark, style: {height, width}}),
                withChildren(overlays, [
                    withChildren(bottom, [
                        change(microphone, {stageSize}), change(question, {style: {width}})
                    ], {style: {width, height}}),
                    draggedSprite
                ], {style: {}}),
                greenFlag
            ], {style: frameStyle}),
            pickerBackground
        ]);
    });
}

/** Let the GUI's stage container draw its stage at the layout's width. */
export function extendStageSize<Container extends ContainerClass> (Stage: Container) {
    // One component for all the stages, so that each keeps its elements.
    let Resized: Component | undefined;
    return class extends (Stage as ContainerClass) {
        render () {
            const {type, props} = super.render() as Element;
            Resized ??= resizeStage(type as Component);
            return <Resized {...props} />;
        }
    } as Container;
}

export interface ControlsHost {
    /** The `connect` of the react-redux that the GUI uses. */
    connect(read: (state: any) => object): (component: React.FunctionComponent<any>) => React.ElementType;
    /** Read again for each drawing: a distribution can replace it. */
    renderStageControls?(context: {vm: any; isSmall?: boolean}): React.ReactNode;
}

/** Put the host's controls after the GUI's Stop button. */
export function extendControls (Controls: Component, host: ControlsHost) {
    const HostControls = host.connect(({scratchGui}) => ({vm: scratchGui.vm}))(
        ({vm, isSmall}) => <>{host.renderStageControls?.({vm, isSmall})}</>);
    return drawnBy(Controls, props => {
        const drawn = Controls(props) as Element;
        const [greenFlag, stop, ...indicators] = childrenOf(drawn);
        return withChildren(drawn, [greenFlag, stop, <HostControls isSmall={props.isSmall} />, ...indicators]);
    });
}

interface MonitorParts {
    setElement(element: HTMLElement | null): void;
    handleDragEnd(event: Event, position: {x: number; y: number}): void;
}

/** Let a monitor be dragged while the stage is in another window, where the GUI's own dragging does not reach. */
export function extendMonitor (Monitor: ContainerClass<MonitorParts>, attachDrag: (element: HTMLElement,
    onMove: MonitorParts['handleDragEnd'], isDraggable: () => boolean) => () => void) {
    return class extends Monitor {
        detachDrag: (() => void) | undefined;
        setElement (element: HTMLElement | null) {
            this.detachDrag?.();
            super.setElement(element);
            this.detachDrag = element ? attachDrag(element, this.handleDragEnd, () => this.props.draggable) : undefined;
        }
    };
}
