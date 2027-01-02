// SPDX-License-Identifier: MPL-2.0
import {anchors, anchorPoint, percentPoint, stageRect, type Clip, type Size, type StageRect} from './stage-geometry.ts';

export type StageArea = 'stage' | 'visible';
export type Placement = {area: StageArea; anchor: 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'; dx: number; dy: number};
interface Sprite {
    isStage?: boolean; dragging?: boolean; x: number; y: number; setXY(x: number, y: number): void;
    size?: number; setSize?(percent: number): void; getBounds?(): StageRect | null;
}
type Pin = {sprite: Sprite; placement: Placement; applied?: StageRect};
type Result<T> = {ok: true; value: T} | {ok: false; code: string};
const fail = (code: string) => ({ok: false as const, code});
const ok = <T>(value: T) => ({ok: true as const, value});
const same = (a: StageRect, b: StageRect) => a && b &&
    Math.max(Math.abs(a.left - b.left), Math.abs(a.right - b.right),
        Math.abs(a.top - b.top), Math.abs(a.bottom - b.bottom)) <= .0001;

function place(pin: Pin, rect: StageRect) {
    const {sprite, placement: {anchor, dx, dy}} = pin;
    const next = anchorPoint({width: rect.right - rect.left, height: rect.top - rect.bottom},
        anchor, dx + (rect.left + rect.right) / 2, dy + (rect.top + rect.bottom) / 2);
    if (![next.x, next.y].every(Number.isFinite)) return false;
    const {x, y} = sprite;
    try {
        sprite.setXY(next.x, next.y);
        if (!(Math.abs(sprite.x - next.x) <= .0001 && Math.abs(sprite.y - next.y) <= .0001)) {
            sprite.setXY(x, y);
            return false;
        }
    } catch {
        // A target can disappear during a host callback.
        if (sprite.x !== x || sprite.y !== y) try {sprite.setXY(x, y);} catch {}
        return false;
    }
    pin.applied = rect;
    return true;
}

function fit(sprite: Sprite, rect: StageRect, margin: number): Result<number> {
    const {x, y, size} = sprite;
    if (sprite.dragging) return fail('DRAGGING');
    if (!sprite.getBounds || !sprite.setSize || !(size > 0) || ![x, y, size].every(Number.isFinite)) return fail('UNAVAILABLE');
    const left = rect.left + margin, right = rect.right - margin;
    const bottom = rect.bottom + margin, top = rect.top - margin;
    if (!Number.isFinite(margin) || margin < 0 || right <= left || top <= bottom) return fail('INVALID_MARGIN');
    const measure = () => {
        const b = sprite.getBounds();
        return b && [b.left, b.right, b.bottom, b.top].every(Number.isFinite) &&
            b.right > b.left && b.top > b.bottom ? b : undefined;
    };
    let committed = false;
    try {
        let box = measure();
        if (!box) return fail('UNAVAILABLE');
        const scale = Math.min(1, (right - left) / (box.right - box.left), (top - bottom) / (box.top - box.bottom));
        if (scale < 1) {
            sprite.setSize(size * scale);
            // Fencing may clamp the scale, and the rotation centre need not be the centre of the costume.
            box = measure();
            if (!box) return fail('UNAVAILABLE');
        }
        const epsilon = .0001;
        if (!(sprite.size > 0 && sprite.size <= size + epsilon) ||
            box.right - box.left > right - left + epsilon || box.top - box.bottom > top - bottom + epsilon) return fail('LIMIT');
        const dx = Math.max(left - box.left, Math.min(0, right - box.right));
        const dy = Math.max(bottom - box.bottom, Math.min(0, top - box.top));
        if (dx || dy) sprite.setXY(x + dx, y + dy);
        box = measure();
        if (!box) return fail('UNAVAILABLE');
        // A renderer can round a valid fractional VM position to the neighbouring pixel.
        // Correct only the affected axis, then verify the measured bounds again.
        const rounded = (position: number, low: number, high: number) => {
            if (low > epsilon) return Math.round(position) + Math.ceil(low - epsilon);
            if (high < -epsilon) return Math.round(position) + Math.floor(high + epsilon);
            return position;
        };
        const rx = rounded(sprite.x, left - box.left, right - box.right);
        const ry = rounded(sprite.y, bottom - box.bottom, top - box.top);
        if (rx !== sprite.x || ry !== sprite.y) {
            sprite.setXY(rx, ry);
            box = measure();
            if (!box) return fail('UNAVAILABLE');
            if (box.left < left - epsilon || box.right > right + epsilon ||
                box.bottom < bottom - epsilon || box.top > top + epsilon) return fail('LIMIT');
        }
        committed = true;
        return ok(sprite.size);
    } catch {
        return fail('UNAVAILABLE');
    } finally {
        if (!committed) {
            // Restore scale first so the old location is reachable under the original fence.
            try { if (sprite.size !== size) sprite.setSize(size); } catch {}
            try { if (sprite.x !== x || sprite.y !== y) sprite.setXY(x, y); } catch {}
        }
    }
}

/** Per VM. A measurement updates queries immediately, then the VM step commits the final placement. */
export function createStageLayout(size: () => Size, target: (id: string) => Sprite | undefined) {
    const pins = new Map<string, Pin>();
    const listeners = new Set<(rect: StageRect, previous: StageRect) => void>();
    let clip: Clip | undefined, previous: StageRect | undefined;
    let disposed = false;
    let pending = false;
    let lastSize: Size;
    const bounds = (area: StageArea) => disposed ? undefined :
        area === 'stage' ? stageRect(size()) : area === 'visible' && clip ? stageRect(size(), clip) : undefined;
    const reset = () => {pins.clear(); previous = undefined; clip = undefined; lastSize = undefined; pending = false;};
    return {
        measure(value?: Clip) {clip = value && {...value}; pending = true;},
        rect(area: StageArea): Result<StageRect> {
            const rect = bounds(area);
            return rect ? ok(rect) : fail('UNAVAILABLE');
        },
        point(area: StageArea, xPercent: number, yPercent: number): Result<{x: number; y: number}> {
            const rect = bounds(area);
            if (!rect) return fail('UNAVAILABLE');
            const point = percentPoint(rect, xPercent, yPercent);
            return point ? ok(point) : fail('INVALID_PERCENT');
        },
        pin(id: string, placement: Placement): Result<void> {
            const rect = bounds(placement.area);
            if (!rect) return fail('UNAVAILABLE');
            if (!anchors.includes(placement.anchor) || ![placement.dx, placement.dy].every(Number.isFinite)) return fail('INVALID_PLACEMENT');
            const sprite = target(id);
            if (!sprite || sprite.isStage) return fail('NO_TARGET');
            const pin = {sprite, placement: {...placement}};
            if (!sprite.dragging && !place(pin, rect)) return fail('LIMIT');
            pins.set(id, pin);
            pending = true;
            return ok(undefined);
        },
        fitOnce(id: string, area: StageArea, margin: number): Result<number> {
            const rect = bounds(area);
            if (!rect) return fail('UNAVAILABLE');
            const sprite = target(id);
            if (!sprite || sprite.isStage) return fail('NO_TARGET');
            if (pins.has(id)) return fail('PINNED');
            return fit(sprite, rect, margin);
        },
        unpin(id: string) {pins.delete(id);},
        isPinned(id: string) {return pins.has(id);},
        clearPins() {pins.clear();},
        onVisibleChange(listener: (rect: StageRect, previous: StageRect) => void) {
            if (!listeners.size) previous = bounds('visible');
            if (!disposed) listeners.add(listener);
            return () => {listeners.delete(listener);};
        },
        flush() {
            if (disposed || !pins.size && !listeners.size) return;
            const current = size();
            if (!pending && lastSize?.width === current.width && lastSize.height === current.height) return;
            lastSize = {...current};
            pending = false;
            const visible = bounds('visible'), stage = bounds('stage');
            let deferred = false;
            for (const [id, pin] of pins) {
                const rect = pin.placement.area === 'stage' ? stage : visible;
                if (!rect || same(rect, pin.applied)) continue;
                if (pin.sprite.dragging) {deferred = true; continue;}
                if (pin.sprite !== target(id)) pins.delete(id);
                // A fenced position may be unreachable. Retry only after another layout change.
                else if (!place(pin, rect)) pin.applied = rect;
            }
            if (deferred) {pending = true; return;}
            if (!visible || same(visible, previous)) return;
            const prior = previous;
            previous = visible;
            if (prior) for (const listener of [...listeners]) {
                if (!listeners.has(listener)) continue;
                try {listener({...visible}, {...prior});} catch (error) {console.error(error);}
            }
        },
        reset,
        dispose() {disposed = true; reset(); listeners.clear();}
    };
}
export type StageLayout = ReturnType<typeof createStageLayout>;
