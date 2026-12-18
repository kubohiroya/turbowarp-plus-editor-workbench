// SPDX-License-Identifier: MPL-2.0
import {anchors, anchorPoint, orientation, type Size} from './stage-geometry.ts';

export const STAGE_ID = 'plusstage';
export function stageBlocks(size: () => Size, locale: () => string) {
    return class StageBlocks {
        getInfo() {
            const ja = /^ja\b/i.test(locale());
            const menu = (values: string[], labels: string[]) => ({
                items: values.map((value, index) => ({value, text: labels[index]}))
            });
            const labels = ja ? ['幅', '高さ', '縦横比', '左端', '右端', '上端', '下端'] :
                ['width', 'height', 'aspect ratio', 'left edge', 'right edge', 'top edge', 'bottom edge'];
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
                            X: {type: 'number', defaultValue: -20}, Y: {type: 'number', defaultValue: -20}}}
                ],
                menus: {
                    direction: menu(['portrait','landscape','square'], ja ? ['縦長','横長','正方形'] : ['portrait','landscape','square']),
                    anchor: menu(anchors, ja ? ['左上','上中央','右上','左中央','中央','右中央','左下','下中央','右下'] :
                        ['top left','top center','top right','middle left','center','middle right','bottom left','bottom center','bottom right'])
                }
            };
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
