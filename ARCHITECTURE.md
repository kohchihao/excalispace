# Excalispace architecture

How the app is put together, how data moves, and why it is built this way.
For "where is feature X", see [FEATURES.md](FEATURES.md).

## The big picture

Excalispace is a Tauri 2 app. A Rust process owns the window, the native menu
bar and every file on disk. A web view runs the React UI, which embeds the
real Excalidraw editor. The two talk through Tauri commands (`invoke`) and one
event (`"menu"`).

```mermaid
flowchart LR
  subgraph WebView["Web view: React 19 + TypeScript"]
    UI["App.tsx, Sidebar, Header,<br/>views/ (grid, archive, ⌘O,<br/>import, settings, welcome)"]
    Canvas["CanvasView<br/>one Excalidraw editor per canvas"]
    Store["Zustand store<br/>lib/store.ts"]
    Cmd["lib/commands.ts<br/>CommandId → action"]
    SA["StorageAdapter<br/>lib/storage.ts"]
    UI --> Store
    Canvas --> Store
    Cmd --> Store
    Store --> SA
    Canvas --> SA
  end

  subgraph Rust["Rust: src-tauri/src"]
    Menu["menu.rs<br/>native menu bar"]
    Storage["storage.rs<br/>library, scenes, thumbnails<br/>atomic writes, backups"]
    Import["import.rs<br/>folder scan, Excalidraw+ API,<br/>Keychain"]
    Other["search.rs, export.rs,<br/>canvas_actions.rs, theme.rs,<br/>variant.rs, window_*.rs"]
  end

  Disk[("~/Library/Application Support/<br/>Excalispace/")]
  Plus[("api.excalidraw.com")]
  KC[("macOS Keychain")]

  Menu -- "emit('menu', id)" --> Cmd
  SA -- "invoke()" --> Storage
  UI -- "invoke()" --> Import
  UI -- "invoke()" --> Other
  Storage --> Disk
  Other --> Disk
  Import --> Plus
  Import --> KC
```

[docs/architecture.excalidraw](docs/architecture.excalidraw) is the first
milestone's diagram of the save path (stroke → store → Rust → file). That path
is still accurate. It doesn't show import, search, export or the menus.

## Layers

### 1. Rust side (`src-tauri/`)

`src-tauri/src/lib.rs` builds the app: it picks the variant, restores the
window frame, installs the menu, applies the macOS translucent sidebar
(`window-vibrancy`), forwards menu clicks to the web view and registers every
command. `main.rs` only calls `run()`.

