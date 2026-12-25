# Excalispace

A Mac app for keeping Excalidraw canvases in Arc-style **spaces** and
**folders**, stored as plain files on your Mac. The editor is the real
`@excalidraw/excalidraw` component, so every canvas is a standard
`.excalidraw` file that also opens on excalidraw.com.

Built with Tauri 2 (Rust), React 19, TypeScript, Zustand and Excalidraw 0.18.

**Status: alpha (0.1.0).** It works day to day, but back up anything you
can't lose (Canvas › Export All Canvases…). See [Known limits](#known-limits).

- [ARCHITECTURE.md](ARCHITECTURE.md): how the app is put together and why.
- [FEATURES.md](FEATURES.md): every feature and the files and functions that hold it.

## Install an alpha build

1. Open [Releases](https://github.com/kohchihao/excalispace/releases) and
   download the `.dmg` for your Mac:
   - `Excalispace_<version>_aarch64.dmg` for Apple silicon (M1 and later)
   - `Excalispace_<version>_x64.dmg` for Intel
2. Open the `.dmg` and drag **Excalispace** into **Applications**.

The builds are ad-hoc signed but **not notarised** by Apple, so macOS stops
the app the first time:

1. Open the app once. macOS says it can't check it. Click **Done**.
2. Open **System Settings › Privacy & Security**, scroll down and click
   **Open Anyway** next to Excalispace.

If macOS says the app "is damaged", clear the download quarantine flag and open
it again:

```sh
xattr -dr com.apple.quarantine /Applications/Excalispace.app
```

A Mac managed by an employer (MDM such as Jamf or Kandji) may block apps that
aren't notarised, and **Open Anyway** may not show. Only IT can allow it there.

There is no auto-update. A new build means downloading the new `.dmg` and
replacing the app. Your drawings stay where they are (see
[Where your data lives](#where-your-data-lives)).

## What it does

- **Spaces:** each has a name, colour and icon. The window takes a tint of the
  active space's colour. Space chips sit in one scrolling row at the bottom of
  the sidebar. Switch with ⌃1–⌃9, ⌥⌘← / ⌥⌘→, or a two-finger swipe on the sidebar.
- **Folders and canvases:** a tree per space. Drag to reorder, drop on a folder
  to move inside it, drop on a space chip to move to that space. Double-click to
  rename. Pin canvases to show them as tiles at the top of the sidebar.
- **Right-click menus** are real macOS menus: Open, Open in Focus Mode, Rename,
  Duplicate, Pin, Move to…, Move to Space ›, Show in Finder, Export as PNG…,
  Move to Archive, Delete…. Spaces have Edit Space…, Rename, Move Left/Right
  and Delete Space….
- **New canvases** go into the folder you last clicked (or the open canvas's
  folder), at the top. Click the empty area under the tree to target the space's
  top level. New folders also go first.
- **The editor:** one Excalidraw editor per canvas, with its own undo history.
  Saving is automatic. While edits wait to be written, the close button shows a
  dot. Each canvas reopens where you left the view. The editor's Library is
  shared by all canvases.
- **All canvases** (⌃⌘G): a grid of previews for this space or all spaces,
  sorted by Recent or Name.
- **Archive:** hides canvases or folders without deleting the files. Restore
  puts them back, or at the top level if their folder is gone.
- **Delete** asks first in a centred card. For canvases and folders it offers
  Move to Archive as the default. Deleting the open canvas shows the space's
  canvas grid.
- **Search:** the sidebar search matches canvas names, then words inside
  drawings (text and frame names), in this space or all spaces.
- **Go to (⌘O):** jump to any canvas, folder or space, or to words inside a
  drawing. ⌘↩ makes a new canvas named after what you typed. ⌥↩ shows the
  result in the sidebar. ⇧⌘M opens the same bar to pick where to move a canvas.
- **Focus mode** (⇧⌘F) hides the app chrome and Excalidraw's panels. The
  sidebar and header slide in and out; with Reduce motion they switch at once.
- **Import** from a folder of `.excalidraw` files or from Excalidraw+ (see
  [Moving off Excalidraw+](#moving-off-excalidraw)).
- **Export:** Export All Canvases… copies every canvas into a dated folder as
  `Space / Folder / Canvas.excalidraw`. Export as PNG… saves one canvas.
- **Sync** between your Macs through iCloud Drive or another shared folder (see
  [Sync between Macs](#sync-between-macs)).
- **Settings** (⌘,): General (library location, backups, Excalidraw+ key), Sync
  and Appearance (Light, Dark or Auto; window tint; dark canvas in dark mode).
  View › Theme also switches Light, Dark and Match System.
- **Welcome** window on the first launch, with a shortcut to Import.
- **Native Mac window:** translucent sidebar, traffic lights on the same row as
  the sidebar button and the breadcrumbs, window size and place remembered.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| ⌘N (or ⌘T) | New canvas |
| ⇧⌘N | New folder |
| ⌘O | Go to any canvas, folder or space, or words in a drawing |
| ⇧⌘M | Move the open canvas to another folder or space |
| ⌃⌘G | All canvases |
| ⌃1 … ⌃9 | Space 1–9 |
| ⌥⌘← / ⌥⌘→ | Previous / next space (or two-finger swipe on the sidebar) |
| ⌃Tab / ⌃⇧Tab | Next / previous canvas in the space |
| ⌃⌘S | Show or hide the sidebar |
| ⇧⌘F | Focus mode |
| ⌥⌘R | Show the open canvas in Finder |
| ⌘S | Save now (saving is automatic) |
| ⌘, | Settings |

Duplicate Canvas, Export Canvas as PNG…, Archive Canvas and Delete Canvas… are
in the Canvas menu without shortcuts, because ⌘D and ⌘⌫ belong to the drawing.

## Moving off Excalidraw+

Canvas › Import… (or **Import…** on an empty space, or **Import from Excalidraw+…** on the Welcome window):

- **From Excalidraw+:** paste an API key from your Excalidraw+ workspace
  settings. The key is kept in the macOS Keychain and is only sent to
  api.excalidraw.com. Each collection becomes a folder, or tick "Make each
  collection its own space". Scenes you already imported are skipped, so you
  can run it again later to pick up new ones. Remove the key in Settings › General.
- **From files:** pick a folder of `.excalidraw` files (subfolders become
  folders) or pick files. Files are copied, not moved.

A preview step shows what will be created before anything is written. You can
stop an import partway; what was written so far stays consistent.

## Sync between Macs

1. Install Excalispace on each Mac, signed in to the same Apple Account with
   iCloud Drive on.
2. On the Mac that has your drawings, open **Settings › Sync** and click
   **Use iCloud Drive…**. If macOS asks, allow Excalispace to use the folder.
3. Do the same on the other Mac. Its library is combined with the one in
   iCloud Drive; an untouched first-launch library makes way for it.

**Choose Folder…** does the same through Dropbox, Google Drive or any other
folder all your Macs share. How soon a change arrives is up to that service.

What to expect:

- Each Mac keeps its whole library, so everything works offline.
- Spaces, folders, canvases, drawings and the editor's Library sync. What is
  open, collapsed or scrolled where stays with each Mac, and so do Settings.
- If a **drawing** was changed on two Macs before they caught up, both versions
  are kept, one of them as "Name (copy)". For a **name, place, pin or archive**
  the newer change wins.
- Deleting a canvas deletes it on every Mac, unless its drawing was changed on
  another Mac meanwhile. Other Macs keep a deleted drawing for 30 days in
  `sync-trash` in the data folder.
- When a change arrives for the canvas you have open, the editor waits for a
  pause in your drawing, then reloads it. Its undo history starts over.
- Don't tidy the `Excalispace` folder in iCloud Drive by hand: files you delete
  there come back. Delete in the app instead.
- **Stop Syncing…** leaves both the library on this Mac and the folder as they are.

A copy of the library is put in `backups/before-sync-<date>` before the first sync.

## Where your data lives

Settings › General › Show in Finder (or Canvas › Show Data Folder) opens it.

```
~/Library/Application Support/Excalispace/
  library.json                   spaces, folders, canvas names and order
  scenes/<canvasId>.excalidraw   one standard Excalidraw file per canvas
  thumbnails/<canvasId>.png      previews for the All canvases grid
  library.excalidrawlib          the editor's Library, shared by all canvases
  backups/library.prev.json      library.json as it was before the last save
  backups/library-<date>.json    one copy a day, the newest 10 kept
  window-state.json              window size and place
  sync.json                      only with sync on: the folder and what was last synced
  sync-trash/                    drawings deleted on another Mac, kept 30 days
```

With sync on, `iCloud Drive/Excalispace` holds a second copy in a layout made for
syncing: `items/<id>.json`, one per space, folder and canvas, `scenes/` and
`library.excalidrawlib`.

A canvas you never drew on has no scene file yet. The theme and Appearance
switches are kept in the web view's local storage, not in this folder.

## Develop

Needs Node 20+ (CI uses 22), Rust (`rustup`) and the Xcode Command Line Tools.

```sh
npm install          # also copies Excalidraw's fonts into public/fonts (gitignored)
npm run app:dev      # Excalispace Dev with hot reload, separate data (see below)
npm test             # TypeScript tests (Vitest)
cd src-tauri && cargo test   # Rust tests (run `npm run build` once first)
```

The UI also runs in a plain browser with `npm run dev` (http://localhost:1420).
There it keeps data in localStorage, and import, export and the Keychain are off.

### Dev and release never share data

| | Excalispace (release) | Excalispace Dev |
| --- | --- | --- |
| How you get it | `npm run app:build`, or a GitHub release | `npm run app:dev` or `npm run app:build:dev` |
| Data folder | `~/Library/Application Support/Excalispace` | `~/Library/Application Support/Excalispace Dev` |
| Bundle id | `app.excalispace.desktop` | `app.excalispace.desktop.dev` |
| Excalidraw+ key | its own Keychain entry | its own Keychain entry |
| Looks like | normal | red **DEV** badge, Dev icon, "Excalispace Dev" name |

Only an optimised build with exactly the release bundle id is Release; any
debug build counts as Dev (`src-tauri/src/variant.rs`). To test with real
drawings, use **Canvas › Copy Real Library into Dev…** in the Dev app. It only
reads the real folder. The Dev data from before is kept in
`Excalispace Dev (before copy)`.

### Build the app yourself

```sh
npm run app:build    # src-tauri/target/release/bundle/macos/Excalispace.app
```

For both Apple silicon and Intel in one app:
`rustup target add aarch64-apple-darwin x86_64-apple-darwin`, then
`npm run tauri build -- --target universal-apple-darwin --bundles app`.

### Publish a release

`.github/workflows/release.yml` builds the release app on GitHub's Mac runners:

- **Every push** to any branch builds and tests both Macs and keeps the two
  `.dmg` files as run artifacts for a week. No release.
- **Actions › Release › Run workflow**, with a tag such as `v0.1.0-alpha.2`,
  tags the chosen branch's latest commit and publishes a GitHub release with
  both `.dmg` files. Pushing a `v*` tag does the same.

Or build it on your own Mac, from an up-to-date `main`:

```sh
npm run release -- v0.1.0-alpha.3 --notes   # only print the release notes
npm run release -- v0.1.0-alpha.3           # test, build, upload a draft, ask, publish
```

This needs `rustup` and the [`gh` CLI](https://cli.github.com) signed in
(`gh auth login`). It builds both `.dmg` files, and adds the pull requests
merged since the last published release to the release text. Nothing is public
until you answer `y` at the end.

Tags with a `-` (alpha, beta) become pre-releases. The release text comes from
`.github/release-notes.md`. The version inside the app comes from
`src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json`; bump all
three together.

## Known limits

- Not notarised, so macOS asks once before opening it, and managed Macs may block it.
- The Excalidraw+ importer follows the public API docs
  (https://plus.excalidraw.com/docs/api) and was tested against a stand-in
  server, not a real Excalidraw+ workspace.
- Sync is new. It is tested with simulated Macs and with two copies of the app
  sharing a folder on Linux, not yet with two real Macs and iCloud.
- Sync isn't live co-editing: two people drawing on one canvas at the same time
  end up with two versions.
- Quitting from the Dock, or logging out, can lose the last half second of
  drawing. ⌘Q and the close button save first.
- No auto-update.
- Screenshots in `docs/screenshots/` were taken on Linux during earlier
  milestones and show the older look, not the current Mac look.
