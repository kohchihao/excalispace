# Excalispace feature map

Where each feature lives, for people and coding agents. Each entry names the
files and the functions or components to start from. Paths are from the repo
root. For how the layers fit together, read [ARCHITECTURE.md](ARCHITECTURE.md)
first.

Conventions used below:

- **UI** = React (`src/`), **Rust** = `src-tauri/src/`, **Test** = where it's tested.
- Store actions are methods of `useApp` in `src/lib/store.ts`
  (for example `useApp.getState().openCanvas(id)`).
- A **command** is a `CommandId` in `src/lib/commands.ts`; the same id is a
  menu item in `src-tauri/src/menu.rs`.

## Quick index

| I want to change… | Start in |
| --- | --- |
| What is saved, or the file layout | `src/lib/types.ts`, `src/lib/storage.ts`, `src-tauri/src/storage.rs` |
| How a canvas loads or saves | `src/components/CanvasView.tsx` |
| The sidebar | `src/components/Sidebar.tsx`, `src/components/Tree.tsx` |
| Tree ordering, moves, drop rules | `src/lib/tree.ts` |
| A menu item or shortcut | `src/lib/commands.ts` and `src-tauri/src/menu.rs` (both) |
| A right-click menu | `src/lib/nodeMenus.ts` |
| A dialog or alert | `src/components/ConfirmDialog.tsx` |
| Import | `src/views/ImportDialog.tsx`, `src/lib/importer.ts`, `src/lib/importPlan.ts`, `src-tauri/src/import.rs` |
| Colours, theme, look | `src/styles.css`, `src/lib/theme.ts`, `src/lib/prefs.ts` |
| Sync between Macs | `src/lib/sync.ts`, `src-tauri/src/sync/` |
| Dev vs release | `src-tauri/src/variant.rs`, `src-tauri/tauri.dev.conf.json` |
| Release builds | `.github/workflows/release.yml`, `.github/release-notes.md` |

## App shell

| Feature | Where | Start from |
| --- | --- | --- |
| Window layout, overlays, global keys, menu events, flush on close | `src/App.tsx` | `App` |
| Startup classes (`is-mac`, `vibrant`, `is-dev`), web view log echo | `src/main.tsx` | top-level code |
| Native app setup: variant, window restore, menu, vibrancy, command list | `src-tauri/src/lib.rs` | `run()`, `invoke_handler!` |
| Empty space ("This space has no canvases yet") | `src/App.tsx` | `EmptySpace` |
| Bottom notice bar with an optional button | `src/lib/notice.ts`, `src/App.tsx` | `showNotice`, `NoticeBar` |
| First-launch Welcome window | `src/views/Welcome.tsx`; opened in `init()` in `src/lib/store.ts` | `Welcome`, `welcomeOpen` |

## Library data and saving

| Feature | Where | Start from |
| --- | --- | --- |
| Data model: Space, LibraryNode, Library, SaveState | `src/lib/types.ts` | |
| First library ("Personal" space, one canvas) | `src/lib/store.ts` | `defaultLibrary`, `init` |
| Library changes and debounced save (300 ms) | `src/lib/store.ts` | `update`, `flushLibrary` |
| Persistence interface; Tauri and browser adapters | `src/lib/storage.ts` | `StorageAdapter`, `tauriStorage`, `browserStorage` |
| File commands, id check, atomic write | Rust `storage.rs` | `check_id`, `write_atomic`, `save_library`, `save_scene` |
| `library.prev.json` and daily backups (10 kept) | Rust `storage.rs` | `save_library`, `daily_backup`, `BACKUP_DAYS` |
| Editor Library items shared by all canvases | `src/lib/store.ts` (`setLibraryItems`, 800 ms), `CanvasView` (`onLibraryChange`), Rust `storage.rs` (`save_library_items`) | |
| Ids, space colour order, chip letter | `src/lib/ids.ts` | `newId`, `SPACE_COLORS`, `iconFor` |
| Keep each space pointed at a live canvas | `src/lib/repair.ts` | `fixActiveCanvases` |

