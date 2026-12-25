//! Local file storage for the library and its canvases.
//!
//! Layout under the OS data directory (macOS: ~/Library/Application Support).
//! Release builds use `Excalispace/`; dev builds use `Excalispace Dev/` (see variant.rs):
//!   Excalispace/library.json            spaces, folders, canvas metadata
//!   Excalispace/scenes/<id>.excalidraw  one standard Excalidraw file per canvas
//!   Excalispace/thumbnails/<id>.png     small preview per canvas (rebuilt on save)
//!   Excalispace/library.excalidrawlib   the editor's Library, shared by all canvases
//!   Excalispace/backups/library.prev.json  the library as it was before the last save
//!   Excalispace/backups/library-<date>.json  one copy a day, newest 10 kept
//!   Excalispace/sync.json               only with sync on: see sync/state.rs
//!   Excalispace/sync-trash/             drawings another Mac deleted, kept 30 days
//!
//! Every write goes to a temp file first and is then renamed over the target,
//! so a crash mid-write never leaves a truncated file. The web view has no
//! file-system permission of its own; these commands are its only way in.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use tauri::{AppHandle, Manager};

type CmdResult<T> = Result<T, String>;

pub(crate) fn root(app: &AppHandle) -> CmdResult<PathBuf> {
    let base = app.path().data_dir().map_err(|e| e.to_string())?;
    let dir = base.join(crate::variant::of(app).data_folder());
    fs::create_dir_all(dir.join("scenes")).map_err(|e| e.to_string())?;
    fs::create_dir_all(dir.join("backups")).map_err(|e| e.to_string())?;
    fs::create_dir_all(dir.join("thumbnails")).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Canvas ids come from the web view; only allow short url-safe ids so a
/// crafted id can't point outside the scenes folder.
pub(crate) fn check_id(id: &str) -> CmdResult<()> {
    let ok = !id.is_empty()
        && id.len() <= 64
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    if ok {
        Ok(())
    } else {
        Err(format!("invalid canvas id: {id:?}"))
    }
}

pub(crate) fn scene_path(app: &AppHandle, id: &str) -> CmdResult<PathBuf> {
    check_id(id)?;
    Ok(root(app)?.join("scenes").join(format!("{id}.excalidraw")))
}

fn thumb_path(app: &AppHandle, id: &str) -> CmdResult<PathBuf> {
    check_id(id)?;
    Ok(root(app)?.join("thumbnails").join(format!("{id}.png")))
}

/// Held while library files are written, and while sync reads or replaces
/// them, so neither sees the other halfway.
pub(crate) fn lock() -> std::sync::MutexGuard<'static, ()> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Write `contents` to `path` atomically: temp file in the same folder, fsync, rename.
pub(crate) fn write_atomic(path: &Path, contents: &str) -> CmdResult<()> {
    let n = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp = path.with_extension(format!("tmp{}-{n}", std::process::id()));
    let result = (|| -> std::io::Result<()> {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(contents.as_bytes())?;
        f.sync_all()?;
        fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result.map_err(|e| format!("writing {}: {e}", path.display()))
}

fn read_optional(path: &Path) -> CmdResult<Option<String>> {
    match fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("reading {}: {e}", path.display())),
    }
}

#[tauri::command]
pub fn data_dir(app: AppHandle) -> CmdResult<String> {
    Ok(root(&app)?.display().to_string())
}

#[tauri::command]
pub fn load_library(app: AppHandle) -> CmdResult<Option<String>> {
    read_optional(&root(&app)?.join("library.json"))
}

#[tauri::command]
pub fn save_library(app: AppHandle, json: String) -> CmdResult<()> {
    // Refuse to write something that isn't JSON; a bad write would lose the whole library.
    serde_json::from_str::<serde_json::Value>(&json).map_err(|e| format!("library is not valid JSON: {e}"))?;
    let dir = root(&app)?;
    let _guard = lock();
    let path = dir.join("library.json");
    if path.exists() {
        // Keep the previous version, so one bad save can be undone by hand,
        // and one copy per day for the last BACKUP_DAYS days.
        let backups = dir.join("backups");
        let _ = fs::copy(&path, backups.join("library.prev.json"));
        let _ = daily_backup(&path, &backups, &today());
    }
    write_atomic(&path, &json)
}

const BACKUP_DAYS: usize = 10;

/// Today's date (UTC) as YYYY-MM-DD.
pub(crate) fn today() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    civil_date((secs / 86_400) as i64)
}

/// Days since 1970-01-01 to a calendar date (Howard Hinnant's algorithm).
fn civil_date(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Copy `library` to `backups/library-<date>.json` once per day and keep the newest BACKUP_DAYS.
fn daily_backup(library: &Path, backups: &Path, date: &str) -> std::io::Result<()> {
    let target = backups.join(format!("library-{date}.json"));
    if !target.exists() {
        fs::copy(library, &target)?;
    }
    let mut dated: Vec<PathBuf> = fs::read_dir(backups)?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("library-") && n.ends_with(".json"))
        })
        .collect();
    dated.sort(); // ISO dates sort by name
    let extra = dated.len().saturating_sub(BACKUP_DAYS);
    for old in &dated[..extra] {
        fs::remove_file(old)?;
    }
    Ok(())
}

