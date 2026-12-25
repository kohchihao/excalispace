An early test build of Excalispace: a Mac app that keeps Excalidraw canvases in Arc-style spaces and folders, stored as plain files on your Mac.

## Which file to download

- **Apple silicon (M1 and later):** `Excalispace_<version>_aarch64.dmg`
- **Intel Mac:** `Excalispace_<version>_x64.dmg`

Not sure? Apple menu › About This Mac. "Chip: Apple M…" means Apple silicon.

## Opening it the first time

This build is ad-hoc signed but **not notarised** by Apple, so macOS will stop it the first time.

1. Open the `.dmg` and drag **Excalispace** into **Applications**.
2. Open it once. macOS says it can't check the app. Click **Done** (not Move to Trash).
3. Open **System Settings › Privacy & Security**, scroll down, and click **Open Anyway** next to Excalispace. Confirm with your password.

If macOS says the app "is damaged", that is the quarantine flag on a downloaded app that is not notarised. Clear it in Terminal, then open the app again:

```sh
xattr -dr com.apple.quarantine /Applications/Excalispace.app
```

**On a work laptop:** a Mac managed by your company (MDM, Jamf, Kandji and the like) may block apps that are not notarised, and "Open Anyway" may be missing. Only your IT team can allow it.

## What's in it

- Spaces with their own colour and icon, folders, pinned canvases, All canvases grid, Archive.
- The real Excalidraw editor, one undo history per canvas, saved automatically.
- ⌘O to jump to any canvas or find words inside drawings.
- Import from a folder of `.excalidraw` files or from Excalidraw+ (with an API key).
- Sync between your Macs through iCloud Drive or another shared folder (Settings › Sync, on each Mac).
- Export all canvases as plain `.excalidraw` files; daily backups of the library list.
- Light, Dark or Match System; native menus and Settings (⌘,).

Your drawings live in `~/Library/Application Support/Excalispace/`. Each canvas is a standard `.excalidraw` file that also opens on excalidraw.com.

## Known limits

- Alpha: back up anything you can't lose (Canvas › Export All Canvases…).
- Sync is new. The library is backed up before the first sync, and every Mac should run this version or later.
- The Excalidraw+ importer was tested against a stand-in server, not a real workspace. The preview step shows what will be created before anything is written.
- No auto-update. Download the next build from Releases when there is one.
