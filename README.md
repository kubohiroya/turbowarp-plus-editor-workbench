# TurboWarp Plus Editor Workbench

English | [日本語](README.ja.md)

Pair-working roles, the representative and the timeline are owned by the independent `@kubohiroya/turbowarp-plus-editor-pair-programming` package. This package's project-folder integration hands that package the connection points for saving, Git operations, per-account authentication and history. Implementation is tracked in [Editor #883](https://github.com/kubohiroya/turbowarp-plus-editor/issues/883).

The workbench of TurboWarp Plus Editor: the resizable layout, the Plus standard layout, the Dockview sprite tabs and workspace, the stage surface, the debugger tab and the file menu. The panes inside a sprite tab come from `@kubohiroya/turbowarp-plus-editor-sprite-panes`, the in-page windows from `@kubohiroya/turbowarp-plus-editor-windows`, and project data from `@kubohiroya/turbowarp-plus-editor-project-model`.

This package was published as `@kubohiroya/turbowarp-plus-editor-layout` up to 0.3.0.

## Layout preference

The first item in the upper-left Plus menu, **Enable new layout**, switches between the Scratch-derived layout and the Plus layout after a confirmation dialog explains what enabling or disabling does; nothing changes unless the person presses **Enable** or **Disable**. The Plus menu icon is shown in color while the new layout is on and in grayscale while it is off. **About TurboWarp Plus Editor** sits below the divider, above the source code link, with the Editor icon. It defaults to off. The choice is saved separately from projects and workspace layouts in localStorage under `twPlusNewLayoutEnabled` (`1` or `0`). Denied storage still allows switching for the current session.

Create one `createLayoutPreference({search})` from `layout-preference`, pass it to the information menu as `layoutPreference`, and use `useLayoutPreference` to supply `StandardLayout.enabled`. Keep both layouts' GUI hooks registered. Pass the same value as the third argument of `useDockviewStage` so the stage canvas stays mounted while the native tabs and Dockview alternate. Explicit `twPlusStandardLayout=0/1` startup parameters override storage; selecting the menu item updates that parameter too.

Run the build, `test/layout-preference.test.ts`, `test/project-info-menu-host-ports.test.ts` and `test/layout-preference.browser.ts`. For the pinned GUI integration, set `TW_PLUS_LAYOUT_EDITOR_URL` to the local build and run `test/layout-preference-editor.browser.ts`. All browser checks are headless. Pending edits in detached views are collected first; dirty file tabs prevent switching back until saved or closed. Uncheck the item to return to the old layout; revert the host connection and dependency pin to roll back the implementation while keeping project and workspace data.

## Project catalog

**Create New Project…** at the top of the catalog goes to the same creation flow as the File menu, even when nothing is registered. The host passes the creation callback it receives from the menu as the fourth argument of `projectCatalog`. The catalog closes first and then the creation dialog opens, reusing the existing handling for choosing the destination and confirming unsaved changes.

The `project-catalog`, `project-catalog-dialog`, `project-catalog-host` exports and `project-catalog.css` provide one catalog for SB3 files, device folders, browser storage and remote Git worktrees. The Editor supplies file handles, location subscriptions, folder operations and the remote opener through `createProjectTools`, `bindProjectCatalogFolder` and the successful-upload callback `projectFileOpened`.

The catalog uses the `twPlusProjectCatalog` IndexedDB database and matches resources by handle or browser ID. Names never identify resources, and different worktrees of one remote remain separate. Existing browser projects and handles from workspace history are imported without restoring forgotten entries. Sorting persists; only successful opens update usage times. Forgetting an entry never deletes its data.

Project-title changes open and save the project through its existing metadata and save services. Storage renaming is separate, with an optional shared name; native file renames retain `.sb3`. Unsupported operations explain why they are unavailable. Each completed rename is recorded independently, including when a later step fails. Deleting saved data requires confirmation and refuses the currently open resource. Deleting a repository on GitHub is not offered; repository renaming depends on Editor issue #681.

Run `npm run build`, the catalog/workspace/file-menu unit tests, and `node --test test/project-catalog.browser.ts` for focused validation. Roll back the host connection and dependency updates to restore the individual menus, keeping the catalog and saved data intact.

## Resizable layout

Resize the divider between the editor and the stage column, or the divider between the stage and the target pane, within a single document. The host passes its React instance to `createLayout(React)` and connects the dividers, styles, and display dimensions provided by the `render` callback to its existing components. The host supplies a storage provider and key, and this package saves and restores the layout settings.

Drag a divider or use the arrow keys, Home, or End to move it. Press Enter or double-click to reset that divider to its default position.

## Editor layout sizing

| Divider | Minimum sizes |
| --- | --- |
| Editor / stage column | Editor 500 px, stage column 350 px |
| Stage / target pane | Stage 135 px, target pane 175 px |

Dividers are 8 px wide. Each split is constrained by the minimum size of its panes. If the available space is too small to satisfy both minimums, the editor falls back to its usual sizing. The split resumes at the saved ratio when the available space grows. The sprite properties and list stay together in the sprite selector, and the backpack remains a collapsible tray. The menu bar sits outside the split area.

Dividers are enabled by default in the Scratch layout. Selecting a stage size preset resets the split to that preset. Layout settings are stored separately from projects and SB3 files. To disable the dividers, add `twPlusSplitter=0` to the Web launch URL or start Desktop with `TW_PLUS_DESKTOP_SPLITTER=0`.

## Plus standard layout

`createStandardLayout(React, {styles, targetStyles, context})` handles the selected layout, stage visibility and measurement, and the sprite list. Pass `editor.css` and `targets.css` as class-name maps. The host provides startup settings, storage, window controls, and the callback and mount point for the palette. Pass an optional `LayoutMenu` component to the factory to customize the layout menu. The stage keeps the same mount point while hidden.

Use `/example/?standard=1` in the test host to try the Plus layout. Use `standard=0` to try the startup fallback to the Scratch layout.

The Editor pins this package from npm.

## Left drawer views

In the Plus standard layout, the left drawer shows the sprite list and backdrop. A host can add more contents by passing `drawerViews` to `StandardLayout`:

```js
<StandardLayout {...props} storage={localStorage} storageKey="twPlusEditorLayout" drawerViews={{
    views: [
        {id: 'project', render: ({locale}) => <ProjectExplorer locale={locale} />, tools: ({locale}) => <ExplorerTools />},
        {id: 'git-history', label: 'Git history', icon: <HistoryIcon />, render: () => <GitHistory />}
    ],
    agents: {renderMenu: ({locale, close}) => <div role="menu">…</div>}
}} />
```

- The top of the drawer then shows one row of icon-only buttons (it wraps only when the drawer is too narrow) (`role="toolbar"`, "Drawer views"): 1 Sprites, 2 Project folder, 3 Git history and 4 AI agents. Each has `aria-label` and `title` in Japanese or English. A button is shown only for what the host supplies; the sprite list is always first.
- Buttons 1–3 switch the content and mark the selected one with `aria-pressed`. Arrow keys move between the buttons with one tab stop (left and right wrap around, Home and End go to the ends); Enter and Space activate.
- `id` is `project` or `git-history`; unknown and repeated ids are ignored. `label` and `icon` default to the package's names and 16 px `currentColor` icons. `render` is called only while the view is selected. `tools` is shown where the sprite list shows its search, pin and undock buttons. Search and undock appear only while the sprite list is selected; the pin button, which pins the drawer itself, stays in every view. The GUI's target pane stays mounted, hidden, while another view is shown.
- Button 4 is a menu button (`aria-haspopup="menu"`, `aria-expanded`). `renderMenu` renders the menu content, normally one `role="menu"` element with `menuitem` children. The first item gets focus when the menu opens. Escape, a press outside or `close()` closes it and returns focus to the button. The menu does not change the drawer's content.
- The selected view is saved in `storage` under `<storageKey>.drawer` (`{"version": 1, "view": "project"}`), next to the split layout. A saved view the host does not supply falls back to the sprite list and comes back when the host supplies it again.
- Without `drawerViews`, or with no supported views and no `agents`, the drawer is unchanged: no bar and no extra element around the sprite list. Supply the views from startup; adding the first one later remounts the GUI's target pane once.

