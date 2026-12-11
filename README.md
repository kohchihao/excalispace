# Excalispace

A Mac app (Tauri 2 + React + TypeScript) for organising Excalidraw canvases into
Arc-style spaces and folders, stored as local files. The editor is the real
`@excalidraw/excalidraw` component.

Status: **M1 to M5 built** and checked on Linux (WebKitGTK) in the cloud
workspace. The Mac-only parts (inset title bar, translucent sidebar, macOS menu
bar, Keychain) still need a first run on a Mac. See the plan doc for details.

## Run it on your Mac

Needs Node 20+ and Rust (`rustup`), plus Xcode Command Line Tools.

```sh
npm install          # also copies Excalidraw's fonts into public/fonts for offline use
npm run app:dev      # opens Excalispace Dev with hot reload (its own data, see below)
```

The UI also runs in a plain browser with `npm run dev` (http://localhost:1420);
there it stores data in localStorage instead of files, and import, export and
the keychain are off.

## Dev and release: keeping your real drawings safe

There are two variants of the app, and they never share data:

| | Excalispace (release) | Excalispace Dev |
| --- | --- | --- |
| How you get it | `npm run app:build` | `npm run app:dev` (hot reload) or `npm run app:build:dev` |
| Data folder | `~/Library/Application Support/Excalispace` | `~/Library/Application Support/Excalispace Dev` |
| Bundle id | `app.excalispace.desktop` | `app.excalispace.desktop.dev` |
| Excalidraw+ key | its own Keychain entry | its own Keychain entry |
| Looks like | normal | red **DEV** badge in the sidebar, "Excalispace Dev" name |

So you can keep the installed app open for real work while developing. Any
debug build counts as Dev too, so a plain `npm run tauri dev` also stays away
from your real data (it just keeps the release name and bundle id).

**Testing with real drawings:** in Excalispace Dev, choose **Canvas › Copy Real
Library into Dev…**. It copies your real library over the Dev one after asking.
It only reads the real folder, never writes to it. The Dev data you had before is
kept in `Excalispace Dev (before copy)` (one copy, replaced each time). The item
doesn't exist in the release app.

The rule lives in `src-tauri/src/variant.rs`: only an optimised build with
exactly the release bundle id is Release; everything else is Dev.

## Build the app for yourself

```sh
npm run app:build        # same as: npm run tauri build -- --bundles app
```

The app lands in `src-tauri/target/release/bundle/macos/Excalispace.app`. Drag it
into `/Applications`.

It isn't signed or notarised, so the first time macOS may say it "can't be
opened" or "is damaged". It was built on your own Mac, so that's only the
quarantine flag. Either right-click the app and choose Open, or run:

```sh
xattr -cr /Applications/Excalispace.app
```

A universal build (Apple silicon and Intel) needs both Rust targets:
`rustup target add aarch64-apple-darwin x86_64-apple-darwin`, then
`npm run tauri build -- --target universal-apple-darwin --bundles app`.

## Moving off Excalidraw+

Canvas menu, **Import…** (or the Import row in the sidebar):

- **From Excalidraw+:** paste an API key from your Excalidraw+ workspace
  settings. The key is kept in the macOS Keychain and only sent to
  api.excalidraw.com. Each collection becomes a folder, or tick "Make each
  collection its own space". Scenes you already imported are skipped, so you
  can run it again later to pick up new ones.
- **From files:** pick a folder of `.excalidraw` files (subfolders become
  folders) or pick files. Files are copied, not moved.

The Excalidraw+ importer follows the public API docs
(https://plus.excalidraw.com/docs/api) and was tested against a stand-in server,
not a real workspace. If something looks off on the first real run, the
preview step shows what will be created before anything is written.

## Where your data lives

Canvas menu, **Show Data Folder** opens it in Finder. Excalispace Dev uses
`Excalispace Dev/` instead, with the same layout.

```
~/Library/Application Support/Excalispace/
  library.json                   spaces, folders, canvas names and order
  scenes/<canvasId>.excalidraw   one standard Excalidraw file per canvas
  thumbnails/<canvasId>.png      previews for the All canvases grid
  library.excalidrawlib          the editor's Library, shared by all canvases
  backups/library.prev.json      library.json as it was before the last save
  backups/library-<date>.json    one copy a day, the newest 10 kept
```

Scene files open in excalidraw.com as-is. A canvas you never drew on has no file yet.

Canvas menu, **Export All Canvases…** copies every canvas into a new dated
folder, laid out as `Space / Folder / Canvas.excalidraw` (archived ones under
`Space / Archive`).

## Shortcuts

| Shortcut | Action |
| --- | --- |
| ⌘N (or ⌘T) | New canvas, at the top of the folder in focus (File › New Canvas) |
| ⇧⌘N | New folder |
| ⌘O | Jump to any canvas, folder or space; also finds words written inside drawings |
| ⇧⌘M | Move the open canvas to another folder or space |
| ⌃⌘G | All canvases grid |
| ⌃1 … ⌃9 | Switch to space 1–9 |
| ⌥⌘← / ⌥⌘→ | Previous / next space (or swipe left/right with two fingers on the sidebar) |
| ⌃Tab / ⌃⇧Tab | Next / previous canvas in the space |
| ⌃⌘S | Show / hide sidebar |
| ⇧⌘F | Focus mode (hides app chrome and Excalidraw's panels) |
| ⌘S | Save now (saving is automatic anyway) |

Hiding the sidebar and focus mode slide the sidebar and header in and out
(about 200ms) instead of snapping. With Reduce motion turned on in macOS
settings they switch at once.

On macOS the traffic lights, the sidebar button and the breadcrumbs share one
row across the top (the sidebar's top row too). The sidebar button sits right
after the green button, and stays in that spot whether the sidebar is open or closed
(in full screen it moves to the corner). The app measures where macOS put the
buttons, so it follows their size on any macOS version. To nudge it, change
`TOGGLE_GAP`, `TOGGLE_SIZE` or `AFTER_TOGGLE` in `src/lib/windowChrome.ts`, or
the buttons' own spot with `trafficLightPosition` (x 16, y 28) in
`src-tauri/tauri.macos.conf.json`.

**View › Theme** switches between Light, Dark and Match System (the default,
which follows your Mac's appearance). The choice applies to the sidebar, the
title bar and every canvas, and is remembered between launches. Excalidraw's
own theme toggle is hidden so the two never disagree.

**Where new canvases go:** into the folder you last clicked (it gets a coloured
edge), or, if you haven't clicked one, the folder of the canvas you have open.
Click the empty space under the tree to send them to the space's top level.
The folder opens if it was closed, and the new canvas starts with its name
ready to type. New canvases go at the top of their folder, under any
subfolders, and new folders go at the top of the subfolders. Imported canvases
and folders are added at the end, in the order of the source.

Drag canvases and folders in the sidebar to reorder them, drop on a folder to
move inside it, or drop on a space chip to move to that space. Double-click to
rename. Right-click for pin, rename, move to, archive and delete. Right-click a
space chip to rename it, change its colour (ten colours; it tints the chip, the
sidebar and the space's dot in ⌘O) or delete it. Deleting a canvas, folder or space asks first in a dialog in the
middle of the window; for canvases and folders it also offers Archive instead,
which keeps the files. Cancel has focus, so Return only deletes once you Tab to
Delete. Archived canvases are in the Archive row at
the bottom of the sidebar.

The space chips sit in one row at the bottom of the sidebar. When there are more
than fit, the row scrolls sideways (trackpad, or the mouse wheel over the row),
faded edges show there are more, the **+** stays pinned at the end, and the
active space's chip scrolls into view when you switch. Over the chip row the
two-finger swipe scrolls the row; anywhere else in the sidebar it still switches
spaces.

The sidebar search matches canvas names first, then words inside drawings
(text and frame names) across all spaces.

## Code map (suggested review order)

1. `src/lib/types.ts` — the data model.
2. `src-tauri/src/storage.rs` — file commands, atomic writes, id validation, daily backups.
3. `src/lib/storage.ts` — the `StorageAdapter` the UI talks to (Tauri or browser). A sync backend would be another adapter.
4. `src/lib/tree.ts`, `src/lib/store.ts` — tree helpers (placement, drop targets, fuzzy match) and the Zustand store.
5. `src/components/CanvasView.tsx`, `src/lib/scene.ts`, `src/lib/thumbnails.ts` — Excalidraw bound to one canvas, scene repair, previews.
6. `src/components/Sidebar.tsx`, `Tree.tsx`, `Header.tsx`, `src/lib/drag.ts`, `src/lib/swipe.ts` — the Arc-style chrome.
7. `src/views/` — All canvases grid, Archive, jump bar, Import dialog.
8. `src/lib/importPlan.ts`, `src/lib/importer.ts`, `src-tauri/src/import.rs` — import planning, folder scan, Excalidraw+ API client, Keychain.
9. `src-tauri/src/search.rs`, `src/lib/search.ts` — search inside drawings.
10. `src/lib/exportPlan.ts`, `src/lib/exporter.ts`, `src-tauri/src/export.rs` — Export all and Show data folder.
11. `src/lib/commands.ts`, `src-tauri/src/menu.rs` — shortcuts and the native menu (same command ids).
12. `src/lib/theme.ts`, `src-tauri/src/theme.rs` — View › Theme choice, saved in the web view, mirrored in the menu ticks and window appearance.
13. `src/lib/spaces.ts`, `src/components/ColorPicker.tsx` — space colour changes and the palette.
14. `src-tauri/src/variant.rs`, `src/lib/devVariant.ts` — Release vs Dev data folders and Copy Real Library into Dev.
15. `src/lib/layout.ts`, "Layout animation" in `src/styles.css` — sidebar and header slide in and out; the editor re-measures when they stop.
16. `src/lib/windowChrome.ts`, `src-tauri/src/window_chrome.rs` — macOS sidebar button lined up with the measured traffic lights.
17. `src/components/ConfirmDialog.tsx`, `src/components/DeleteConfirm.tsx`, `src/lib/deleteCopy.ts` — the centred delete confirmation and its wording.

Tests: `npm test` (TypeScript) and `cargo test` in `src-tauri` (Rust).

## Later

- Sync: the `StorageAdapter` seam is where a Convex (or other) backend would go. Not built.
- Signing and notarising, if the app is ever shared beyond your own Mac.
