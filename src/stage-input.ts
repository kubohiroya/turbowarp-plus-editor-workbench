import {imeScratchKey} from './ime-key.ts';

type Key = {key: string | number; keyCode: number};

interface StageInput {
    document: Document;
    canvas: HTMLCanvasElement;
    onMove: EventListener;
    onUp: EventListener;
    releasePointer(): boolean;
    postIO(device: 'keyboard' | 'mouse', data: ({isDown: boolean} & Key) |
        {isDown: false; button: number; wasDragged: boolean}): void;
}

/**
 * Connect a stage to the document hosting its canvas. The stage supplies its
 * pointer handlers and clears its own drag state when the document loses focus.
 */
export function attachStageInput({document, canvas, onMove, onUp, releasePointer, postIO}: StageInput) {
    const window = document.defaultView;
    const keys = new Map<string | number, Key>();

    let composing = false;
    const stageTarget = (event: Event) => (event.target as Node | null)?.contains?.(canvas);

    function keyDown(event: KeyboardEvent) {
        // The stage's own focusable frame takes focus when the stage is clicked in a separate window.
        // Keys pressed there belong to the project; keys in controls beside the canvas do not.
        if (!stageTarget(event) || composing || event.isComposing || event.defaultPrevented ||
            event.ctrlKey || event.metaKey || event.altKey) return;
        const {code} = event;
        const {key, keyCode} = imeScratchKey(event) ?? event;
        const id = code || keyCode;
        if (!keys.has(id)) {
            if (event.repeat) return;
            const data = {key: key && key !== 'Dead' ? key : keyCode, keyCode};
            keys.set(id, data);
            postIO('keyboard', {...data, isDown: true});
        }
        if ([8, 32, 37, 38, 39, 40].includes(keyCode)) event.preventDefault();
    }

    function keyUp(event: KeyboardEvent) {
        const id = event.code || event.keyCode;
        const data = keys.get(id);
        if (keys.delete(id)) postIO('keyboard', {...data, isDown: false});
    }

    function releaseKeys() {
        const held = [...keys.values()];
        keys.clear();
        for (const data of held) postIO('keyboard', {...data, isDown: false});
    }

    function release() {
        composing = false;
        releaseKeys();
        if (releasePointer()) postIO('mouse', {isDown: false, button: 0, wasDragged: true});
    }

    const listeners: [string, EventListener][] = [
        ['mousemove', onMove], ['mouseup', onUp], ['touchmove', onMove], ['touchend', onUp],
        ['keydown', keyDown], ['keyup', keyUp]
    ];
    for (const [name, callback] of listeners) document.addEventListener(name, callback);
    // An overlay can take focus and consume keyup before it reaches the stage.
    const capture: [string, EventListener][] = [
        ['focusin', event => {
            if (!stageTarget(event)) releaseKeys();
            composing = false;
        }],
        ['compositionstart', () => { composing = true; releaseKeys(); }],
        ['compositionend', () => { composing = false; }],
        ['visibilitychange', () => { if (document.hidden) release(); }]
    ];
    for (const [name, callback] of capture) document.addEventListener(name, callback, true);
    window?.addEventListener('blur', release);

    return () => {
        for (const [name, callback] of listeners) document.removeEventListener(name, callback);
        for (const [name, callback] of capture) document.removeEventListener(name, callback, true);
        window?.removeEventListener('blur', release);
        release();
    };
}