| Module | Job |
| --- | --- |
| `storage.rs` | The only way to read and write the library. Validates ids, writes atomically, keeps backups. |
| `variant.rs` | Release or Dev: data folder, Keychain service, display name. Copy Real Library into Dev. |
| `import.rs` | Scans folders of `.excalidraw` files, reads picked files, Excalidraw+ REST client, API key in the Keychain. |
| `search.rs` | Words inside drawings (text and frame names), cached per file by modification time. |
| `export.rs` | Export All Canvases into a dated folder, Show Data Folder. |
| `canvas_actions.rs` | Show in Finder, save a PNG through a save panel, the close button's unsaved dot. |
| `sync/` | Keeps the library in step with a folder in iCloud Drive or elsewhere. See [Sync](#sync). |
| `menu.rs` | The menu bar. Each app item's id is a `CommandId`. |
| `theme.rs` | Keeps View › Theme ticks and the native window appearance in step with the web view's choice. |
| `window_state.rs` | Remembers the window frame in `window-state.json`; only restores it if it fits a connected screen. |
| `window_chrome.rs` | Measures the macOS traffic lights so the web view can line the sidebar button up with them. |

Config:

- `tauri.conf.json`: release identity (`app.excalispace.desktop`), window,
  overlay title bar, `trafficLightPosition`, bundle icons.
- `tauri.macos.conf.json`: macOS-only overrides (transparent window for the
  vibrancy).
- `tauri.dev.conf.json`: Excalispace Dev (own identifier, name and icons).
- `capabilities/default.json`: the web view gets `core:default`, window
  dragging and the dialog plugin's open and ask. **No file-system plugin.**

### 2. React UI (`src/`)

- `main.tsx` sets root classes (`is-mac`, `vibrant`, `is-dev`), starts the
  traffic-light measuring, and renders `App`.
- `App.tsx` is the window: sidebar shell, header shell, the main view (canvas,
  grid or archive), and every overlay (⌘O bar, import, delete alert, space
  editor, settings, welcome, context menu, drag ghost, notice bar). It also
  owns the global key handler, the `"menu"` listener and the flush on close.
- `components/` are building blocks; `views/` are whole screens or overlays.
- `styles.css` holds all styling, including the "Layout animation" section.

### 3. State (`src/lib/store.ts`)

One Zustand store, `useApp`, holds:

- `library`: the persisted `Library` (spaces, nodes, active space, last canvas
  per space). Every change goes through `update(fn)`, which replaces the
  library immutably and schedules `flushLibrary()` after 300 ms.
- UI state that is never saved: `view`, `jump`, `editingId`,
  `confirmDeleteId`, `search`, `sidebarHidden`, `focusMode`, `focusFolder`,
  `importOpen`, `spaceEditor`, `settings`, `welcomeOpen`, `thumbnails`,
  `saveState`.

Pure tree logic lives in `src/lib/tree.ts` (ordering, placement, moves, what is
hidden), so it is unit-tested without React. Smaller stores: `prefs.ts`
(Appearance switches), `theme.ts` (theme choice), `drag.ts`, `notice.ts`,
`contextMenu.ts` (HTML fallback menu).

### 4. Data model and files

`src/lib/types.ts`:

- `Space`: id, name, colour, icon letter, optional glyph, `order`.
- `LibraryNode`: a folder or a canvas, with `spaceId`, `parentId` (null = top
  level), `order`, `pinned`, `archivedAt`, `collapsed`, timestamps and
  `source` (where an import came from).
- `Library`: `version: 1`, spaces, nodes (one flat list), `activeSpaceId`,
  `lastCanvasBySpace`.

Order keys are fractional indexes (`fractional-indexing`), so a move rewrites
one node, not its siblings. Folders always list before canvases.

On disk (release; Dev uses `Excalispace Dev/`):

```
Excalispace/
  library.json                 the Library above
  scenes/<id>.excalidraw       one standard Excalidraw file per canvas
  thumbnails/<id>.png          preview for the grid, max 480 px
  library.excalidrawlib        the editor's Library items, shared by all canvases
  backups/library.prev.json    previous library.json
  backups/library-<date>.json  one a day, newest 10
  window-state.json            window frame
```

Scene files are what `serializeAsJSON` writes, plus `scrollX`, `scrollY` and
`zoom` in `appState` so a canvas reopens where you left it. Other Excalidraw
apps ignore the extra keys. `repairScene` (`src/lib/scene.ts`) drops broken
element order keys from files made elsewhere, which would otherwise stop
Excalidraw loading them.

### 5. Storage boundary

`StorageAdapter` (`src/lib/storage.ts`) is the only way the UI persists
anything. There are two adapters:

- `tauriStorage`: `invoke` calls to `storage.rs` and `search.rs`.
- `browserStorage`: localStorage, for `npm run dev` in a plain browser.

Sync is not an adapter. It works beside the storage: the app always reads and
writes its own data folder, and the Rust side keeps a shared folder in step.

## Data flow

### Drawing on a canvas

1. `App` renders `<CanvasView key={canvasId}>`, so each canvas gets a fresh
   editor and its own undo history.
2. `initialData` loads the scene through `storage.loadScene`, repairs it, and
   passes in the shared Library items.
3. Excalidraw calls `onChange` on every change. The first call is the loaded
   scene and is only remembered. After that, a change to the drawing,
   background or images marks the state `dirty` and schedules a save 500 ms
   after the last edit. Panning and zooming alone are saved when you leave the
   canvas.
4. `save()` writes the scene, bumps the canvas's `updatedAt` (a library change,
   saved 300 ms later), and renders a new thumbnail.
5. `storage.rs` checks the JSON parses and the id is safe, then writes a temp
   file, fsyncs and renames it over the old one.
6. `documentEdited.ts` mirrors `saveState` into the macOS close button's dot.

Pending saves are flushed on canvas switch (unmount), on ⌘S, before Export or
Copy into Dev, on ⌘Q and in `onCloseRequested`. ⌘Q is our own menu item
(`menu.rs`, `lib/quit.ts`), because the system's Quit ends the app without
closing the window. After that flush Tauri closes the
window by calling `destroy()` from the web view, so the capability file must
allow `core:window:allow-destroy`; without it the close button does nothing.

### Menus and shortcuts

`CommandId` in `src/lib/commands.ts` is the single list of app commands.
`menu.rs` gives each menu item the same id. A menu click emits `"menu"` with
the id; `App` passes it to `runCommand`. The web view also maps keys to the
same ids (`commandForKey`, in the capture phase, so they win over Excalidraw's
few clashing keys). When both the menu accelerator and the key event fire,
`runCommand` drops the second within 150 ms.

Right-click menus are built at click time as native Tauri menus
(`showContextMenu` in `src/lib/contextMenu.ts`, entries from `nodeMenus.ts`).
In a plain browser, or if the native one fails, the same entries draw as an
HTML menu (`components/Menu.tsx`).

### Sync

Rust compares, the web view applies. `library.json` keeps exactly one writer,
the web view, so nothing Rust learns can race with an edit.

```
data folder  <->  sync/engine.rs  <->  iCloud Drive/Excalispace/
                       |                  items/<id>.json          one per space, folder, canvas
                  "sync-offer"            scenes/<id>.excalidraw
                       v                  library.excalidrawlib
                  lib/sync.ts             excalispace.json         format version
```

1. A thread (`sync/mod.rs`) runs a round every 2 s. The engine reads both
   sides, hashing only files whose date or size changed, and writes what is
   newer here to the folder: drawings first, then the items that name them.
