// SPDX-License-Identifier: MPL-2.0
export type ChatFigure = {asset: string; alt: string; caption?: string};
export type ImageLease = {url: string; mimeType: string; release(): void};
export type FigureSource = {
    resolveFigure(asset: string): Promise<ImageLease>;
    openFigure?(figure: ChatFigure, lease: ImageLease, trigger: HTMLElement): boolean;
    closeFigure?(): void;
};
export type ChatRun = {type: 'text'; text: string; appearance?: {color?: string; fontWeight?: string}} |
    {type: 'ruby'; base: string; reading: string};

export function appendChatRuns(parent: HTMLElement, runs: readonly ChatRun[]) {
    const doc = parent.ownerDocument;
    for (const run of runs) {
        if (run.type === 'ruby') {
            const ruby = doc.createElement('ruby'), rt = doc.createElement('rt');
            ruby.append(run.base); rt.textContent = run.reading; ruby.append(rt); parent.append(ruby);
        } else if (run.type === 'text') {
            const color = run.appearance?.color, bold = run.appearance?.fontWeight === 'bold';
            if (!bold && !color) {parent.append(run.text); continue;}
            const span = doc.createElement(bold ? 'strong' : 'span');
            span.className = 'plus-tutorial-inline';
            span.textContent = run.text;
            if (color && /^#[0-9a-f]{6}$/i.test(color)) span.style.color = color;
            parent.append(span);
        }
    }
}

export function createTutorialFigures(doc: Document, ja: boolean) {
    let dialog: HTMLDialogElement | undefined, trigger: HTMLButtonElement | undefined;
    let epoch = 0;
    let sharedSource: FigureSource | undefined;
    const leases = new Map<string, Promise<ImageLease>>();
    const open = (host: Document, button: HTMLButtonElement, figure: ChatFigure, lease: ImageLease) => {
        trigger = button;
        dialog = host.createElement('dialog');
        dialog.className = 'plus-tutorial-figure-dialog';
        dialog.dataset.kamishibaiKeymapIgnore = '';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-label', figure.caption || figure.alt);
        const dismiss = host.createElement('button');
        dismiss.type = 'button'; dismiss.textContent = ja ? '閉じる' : 'Close';
        dismiss.autofocus = true;
        const image = host.createElement('img'); image.src = lease.url; image.alt = figure.alt;
        const caption = host.createElement('p'); caption.textContent = figure.caption || figure.alt;
        dialog.append(dismiss, image, caption);
        dismiss.onclick = close;
        dialog.addEventListener('click', event => {
            event.stopPropagation();
            if (event.target !== dialog) return;
            const rect = dialog.getBoundingClientRect();
            if (event.clientX < rect.left || event.clientX > rect.right ||
                event.clientY < rect.top || event.clientY > rect.bottom) close();
        });
        dialog.addEventListener('cancel', event => {event.preventDefault(); close();});
        dialog.addEventListener('keydown', event => event.stopPropagation());
        dialog.addEventListener('keyup', event => event.stopPropagation());
        // Native modal makes the background inert. Mount within the fullscreen element if needed.
        (host.fullscreenElement || host.body).append(dialog);
        dialog.showModal();
        if (host !== doc) {
            dialog.dataset.exercise = '';
            host.defaultView.addEventListener('keydown', intercept, true);
            host.defaultView.addEventListener('keyup', intercept, true);
            doc.defaultView.addEventListener('pagehide', close);
        }
        dismiss.focus();
    };
    const intercept = (event: KeyboardEvent) => {
        const target = event.target as Element | null;
        if (!dialog?.open && !target?.closest?.('.plus-tutorial-figure')) return;
        // The paper-theatre keymap listens in the document capture phase.
        // The window is earlier, preserving native Enter/Space/Escape defaults.
        event.stopImmediatePropagation();
        if (dialog?.open && event.key === 'Escape') {
            event.preventDefault();
            if (event.type === 'keydown') close();
            return;
        }
        if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) event.preventDefault();
    };
    doc.defaultView?.addEventListener('keydown', intercept, true);
    doc.defaultView?.addEventListener('keyup', intercept, true);
    function close() {
        sharedSource?.closeFigure?.();
        sharedSource = undefined;
        if (!dialog) return;
        const host = dialog.ownerDocument;
        if (host !== doc) {
            host.defaultView.removeEventListener('keydown', intercept, true);
            host.defaultView.removeEventListener('keyup', intercept, true);
            doc.defaultView.removeEventListener('pagehide', close);
        }
        dialog.close();
        dialog.remove(); dialog = undefined;
        if (trigger?.isConnected) trigger.focus();
        trigger = undefined;
    }
    function releaseUnused(assets: Set<string>) {
        for (const [asset, pending] of leases) if (!assets.has(asset)) {
            leases.delete(asset);
            void pending.then(lease => lease.release(), () => {});
        }
    }
    function clear() {
        epoch++;
        close(); releaseUnused(new Set());
    }
    return {
        append(parent: HTMLElement, figure: ChatFigure, source: FigureSource) {
            const button = doc.createElement('button'); button.type = 'button';
            button.className = 'plus-tutorial-figure';
            button.dataset.kamishibaiKeymapIgnore = '';
            button.disabled = true;
            button.textContent = figure.caption || figure.alt;
            parent.append(button);
            const started = epoch;
            let pending = leases.get(figure.asset);
            if (!pending) {
                pending = Promise.resolve().then(() => source.resolveFigure(figure.asset));
                leases.set(figure.asset, pending);
            }
            void pending.then(lease => {
                if (started !== epoch || !button.isConnected) return;
                if (lease.mimeType !== 'image/svg+xml' || !lease.url.startsWith('blob:')) throw new Error('Invalid figure');
                const thumb = doc.createElement('img'); thumb.src = lease.url; thumb.alt = figure.alt;
                const caption = doc.createElement('span');
                caption.textContent = (figure.caption ? figure.caption + ' · ' : '') + (ja ? '拡大' : 'Enlarge');
                button.replaceChildren(thumb, caption); button.disabled = false;
                button.setAttribute('aria-label', figure.alt + (ja ? '（拡大）' : ' (enlarge)'));
                button.onclick = event => {
                    event.stopPropagation();
                    close();
                    // Only the active, same-origin exercise player can open a modal over the editor.
                    const frame = doc.defaultView?.frameElement;
                    if (frame?.matches('.plus-tutorial-panel > iframe:not([aria-hidden])')) {
                        open(frame.ownerDocument, button, figure, lease);
                    } else if (source.openFigure?.(figure, lease, button)) sharedSource = source;
                    else open(doc, button, figure, lease);
                };
                button.addEventListener('keydown', event => event.stopPropagation());
                button.addEventListener('keyup', event => event.stopPropagation());
            }).catch(() => {
                if (button.isConnected) button.textContent = figure.alt + (ja ? '（画像を表示できません）' : ' (image unavailable)');
            });
        },
        releaseUnused, close, clear,
        dispose() {
            clear();
            doc.defaultView?.removeEventListener('keydown', intercept, true);
            doc.defaultView?.removeEventListener('keyup', intercept, true);
        },
    };
}