#[tauri::command]
pub fn load_scene(app: AppHandle, id: String) -> CmdResult<Option<String>> {
    read_optional(&scene_path(&app, &id)?)
}

#[tauri::command]
pub fn save_scene(app: AppHandle, id: String, json: String) -> CmdResult<()> {
    serde_json::from_str::<serde_json::Value>(&json).map_err(|e| format!("scene is not valid JSON: {e}"))?;
    let path = scene_path(&app, &id)?;
    let _guard = lock();
    write_atomic(&path, &json)
}

/// Remove a canvas's scene file and its preview.
#[tauri::command]
pub fn delete_scene(app: AppHandle, id: String) -> CmdResult<()> {
    let _guard = lock();
    remove_if_present(&scene_path(&app, &id)?)?;
    remove_if_present(&thumb_path(&app, &id)?)
}

/// Remove a canvas preview (the canvas became empty).
#[tauri::command]
pub fn delete_thumbnail(app: AppHandle, id: String) -> CmdResult<()> {
    remove_if_present(&thumb_path(&app, &id)?)
}

fn remove_if_present(path: &Path) -> CmdResult<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("deleting {}: {e}", path.display())),
    }
}

/// Save a canvas preview. `png_base64` is the PNG without a data: prefix.
#[tauri::command]
pub fn save_thumbnail(app: AppHandle, id: String, png_base64: String) -> CmdResult<()> {
    let bytes = B64.decode(png_base64.as_bytes()).map_err(|e| format!("bad thumbnail data: {e}"))?;
    if !bytes.starts_with(b"\x89PNG") {
        return Err("thumbnail is not a PNG".into());
    }
    let path = thumb_path(&app, &id)?;
    let tmp = path.with_extension("png.tmp");
    fs::write(&tmp, &bytes).and_then(|_| fs::rename(&tmp, &path)).map_err(|e| e.to_string())
}

/// A canvas preview as a data: URL, or None when it hasn't been made yet.
#[tauri::command]
pub fn load_thumbnail(app: AppHandle, id: String) -> CmdResult<Option<String>> {
    match fs::read(thumb_path(&app, &id)?) {
        Ok(bytes) => Ok(Some(format!("data:image/png;base64,{}", B64.encode(bytes)))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn load_library_items(app: AppHandle) -> CmdResult<Option<String>> {
    read_optional(&root(&app)?.join("library.excalidrawlib"))
}

#[tauri::command]
pub fn save_library_items(app: AppHandle, json: String) -> CmdResult<()> {
    serde_json::from_str::<serde_json::Value>(&json).map_err(|e| format!("library items are not valid JSON: {e}"))?;
    let path = root(&app)?.join("library.excalidrawlib");
    let _guard = lock();
    write_atomic(&path, &json)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_path_tricks_in_ids() {
        assert!(check_id("abc_DEF-123").is_ok());
        for bad in ["", "../x", "a/b", "a.b", "a b", &"x".repeat(65)] {
            assert!(check_id(bad).is_err(), "{bad:?} should be rejected");
        }
    }

    #[test]
    fn dates_from_days() {
        assert_eq!(civil_date(0), "1970-01-01");
        assert_eq!(civil_date(11_016), "2000-02-29");
        assert_eq!(civil_date(20_798), "2026-12-11");
    }

    #[test]
    fn keeps_one_backup_a_day_for_ten_days() {
        let dir = std::env::temp_dir().join(format!("excalispace-backup-{}", std::process::id()));
        let backups = dir.join("backups");
        fs::create_dir_all(&backups).unwrap();
        let lib = dir.join("library.json");
        fs::write(&lib, "{}").unwrap();
        fs::write(backups.join("library.prev.json"), "{}").unwrap();
        for day in 1..=12 {
            daily_backup(&lib, &backups, &format!("2026-12-{day:02}")).unwrap();
            daily_backup(&lib, &backups, &format!("2026-12-{day:02}")).unwrap();
        }
        let mut names: Vec<String> =
            fs::read_dir(&backups).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        assert_eq!(names.len(), 11, "10 dated copies plus library.prev.json");
        assert_eq!(names[0], "library-2026-12-03.json");
        assert!(names.contains(&"library.prev.json".to_string()));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn atomic_write_replaces_file() {
        let dir = std::env::temp_dir().join(format!("excalispace-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("f.json");
        write_atomic(&path, "{\"a\":1}").unwrap();
        write_atomic(&path, "{\"a\":2}").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"a\":2}");
        let leftovers = fs::read_dir(&dir).unwrap().count();
        assert_eq!(leftovers, 1, "no temp files should remain");
        fs::remove_dir_all(&dir).unwrap();
    }
}
