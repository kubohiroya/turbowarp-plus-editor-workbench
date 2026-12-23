// SPDX-License-Identifier: MPL-2.0
/** While a project runs, the green flag starts it over; this shows that on the host's own button. */

interface RunningThread {
    updateMonitor?: boolean;
}
export interface RestartIndicatorRuntime {
    threads: readonly RunningThread[];
    on (event: string, listener: () => void): unknown;
    off (event: string, listener: () => void): unknown;
}

const icon = "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 17.5 17.5%22%3E%3Cg fill=%22none%22 stroke-linecap=%22round%22 stroke-linejoin=%22round%22%3E%3Cg stroke=%22%2345993d%22 stroke-width=%223.6%22%3E%3Cpath d=%22M14.6 10.2A6.1 6.1 0 1 1 12.6 4.1%22/%3E%3Cpath fill=%22%2345993d%22 stroke-width=%221.8%22 d=%22M14.9 1.7v5h-5z%22/%3E%3C/g%3E%3Cg stroke=%22%234cbf56%22%3E%3Cpath stroke-width=%222%22 d=%22M14.6 10.2A6.1 6.1 0 1 1 12.6 4.1%22/%3E%3Cpath fill=%22%234cbf56%22 stroke-width=%22.5%22 d=%22M14.9 1.7v5h-5z%22/%3E%3C/g%3E%3C/g%3E%3C/svg%3E";
/** Scripts that finish sooner than this would only make the icon flicker. */
const delay = 200;

/**
 * The host keeps the element, its click handler and its active state. Only the picture and the
 * tooltip change, and both return to what the host had set.
 */
export const attachRestartIndicator = (
    button: HTMLImageElement, {runtime, locale}: {runtime: RestartIndicatorRuntime; locale: string}
) => {
    const label = /^ja(?:-|$)/i.test(locale) ? '最初からやり直す' : 'Restart';
    let timer: ReturnType<typeof setTimeout> | undefined;
    let original: {src: string; title: string} | undefined;
    const show = () => {
        original = {src: button.src, title: button.title};
        button.src = icon;
        button.title = label;
    };
    const hide = () => {
        clearTimeout(timer);
        if (!original) return;
        // The host may have redrawn the button meanwhile; its newer values win.
        if (button.src === icon) button.src = original.src;
        if (button.title === label) button.title = original.title;
        original = undefined;
    };
    const start = () => {
        if (original) return;
        clearTimeout(timer);
        timer = setTimeout(show, delay);
    };
    runtime.on('PROJECT_RUN_START', start);
    runtime.on('PROJECT_RUN_STOP', hide);
    // Entering full screen creates the button again while the project keeps running.
    if (runtime.threads.some(thread => !thread.updateMonitor)) start();
    return () => {
        runtime.off('PROJECT_RUN_START', start);
        runtime.off('PROJECT_RUN_STOP', hide);
        hide();
    };
};
