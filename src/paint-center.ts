// SPDX-License-Identifier: MPL-2.0
/**
 * Keeping the drawing in place while the paint editor changes its size.
 *
 * paper.js keeps the top left corner of its view on a resize, and the paint editor centres a view that is larger than
 * its workspace. So enlarging the window and making it small again would leave the drawing past the bottom right edge.
 *
 * paper.js also measures its canvas when the window is resized, which can be before the panels around it have changed
 * their size. The drawing would then be stretched until the next resize.
 */
import type React from 'react';

interface Point {
    x: number;
    y: number;
    clone(): Point;
}
/** The parts of a paper.js view used here. */
interface PaintView {
    element: HTMLCanvasElement;
    center: Point;
    zoom: number;
    viewSize: {width: number; height: number};
    setViewSize(...size: unknown[]): void;
    emit(type: 'resize', event: object): void;
}

/** The active drawing tool is the only way to paper.js from outside the paint editor. The GUI's addons use it too. */
function findPaper(editor: React.Component): {view?: PaintView | null} | undefined {
    const {_reactInternalFiber, _reactInternals} = editor as any;
    const root = _reactInternalFiber ?? _reactInternals;
    // React keeps two trees and changes them over; either can be the one on the page.
    const pending = [root?.child, root?.alternate?.child];
    while (pending.length) {
        const fiber = pending.pop();
        if (!fiber) continue;
        const paper = (fiber.stateNode?.tool ?? fiber.stateNode?.blob?.tool)?._scope;
        if (paper?.view) return paper;
        pending.push(fiber.sibling, fiber.child);
    }
}

export interface PaintCenter {
    /** Look for the view again after `editor` was drawn. */
    update(): void;
    /** Forget the place, because another sprite is shown. */
    reset(): void;
    stop(): void;
}

/** Show the same place in the middle of `editor` before and after its canvas changes its size. */
export function keepPaintCenter(editor: React.Component): PaintCenter {
    let view: PaintView | null | undefined;
    /** The place to keep, and what the last resize showed instead when the view was limited. */
    let last: {kept: Point; shown: Point; zoom: number} | undefined;

    const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
        if (!view?.element.isConnected) return;
        // Whole pixels, as the paint editor sets them.
        const {width, height} = view.element.getBoundingClientRect();
        if (width && height) view.setViewSize({width: Math.round(width), height: Math.round(height)});
    });
    const follow = (next?: PaintView | null) => {
        if (next === view) return;
        // Back to the method of the class.
        if (view) delete (view as Partial<PaintView>).setViewSize;
        sizes?.disconnect();
        view = next;
        last = undefined;
        if (!next) return;
        const {setViewSize} = next;
        next.setViewSize = (...size) => {
            const before = next.center.clone();
            const {width, height} = next.viewSize;
            setViewSize.apply(next, size);
            const now = next.viewSize;
            const delta = {width: now.width - width, height: now.height - height};
            if (!delta.width && !delta.height) return;
            // A view larger than the workspace is centred on it. Return from there to the place seen before.
            const stayed = last && last.zoom === next.zoom &&
                Math.hypot(last.shown.x - before.x, last.shown.y - before.y) * next.zoom < 2;
            const kept = stayed ? last!.kept : before;
            next.center = kept;
            // Let the paint editor limit the view and move its scroll bars again.
            next.emit('resize', {size: now, delta});
            last = {kept, shown: next.center.clone(), zoom: next.zoom};
        };
        sizes?.observe(next.element);
    };
    let later: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
        const paper = findPaper(editor);
        if (paper) follow(paper.view);
        return !!paper;
    };
    const update = () => {
        clearTimeout(later);
        // The paint editor adds its tools after its canvas, and `editor` is not told.
        if (!look()) later = setTimeout(look);
    };
    update();
    return {update, reset() { last = undefined; }, stop() {
        clearTimeout(later);
        follow(null);
    }};
}