Test: `src/lib/tree.test.ts`; Rust `storage.rs` tests (ids, dates, backups, atomic write).

## Sync between Macs

| Feature | Where | Start from |
| --- | --- | --- |
| Settings › Sync, first connection, wording | `src/views/SyncSettings.tsx`, `src/lib/syncCopy.ts` | `SyncSettings`, `planCopy` |
| Receive changes; keep the editor off a file being replaced | `src/lib/sync.ts`, `src/components/CanvasView.tsx` | `receive`, `held`, `isDrawing` |
| Merge arrived changes into the library | `src/lib/applySync.ts` | `applyBatch` |
| Note what changed and what was deleted | `src/lib/syncFields.ts` | `stampChanges` |
| Fix folder loops, missing parents and spaces | `src/lib/repair.ts` | `repairLibrary` |
| Thread, commands, folder choice, backup before the first sync | Rust `sync/mod.rs` | `start`, `sync_pick`, `sync_connect` |
| Compare both sides, offer, take, commit | Rust `sync/engine.rs` | `Engine::round`, `take`, `commit` |
| Which version is newer; names of copies | Rust `sync/rules.rs` | `compare`, `merge`, `copy_id` |
| iCloud file access | Rust `sync/files.rs` | `list`, `read`, `write` |
| Which fields sync (keep both in step) | `src/lib/syncFields.ts`, Rust `sync/local.rs` | `nodeFields`, `node_value` |
| ⌘Q saves and syncs before quitting | `src/lib/quit.ts`, Rust `menu.rs`, `lib.rs` | `quitApp`, `quit` |

Test: `src/lib/syncFields.test.ts`, `repair.test.ts`, `applySync.test.ts`; Rust
`sync/` tests, with random two-Mac stories in `sync/simulation.rs`.

## Canvas editor

| Feature | Where | Start from |
| --- | --- | --- |
| One Excalidraw editor per canvas (`key={canvasId}`) | `src/components/CanvasView.tsx`, rendered in `src/App.tsx` | `CanvasView` |
| Load a scene, reopen at the saved viewport | `CanvasView.tsx` | `initialData`, `serialize` |
| Autosave 500 ms after the last edit; pan/zoom saved on leave | `CanvasView.tsx` | `onChange`, `save`, `contentSignature`, `viewportSignature` |
| Flush pending saves (switch, ⌘S, close, export) | `CanvasView.tsx`, `src/App.tsx`, `src/lib/commands.ts` | `flushScenes`, `flushAll`, `flushPending` |
| Unsaved dot in the close button | `src/lib/documentEdited.ts`, Rust `canvas_actions.rs` | `trackDocumentEdited`, `set_document_edited` |
| Repair scenes from elsewhere (bad order keys) | `src/lib/scene.ts` | `repairScene` |
| Excalidraw's main menu items and hidden theme toggle | `CanvasView.tsx` | `<MainMenu>`, `UIOptions` |
| Re-measure after sidebar/header animation | `CanvasView.tsx`, `src/lib/layout.ts` | `LAYOUT_SETTLED` |

Test: `src/lib/scene.test.ts`.

## Thumbnails

| Feature | Where | Start from |
| --- | --- | --- |
| Render a preview after a content save (max 480 px) | `src/lib/thumbnails.ts` | `writeThumbnail` |
| Build missing previews one at a time | `src/lib/thumbnails.ts`, `src/lib/store.ts` | `ensureThumbnail`, `loadThumbnail` |
| Store, load, delete PNGs | Rust `storage.rs` | `save_thumbnail`, `load_thumbnail`, `delete_thumbnail` |

## Sidebar

