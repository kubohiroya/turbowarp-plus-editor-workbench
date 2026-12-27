/** The class of the notice; its styles are in `project-file-menu.css`. */
export const projectNoticeClassName = 'tw-project-notice';

/** A button on a notice. A `keepOpen` action leaves the notice in place, such as one that opens a page. */
export interface NoticeAction {
    label: string;
    run(): void;
    keepOpen?: boolean;
}

/** Tells that the browser did not let a separate window open. The view stays where it was. */
export const showBlockedWindowNotice = (document: Document, locale: string) => showNotice(document, locale.startsWith('ja') ?
    'ブラウザーがポップアップを止めたため、別ウィンドウを開けませんでした。このサイトのポップアップを許可してから、もう一度お試しください。' :
    'The browser blocked the pop-up, so the separate window could not open. Allow pop-ups for this site and try again.', {locale});

const shown = new WeakMap<Document, () => void>();

/**
 * Shows a short notice at the bottom of the window that does not block the editor, such as what a title change
 * could not rename. It has a dismiss button (an X with a localized `title` and `aria-label`) and hides itself after
 * `timeout` milliseconds (12 s by default) unless focus is inside it. Each `action` adds a button that runs it and
 * removes the notice, unless the action is `keepOpen`; a notice with actions stays until one is used or it is
 * dismissed. A new notice replaces the one shown in the same document. `onDismiss` is called when the notice goes away
 * without one of its actions: dismissed, timed out or replaced. Returns a function that removes the notice.
 */
export function showNotice(document: Document, text: string, {locale, timeout = 12000, action, onDismiss}: {
    locale: string;
    timeout?: number;
    action?: NoticeAction | readonly NoticeAction[];
    onDismiss?(): void;
}): () => void {
    shown.get(document)?.();
    const view = document.defaultView;
    const ja = locale.startsWith('ja');
    const notice = document.createElement('aside');
    notice.className = projectNoticeClassName;
    notice.setAttribute('data-project-tools', '');
    notice.setAttribute('data-testid', 'project-notice-snackbar');
    const message = document.createElement('span');
    message.setAttribute('role', 'status');
    message.setAttribute('aria-atomic', 'true');
    message.textContent = text;
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    const name = ja ? '閉じる' : 'Dismiss';
    dismiss.title = name;
    dismiss.setAttribute('aria-label', name);
    const svg = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(svg, 'svg');
    icon.setAttribute('viewBox', '0 0 16 16');
    icon.setAttribute('width', '16');
    icon.setAttribute('height', '16');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg, 'path');
    path.setAttribute('d', 'M4 4l8 8M12 4l-8 8');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round');
    icon.append(path);
    dismiss.append(icon);
    notice.append(message);
    const actions = action === undefined ? [] : Array.isArray(action) ? action as readonly NoticeAction[] : [action as NoticeAction];
    for (const item of actions) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = projectNoticeClassName + '-action';
        button.textContent = item.label;
        button.addEventListener('click', () => {
            if (!item.keepOpen) remove(false);
            item.run();
        });
        notice.append(button);
    }
    notice.append(dismiss);
    let timer = 0;
    let removed = false;
    const remove = (dismissed = true) => {
        if (removed) return;
        removed = true;
        view?.clearTimeout(timer);
        notice.remove();
        if (shown.get(document) === close) shown.delete(document);
        if (dismissed) onDismiss?.();
    };
    const close = () => remove();
    dismiss.addEventListener('click', close);
    document.body.append(notice);
    shown.set(document, close);
    if (!actions.length) timer = view?.setTimeout(() => {
        if (!notice.contains(document.activeElement)) remove();
    }, timeout) ?? 0;
    return close;
}