Use `/example/?standard=1&drawer=1&lang=ja` in the test host to try the bar with sample views and the package's AI agent menu.

### AI agent menu and settings

`@kubohiroya/turbowarp-plus-editor-workbench/ai-agents` supplies the menu for button 4 and its settings dialog:

```tsx
import styles from '@kubohiroya/turbowarp-plus-editor-workbench/editor.css';
import {createAiAgents} from '@kubohiroya/turbowarp-plus-editor-workbench/ai-agents';

const aiAgents = createAiAgents(React, {styles});
<StandardLayout {...props} drawerViews={{views, agents: aiAgents.drawerMenu}} />
// Anywhere else, for example a settings menu entry with aiAgents.settingsIcon():
aiAgents.openSettings({locale, returnFocus: trigger});
```

- A Desktop host can pass a `DesktopAiAgentsPort` to `createAiAgents(React, {styles, desktop})`. The host owns native app selection, confirmations and persistence. The menu and test launch pass only the saved entry's ID. Saving web settings preserves entries with unknown target kinds.
- The menu lists the turned-on services, each with an icon and its name, then a separator and "AI agent settings…". Without turned-on services it shows only that item and a short hint. Arrow keys, Home and End move between the items. Choosing a service opens its address with `window.open(url, '_blank', 'noopener,noreferrer')`.
- The presets are ChatGPT (`https://chatgpt.com/`) and Claude (`https://claude.ai/new`). Each can be turned off, and its address replaced by a deep link such as a previous conversation; an empty address means the default. The user can add and remove services of their own (name and address). Only `https:` addresses are accepted; anything else shows an error under the field. The icons are generic: a chat bubble with an initial for a preset, a globe for the user's own service. No service logos are used.
- The dialog is plain DOM in the shared modal frame of `@kubohiroya/turbowarp-plus-editor-windows`, so it can be opened without React (`openAgentSettingsDialog`). It focuses its first field, closes on the ×, Escape or Cancel without saving, and returns focus to `returnFocus` or to the element focused before.
- The settings are saved in `localStorage` under `twPlusAiAgents` as `{"version": 1, "services": [...]}`. Each service has a `target` of `kind: "url"`; other kinds are left for later and ignored for now. Missing, broken or invalid data falls back entry by entry to the presets.

## Screen shown when every tab is closed

Pass `welcomeBrand: {logo, version}` to `createEditorTabLayout`, `useSpriteTabs` or `mountSpriteTabs`, with the Editor's logo URL and the actual build version. When every tab is closed, the logo, product name, version, copyright, license and the official site URL are gathered in the center, with **Open Stage** or **Open Sprite** below them. The button opens the editing tab of the currently selected target. The display follows the Editor's light/dark theme and scrolls on narrow screens.

Verify with `npm run build` and `node --test test/workspace-welcome.test.ts test/sprite-tabs.test.ts test/workspace-welcome.browser.ts`. To roll back, return the Editor's product-information wiring and the Workbench pin to their earlier versions.

## Maximizing and full-screening a panel

In the layout menu at the right end of each tab strip, **Open Panel Maximized** fills the editor, and **Open Panel Full Screen** uses the browser's Fullscreen API to fill the whole OS screen. Both are available by default and sit above **Open Panel in a Separate Window**. Double-clicking a tab is a shortcut that selects the tab and makes it full screen; double-clicking again returns it to the tab strip. The close button is not part of the shortcut.

While a panel is shown this way, the menu item becomes **Return Panel to Tab Strip**. A maximized panel can also be made full screen, and if the browser leaves full screen by itself the previous maximized state is kept. An explicit return goes back to the normal tab strip. Where the browser does not offer full screen, only that item is disabled and maximizing stays available. If the full-screen request is refused, the previous display is restored.

Panels and editors are not recreated, so unsaved content and split ratios are kept. Verify with `npm run build` and `node --test test/sprite-tabs.test.ts test/panel-fullscreen.browser.ts`. The browser tests run headless and use no real OS input. To roll back, choose the return menu item, then return the Editor's connection and the Workbench pin to their versions before the introduction; projects and saved layouts are not deleted. Related issue: [Editor #940](https://github.com/kubohiroya/turbowarp-plus-editor/issues/940).

The regression test renders the same `useSpriteTabs` as the product, with an outer element that carries the styles and an inner Dockview mount that carries the display state. When maximizing, the inner element is first widened to the screen dimensions and then the split is maximized, so split ratios do not drift when returning from full screen. It checks, for a horizontal split and a split that includes vertical divisions, that the position, width and height of every split and the unsaved content are kept after five round trips using the menu, double-click and the browser's own exit.

## Saved Dockview layout

`useSpriteTabs` and `mountSpriteTabs` keep the Dockview workspace of each project in IndexedDB when the host passes `workspaceLayout`. The splits, the sprite and section of each tab, the stage and document tabs, the edited tab and the separate windows tabs were in come back the next time that project opens.

```js
workspaceLayout: {
    // The file or folder handle, or the desktop key, of the loaded project. Without one it is known by its name.
    identify: () => ({kind: 'file', name: handle.name, handle}),
    isProjectLoading: () => loading,
    subscribeProject: listener => subscribe(listener)
}
```

- A project is found by `FileSystemHandle.isSameEntry()` for a file or folder (`kind: 'file' | 'directory'`), by `key` for the desktop app (`kind: 'desktop'`), or by its name together with its sprites (`kind: 'anonymous'`). A project found by its handle or key keeps its tabs after its sprites are renamed; tabs of sprites it no longer has are left out. A project found by its name opens with the default layout when its sprites changed.
- Each load of a project reopens the layout of that project. A project keeps one record however often it changes.
- A record is made only once the layout differs from the one the project opened with. Sizes and the selected tab alone do not count.
- The 100 most recently used projects keep their layout; opening a project counts as using it. Older records are removed when a new one is made. A layout over 256 KB is not saved.
- The tab position (top or left) is one preference for every project.
- Without IndexedDB, projects open with the default layout and nothing is saved.
- Saving and restoring finish later than the change, because IndexedDB answers asynchronously. `controller.layoutSettled()` resolves once the loaded project's layout is restored, the tab position is read and every change is written. The workspace element carries the same state as `data-workspace-layout="pending"` or `"settled"`, so a browser test waits for that attribute instead of reading the database until the record appears.
- To forget every layout, delete the `twPlusWorkspaceLayout` database from the browser's developer tools (in Chrome: Application, then IndexedDB), or run `indexedDB.deleteDatabase('twPlusWorkspaceLayout')` in the console.
- Earlier versions kept a single layout in `localStorage` (`twPlusDockviewLayout` and `twPlusDockviewLayout.tabs`). Those keys are removed without being moved.

