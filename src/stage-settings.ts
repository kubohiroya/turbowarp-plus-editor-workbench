// SPDX-License-Identifier: MPL-2.0
import {defaults, logicalSize, presets, sameSize, type Settings, type Size} from './stage-geometry.ts';
import {stageController} from './stage-runtime.ts';

const devices = {pc: [640, 360], tablet: [480, 360], phone: [360, 640], tall: [360, 780]};
const dimensions = (s: Size) => s.width + ' × ' + s.height;
type Controller = ReturnType<typeof stageController>;

export function stageMenuItems(vm: object, locale: string, reveal?: () => void, doc: Document = globalThis.document) {
    if (!vm || !doc) return [];
    const ja = /^ja\b/i.test(locale);
    const open = (preview: boolean) => {
        const controller = stageController(vm);
        if (controller) showDialog(doc, controller, ja, preview, reveal);
    };
    return [
        {id: 'plus-stage-settings', label: ja ? 'ステージ設定…' : 'Stage settings…', onSelect: () => open(false)},
        {id: 'plus-stage-preview', label: ja ? '端末プレビュー…' : 'Device preview…', onSelect: () => open(true)}
    ];
}

function showDialog(doc: Document, controller: Controller, ja: boolean, preview: boolean, reveal?: () => void) {
    const dialog = doc.createElement('dialog');
    dialog.className = 'plus-stage-dialog';
    const form = doc.createElement('form');
    dialog.append(form);
    const text = (j: string, e: string) => ja ? j : e;
    const title = preview ? text('端末プレビュー', 'Device preview') : text('ステージ設定', 'Stage settings');
    dialog.setAttribute('aria-label', title);
    function add<K extends keyof HTMLElementTagNameMap>(tag: K, parent: HTMLElement, label = '') {
        const el = doc.createElement(tag);
        el.textContent = label;
        parent.append(el);
        return el;
    }
    add('h2', form, title);
    const summary = add('output', form);
    function select(name: string, label: string, choices: Record<string,string>, initial: string) {
        const field = add('select', add('label', form, label));
        field.name = name;
        for (const [value, caption] of Object.entries(choices)) add('option', field, caption).value = value;
        field.value = initial;
        return field;
    }
    function button(parent: HTMLElement, label: string, click: () => void) {
        const el = add('button', parent, label);
        el.type = 'button';
        el.onclick = click;
        return el;
    }
    // A preview changes the display as it is now; the settings belong to the project.
    const base = preview ? controller.settings() : controller.projectSettings();
    let submit: () => void;
    let reset: () => void;
    let refresh: () => void;
    if (preview) {
        const current = controller.viewport();
        const device = select('device', text('端末', 'Device'), {
            auto: text('自動', 'Automatic'), pc: 'PC · 16:9', tablet: text('タブレット', 'Tablet') + ' · 4:3',
            phone: text('スマートフォン', 'Phone') + ' · 9:16', tall: text('スマートフォン', 'Phone') + ' · 9:19.5'
        }, Object.keys(devices).find(k => current && devices[k].includes(current.width) &&
            devices[k].includes(current.height)) ?? 'auto');
        let rotated = current && current.width !== devices[device.value]?.[0];
        const view = () => {
            if (device.value === 'auto') return undefined;
            const [w,h] = devices[device.value];
            return rotated ? {width: h, height: w} : {width: w, height: h};
        };
        const rotate = button(form, text('↻ 縦横を回転', '↻ Rotate'), () => {rotated = !rotated; refresh();});
        device.onchange = () => {rotated = false; refresh();};
        const guide = add('input', add('label', form, text('基準領域を表示', 'Show reference area')));
        guide.type = 'checkbox';
        guide.checked = controller.guide();
        add('p', form, text('プレビューは作品に保存されません。「自動」で元の表示に戻ります。',
            'Preview is temporary. Choose Automatic to leave the preview.'));
        refresh = () => {
            const area = view();
            rotate.disabled = !area;
            summary.value = (area ? dimensions(area) : text('自動', 'Automatic')) + ' · ' +
                text('座標 ', 'Stage ') + dimensions(logicalSize(base, area ?? controller.area() ?? base));
        };
        reset = () => {device.value = 'auto'; guide.checked = false; rotated = false;};
        submit = () => controller.setPreview(view(), guide.checked);
    } else {
        const choices = {};
        const ratios = ['4:3', '16:9', '16:10', '1:1', '3:4', '9:16'];
        presets.forEach(([w,h], i) => {choices[i] = ratios[i] + '  ·  ' + w + ' × ' + h;});
        const index = presets.findIndex(([w,h]) => sameSize(base, {width: w, height: h}));
        const preset = select('preset', text('ステージ', 'Stage'), {...choices,
            custom: text('カスタム', 'Custom'), responsive: text('レスポンシブ', 'Responsive')},
        base.mode !== 'fixed' ? 'responsive' : index < 0 ? 'custom' : String(index));
        const mode = select('mode', text('基準', 'Sizing'), {
            short: text('短辺を固定', 'Keep short side'), height: text('高さを固定', 'Keep height'),
            width: text('幅を固定', 'Keep width'), expand: text('基準領域を保証', 'Preserve reference area')
        }, base.mode === 'fixed' ? 'short' : base.mode);
        function number(name: 'width' | 'height', label: string) {
            const field = add('input', add('label', form, label));
            field.type = 'number';
            field.name = name;
            field.min = '1';
            field.max = '4096';
            field.required = true;
            field.valueAsNumber = base[name];
            return field;
        }
        const width = number('width', text('基準の幅', 'Base width'));
        const height = number('height', text('基準の高さ', 'Base height'));
        const fit = select('fit', text('画面への表示', 'Display'), {
            contain: text('全体を表示', 'Contain'), cover: text('画面を埋める', 'Cover'), stretch: text('引き伸ばす', 'Stretch')
        }, base.fit);
        const backdrop = select('backdrop', text('背景', 'Backdrop'), {
            original: text('元の大きさ', 'Original'), contain: text('全体を表示', 'Contain'),
            cover: text('画面を埋める', 'Cover'), repeat: text('繰り返し', 'Repeat')
        }, base.backdrop);
        const hint = add('p', form);
        const responsive = () => preset.value === 'responsive';
        const draft = (): Settings => ({
            width: width.valueAsNumber, height: height.valueAsNumber,
            mode: responsive() ? mode.value as Settings['mode'] : 'fixed',
            fit: responsive() ? 'contain' : fit.value as Settings['fit'], backdrop: backdrop.value as Settings['backdrop']
        });
        refresh = () => {
            const dimensionsPreset = presets[Number(preset.value)];
            if (dimensionsPreset) [width.valueAsNumber, height.valueAsNumber] = dimensionsPreset;
            width.parentElement.hidden = height.parentElement.hidden = Boolean(dimensionsPreset);
            mode.parentElement.hidden = !responsive();
            fit.parentElement.hidden = responsive();
            const value = draft();
            summary.value = text('現在 ', 'Current ') + dimensions(controller.size()) + ' → ' +
                (form.matches(':valid') ? dimensions(logicalSize(value, controller.viewport() ?? controller.area() ?? value)) : '—');
            hint.textContent = responsive() && mode.value === 'short' ?
                text('基準の幅と高さのうち、短い方を固定します。', 'The shorter base dimension remains fixed.') :
                text('中央が原点です。適用すると設定を作品に記録します。標準の TurboWarp には引き継がれません。', 'The origin stays centered. Apply stores settings in the project; standard TurboWarp does not read them.');
        };
        reset = () => {preset.value = '0'; fit.value = defaults.fit; mode.value = 'short'; backdrop.value = defaults.backdrop;};
        submit = () => controller.apply(draft());
    }
    form.oninput = refresh;
    form.onchange = refresh;
    const actions = add('footer', form);
    button(actions, text('初期値に戻す', 'Reset'), () => {reset(); refresh();});
    button(actions, text('キャンセル', 'Cancel'), () => dialog.close());
    add('button', actions, text('適用', 'Apply')).type = 'submit';
    form.onsubmit = event => {event.preventDefault(); submit(); dialog.close(); reveal?.();};
    dialog.onclose = () => dialog.remove();
    dialog.onkeydown = event => event.stopPropagation();
    doc.body.append(dialog);
    refresh();
    dialog.showModal();
}
