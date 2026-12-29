// SPDX-License-Identifier: MPL-2.0
/** Content over the whole screen, for a screen that has no room for a tab beside the code. */

/**
 * The width of the screen. The page is laid out at least 1024 px wide, and on a phone `innerWidth` is that width
 * rather than the part in view.
 */
export const screenWidth = (doc: Document) => {
    const {innerWidth} = doc.defaultView!;
    return Math.min(innerWidth, doc.documentElement.clientWidth || innerWidth);
};

/** The least height of the content. */
const leastHeight = 480;

export interface ScreenSheet {
    title: string;
    closeLabel: string;
    /** What gets the focus back when the sheet closes. */
    opener?: HTMLElement;
    mount(element: HTMLElement, close: () => void): {dispose(): void};
}

/** Returns what closes the sheet. */
export function openScreenSheet(doc: Document, {title, closeLabel, opener, mount}: ScreenSheet): () => void {
    const view = doc.defaultView!;
    const sheet = doc.createElement('section');
    sheet.dataset.screenSheet = '';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', title);
    // Over the menu bar, and under the dialogs of the GUI, such as the question whether an extension may run.
    sheet.style.cssText = 'color-scheme:var(--color-scheme,light);position:fixed;z-index:505;display:flex;flex-direction:column;' +
        'background:light-dark(white,var(--ui-white,#111));color:light-dark(#233853,var(--text-primary,#eee));font:14px system-ui';
    const bar = doc.createElement('div');
    bar.style.cssText = 'flex:none;display:flex;align-items:center;gap:8px;padding:4px 4px 4px 16px;' +
        'background:light-dark(#edf3fa,var(--ui-tertiary,#2e2e2e))';
    const heading = doc.createElement('strong');
    heading.textContent = title;
    heading.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = closeLabel;
    button.style.cssText = 'flex:none;min-height:44px;padding:0 16px;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer';
    const body = doc.createElement('div');
    body.style.cssText = 'isolation:isolate;flex:1;min-height:0;overflow:auto';
    // A phone on its side, or with its keyboard shown, is too low for the whole content, which then scrolls.
    const slot = doc.createElement('div');
    slot.style.cssText = `position:relative;display:flex;flex-direction:column;height:max(100%,${leastHeight}px)`;
    body.append(slot);
    bar.append(heading, button);
    sheet.append(bar, body);

    // Follows the part of the page in view: the user can pan the wider page, and the on-screen keyboard makes it lower.
    const seen = view.visualViewport;
    const fit = () => {
        const {style} = sheet;
        // Zoomed in, it keeps the size of the screen, so that zooming makes its content larger. Turning a phone may zoom.
        if (seen && seen.scale > 1.01) {
            style.width = screenWidth(doc) + 'px';
            style.height = Math.min(view.innerHeight, doc.documentElement.clientHeight || view.innerHeight) + 'px';
            return;
        }
        style.left = (seen?.offsetLeft ?? 0) + 'px';
        style.top = (seen?.offsetTop ?? 0) + 'px';
        style.width = (seen?.width ?? screenWidth(doc)) + 'px';
        style.height = (seen?.height ?? view.innerHeight) + 'px';
    };
    let open = true;
    let content: {dispose(): void} | undefined;
    const close = () => {
        if (!open) return;
        open = false;
        view.removeEventListener('resize', fit);
        seen?.removeEventListener('resize', fit);
        seen?.removeEventListener('scroll', fit);
        content?.dispose();
        sheet.remove();
        if (opener?.isConnected) opener.focus({preventScroll: true});
    };
    button.onclick = close;
    fit();
    view.addEventListener('resize', fit);
    seen?.addEventListener('resize', fit);
    seen?.addEventListener('scroll', fit);
    doc.body.append(sheet);
    content = mount(slot, close);
    // It may have closed at once, when what it was to show is gone.
    if (!open) content.dispose();
    else button.focus({preventScroll: true});
    return close;
}
