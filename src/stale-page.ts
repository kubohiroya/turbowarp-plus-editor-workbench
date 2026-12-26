// SPDX-License-Identifier: MPL-2.0
/**
 * Recovers a page that a browser kept from before the site was published again.
 *
 * The names of the editor's scripts change with each build and the old files go away, but a browser can keep the
 * page itself for some minutes. Such a page asks for scripts that no longer exist, and would show its loading
 * screen forever. The code has to run before those scripts, so a site builder writes it into the page's head.
 */
export interface StalePageOptions {
    /** The path under which the site keeps the scripts of a build, such as `/turbowarp-plus-editor/js/`. */
    scripts: string;
    /** Whether the page edits a project, which the user should save before reloading. */
    editable?: boolean;
}

// This function is written into the page as text, so it must not use anything outside itself.
function guard(scripts: string, editable: boolean) {
    const key = 'tw-plus:stale-page';
    const prefix = new URL(scripts, location.href).href;
    let handled = false;
    // The errors of elements do not bubble, but a capturing listener on the window receives them.
    window.addEventListener('error', event => {
        const script = event.target;
        if (handled || !(script instanceof HTMLScriptElement) || !script.src.startsWith(prefix)) return;
        handled = true;
        const splash = document.querySelector<HTMLElement>('.splash-screen');
        const starting = splash ? !splash.hidden : document.readyState === 'loading';
        if (starting && navigator.onLine) {
            // Nothing is open yet. Reloading asks the server for the page again; once a minute, so that a site that
            // is really broken does not reload forever.
            try {
                const now = Date.now();
                if (!(now - Number(sessionStorage.getItem(key)) < 60000)) {
                    sessionStorage.setItem(key, String(now));
                    location.reload();
                    return;
                }
            } catch { /* Without storage, reloading could repeat forever. */ }
        }
        const show = () => {
            const ja = /^ja/i.test(new URLSearchParams(location.search).get('lang') || navigator.language);
            const box = document.createElement('div');
            box.setAttribute('role', 'alert');
            box.style.cssText = 'position:fixed;z-index:2147483647;inset:auto 16px 16px;margin:auto;max-width:480px;box-sizing:border-box;' +
                'padding:16px;border:1px solid #9bb1cc;border-radius:8px;background:#fff;color:#233853;' +
                'font:14px/1.6 system-ui,sans-serif;text-align:start;box-shadow:0 4px 16px #0005';
            const message = document.createElement('p');
            message.style.margin = '0 0 12px';
            if (starting) message.textContent = ja ? 'ページを読み込めませんでした。通信の状態を確かめ、しばらくしてから読み込み直してください。' :
                'The page could not be loaded. Check your connection, wait a moment, and reload.';
            else if (editable) message.textContent = ja ? '一部の機能を読み込めませんでした。エディターが新しい版に変わった可能性があります。作品を保存してから、ページを読み込み直してください。' :
                'A feature could not be loaded. The editor may have been updated. Save your project, then reload the page.';
            else message.textContent = ja ? '一部の機能を読み込めませんでした。ページを読み込み直してください。' : 'A feature could not be loaded. Reload the page.';
            const button = (label: string, action: () => void) => {
                const node = document.createElement('button');
                node.type = 'button';
                node.textContent = label;
                node.style.cssText = 'margin-inline-end:8px;padding:6px 14px;border:1px solid #4d6078;border-radius:4px;background:#fff;color:inherit;font:inherit;cursor:pointer';
                node.onclick = action;
                return node;
            };
            box.append(message, button(ja ? '読み込み直す' : 'Reload', () => location.reload()),
                button(ja ? '閉じる' : 'Close', () => box.remove()));
            document.body.append(box);
        };
        if (document.body) show();
        else document.addEventListener('DOMContentLoaded', show, {once: true});
    }, true);
}

/** The code to put into a `<script>` in the head of the page, before the scripts of the build. */
export function stalePageScript({scripts, editable = false}: StalePageOptions) {
    return `(${guard})(${JSON.stringify(scripts)}, ${editable});`.replace(/<(?=[/!]|script)/gi, '\\x3c');
}