## Screen state in the SB3

`installProjectScreenState(vm, {Zip})` from `/project-screen-state` keeps the screen of a project inside its SB3, so the project opens the way it was when it was saved, in any browser. The host passes the JSZip constructor it already bundles (`@turbowarp/jszip`), and installs it after the extension loader's bridge.

```js
const screenState = installProjectScreenState(vm, {Zip: JSZip, save: flags.saveWorkspace});
<StandardLayout {...props} screenState={screenState} />
useSpriteTabs({...props, workspaceLayout: {...workspaceLayout, screenState}});
```

- Saving adds the ZIP entry `tw-plus/workspace.json` next to `project.json`: `{"version": 1, "savedAt": <ms>, "slices": {...}}`. Scratch and TurboWarp ignore the entry, so the file stays compatible. Saving it in another editor only drops the entry. `project.json` is not changed.
- Each part of the editor registers a slice under its own key with `register(key, {capture, apply})`. `capture` is called synchronously while saving; `apply` is called once for each loaded project that carries the slice, after the VM finished loading it, or when the slice is registered later. Keys match `^[a-z][a-zA-Z0-9-]{0,63}$`.
- This package registers `drawer` (the selected left drawer view) and `workspace` (the Dockview workspace described under [Saved Dockview layout](#saved-dockview-layout)). The workspace from the file is used when it is newer than the layout this browser kept for the project, or when the browser has none. A layout changed after the file was saved, and reloaded without saving, therefore still wins.
- Each sprite tab also keeps the costume and sound it had selected, by their index in the list. When the host's tab adapter has `serialize(view, snapshot)` and `deserialize(view, value)`, the tab keeps its code area too, such as its scroll position and zoom; `serialize` is called without a snapshot for the tab on screen, and must then read the code area without changing it. The tab on screen is read only while saving the project file, so the layout this browser keeps has the code areas of the other tabs.
- A project that is not saved as an SB3 keeps the same state elsewhere: `serialize()` returns the text a save writes into the ZIP entry, and `prepareLoad(text)` makes the next `loadProject` use that text instead of reading its input. The project folder writes it as `.tw-plus/workspace.json`.
- With `save: false`, saving writes no entry and removes one carried over from the loaded file. Reading stays on, so files saved earlier still open as they were.
- Entries larger than 512 KiB, of another version or of another shape are ignored, and the project opens with its usual screen.

## Menus, project dialogs, stage controls and the backpack window

These moved here from `packages/editor-ui` and `packages/editor-backpack` in turbowarp-plus-editor.

| Import | Contents |
| --- | --- |
| `./project-info-menu` | The project and settings menu, with the project title field and the GUI's display settings the host passes in |
| `./edit-menu` | The Edit menu's workspace commands, restore and the replace shortcut |
| `./code-menu` | The menu bar's Code menu: clean up, rearrange code blocks, rearrange by relationships, the layout view and folding, and deleting blocks not under a hat and unused variables and lists. It takes the commands from the code area (Code Views' `getDockedScriptLayout(vm)`) through `getCode` and draws with the GUI's menu parts (`renderCodeMenu`). "Find Duplicate Code…" opens what `./duplicate-code` connected for `vm.runtime` |
| `./duplicate-code` | Find Duplicate Code: the conditions dialog (match, minimum blocks, scope, and whether results show in the dialog or a tab, remembered for next time), progress, Cancel that keeps what was found, stale results after a change, and the move to each place. The editor tabs mount `DuplicateCodeHost` and connect its opener per project; the search is project-model's `findDuplicateCode`. Styles are in `project-search.css` |
| `./project-file-menu`, `./project-file-dialogs` | The File menu, Create New Project… (in memory, a folder, or a new GitHub repository), Save a Copy of the Project (current, embedded or folder, and a new GitHub repository), save names, the export view and the extension storage form |
| `./project-search` | The project-wide search and replace box (the search itself is in `@kubohiroya/turbowarp-plus-editor-project-model`). Choosing a block result marks the matches in the same sprite in the code area with yellow vertical and horizontal bands and scrollbar ticks, the chosen block stronger (`@kubohiroya/turbowarp-plus-editor-block-guides`). The marks go when the query changes, on Esc, when another result is chosen, or when switching sprites |
| `./project-load-progress`, `./project-load-progress-view`, `./project-size-approval` | Loading progress, and asking before opening a project over the standard size limit |
| `./stage-controls`, `./stage-controls-view` | The stage controls that extensions register, and their view on the menu bar with the debugger and recorder buttons |
| `./busy-cursor`, `./browser-tab-title` | The wait cursor around blocking work, and the browser tab title |
| `./cache-manager` | The "Cache management…" screen: the Title Menu table over the Loader's IndexedDB cache, opened from the project menu's `cacheManager` entry. Given `project` (from the project tools' `cacheManagerProject(vm)`), it embeds selected rows of the open project through its payload host and releases them only after the Editor reports the project saved |
| `./backpack` | The backpack in its own window, with copies between windows through `@kubohiroya/turbowarp-plus-editor-windows` |
| `./edit-menu.css`, `./info-menu.css`, `./project-file-menu.css`, `./project-load-progress.css`, `./project-search.css`, `./stage-controls.css` | Their global stylesheets |

Load those stylesheets as global stylesheets, together with the `styles.css` of `@kubohiroya/turbowarp-plus-editor-windows`, whose dialog frame the dialogs use.

**Dialogs.** Every dialog of this package opens in the shared frame of `@kubohiroya/turbowarp-plus-editor-windows` (`createPlusDialog`, `PlusDialogFrame` and `confirmDialog`), the shape of the GUI's own modal: a header bar with the title and a round × at its end, the body, and the action row at the foot with Cancel on the left and the main action on the right. The × shows no text; its name is the translated "Close". Esc does what the × does, and a click on the backdrop does nothing. The workbench styles only what it puts in the body (`.tw-workbench-dialog` in `project-file-menu.css`); it never restyles the frame. Buttons that lead to another dialog sit in the body (`.tw-workbench-dialog__links`), not in the action row. No dialog uses `window.confirm`, `alert` or `prompt`. The one dialog that cannot be dismissed is the full-size "The project could not be opened" screen (`showProjectLoadFailure`), a terminal result whose actions go back, close the tab or return to the confirmation.

From 0.55.0 the CSS module `./project-dialog.css` is gone. A host stops importing it: `createProjectDialogService` no longer reads `styles` (only `snackbarStyles`), and the `className` option of `approveProjectPayloads` and `confirmLargeProject` is ignored, so a host's class cannot restyle the frame.

The debugger button comes from a GUI add-on. When handing it to `setDebuggerButton`, the host marks the add-on's button with `data-tw-stage-button`, its icon with `data-tw-stage-button-icon` and its content with `data-tw-stage-button-content`; the stylesheet and the keyboard handling use those marks instead of the GUI's class names.

These came from the same author and changed from GPL-3.0 to MPL-2.0 in the move. The provenance audit is in the provenance audit (7b) section of the [migration plan in turbowarp-plus-packages](https://github.com/kubohiroya/turbowarp-plus-packages/blob/main/docs/editor-migration-plan.ja.md). The Mark GitHub and Law icons in the project menu are from GitHub Octicons (MIT); see `NOTICE`.

### Extensions: versions and stored forms

The **Extensions** screen (from the File menu's extension entry, and from **Extensions…** in Project Properties) lists every extension the project uses, including a legacy `data:` extension that has no Plus Manifest, with its stored form, version, source and SHA-256. For each one it can change the version (the latest stable release, an exact version, or an older one) and the stored form (`remote-non-cacheable`, `remote-cacheable`, `embedded-file`, `embedded-data`). Code whose source the project does not record needs a published source (an npm package or a GitHub repository), and the code it resolves to must be the bytes the project holds.

The rules are `@kubohiroya/sb3-toolchain`'s `./project-extensions`, the same functions its `extensions update-sb3` command runs (turbowarp-plus-editor#901). **Check Changes** resolves and verifies without changing the project. **Apply** plans again against the project as it is then, using the versions already resolved, and changes nothing unless the steps are the ones shown. The Loader's authoring controller then loads the result through the usual project load: new code asks for permission again, the project becomes unsaved, and the original is restored if loading fails. Opening another project in the meantime refuses the plan.

### Project search box

The search box in the menu bar (`./project-search`) searches the whole project as you type and opens a results panel under it.

- **Ctrl/Cmd + F** moves focus to the box while it is visible, and **Ctrl + Shift + F** (⇧⌘F on macOS) opens it on the **Replace with** field. Esc closes the panel (and removes the marks in the code area). The Up and Down arrows move through the results, Enter goes to the highlighted one (the first if none is highlighted), and clicking a result shows it while keeping the panel open for replacing.
- **Search in** checkboxes choose what is searched: block names, variable and list names, broadcast names, argument values, extension names, comments, asset names (costumes, backdrops and sounds) and, when the host supplies YAML documents, YAML text. Results are grouped by kind with their counts and show the sprite, and whether the result is read only. 60 results are listed at a time; more appear on scrolling or on pressing Down at the end of the list.
- **Replace selected match** replaces the highlighted result with the text in **Replace with** (**Replace in preview** for YAML text, which stages the change in the YAML preview). It reports when the match is stale, the name is already used, the value is not accepted or the result cannot be replaced.
- From a variable or list, a variable search lists where it is used, with the buttons Read and Write and **Return to all search results**.

### Project Properties and Diagnostics

When the host enables the project tools (`installProjectToolsHost` from `./project-tools`), the File menu gets **Project Properties…** and **Project Diagnostics…**, next to **Project Data Formats…** and **Add Bundle Material to Project…**.

**Project Properties** edits the information that the project itself carries, under the key `turboWarpPlusProject` of the project JSON (`schemaVersion: 1`):

- **Project title** (100 characters), **Description** (a five-row field; a live preview turns `https://` URLs into links), **Author name** and **Contact** (an email address, an `https://` URL or a `mailto:` URL becomes a link in the preview). The browser remembers the last five names and contacts as suggestions, in `localStorage`; only the values you apply are saved in the project.
- **Save name**: the name used for the project's folder or GitHub repository when the title cannot be used (see "Save names" below).
- **SB3 save format**, when the host offers it: Standard Scratch / TurboWarp or TurboWarp Plus. Changing from Plus to Standard asks for confirmation.
- **Project URI**, when the host offers it: an HTTPS URI without credentials or a fragment, recorded in the SB3 the next time the project is saved.
- **Created** and **Last updated** are shown, and kept by the project. A properties version this package does not know is left untouched and cannot be edited.
- Buttons open **Extensions…** and **Project Diagnostics…**. **Apply** takes effect with the next save.

**Project Diagnostics** keeps a log of each attempt to load a project in this page: a selector for the attempt (time, title and state: loading, loaded, failed or cancelled, content verified, execution approved, reviewing execution permission, retrying, rejected), the extensions with their source, execution and SHA-256, and each event with its details. **Copy diagnostics** copies the text of the selected attempt (it offers selectable text when the clipboard is denied).

### File menu: Create New Project… and Save a Copy of the Project…

The File menu starts with **Create New Project…** and its save section has **Save a Copy of the Project…** (the command id stays `save-as`, so its icon and the hosts keep working; the unsaved-changes popup uses the same label). Without `entries.createIn` the first item keeps the label **Create New Project** and calls `entries.create` directly.

**Create New Project…** When the host passes `entries.createIn`, the item opens `openNewProjectDialog(document, locale, options)`, a modal dialog with `renderNewProjectForm(document, locale, options, close)` (a host can show the form in its own dialog and title it with `projectFileDialogTitle('new', locale)`). The dialog chooses where to create the project:

| Choice | Offered when | Request |
| --- | --- | --- |
| In memory (SB3), the default | always | calls `entries.create`, as before (`{destination: 'memory'}` to `createIn` when there is no `create`) |
| Project folder in this browser | `newProject.browserFolders` | `{destination: 'browser', title, saveName}` |
| Project folder on this device | `newProject.deviceFolders` is `true`; with `false` it is shown disabled with the reason used for Open Folder… | `{destination: 'device', title, saveName}` |
| Git remote repository (GitHub) | `newProject.github` (`connectForCreation`, `licenses`) and a place for the working copy | `{destination: 'github', title, saveName, draft, workingCopy: 'browser' \| 'device'}` |

```ts
entries.createIn = (request: NewProjectRequest, signal: AbortSignal) => Promise<'created' | 'cancelled'>;
entries.newProject = {defaultTitle: 'Scratch Project', browserFolders: true, deviceFolders: canPickFolders,
    github: {connectForCreation, licenses}};
```

- A folder or a repository takes the project title (prefilled with `newProject.defaultTitle`) and a save name. A title that is a valid save name is used as is; otherwise the dialog explains the rule inline and asks for a save name, starting from `suggestSaveName(title)`.
- For GitHub the form reuses the repository fields of Save a Copy (owner, repository name, description, topics, license, visibility), connects, shows the review step, and asks where to keep the working copy (the device folder follows the same rule as above). The repository name starts from the save name, and `saveName` in the request is the repository name (`draft.name`).
- `createIn` resolves `created` once the project is open, which closes the dialog, or `cancelled` (for example when the person cancels the folder picker), which keeps it open. A rejection shows the Error's message in the dialog. `signal` aborts when the dialog is dismissed.

**Save names.** The name a project is saved under where its title cannot be used, as a folder or a GitHub repository name, follows the GitHub repository name rule: letters, digits, `-`, `_` and `.`, up to 100 characters, not `.` or `..`, and not ending in `.git`.

- `isValidSaveName(name)` checks the rule (case-insensitively for `.git`).
- `suggestSaveName(title)` returns an ASCII slug of the title (accents removed, lower case, other characters as `-`), or `''` when nothing usable remains, as for a title only in Japanese.
- `askSaveName({document, locale, title, current})` asks for a save name in a modal dialog with the rule, validates as the person types, and resolves the name on OK or `null` on Cancel.

**Save Project with no save target.** Save Project (`save`, Ctrl/⌘+S) is enabled whenever the project can be saved. It overwrites the project's file (`storage.overwrite`) or saves into its folder (`folder.save`); a project with neither, such as a new project in memory, runs the new `entries.saveNew`. The host opens the same `renderSaveAsForm` there (name, SB3 or project folder, Git and GitHub), titled `projectFileDialogTitle('save', locale)` ("Save Project"), and the result **becomes the save target**: for an SB3, `saveProjectAs(..., {mode: 'save', unchanged})` calls `storage.finish(handle, title, unchanged)`, where the host sets the file handle and title and marks the project saved as before; for a folder or a new GitHub repository the host opens and attaches it, as the old Save As did. Pass the same action as the third argument of `projectSaveShortcut(storage, folder, saveNew)`; passing Save a Copy there would leave such a project copying forever.

**Save a Copy of the Project… (breaking for hosts).** Saving a copy writes a copy and leaves the project where it is: its title, file handle, folder and unsaved changes stay. `saveProjectAs` in its default `mode: 'copy'` never calls `storage.finish`; after writing it runs `committed()` and then the new optional `storage.copied(handle, title)`, where the host only ends its save indicator. Title the dialog with `projectFileDialogTitle('save-as', locale)` ("Save a Copy of the Project").

Which path attaches:

| Path | Becomes the save target | Hooks |
| --- | --- | --- |
| Save Project, with a target | stays the same target | `storage.overwrite` / `folder.save` |
| Save Project, no target (`entries.saveNew`) | yes: the new file, folder or repository | `saveProjectAs({mode: 'save'})` → `storage.finish`; the host attaches a folder or repository |
| Save a Copy of the Project… (`entries.saveAs`) | never | `saveProjectAs()` (copy) → `storage.copied`; the host does not attach a folder or repository |

A host that wired the old Save As must, for the copy path, stop:

1. calling `detachFolder()` in `committed()` (the project keeps its project folder);
2. setting the file handle and the project title after the copy (`onSetFileHandle(handle)` and `onSetProjectTitle(title)` in its `storage.finish`, which the copy no longer calls); implement `storage.copied` instead, which may show the save-success alert;
3. marking the project as saved (`finishedSaving()`/`onProjectUnchanged()`), and committing the project properties' deferred save receipt (`commitMetadata()`) or the embedded-payload commit (`embed()`) as if the project itself had been saved;
4. opening or attaching the new folder after a folder copy (`createFolder`), or after a new GitHub repository is set up from the copy dialog, unless the person chooses to open it.

and wire `entries.saveNew` (and the third argument of `projectSaveShortcut`) to the old Save As behaviour with `mode: 'save'`, keeping all of the above there.

**Wiring Create New Project… (`@kubohiroya/turbowarp-plus-editor-workbench/new-project`).** `createNewProjectHandler(host)` returns `{createIn, newProject}` to pass as `entries.createIn` and `entries.newProject`. It owns the order of the steps, the GitHub setup and its messages; the host supplies only what depends on the GUI and its storage:

```ts
const {createIn, newProject} = createNewProjectHandler({
    locale, defaultTitle, browserFolders, deviceFolders,
    create,                                   // the GUI's own Create New Project (in memory)
    openDefaultProject: signal => ...,        // create(), wait until the default project is shown and its title reset;
                                              // false when the person kept the current project
    nameProject: (title, saveName) => ...,   // properties.apply({title, saveName}) in one step
    pickDeviceFolder: () => ...,              // an empty folder on the device, or null
    createFolder: (destination, title, signal) => ...,  // 'browser' or the picked folder; opens it
    repositoryCreation,                       // {connect, licenses, list, advance, open, start(draft, serialize, current, signal, target)}
    serialize: title => ...,                  // the project folder snapshot for the first commit
    trackProject: () => () => stillTheSameProject(),
    markSaved, notify: text => showNotice(document, text, {locale})
});
```

- The device folder is picked first, while the click still allows the picker; a cancelled picker, a kept project (`openDefaultProject` resolves `false`) or a folder that was not made resolves `cancelled`.
- A folder or repository project starts from the default project, named with `nameProject(title, saveName)`.
- For GitHub, a stopped setup of the same owner and name (case-insensitively, from `list()`) is resumed instead of starting another. Otherwise `start` creates the working copy (`'browser'` or the picked folder); a falsy result cancels and any other result goes on to `advance`, and `advance` runs until the `open` phase (it gives up after nine steps, or when `unknown` repeats); the device code is shown with `notify`; `markSaved` runs before `open` for a fresh project so opening asks nothing. `popupBlocked`, `nameConflict` and other coded failures become localized messages that the dialog shows.

**Project title commits (`@kubohiroya/turbowarp-plus-editor-workbench/project-title`).** `followProjectTitleCommits(document, {readTitle, onCommit})` watches the menu bar's title field (`projectTitleFieldClassName`) and calls `onCommit(title)` once per edit the person commits, on Enter (not while an IME is composing) or when the field loses focus; titles set by loading or the properties, and unchanged titles, are not reported. It returns a function that stops watching. `reflectProjectTitle({document, locale, title, saveName, location, gitBound, renameBrowserFolder, repository, openUrl, renameDeviceFolder, reopenDeviceFolder, setSaveName, notify, current})` then reflects the title. The repository and the device folder take the save name: the title when it is a valid save name, otherwise `saveName` (asked for when missing):

| Project | Result |
| --- | --- |
| `location: 'browser'` (a folder in the browser's storage) | `renameBrowserFolder(title)` (failures ignored) |
| title not a valid save name, no `saveName`, saved in a folder or repository | `askSaveName`, then `setSaveName(name)` on OK |
| `gitBound: true` with `repository` and `openUrl` | `repository()` gives the repository's name, its GitHub settings page and `follow(name)`. When the name differs, a notice asks the person to rename it under Repository name on GitHub, with the buttons “Open GitHub settings” (`openUrl(settingsUrl)`, keeps the notice) and “Done”. “Done” runs `follow(name)`, which checks that GitHub has the name and rewrites `origin` and the connection ([Editor #681](https://github.com/kubohiroya/turbowarp-plus-editor/issues/681)); the notice is shown again while GitHub does not have the name. The GitHub App needs no Administration permission. Dismissing the notice leaves the repository alone; a notice says the other outcomes (followed, not an admin, no write connection, `origin` not rewritten) |
| `gitBound: true` without them | notice: the Git repository keeps its name |
| `location: 'device'` with `renameDeviceFolder` (Desktop) | after the repository, `renameDeviceFolder(name)`; when renamed, the notice has a button that runs `reopenDeviceFolder()`, because the old folder handle no longer resolves. Unsaved changes, a cancel, another folder or a taken name keep the name, with a notice |
| `location: 'device'` without it | notice: the folder on the device keeps its name |
| `location: 'none'` and not Git-bound, or an empty title | nothing |

`current()` is checked after each wait, so a title committed just before another project opened changes nothing. A host wires it as:

```ts
const stop = followProjectTitleCommits(document, {readTitle: () => store.getState().scratchGui.projectTitle,
    onCommit: title => void reflectProjectTitle({document, locale, title, saveName: projectSaveName(), location, gitBound,
        renameBrowserFolder: title => browserStorage.rename(entry.id, title), setSaveName, notify, current}).catch(() => {})});
```

**Notices (`@kubohiroya/turbowarp-plus-editor-workbench/project-notice`).** `showNotice(document, text, {locale, timeout = 12000, action, onDismiss})` shows a snackbar at the bottom of the window (`role="status"`, `data-testid="project-notice-snackbar"`) with an X dismiss button named “Dismiss” (localized in other languages). It hides itself after `timeout` unless focus is inside it, replaces the notice already shown in that document, and returns a function that removes it. `action` (`{label, run, keepOpen?}`, or an array of them) adds text buttons (`.tw-project-notice-action`) that run it and remove the notice, unless `keepOpen`; such a notice does not time out. `onDismiss` is called when the notice goes away without one of its actions: dismissed, timed out or replaced. Its styles are in `project-file-menu.css` (`.tw-project-notice`).

## Verification

Run `npm test` to verify split sizing, aspect ratios, and settings persistence. Run `npm run test:browser` to test the standalone host. To open the test host manually, run `npm install` and `python3 -m http.server` in this directory, then open `/example/`.

From the Editor root, build the GUI pinned in `site/source.json` with `npm run build:pages`, then run `E2E_GUI_ROOT=/absolute/gui-checkout E2E_PATH_PREFIX=/turbowarp-plus-editor/ node --test test/editor-layout.browser.ts`. To verify the GUI on its own, set `E2E_LAYOUT_BARE_BUILD` to the directory where the same GUI was built without the host integration.

## Separate stage window

`attachStageInput` manages input subscriptions and cleanup using the separate window's document and canvas provided by the host. Pointer handling and drag cleanup use the host's callbacks.

With a Japanese, Chinese or Korean IME on, the browser reports the key the IME took as `Process` (or as the kana the IME would type), which the VM ignores. `attachStageInput` recovers the key from `event.code`, and `installImeKeyInput(document)` from `/turbowarp-plus-editor-workbench/ime-key` does the same for the main document by correcting `key` and `keyCode` in the capture phase, before the stage reads them. Events aimed at text fields keep what the IME reported.

The panes inside a sprite editing tab (assets and variables, messages, the properties form and the section toolbar) now live in `@kubohiroya/turbowarp-plus-editor-sprite-panes`; this package arranges them into tabs and splits. The window components, which came from the source of the previous release archive at `b0390c3`, now live in `@kubohiroya/turbowarp-plus-editor-windows`. The extraction kept the upstream Scratch GUI implementation in its original repository, so the library carries no GPL code and imports no GPL module. It is licensed MPL-2.0, which the GPL-3.0 Editor can still bundle because MPL-2.0 treats the GPL as a Secondary License. The source files carry no “Incompatible With Secondary Licenses” notice, and must not: that notice would make the package unusable in the Editor.

In a sprite's "Calls" view, the buttons that switch the graph direction (LR / TD) and the display of functions and messages sit at the bottom of the vertical toolbar. The direction and display choices are managed per view, and changing them does not affect another view created by splitting. When the host draws the toolbar with `renderToolbar`, pass the `actions.sectionControls` it receives to the `sectionControls` of `SpriteEditorToolbar`. A script chosen in the graph is opened with `openRelationScript`, and the host moves to the target sprite and block.

From the block menu of Free layout, `createEditorTabLayout` opens the script containing the target in a separate editing view on the right. The item that opens the list switches the left side to Hats and functions, and the item that opens the call graph switches it to the graph, placing the target in the center.

To focus a target script in the center from an external menu, update `selectedScript` to `{targetId, id}` and attach a `focusRequest` number that differs each time. Pass the same request to `SpriteFunctionPane` of the target pane; moving and highlighting in the relation graph is done by the package that owns the graph. To roll back, stop passing `focusRequest`.

When the code pane's adapter has `relations`, Free layout also gets the same two function/message buttons at the bottom of its vertical toolbar. The code pane owns the display state and reflects it in rendering through `getVisibility(paneId)`, `setVisibility(paneId, value)` and `subscribe(listener)`. Functions only, messages only, both, or neither can be chosen, and the settings of other split panes and of the call graph panel are unchanged. Both are shown by default. Without this connection in the adapter, the buttons are not added. To roll back, return the pinned dependencies on workbench and code-views to the versions before the introduction and rebuild.

## Run view menu

`createStageDisplayMenu` from `./stage-display-menu` builds the ▼ menu of the run view button on the menu bar: the placement, the size presets, full screen and the separate window. Another package can add its own items, such as one that opens its own view, by passing `menuItems(locale)`. The items follow the menu's own after a separator, in the menu's language, and only in the editor: the menu of a separate window and the full screen menu keep their own items. The workbench does not know what the items do.

The run view launcher on the menu bar (`StageLauncher`, with the button that opens the run view and its ▼ menu of placements) takes the same `menuItems(locale)` in its options. While the run view is shown its placements are disabled; with added items the ▼ menu stays open to those items instead of being disabled as a whole. In full screen it stays disabled.

## Debugger tab

`attachDebuggerPanel(debugger, {document, vm})` opens the debugger add-on's window as a Dockview tab. The host passes the add-on's window element, the add-on's own visibility setter, and a function returning the GUI's language. While the workspace takes panels the debugger opens as a "Debugger" tab, and closing either the tab or the debugger closes the other. Otherwise it stays the floating window it was. The tab is transient and is left out of the saved layout.

`debugger-panel.css` restyles the add-on's own class names, so the host loads it as a global stylesheet. In the tab and the floating window alike it replaces the add-on's fixed teal with the GUI's theme variables.

## Breakpoints without breakpoint blocks

`attachBreakpointMenu({vm, getBlockly, getLocale})` adds "Add Breakpoint to This Block" and "Remove Breakpoint from This Block" to the context menu of a command block in the code area (with `_twPlusMenuRole: 'breakpoint'`, added before the GUI's add-ons order the menu), and marks the blocks of the sprite being edited with a red outline and a red dot on their left (the rules are in `debugger-panel.css`). `getBreakpoints(vm)` returns the marks of one VM. A mark lives in the editing session and is never written to the project; a project load clears it.

The project stops right before a marked block runs, through the debugger add-on's own pause, so the add-on's Threads tab, Step and Continue work as they do for its breakpoint block. Without the add-on the menu item is not offered.

The VM is not changed. While at least one mark exists, `runtime.getOpcodeFunction`, `runtime._pushThread` and `runtime._restartThread` are wrapped, and they are restored when the last mark goes:

- When a thread arrives at a marked block, the first function the block runs pauses instead, and the frame waits the way it waits for a reporter. Continuing runs the block from its start. A block that waits in place, or a loop that comes back to its head, stops only on arrival.
- Compiled scripts run no per-block functions, so a script that starts in a sprite with a mark (clones included) is not compiled. Sprites without a mark compile as before. A script that was already running compiled keeps running until it starts again, and the menu item says so.

## Local verification with the Editor

For the 11 Editor integration cases that require explicit URLs, see the [headless preview instructions](https://github.com/kubohiroya/turbowarp-plus-editor-workbench/blob/main/test/fixtures/README.ja.md). The publication fixture exposes the Editor's own public binding without editing its source or the GUI. These fixtures are excluded from the npm archive.

Run `npm test` to check tab state, file menu actions, and the existing layout. Set `TW_PLUS_LAYOUT_EDITOR_URL` to an Editor URL built with the pinned Scratch GUI and run `npm run test:browser` to verify Dockview through the existing tab strip and editor panel integration. Set `TW_PLUS_LAYOUT_FILE_MENU_URL` for the same command to check a GUI build with the optional file menu integration.

`.github/workflows/release.yml` publishes to npm. On a push to `main` it publishes only when the
version in `package.json` is not on npm yet, and only after the tests pass; an existing version
publishes nothing. It authenticates with npm's trusted publisher (OIDC) through the `id-token: write`
permission instead of a token, so npm's configuration records this workflow's filename: rename the
file and the npm setting has to follow.

Sprite editing tabs are enabled by default in the Plus standard layout. Set `twPlusDockviewSpriteTabs=0` to restore the previous editing view. When the Editor exposes the file menu integration, the menu shows item icons and the Add Extension command. Set `twPlusExtensionFileMenu=0` to use the button at the bottom left again. Reload the editor after changing startup parameters.

In the Plus web editor, add `twPlusDockview=1` to enable split sprite panes. Each pane remembers its section, costume and sound selections, and asset-list scroll position. Variable values are shared across panes and can be changed in the active pane. Remove the startup parameter and reload to return to the regular sprite tabs.

The sprite and stage editor tabs carry Free layout (the code area), then Costumes or Backdrops and Sounds, then
Variables and Messages. Messages is drawn by `SpriteMessagePane` from `@kubohiroya/turbowarp-plus-editor-sprite-panes`. The stage owns
`broadcast_msg` variables, so a rename applies project-wide. `messageReference` in `@kubohiroya/turbowarp-plus-editor-project-model` is the only place that decides what
sends or receives a message, and the editor's project search calls the same function. This package's
`./project-messages` re-exports it for existing imports.

When the host passes `getFunctions`, two sections follow Free layout: Hats and functions, and Calls (the
toolbar of `@kubohiroya/turbowarp-plus-editor-sprite-panes` sets the button order; the section numbers stored in
saved layouts do not change, and Calls takes the next one). `SpriteFunctionPane` shows the list in the first, with
the other hat scripts the host passes in `hats` above the definitions, ordered by name, in Z order or in N order, and the call
graph flowing LR or TD in the second; each view keeps the order and flow it chose. A function picked in either opens through
`openFunction`, and a hat script through `openScript`, such as in a tab beside the sprite; without `openFunction` a function opens
in a dialog. With `createFunction(targetId, kind, name)`, an “Add a new function” button below the list and in the bottom left
corner of the graph asks for a name and makes a standard custom block or a TurboWarp Plus named function. The dialog calls the host's `mountFunctionEditor`, which owns the code workspace of that
definition, because this package carries no Scratch Blocks code.

## Division of responsibility with the Editor's implementation

`./project-open-tabs` provides the connection that opens another project in a new tab. It does not save, reload or stop the project in the original tab, so unsaved edits, undo history and running state are left as they are. When opening a file, only the new file the user chose, and the file handle permitted by that choice, are passed through a temporary same-origin BroadcastChannel. No snapshot of the original project is made. `opener` is detached so the new tab cannot operate the original tab. If a popup is blocked, an explicit retry or cancel is offered. If the new tab refuses to run an extension, that tab is closed.

When a URL is opened directly, no start screen is added to the history. A refused or failed load is shown in the main screen, and when there is nowhere to return to, "Back to the previous screen" is disabled. "Back to the confirmation screen" reconfirms the extensions of the same project. When a URL was opened directly, the project specification is kept and reopened. A file passed to another tab reuses that already selected file and does not depend on the source tab or on a channel whose transfer has finished. Reconfirming alone does not allow execution. `onReview` can also pass a host-specific reconfirmation operation.

This package owns the display and hand-over state, and the GUI passes the selected file and the callbacks for the save destination. To roll back, return the Editor's connection and the package pin to the immediately preceding combination. No project data is migrated.

The origin and license check of the Editor's own implementations that moved here is recorded in [EDITOR-MIGRATION.md](EDITOR-MIGRATION.md). The public APIs added import no GUI module and receive the needed values, data and callbacks from the host.

## Open an SB3 file URL

Pass `entries.openURL` to `ProjectFileMenu` to add **Open SB3 File URL…** immediately after **Open SB3 File…**. `openProjectURL(document, locale, ports)` from `./project-url` provides the HTTP(S) URL dialog, download cancellation and retries. The host supplies its VM, file save service, dirty-state check, loaded title, folder detachment and permission-cancellation classification. It uses the installed project loader for size checks, extension approval and progress; only a successful load clears the previous save target. The server must allow CORS access from the Editor.

The download can be cancelled. After it, unsaved changes are confirmed and the VM's existing load handling is called, so project size and extension approval checks and the progress display are reused. An interruption during loading is left to the existing confirmation flow. Only on success is the connection to the previous folder released and the project treated as one with no local save target. It is never saved back over the original URL.

`fetchProjectUrl(url, fetch?)` from `./project-url` fetches what the person typed: a Scratch project page (`scratch.mit.edu/projects/<id>`) through the Scratch project API, and a Kamishibai release asset on GitHub from its Pages mirror first (which serves it with CORS), falling back to the given URL. `./workspace-navigation` places the code area's navigation — the horizontal zoom buttons, Code Views' minimap and the costume thumbnail — clear of a floating stage (`attachWorkspaceNavigation`), and the same arrangement in a Git review preview (`attachReviewNavigation`, `attachCodePreviewMinimap`).

The Web Editor uses the `url` command of `project-open-tabs` to open the dialog in a separate tab, preserving the original project. Hosts without `entries.openURL` keep their existing menu. Run `npm run build` and `node --test test/project-url.test.ts test/project-file-menu.test.ts test/project-open-tabs.test.cts` for focused validation. Roll back the Editor connection and its Workbench dependency pin.


### Opening a project at the block a link names

`installProjectFocus(ports)` in `./project-focus` reads `focus_*` from the page's query. Once the first project loads, it opens the named sprite's code, centres and selects the block, and outlines it until the next click. `installProjectToolsHost` in `./project-tools` installs it, so a host needs no further wiring. What the parameters mean and how a block is found belong to `@kubohiroya/turbowarp-plus-editor-project-model/project-focus`.

```text
editor.html?project_url=https://example.com/work.sb3&focus=project.json&focus_target=Cat&focus_block=<block id>
editor.html?project_url=https://example.com/work.sb3&focus_target=_stage_&focus_script=2&focus_index=3
```

`focus_script` counts scripts from the top (left first at the same height); `focus_index` counts the script's blocks from the top, including the blocks inside inputs. Both count from 1. With `focus_opcode`, a block that has changed is not opened. A link that does not match the project shows a notice and the project opens as it is. Projects opened later are not focused. Check with `node --test test/project-focus.test.ts`. To roll back, pin the previous Workbench version.

## Placing the minimap and zoom buttons

`./workspace-navigation` receives the placement from Code Views' minimap and moves the zoom buttons to the same corner. On the upper side, the order from the top is the minimap, the zoom buttons, then the thumbnail of the current icon. Position, size, wording and saving of settings are owned by Code Views. `setPosition(null)` of `attachHorizontalWorkspaceZoom` returns to the host's default placement, and disposal restores the original Blockly positioning. It is verified by `test/workspace-navigation.test.ts` and Code Views' minimap browser test. To roll back, revert the changes of both packages together.

## Migrated project-size approval test

`test/project-size-approval.test.cts` carries the dialog case from Editor #741. It checks the displayed size, default refusal focus, Japanese/English decisions, cancellation and the absence of a document through the built `./project-size-approval` entry. The existing `npm test` and CI run it without a GUI checkout or VM. Editor keeps its real-VM size-gate wiring check; originals stay until both this migration and the Loader measurement/consent migration are merged with successful CI. Revert the added test, test license and documentation to undo this migration, restoring the Editor originals first if removed.

This migrated test retains its original GPL-3.0-or-later license (see `test/LICENSE.GPL-3.0`). Tests and this test-only license are excluded from the npm archive. The library remains MPL-2.0.

## Migrated stage controls service tests

`test/stage-controls.test.ts` retains three feature tests from Editor #741 through the existing public `./stage-controls` entry: hidden registration, updates/clicks/focus/disposal/notifications, stale handles, per-VM sharing and project-load clearing. Test bodies and fixtures are unchanged. The existing `npm test` and CI run them without a GUI checkout. The original GPL-3.0-or-later license is retained in `test/LICENSE.GPL-3.0`; tests and that test-only license are excluded from the npm archive. Product code, dependencies, version and CI settings stay unchanged. After successful upstream CI and merge, Editor keeps one service-to-GUI wiring check. Restore the Editor originals before reverting the added tests and this documentation.

## Migrated save dialog action layout test

`test/editor-save-dialog-actions.browser.ts` retains 13 unchanged assertion lines from Editor #741 for action alignment, ordering and distinct cancel/confirm icons. A standalone host uses the public project dialog/file form entries and windows CSS, without a GUI checkout, VM or Editor build. The existing `npm run test:browser` and CI run it without an environment-variable skip. The original GPL-3.0-or-later license is retained in `test/LICENSE.GPL-3.0`; tests and the test-only license stay outside the npm archive. Editor retains menu, cancellation and SB3 download wiring, removing the detailed checks only after successful upstream CI and merge. Product code, dependencies and CI settings stay unchanged. Restore the Editor checks before reverting this test and documentation.

## Migrated unsaved marker test

`test/editor-unsaved-marker.browser.ts` retains Editor #741 checks for the transparent marker, hover/Tab-focus hint and its bounds in a 300px viewport. Original interactions and expected values are retained; a standalone host uses the public `ProjectSaveMenu` and `project-file-menu.css` beside a native input. The existing browser CI runs it without a GUI checkout, VM, Editor build or environment-variable skip. GPL-3.0-or-later and `test/LICENSE.GPL-3.0` are retained outside the npm archive. Editor keeps VM changes, native title sizing/adjacency and save-menu wiring, removing 11 detail lines after successful upstream CI and merge. Product code, dependencies and CI settings stay unchanged. Restore the Editor checks before reverting this test and documentation.

## Migrated divider detail tests

`test/editor-splitter-details.browser.ts` retains Editor #741 checks for both grip axes, radial-gradient grips, the host accent color, the 16px keyboard step and the row minimum/reset. It also checks Home/End bounds and Enter reset on both axes. The standalone layout example uses the public `createLayout` entry and `editor.css`; its optional `stageHeight` query sets the reset point above the minimum without changing the existing 180px default. The existing five layout browser cases retain their test bodies, sharing the extracted host in `test/layout-browser-host.ts`.

The existing `npm run test:browser` and CI run the two new cases without a GUI checkout, VM, Editor build or environment-variable skip. GPL-3.0-or-later and `test/LICENSE.GPL-3.0` are retained; tests, the helper and that license stay outside the npm archive. Product source, dependencies, version and CI settings stay unchanged. After successful upstream CI and merge, Editor removes 13 detail lines while retaining GUI theme changes, Blockly resizing/editing, stage input and SB3 save/reopen. Restore those Editor checks before reverting the upstream tests and host extraction.

## Migrated stage drawer geometry test

`test/editor-stage-drawer-geometry.browser.ts` carries Editor #741 case 17's geometry sequence into a standalone host: controls do not drag the frame, dragging along the perimeter, visible resize edges, a 40px resize with the opposite corner fixed, viewport resizing, and right/bottom/top folded handles with their dimensions and chevron rotations. Geometry interactions and expectations are retained; a native host button invokes the public close port, and bounding-box reads assert that the target exists.

The host uses the public `createStandardLayout` factory's `EdgeDrawer`, `StageResizeHandle` from `./stage-surface`, and `editor.css`. A native canvas stands in for the GUI renderer. Existing esbuild bundles the public entries in memory; the existing browser command/CI runs the new case without a GUI checkout, VM, Editor build or environment-variable skip. GPL-3.0-or-later and `test/LICENSE.GPL-3.0` are retained outside the npm archive. Product code, dependencies, version and CI settings stay unchanged.

After successful upstream CI and Squash Merge, Editor reduces case 17 from 149 to 66 lines, retaining its real canvas, palette coexistence, display menu, movement, resize and close/reopen connections. Restore the Editor coverage and case name before reverting the added test and documentation.

### Project folder, Git and workspace coordination (0.40.5)

`./project-folder-integration` coordinates, per VM, the connection, the title, tabs and unsaved files with each service. Folder handling and commit/publish handling are delegated to the APIs of their owners. It is used by passing the distributor's values and the native callbacks. For provenance, dependency order and rollback, see the [migration record](EDITOR-MIGRATION.md).

## Publishing assets as remote references (Editor #933)

Open a project folder of a GitHub repository, then go from **Project Data Formats…** to **Publish to GitHub Pages and Reference…**. Choose the supported images, backdrops, sounds and documents, and confirm the existing Pages publishing branch, publishing folder, HTTPS public URL and target format before publishing. If no GitHub repository is connected, the reason is shown.

After sending, the project is not changed until the bytes at the public URL match the original content. Waiting for propagation, CORS refusal, redirects and content mismatch can be rechecked; after a successful check, choose **Apply References to Project** and save as usual. Cancelling or closing the screen never applies a stale plan. Files already sent may remain at the publishing destination and are not deleted automatically.

Pages must be configured beforehand. With a custom domain, specify the actual public URL. Even when Jekyll or similar transforms the data, matching against the original content is required, and site settings are never changed on your behalf. Direct URLs such as Release attachments are not treated as successful or switched to unless they satisfy the CORS and redirect conditions.

The publishing logic is owned by Git, the plan and format change by save-format, and this screen and the connection between project and repository by workbench. The Editor itself passes `bindAssetPublication` to the existing folder wiring. To roll back, return the corresponding packages and the Editor wiring together; saved projects and published files are not changed automatically.

The cache manager forwards optional cache diagnostics from the payload host to Title Menu, preserving the digest, reason and verified fallback source. It shows original/compressed sizes and format-specific compatibility through the owning UI package. Storage exceptions and credential-bearing URLs are not forwarded as messages.

## Startup screen mode and autoplay

Add `autoplay=1` to the Editor's startup URL to start the project once, as the green flag does, after the project named by `project_url` has loaded and its view is ready. Without it, with `autoplay=0` or with an invalid value nothing starts. The embed page's `autoplay` (no value) and `autoplay=true` also work.

`screen=editor` shows the normal editor, `screen=player` the player and `screen=fullscreen` the stage full screen inside the browser. It can be used without `autoplay`. A missing or invalid screen name keeps the current view. Neither value makes the browser itself go full screen or opens another window.

Example: `editor.html?project_url=https%3A%2F%2Fexample.com%2Flesson.sb3&autoplay=1&screen=editor`. When the stage is hidden in the normal editor, show the run view to watch the project. If the browser restricts audio, sound works after the first click or other interaction.

A project that needs extension approval waits until the person approves and runs it. A failed or cancelled load, or switching to another project, discards the request, and a manual stop is not followed by an automatic restart. `./project-tools` matches the existing load result with the host's view state, and runs only for hosts whose `projectLoadState` provides `setScreenMode` and `isEmbedded`; the embed page keeps its own autoplay and does not start twice. Roll back by using `autoplay=0` or by reverting the Workbench and Editor wiring; no project data or saved layout is migrated.

Related specification: <https://github.com/kubohiroya/turbowarp-plus-guides-intro/issues/5#issuecomment-7667062972>.