| Feature | Where | Start from |
| --- | --- | --- |
| Sidebar layout: title bar, search, pinned tiles, space header, tree, views, space row | `src/components/Sidebar.tsx` | `Sidebar` |
| Folder/canvas tree, rows, collapse, inline rename | `src/components/Tree.tsx`, `src/components/InlineInput.tsx` | `Tree`, `TreeRow` |
| Pinned canvases as tiles | `Sidebar.tsx`; store `togglePinned` | `pinned` |
| Space header (icon, name, new folder, options) | `Sidebar.tsx` | `space-header` block |
| "New canvas" row and click-empty-area to target the space root | `Sidebar.tsx`; store `setFocusFolder` | `scroll` block |
| All canvases / Archive rows with counts | `Sidebar.tsx` | `views` nav |
| Space chips row: sideways scroll, faded edges, + pinned | `Sidebar.tsx`, `src/lib/spaces.ts` | `SpaceBar`, `SpaceChips`, `scrollToReveal` |
| Two-finger swipe to change space | `src/lib/swipe.ts`, `Sidebar.tsx` | `createSwipeTracker`, `onWheel` |
| DEV badge | `Sidebar.tsx`, `src/main.tsx` (`is-dev` class), `src/styles.css` | `dev-badge` |
| Space glyphs and icons | `src/components/SpaceGlyph.tsx`, `src/components/icons.tsx` | `SpaceGlyph`, `SPACE_GLYPHS`, `Icon` |

Test: `src/lib/swipe.test.ts`, `src/lib/spaces.test.ts`.

## Tree operations