2. What is newer there becomes an *offer*, announced with `sync-offer` until it
   is taken.
3. `receive` in `lib/sync.ts` waits for a pause if the open canvas is affected,
   saves everything, takes the editor off that canvas (`held` in the store) and
   calls `sync_take`. `applyBatch` merges the result into the library, which is
   saved before `sync_commit` lets Rust replace the drawings.

**What is newer** is decided by counters, not dates. Every synced file carries a
clock: for each Mac, how many changes of its own went into this version. If one
clock covers the other, that side is newer; if neither does, both changed. Then
a drawing is kept twice, and for an item the later `changedAt` wins. Hashes
alone can't tell: when two Macs edit offline and iCloud silently picks one file,
the losing Mac sees a file it never had, and would take it for a plain update.

**Deletions are statements, not absences.** `stampChanges` (`lib/syncFields.ts`)
runs on every library change; it stamps `changedAt` and lists deleted ids in
`library.deleted`. The engine turns those into items marked `deleted`. A file
that is merely missing, from a half-finished download or someone tidying in
Finder, is written again.

**Changes that are fine alone can clash together** (a folder moved into another
on each Mac makes a loop). `repairLibrary` (`lib/repair.ts`) settles these the
same way on every Mac.

iCloud details are in `sync/files.rs`: reads and writes go through
`NSFileCoordinator`, files that aren't downloaded are noticed without opening
them, and conflict copies such as `x 2.json` are taken in and removed.

`sync/simulation.rs` plays random stories of two Macs and an iCloud that
reorders, drops and duplicates, and checks that both end up the same and no
stroke is lost. A failing story prints its seed:
`SYNC_SEED=<n> cargo test two_macs`. `SYNC_STORIES=<n>` plays more.

### Import

`views/ImportDialog.tsx` walks source → preview → running → done.
`lib/importer.ts` turns a source (folder scan, picked files, or Excalidraw+
listing from `import.rs`) into `ImportItem`s. `lib/importPlan.ts` plans the
spaces, folders and canvases (reusing same-named folders, skipping refs already
imported). `runImport` adds the folders first, then writes each scene and adds
its canvas node one at a time, so stopping halfway leaves a consistent library.
Empty folders left by failures are removed at the end.

The Excalidraw+ key is saved by `plus_set_key` in the Keychain and never sent
back to the web view; `api_get` adds it as a bearer token and retries on 429.

### Theme

The web view owns the choice (`lib/theme.ts`, localStorage
`excalispace.theme`). On change it calls `apply_theme`, which ticks the menu
and sets the window appearance. A menu click ticks first in Rust, then the
web view applies and saves.

## Key decisions

- **Tauri, not Electron.** Small app, real native menus and window, file I/O in
  Rust.
- **Local files, one standard `.excalidraw` per canvas.** No lock-in: the data
  folder is readable without the app, and Export All gives a plain folder tree.
- **The web view has no file access.** Every read and write is a named Rust
  command that validates its input (`check_id`, `check_component`), and save
  panels run in Rust. A bug in the UI can't write outside the data folder.
- **Atomic writes and backups.** Temp file, fsync, rename; `library.prev.json`
  plus daily copies, since one bad `library.json` would lose the whole tree.
- **Release and Dev never share data.** Decided once in `variant.rs`, one-sided
  so a mistake falls back to Dev, never to the real library.
- **One command table** for menu bar and keys, so a shortcut works whichever
  side sees the key first.
- **Pointer events for drag and drop**, not HTML5 drag, because WebKit web views
  and Tauri's file-drop handling make HTML5 drags unreliable.
- **Measure the traffic lights** rather than hard-code them, since their size
  and spacing change between macOS versions.

## Builds and releases

- `npm run app:dev` / `app:build:dev`: Excalispace Dev.
- `npm run app:build`: release `.app` on your own Mac.
- `.github/workflows/release.yml`: on GitHub's macOS runners, builds and tests
  Apple silicon and Intel on every push; on a version tag (or Actions › Release
  › Run workflow) publishes both `.dmg` files as a GitHub release, ad-hoc
  signed and not notarised. Release text: `.github/release-notes.md`.
- `npm run release -- <tag>` (`scripts/release.mjs`): the same release built on
  your own Mac, with the merged pull requests added to the release text.

## Tests

- TypeScript (Vitest, `npm test`): `*.test.ts` beside the code they test. Pure
  logic only: tree, import and export plans, scene repair, theme, prefs,
  colours, layout, swipe, window chrome, delete wording, button layout, and for
  sync: change stamps, repair, applying a batch.
- Rust (`cargo test` in `src-tauri`, after `npm run build`): id checks, atomic
  writes, backups, variant rules and the Dev copy, import scanning, search,
  export paths, PNG names, window state, theme mapping, traffic-light maths, and
  sync (see [Sync](#sync)).

No test drives the real window; Mac-only behaviour (vibrancy, traffic lights,
Keychain, native menus) is checked by hand on a Mac.
