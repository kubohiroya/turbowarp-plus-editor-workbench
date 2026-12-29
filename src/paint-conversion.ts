// SPDX-License-Identifier: MPL-2.0
/**
 * Keeping the vector image until its bitmap is ready.
 *
 * The paint editor changes to bitmap drawing first and converts the image afterwards, so a conversion that another edit
 * overtakes would replace the newer image. Here the conversion runs first, and its result is dropped once it is out of date.
 *
 * A large drawing stops the page for a while, and a click on another tab or costume in that time is handled before its
 * bitmap is ready. The paint editor cannot take the bitmap then, so it is saved to its own costume without the editor.
 */
import React from 'react';
import {findPaper} from './paint-center.js';

type Props = Record<string, any>;
/** The parts of the paint editor's component used here. The paint editor hands it over before it binds the methods. */
export interface PaintEditorInstance {
    props: Props;
    canvas?: EventTarget | null;
    componentDidUpdate(before: Props, ...rest: unknown[]): void;
    onMouseDown(event: Event): void;
    render(): React.ReactNode;
}

export interface ConvertedImage {
    image: ImageData;
    rotationCenterX: number;
    rotationCenterY: number;
}
/** What `beginImageConversion` returns. */
export interface ImageConversion {
    isCurrent(): boolean;
    /** Save the bitmap after the editor has left its costume. `draw` runs only when it is still wanted. */
    saveLater?(draw: () => ConvertedImage): void;
}

/** The bitmap the paint editor would make: the drawing on a stage of `width` x `height` pixels, without its empty edges. */
function drawBitmap(drawing: HTMLImageElement, x: number, y: number, width: number, height: number): ConvertedImage {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.imageSmoothingEnabled = false;
    if (drawing.width && drawing.height) context.drawImage(drawing, x, y);
    const {data} = context.getImageData(0, 0, width, height);
    let left = width, right = -1, top = height, bottom = -1;
    for (let row = 0; row < height; row++) {
        for (let column = 0; column < width; column++) {
            if (!data[(row * width + column) * 4 + 3]) continue;
            if (column < left) left = column;
            if (column > right) right = column;
            if (row < top) top = row;
            bottom = row;
        }
    }
    // An empty costume is one pixel in the middle.
    if (right < 0) {
        left = right = width / 2;
        top = bottom = height / 2;
    }
    return {
        image: context.getImageData(left, top, right - left + 1, bottom - top + 1),
        rotationCenterX: width / 2 - left,
        rotationCenterY: height / 2 - top
    };
}

/**
 * Give the events of the next image that is created to `finishLater` unless `isCurrent` still holds when they arrive.
 * Returns a function that gives this up if no image was created.
 */
function guardNextImage(isCurrent: () => boolean, finishLater: (image: HTMLImageElement) => void) {
    const NativeImage = globalThis.Image;
    const restore = () => { if (globalThis.Image === GuardedImage) globalThis.Image = NativeImage; };
    const GuardedImage = function () {
        restore();
        const image = new NativeImage();
        for (const type of ['load', 'error']) {
            Object.defineProperty(image, `on${type}`, {set(handle: (event: Event) => void) {
                image.addEventListener(type, event => {
                    if (isCurrent()) handle.call(image, event);
                    else if (type === 'load') finishLater(image);
                });
            }});
        }
        return image;
    } as unknown as typeof Image;
    globalThis.Image = GuardedImage;
    return restore;
}

/**
 * For the paint editor's `extendEditor`. The editor's `beginImageConversion` is called when a conversion starts and
 * returns an `ImageConversion`, `cancelImageConversion` is called when the user draws, and `toolbarStart` is shown at
 * the start of the toolbar.
 */
export function extendPaintConversion(editor: PaintEditorInstance) {
    const {componentDidUpdate, onMouseDown, render} = editor;
    const convert = () => {
        const {isCurrent, saveLater}: ImageConversion = editor.props.beginImageConversion();
        const {fontInlineFn, width, height} = editor.props;
        let restore = () => {};
        const props = {
            ...editor.props,
            format: 'BITMAP',
            // The paint editor creates the image right after it has put the fonts into the drawing.
            fontInlineFn: fontInlineFn && ((svg: string) => {
                const inlined = fontInlineFn(svg);
                // The paint editor draws the image here. The place is gone once the editor has closed.
                const bounds = findPaper(editor)?.project?.activeLayer.drawnBounds;
                const place = bounds && {x: Math.floor(bounds.x), y: Math.floor(bounds.y)};
                restore = guardNextImage(isCurrent, image => {
                    // The paint editor draws two pixels for each step of the stage.
                    if (place && width && height) saveLater?.(() => drawBitmap(image, place.x, place.y, width * 2, height * 2));
                });
                return inlined;
            }),
            onUpdateImage: (...image: unknown[]) => {
                editor.props.onUpdateImage(...image);
                editor.props.handleSwitchToBitmap();
            }
        };
        try {
            // The editor converts the image when it sees its format change. Show that change to this one call only.
            componentDidUpdate.call(Object.create(editor, {props: {value: props}}), {...props, format: 'VECTOR'});
        } finally {
            restore();
        }
    };
    editor.componentDidUpdate = (before, ...rest) => {
        // The image is a bitmap already when the format changes.
        componentDidUpdate.call(editor, editor.props.format === 'BITMAP' ? {...before, format: 'BITMAP'} : before, ...rest);
    };
    editor.onMouseDown = event => {
        if (event.target === editor.canvas) editor.props.cancelImageConversion();
        onMouseDown.call(editor, event);
    };
    editor.render = () => {
        const element = render.call(editor) as React.ReactElement<Props>;
        return React.cloneElement(element, {toolbarStart: editor.props.toolbarStart, onSwitchToBitmap: convert});
    };
}