| Feature | Where | Start from |
| --- | --- | --- |
| Sort, children, ancestors, descendants | `src/lib/tree.ts` | `sortByOrder`, `childrenOf`, `ancestorsOf`, `descendantsOf` |
| New canvas/folder: where it goes, newest on top | `src/lib/tree.ts`, `src/lib/store.ts` | `parentForNewItem`, `orderBeforeFirst`, `addNode`, `createCanvas`, `createFolder` |
| Folder in focus (last clicked, or open canvas's folder) | `src/lib/store.ts` | `focusFolder`, `setFocusFolder`, `openCanvas` |
| Move a node (into itself refused) | `src/lib/tree.ts`, `src/lib/store.ts` | `placeNode`, `isInside`, `moveNode` |
| Rename, collapse, pin | `src/lib/store.ts` | `renameNode`, `toggleCollapsed`, `togglePinned` |
| Next/previous canvas (⌃Tab) | `src/lib/tree.ts`, `src/lib/store.ts` | `canvasesInOrder`, `cycleCanvas` |
| Duplicate canvas ("Name copy") | `src/lib/canvasActions.ts`, `src/lib/tree.ts` | `duplicateCanvas`, `copyName`, `orderAfter` |
| Hidden (archived self or ancestor) | `src/lib/tree.ts` | `isHidden`, `archivedRoots` |

Test: `src/lib/tree.test.ts`.

## Drag and drop

| Feature | Where | Start from |
| --- | --- | --- |
| Pointer-event drag from a tree row | `src/lib/drag.ts`, `src/components/Tree.tsx` | `beginRowDrag`, `useDrag` |
| Drop zones (before / into / after) and targets | `src/lib/tree.ts`, `src/lib/drag.ts` | `zoneFor`, `dropTargetFor`, `targetAt` |
| Drop on a space chip | `src/lib/drag.ts` (`[data-space-id]`), `Sidebar.tsx` | `SpaceBar` |
| Drag label following the pointer | `src/App.tsx` | `DragGhost` |
| Swallow the click after a drop | `src/lib/drag.ts` | `consumeDragClick` |

## Spaces

| Feature | Where | Start from |
| --- | --- | --- |
| Select, by index (⌃1–9), step (⌥⌘←/→) | `src/lib/store.ts` | `selectSpace`, `selectSpaceByIndex`, `stepSpace` |
| New Space / Edit Space popover (name, colour, icon) | `src/components/SpaceEditor.tsx`; store `createSpace`, `updateSpace` | `SpaceEditor`, `SpaceEditorBox` |
| Rename, move left/right, delete | `src/lib/store.ts`, `src/lib/nodeMenus.ts` | `renameSpace`, `moveSpace`, `deleteSpace`, `spaceMenu` |
| Space colour (hex only) and text colour on it | `src/lib/spaces.ts`, `src/lib/color.ts` | `setSpaceColor`, `isHexColor`, `inkFor` |
| Window tint from the space colour | `src/App.tsx` (`--space-color`), `src/lib/prefs.ts` (`tint`), `src/styles.css` | |

Test: `src/lib/spaces.test.ts`, `src/lib/color.test.ts`.

## Views

| Feature | Where | Start from |
| --- | --- | --- |
| Which view shows (canvas, grid, archive) | `src/lib/store.ts`, `src/App.tsx` | `view`, `setView` |
| All canvases grid: This space / All spaces, Recent / Name | `src/views/GridView.tsx` | `GridView`, `Card`, `Segmented` |
| "3 min ago"-style times | `src/lib/time.ts` | `relativeTime` |
| Archive view, restore | `src/views/ArchiveView.tsx`; store `archiveNode`, `restoreNode` | `ArchiveView` |
| Header breadcrumbs (Space › Folder › Canvas), window drag area | `src/components/Header.tsx` | `Header` |
| Focus mode | store `toggleFocusMode`, `openInFocus`; `src/App.tsx`; `CanvasView` (`zenModeEnabled`) | |
| Sidebar/header slide animation | `src/lib/layout.ts`, `src/styles.css` ("Layout animation"), `src/App.tsx` (`onTransitionEnd`) | `layoutFor`, `isLayoutTransition` |
| Empty states | `src/components/EmptyState.tsx` | `EmptyState` |

Test: `src/lib/layout.test.ts`.

## Search and Go to

| Feature | Where | Start from |
| --- | --- | --- |
| Sidebar search: names, then words in drawings; scope options | `src/components/Sidebar.tsx` | `SearchResults`, `searchOptions` |
| Debounced search inside drawings | `src/lib/search.ts` | `useDrawingSearch` |
| Words in a scene (text, frame names), mtime cache, snippets | Rust `search.rs`; browser mirror in `src/lib/scene.ts` | `search_scenes`, `scene_words`, `snippet`; `sceneWords` |
| Match highlight | `src/components/Highlight.tsx` | `Highlight` |
| ⌘O bar: open anything, ⌘↩ new canvas named after the query, ⌥↩ show in sidebar | `src/views/JumpBar.tsx` | `JumpBar`, `openEntries`, `newCanvasEntry` |
| ⇧⌘M Move to… (same bar) | `src/views/JumpBar.tsx`; store `openJump({ mode: "move" })` | `moveEntries` |
| Fuzzy ranking | `src/lib/tree.ts` | `fuzzyScore` |
| Show a canvas in the tree (expand folders) | `src/lib/store.ts` | `revealNode` |

Test: Rust `search.rs` tests; `src/lib/tree.test.ts` (fuzzy).

## Menus and shortcuts

| Feature | Where | Start from |
| --- | --- | --- |
| Command ids and what they do | `src/lib/commands.ts` | `CommandId`, `runCommand` |
| Key → command (capture phase, wins over Excalidraw) | `src/lib/commands.ts`, `src/App.tsx` | `commandForKey`, `onKey` |
| Menu bar: File, Canvas, Spaces, View, Settings… | Rust `menu.rs` | `build`, `COMMANDS` |
| Right-click menus for canvas, folder, space | `src/lib/nodeMenus.ts` | `canvasMenu`, `folderMenu`, `spaceMenu`, `moveToSpaceEntries` |
| Native popup menus, HTML fallback | `src/lib/contextMenu.ts`, `src/components/Menu.tsx` | `showContextMenu`, `ContextMenuHost` |
| Shortcut labels (⇧⌘M vs Ctrl+Shift+M) | `src/lib/contextMenu.ts` | `shortcutLabel` |

To add a command: add the id to `CommandId` and a `case` in `runCommand`,
add the same id to `COMMANDS` and a menu item in `menu.rs`, and, if it has a
key, a line in `commandForKey`. Menu ids that aren't in `COMMANDS` are ignored.

## Dialogs

| Feature | Where | Start from |
| --- | --- | --- |
| Arc-card alert: scrim, one row of buttons, Return/Esc, focus return | `src/components/ConfirmDialog.tsx` | `ConfirmDialog`, `layoutButtons` |
| Delete confirmation for canvas, folder, space (Archive offered as default) | `src/components/DeleteConfirm.tsx`, `src/lib/deleteCopy.ts` | `DeleteConfirm`, `deleteCopy` |
| Delete itself; deleting the open canvas shows the grid | `src/lib/store.ts`, `src/lib/tree.ts` | `deleteNode`, `deletesOpenCanvas`, `deleteSpace` |
| Settings window (⌘,): General, Sync, Appearance | `src/views/Settings.tsx`, `src/views/SyncSettings.tsx` | `Settings`, `General`, `SyncSettings`, `Appearance` |

Test: `src/components/ConfirmDialog.test.ts`, `src/lib/deleteCopy.test.ts`.

## Theme and appearance

| Feature | Where | Start from |
| --- | --- | --- |
| Light / Dark / Match System choice, saved in localStorage | `src/lib/theme.ts` | `useThemeChoice`, `useTheme`, `resolveTheme` |
| Menu ticks and native window appearance | Rust `theme.rs`; `src/lib/theme.ts` | `apply_theme`, `apply`; `syncNative`, `initNativeTheme` |
| Window tint and dark canvas switches | `src/lib/prefs.ts`, `src/views/Settings.tsx`, `src/App.tsx` | `usePrefs`, `Appearance` |
| Translucent sidebar (macOS) | Rust `lib.rs` (`apply_vibrancy`), `src-tauri/tauri.macos.conf.json` (`transparent`), `src/main.tsx` (`vibrant`) | `window_style` |
| All styles | `src/styles.css` | |

Test: `src/lib/theme.test.ts`, `src/lib/prefs.test.ts`; Rust `theme.rs` tests.

## macOS window chrome

| Feature | Where | Start from |
| --- | --- | --- |
| Overlay title bar, traffic light position | `src-tauri/tauri.conf.json` (`titleBarStyle`, `trafficLightPosition`) | |
| Measure the traffic lights | Rust `window_chrome.rs` | `traffic_lights`, `from_appkit` |
| Sidebar button on the traffic-light row | `src/lib/windowChrome.ts`, `src/App.tsx` (`window-toggle`) | `initWindowChrome`, `chromeVars`, `TOGGLE_GAP`, `TOGGLE_SIZE`, `AFTER_TOGGLE` |
| Focus-mode strip for the lights | `src/App.tsx` | `focus-strip` |
| Remember window size and place | Rust `window_state.rs`, `lib.rs` (`on_window_event`) | `restore`, `track`, `save`, `fits_on` |
| Greyed selection when the window is in the back | `src/App.tsx` (`window-inactive`), `src/styles.css` | |

Test: `src/lib/windowChrome.test.ts`; Rust `window_chrome.rs`, `window_state.rs` tests.

## Import

| Feature | Where | Start from |
| --- | --- | --- |
| Import dialog: source → preview → running → done | `src/views/ImportDialog.tsx` | `ImportDialog`, `SourceStep`, `PlusSection`, `PreviewStep`, `RunningStep`, `DoneStep` |
| Sources: folder, files, Excalidraw+ | `src/lib/importer.ts` | `sourceFromFolder`, `sourceFromFiles`, `sourceFromPlus` |
| Plan spaces/folders/canvases, skip already imported | `src/lib/importPlan.ts` | `planImport`, `importedRefs` |
| Write canvases one at a time, stop safely, drop empty folders | `src/lib/importer.ts` | `runImport` |
| Folder scan and file reads (limits: 5000 files, 100 MB) | Rust `import.rs` | `scan_import_folder`, `describe_import_files`, `read_import_file`, `check_scene` |
| Excalidraw+ API: list, fetch scene, 429 retry | Rust `import.rs` | `plus_list`, `plus_fetch_scene`, `api_get`, `api_list` |
| API key in the Keychain (per variant) | Rust `import.rs`; `src/views/Settings.tsx` (Remove Key) | `plus_set_key`, `plus_has_key`, `plus_clear_key`, `keychain` |
| Debug-only stand-in server | Rust `import.rs` | `EXCALISPACE_PLUS_API_BASE`, `EXCALISPACE_PLUS_API_KEY` env vars (debug builds only) |

Test: `src/lib/importPlan.test.ts`; Rust `import.rs` tests.

## Export and files

| Feature | Where | Start from |
| --- | --- | --- |
| Export All Canvases into `Space / Folder / Canvas.excalidraw` | `src/lib/exporter.ts`, `src/lib/exportPlan.ts`, Rust `export.rs` | `exportAll`, `exportPlan`, `safeName`, `export_canvases` |
| Show Data Folder, show last export | `src/lib/exporter.ts`, Rust `export.rs` | `revealDataFolder`, `reveal_data_folder`, `reveal_last_export` |
| Show canvas in Finder | `src/lib/canvasActions.ts`, Rust `canvas_actions.rs` | `revealCanvas`, `reveal_canvas` |
| Export canvas as PNG (2×, save panel in Rust) | `src/lib/canvasActions.ts`, Rust `canvas_actions.rs` | `exportCanvasPng`, `save_png`, `png_file_name` |

Test: `src/lib/exportPlan.test.ts`; Rust `export.rs`, `canvas_actions.rs` tests.

## Release and Dev variants

| Feature | Where | Start from |
| --- | --- | --- |
| Decide Release vs Dev; data folder, Keychain service, name | Rust `variant.rs` | `Variant::detect`, `of`, `current` |
| Dev identity and icons | `src-tauri/tauri.dev.conf.json`, `src-tauri/icons-dev/` | |
| Variant in the UI | `src/lib/devVariant.ts`, `src/main.tsx` | `appVariant` |
| Copy Real Library into Dev (Dev only, one way) | `src/lib/devVariant.ts`, Rust `variant.rs`, `menu.rs` | `copyRealLibraryIntoDev`, `copy_release_into_dev`, `copy_library` |
| App icons and how to regenerate them | `docs/icon/` | `docs/icon/README.md` |

Test: Rust `variant.rs` tests.

## Build, release and tooling

| Feature | Where |
| --- | --- |
| npm scripts (`dev`, `app:dev`, `app:build`, `app:build:dev`, `test`) | `package.json` |
| Copy Excalidraw fonts into `public/fonts` (postinstall) | `scripts/copy-excalidraw-assets.mjs` |
| Vite config (port 1420) | `vite.config.ts` |
| Web view permissions (no file system) | `src-tauri/capabilities/default.json` |
| macOS builds, branch check builds, GitHub releases | `.github/workflows/release.yml` |
| Release built on your own Mac, generated notes | `scripts/release.mjs`, `scripts/release-lib.mjs` |
| Release page text | `.github/release-notes.md` |
| Version number | `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` |

## Gotchas

- New Rust commands must be added to `invoke_handler!` in `src-tauri/src/lib.rs`,
  or `invoke` fails at runtime.
- The web view has no file-system plugin. Add a Rust command that validates
  its input instead of widening `capabilities/default.json`.
- `sceneWords` in `src/lib/scene.ts` mirrors `scene_words` in `search.rs`;
  change both.
- `cargo test` needs `dist/` to exist (`npm run build`), because the app
  embeds the web build at compile time.
- Any debug build is Dev and uses `Excalispace Dev/`. To touch real data you
  need an optimised build with the release identifier.
- `public/fonts`, `dist` and `src-tauri/target` are gitignored and generated.
