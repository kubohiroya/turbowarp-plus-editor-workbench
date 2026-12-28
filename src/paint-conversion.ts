// SPDX-License-Identifier: MPL-2.0
/**
 * Keeping the vector image until its bitmap is ready.
 *
 * The paint editor changes to bitmap drawing first and converts the image afterwards, so a conversion that another edit
 * overtakes would replace the newer image. Here the conversion runs first, and its result is dropped once it is out of date.
 */
import React from 'react';

type Props = Record<string, any>;
/** The parts of the paint editor's component used here. The paint editor hands it over before it binds the methods. */
export interface PaintEditorInstance {
    props: Props;
    canvas?: EventTarget | null;
    componentDidUpdate(before: Props, ...rest: unknown[]): void;
    onMouseDown(event: Event): void;
    render(): React.ReactNode;
}

/**
 * Drop the events of the next image that is created unless `isCurrent` still holds when they arrive.
 * Returns a function that gives this up if no image was created.
 */
function guardNextImage(isCurrent: () => boolean) {
    const NativeImage = globalThis.Image;
    const restore = () => { if (globalThis.Image === GuardedImage) globalThis.Image = NativeImage; };
    const GuardedImage = function () {
        restore();
        const image = new NativeImage();
        for (const type of ['load', 'error']) {
            Object.defineProperty(image, `on${type}`, {set(handle: (event: Event) => void) {
                image.addEventListener(type, event => { if (isCurrent()) handle.call(image, event); });
            }});
        }
        return image;
    } as unknown as typeof Image;
    globalThis.Image = GuardedImage;
    return restore;
}

/**
 * For the paint editor's `extendEditor`. The editor's `beginImageConversion` is called when a conversion starts and
 * returns whether its result is still wanted, `cancelImageConversion` when the user draws, and `toolbarStart` is shown
 * at the start of the toolbar.
 */
export function extendPaintConversion(editor: PaintEditorInstance) {
    const {componentDidUpdate, onMouseDown, render} = editor;
    const convert = () => {
        const isCurrent: () => boolean = editor.props.beginImageConversion();
        const {fontInlineFn} = editor.props;
        let restore = () => {};
        const props = {
            ...editor.props,
            format: 'BITMAP',
            // The paint editor creates the image right after it has put the fonts into the drawing.
            fontInlineFn: fontInlineFn && ((svg: string) => {
                const inlined = fontInlineFn(svg);
                restore = guardNextImage(isCurrent);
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
