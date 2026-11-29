import type {DockviewApi, DockviewGroupPanel, IDockviewPanel} from 'dockview';

/** Expands existing panels without replacing their editor DOM or their saved split layout. */
export function createPanelDisplay(root: HTMLElement, dockview: DockviewApi, resize: () => void) {
    const document = root.ownerDocument;
    let ownsFullscreen = false;
    let requestingFullscreen = false;
    let keepMaximized = false;
    let disposed = false;
    const fullscreen = () => document.fullscreenElement === root;
    const maximized = (group: DockviewGroupPanel) => root.hasAttribute('data-panel-maximized') && group.api.isMaximized();
    const panelInGrid = (id: string) => {
        const panel = dockview.getPanel(id);
        return panel?.api.location.type === 'grid' ? panel : undefined;
    };

    function maximize(panel: IDockviewPanel) {
        if (maximized(panel.api.group)) return;
        dockview.exitMaximizedGroup();
        panel.api.setActive();
        // Resize the normal grid first so Dockview remembers the split proportions at this size.
        root.setAttribute('data-panel-maximized', '');
        dockview.layout(root.clientWidth, root.clientHeight);
        panel.api.maximize();
    }

    const changed = dockview.onDidMaximizedGroupChange(({isMaximized}) => {
        if (!isMaximized) {
            root.removeAttribute('data-panel-maximized');
            // Removing or moving the expanded group must not leave an empty fullscreen surface.
            if (fullscreen()) void document.exitFullscreen().catch(() => undefined);
        }
        resize();
    });

    function fullscreenChanged() {
        if (fullscreen()) {
            ownsFullscreen = true;
            requestingFullscreen = false;
        } else if (ownsFullscreen) {
            ownsFullscreen = false;
            if (!keepMaximized) dockview.exitMaximizedGroup();
            keepMaximized = false;
        }
        resize();
    }
    document.addEventListener('fullscreenchange', fullscreenChanged);

    return {
        fullscreen,
        maximized,
        canMaximize: (group: DockviewGroupPanel) => !fullscreen() && !requestingFullscreen &&
            group.api.location.type === 'grid' && Boolean(group.activePanel),
        canFullscreen: (group: DockviewGroupPanel) => fullscreen() || !requestingFullscreen &&
            !document.fullscreenElement && Boolean(document.fullscreenEnabled && root.requestFullscreen) &&
            group.api.location.type === 'grid' && Boolean(group.activePanel),
        toggleMaximize(id: string) {
            const panel = panelInGrid(id);
            if (!panel || fullscreen() || requestingFullscreen) return;
            if (maximized(panel.api.group)) panel.api.exitMaximized();
            else maximize(panel);
        },
        toggleFullscreen(id: string) {
            if (fullscreen()) {
                // The explicit return command always returns to the tab strip. Escape keeps a prior maximization.
                keepMaximized = false;
                void document.exitFullscreen().catch(() => undefined);
                return;
            }
            const panel = panelInGrid(id);
            if (!panel || requestingFullscreen || document.fullscreenElement ||
                !document.fullscreenEnabled || !root.requestFullscreen) return;
            keepMaximized = maximized(panel.api.group);
            requestingFullscreen = true;
            maximize(panel);
            void root.requestFullscreen().catch(() => {
                requestingFullscreen = false;
                if (!disposed && !keepMaximized) dockview.exitMaximizedGroup();
                keepMaximized = false;
            });
        },
        dispose() {
            disposed = true;
            changed.dispose();
            document.removeEventListener('fullscreenchange', fullscreenChanged);
            if (fullscreen()) void document.exitFullscreen().catch(() => undefined);
            root.removeAttribute('data-panel-maximized');
        }
    };
}
