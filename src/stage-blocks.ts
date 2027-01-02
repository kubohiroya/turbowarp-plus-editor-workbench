// SPDX-License-Identifier: MPL-2.0
import {anchors, anchorPoint, orientation, type Size} from './stage-geometry.ts';
import type {StageEvents} from './stage-events.ts';
import type {StageLayout} from './stage-layout.ts';

export const STAGE_ID = 'plusstage';
export function stageBlocks(size: () => Size, locale: () => string, layout: StageLayout, events?: StageEvents) {
    return class StageBlocks {
        errors = new WeakMap<object, string>();
        result(thread, result, fallback = '') {
            if (thread) {
                if (result.ok) this.errors.delete(thread);
                else this.errors.set(thread, result.code);
            }
            return result.ok ? result.value : fallback;
        }
        getInfo() {
            const ja = /^ja\b/i.test(locale());
            const menu = (values: string[], labels: string[]) => ({
                items: values.map((value, index) => ({value, text: labels[index]}))
            });
            const labels = ja ? ['幅', '高さ', '縦横比', '左端', '右端', '上端', '下端'] :
                ['width', 'height', 'aspect ratio', 'left edge', 'right edge', 'top edge', 'bottom edge'];
            const area = {type: 'string', menu: 'area', defaultValue: 'visible'};
            const sprite = {filter: ['sprite']};
            return {
                id: STAGE_ID, name: ja ? 'ステージサイズ' : 'Stage size',
                color1: '#277c98', color2: '#216780', color3: '#18556b',
                blocks: [
                    {opcode: 'resized', blockType: 'event', isEdgeActivated: false,
                        text: ja ? 'ステージのサイズが変わったとき' : 'when stage size changes'},
                    {opcode: 'turned', blockType: 'event', isEdgeActivated: false,
                        text: ja ? 'ステージの向きが変わったとき' : 'when stage orientation changes'},
                    ...['width','height','ratio','left','right','top','bottom'].map((opcode, i) => ({
                        opcode, blockType: 'reporter', text: (ja ? 'ステージの' : 'stage ') + labels[i]
                    })),
                    {opcode: 'isOrientation', blockType: 'Boolean', text: ja ? 'ステージが [DIRECTION] である' :
                        'stage is [DIRECTION]', arguments: {DIRECTION: {type: 'string', menu: 'direction', defaultValue: 'portrait'}}},
                    {opcode: 'place', blockType: 'command', filter: ['sprite'],
                        text: ja ? 'ステージの [ANCHOR] から x [X] y [Y] の位置へ行く' : 'go to stage [ANCHOR] offset x [X] y [Y]',
                        arguments: {ANCHOR: {type: 'string', menu: 'anchor', defaultValue: 'tr'},
                            X: {type: 'number', defaultValue: -20}, Y: {type: 'number', defaultValue: -20}}},
                    {opcode: 'visibleChanged', blockType: 'event', isEdgeActivated: false,
                        text: ja ? '見える範囲が変わったとき' : 'when the visible area changes'},
                    {opcode: 'notifyVisible', blockType: 'command',
                        text: ja ? '見える範囲が変わったらイベント [EVENT] を送る' : 'send event [EVENT] when the visible area changes',
                        arguments: {EVENT: {type: 'string', menu: 'events'}}},
                    {opcode: 'stopVisible', blockType: 'command',
                        text: ja ? '見える範囲のイベント通知を解除する' : 'stop visible area event notifications'},
                    {opcode: 'visibleAvailable', blockType: 'Boolean',
                        text: ja ? '見える範囲を取得できる' : 'visible area available?'},
                    {opcode: 'visibleMetric', blockType: 'reporter',
                        text: ja ? '見える範囲の [METRIC]' : 'visible area [METRIC]',
                        arguments: {METRIC: {type: 'string', menu: 'metric', defaultValue: 'width'}}},
                    {opcode: 'areaCoordinate', blockType: 'reporter',
                        text: ja ? '[AREA] の [AXIS] [PERCENT] % の座標' : '[AREA] [AXIS] coordinate at [PERCENT] %',
                        arguments: {AREA: area, AXIS: {type: 'string', menu: 'axis', defaultValue: 'x'}, PERCENT: {type: 'number', defaultValue: 25}}},
                    {...sprite, opcode: 'pin', blockType: 'command',
                        text: ja ? 'このスプライトを [AREA] の [ANCHOR] から x [X] y [Y] に固定する' : 'pin this sprite to [AREA] [ANCHOR] offset x [X] y [Y]',
                        arguments: {AREA: area, ANCHOR: {type: 'string', menu: 'anchor', defaultValue: 'tr'},
                            X: {type: 'number', defaultValue: -20}, Y: {type: 'number', defaultValue: -20}}},
                    {...sprite, opcode: 'unpin', blockType: 'command', text: ja ? '位置の固定を解除する' : 'unpin this sprite'},
                    {...sprite, opcode: 'pinned', blockType: 'Boolean', text: ja ? '位置を固定している' : 'position pinned?'},
                    {...sprite, opcode: 'fitOnce', blockType: 'command',
                        text: ja ? 'このスプライトを [AREA] に余白 [MARGIN] で収める' : 'fit this sprite inside [AREA] with margin [MARGIN]',
                        arguments: {AREA: area, MARGIN: {type: 'number', defaultValue: 8}}},
                    {opcode: 'layoutError', blockType: 'reporter', disableMonitor: true,
                        text: ja ? '直前の配置エラー' : 'last layout error'}
                ],
                menus: {
                    events: {acceptReporters: true, items: 'eventMenu'},
                    area: menu(['stage','visible'], ja ? ['ステージ','見える範囲'] : ['stage','visible area']),
                    axis: menu(['x','y'], ja ? ['横','縦'] : ['horizontal','vertical']),
                    metric: menu(['width','height','left','right','top','bottom'], labels.filter((_, i) => i !== 2)),
                    direction: menu(['portrait','landscape','square'], ja ? ['縦長','横長','正方形'] : ['portrait','landscape','square']),
                    anchor: menu(anchors, ja ? ['左上','上中央','右上','左中央','中央','右中央','左下','下中央','右下'] :
                        ['top left','top center','top right','middle left','center','middle right','bottom left','bottom center','bottom right'])
                }
            };
        }
        eventMenu() {
            const items = events?.menu();
            return items?.length ? items : [{text: /^ja\b/i.test(locale()) ? 'イベントなし' : 'No events', value: ''}];
        }
        notifyVisible({EVENT}, {target, thread}) {
            this.result(thread, events?.bind(target, EVENT) ?? {ok: false, code: 'UNAVAILABLE'});
        }
        stopVisible(_, {target, thread}) {
            events?.unbind(target);
            this.errors.delete(thread);
        }
        layoutError(_, {thread}) {return this.errors.get(thread) ?? '';}
        visibleAvailable(_, {thread}) {
            const rect = layout.rect('visible');
            this.result(thread, rect);
            return rect.ok;
        }
        visibleMetric({METRIC}, {thread}) {
            const rect = this.result(thread, layout.rect('visible'));
            if (!rect) return '';
            if (METRIC === 'width') return rect.right - rect.left;
            if (METRIC === 'height') return rect.top - rect.bottom;
            if (['left', 'right', 'top', 'bottom'].includes(METRIC)) return rect[METRIC];
            return this.result(thread, {ok: false, code: 'INVALID_METRIC'});
        }
        areaCoordinate({AREA, AXIS, PERCENT}, {thread}) {
            if (AXIS !== 'x' && AXIS !== 'y') return this.result(thread, {ok: false, code: 'INVALID_AXIS'});
            const point = this.result(thread, layout.point(AREA, Number(PERCENT), Number(PERCENT)));
            return point ? point[AXIS] : '';
        }
        pin({AREA, ANCHOR, X, Y}, {target, thread}) {
            this.result(thread, layout.pin(target.id, {area: AREA, anchor: ANCHOR, dx: Number(X), dy: Number(Y)}));
        }
        unpin(_, {target, thread}) {
            layout.unpin(target.id);
            this.errors.delete(thread);
        }
        pinned(_, {target, thread}) {
            this.errors.delete(thread);
            return layout.isPinned(target.id);
        }
        fitOnce({AREA, MARGIN}, {target, thread}) {
            this.result(thread, layout.fitOnce(target.id, AREA, Number(MARGIN)));
        }
        width() {return size().width;}
        height() {return size().height;}
        ratio() {return this.width() / this.height();}
        left() {return -this.width() / 2;}
        right() {return this.width() / 2;}
        top() {return this.height() / 2;}
        bottom() {return -this.height() / 2;}
        isOrientation({DIRECTION}) {return orientation(size()) === DIRECTION;}
        place({ANCHOR, X, Y}, {target}) {
            const point = anchorPoint(size(), ANCHOR, Number(X) || 0, Number(Y) || 0);
            target.setXY(point.x, point.y);
        }
    };
}
