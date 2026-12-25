//! Sync between Macs through a folder in iCloud Drive (or any synced folder).
//!
//! This file is the connection to the app: a thread that runs a round every
//! two seconds, and the commands the web view uses. The work itself is in
//! `engine.rs`, the decisions in `rules.rs`. ARCHITECTURE.md › Sync has the
//! whole picture.

mod engine;
mod files;
mod local;
mod rules;
#[cfg(test)]
mod simulation;
mod state;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::storage;
use engine::{Batch, Counts, Engine};
use state::Saved;

type CmdResult<T> = Result<T, String>;

/// How often the folder is checked.
const TICK: Duration = Duration::from_secs(2);
/// The same, while something is on its way.
const SOON: Duration = Duration::from_millis(700);
/// How long quitting waits for the last edits to reach the folder.
const FLUSH: Duration = Duration::from_secs(2);

#[derive(Serialize, Clone, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    on: bool,
    /// "iCloud Drive", "Dropbox" or the folder's name.
    place: String,
    path: String,
    /// This Mac has iCloud Drive turned on.
    icloud: bool,
    trouble: Option<String>,
    /// Files and items that haven't arrived yet.
    waiting: usize,
    /// Canvases whose drawing hasn't arrived yet.
    undrawn: Vec<String>,
}

enum Wake {
    Round,
    Flush(Sender<()>),
}

pub struct Sync {
    engine: Mutex<Option<Engine>>,
    status: Mutex<Status>,
    /// The folder picked, until the user confirms it.
    picked: Mutex<Option<PathBuf>>,
    wake: Mutex<Sender<Wake>>,
}

fn hold<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Pick up where the last launch left off, and start the thread.
pub fn start(app: &AppHandle) {
    let (send, inbox) = channel();
    let engine = storage::root(app).ok().and_then(|data| {
        let mut saved = Saved::load(&data)?;
        let hardware = hardware();
        if saved.hardware != hardware {
            // The data folder was copied from another Mac, which still uses this name.
            saved.me = engine::new_name();
            saved.hardware = hardware;
        }
        let engine = Engine::new(&data, saved);
        engine.empty_trash();
        Some(engine)
    });
    let sync = Sync { engine: Mutex::new(engine), status: Mutex::default(), picked: Mutex::default(), wake: Mutex::new(send) };
    *hold(&sync.status) = describe(hold(&sync.engine).as_ref(), None);
    app.manage(sync);

    let app = app.clone();
    std::thread::spawn(move || {
        let mut wait = SOON;
        loop {
            let flush = match inbox.recv_timeout(wait) {
                Ok(Wake::Flush(done)) => Some(done),
                Ok(Wake::Round) | Err(RecvTimeoutError::Timeout) => None,
                Err(RecvTimeoutError::Disconnected) => return,
            };
            wait = run_round(&app, flush.is_some());
            if let Some(done) = flush {
                let _ = done.send(());
            }
        }
    });
}

fn run_round(app: &AppHandle, now: bool) -> Duration {
    let sync = app.state::<Sync>();
    let mut engine = hold(&sync.engine);
    let trouble = engine.as_mut().and_then(|e| e.round(now).err());
    let offer = engine.as_ref().filter(|e| e.has_offer()).map(|e| e.offered_scenes());
    let wait = if engine.as_ref().is_some_and(|e| e.again) { SOON } else { TICK };
    publish(app, &sync, describe(engine.as_ref(), trouble));
    drop(engine);
    if let Some(scenes) = offer {
        let _ = app.emit("sync-offer", scenes);
    }
    wait
}

fn describe(engine: Option<&Engine>, trouble: Option<String>) -> Status {
    let icloud = icloud_drive().is_some();
    let Some(engine) = engine else { return Status { icloud, ..Status::default() } };
    let dir = &engine.saved.dir;
    Status {
        on: true,
        place: place(dir),
        path: dir.display().to_string(),
        icloud,
        waiting: if trouble.is_some() { 0 } else { engine.waiting },
        undrawn: engine.undrawn.clone(),
        trouble,
    }
}

fn publish(app: &AppHandle, sync: &Sync, status: Status) {
    let mut current = hold(&sync.status);
    if *current != status {
        *current = status.clone();
        let _ = app.emit("sync-status", status);
    }
}

/// Says which Mac this is, as a hash that stays in the data folder.
fn hardware() -> String {
    #[cfg(target_os = "macos")]
    let id = std::process::Command::new("/usr/sbin/ioreg")
        .args(["-rd1", "-c", "IOPlatformExpertDevice"])
        .output()
        .ok()
        .and_then(|out| {
            let text = String::from_utf8_lossy(&out.stdout).into_owned();
            text.lines().find(|l| l.contains("IOPlatformUUID")).map(str::to_string)
        });
    #[cfg(not(target_os = "macos"))]
    let id = fs::read_to_string("/etc/machine-id").ok();
    rules::hash(id.as_deref().unwrap_or("").trim())
}

fn icloud_drive() -> Option<PathBuf> {
    let dir = std::env::home_dir()?.join("Library/Mobile Documents/com~apple~CloudDocs");
    dir.is_dir().then_some(dir)
}

/// What to call the place a folder is in.
fn place(dir: &Path) -> String {
    let parts: Vec<&str> = dir.iter().filter_map(|p| p.to_str()).collect();
    if parts.contains(&"com~apple~CloudDocs") {
        return "iCloud Drive".into();
    }
    // ~/Library/CloudStorage/GoogleDrive-me@example.com
    if let Some(service) = parts.iter().position(|p| *p == "CloudStorage").and_then(|i| parts.get(i + 1)) {
        return match service.split('-').next().unwrap_or(service) {
            "GoogleDrive" => "Google Drive".into(),
            name => name.into(),
        };
    }
    if parts.contains(&"Dropbox") {
        return "Dropbox".into();
    }
    parts.iter().rev().find(|p| !p.starts_with("Excalispace")).or(parts.last()).unwrap_or(&"").to_string()
}

/// The folder to use when the user picks `dir`: a new one inside it, unless it already is one.
fn folder_in(dir: &Path, name: &str) -> PathBuf {
    let already = dir.file_name().is_some_and(|n| n == name) || dir.join("excalispace.json").exists();
    if already {
        dir.to_path_buf()
    } else {
        dir.join(name)
    }
}

/// The path with links followed, for as much of it as exists.
fn resolved(path: &Path) -> PathBuf {
    if let Ok(real) = path.canonicalize() {
        return real;
    }
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => resolved(parent).join(name),
        _ => path.to_path_buf(),
    }
}

fn overlap(a: &Path, b: &Path) -> bool {
    let (a, b) = (resolved(a), resolved(b));
    a.starts_with(&b) || b.starts_with(&a)
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn sync_status(sync: State<'_, Sync>) -> Status {
    hold(&sync.status).clone()
}

/// What connecting to the picked folder would bring together.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    place: String,
    path: String,
    folder: Counts,
    here: Counts,
    /// This Mac only has the library from first launch, untouched.
    starter: bool,
}

/// Choose the sync folder: the one in iCloud Drive, or one the user picks
/// here (so the web view can't name a path). Nothing changes until
/// `sync_connect`. `None` when the user cancelled.
#[tauri::command(async)]
pub fn sync_pick(app: AppHandle, sync: State<'_, Sync>, icloud: bool) -> CmdResult<Option<Plan>> {
    let parent = if icloud {
        icloud_drive().ok_or("iCloud Drive is off on this Mac. Turn it on in System Settings › your name › iCloud.")?
    } else {
        let picked = app.dialog().file().set_title("Sync through a folder").blocking_pick_folder();
        let Some(picked) = picked else { return Ok(None) };
        picked.into_path().map_err(|e| e.to_string())?
    };
    let dir = folder_in(&parent, crate::variant::of(&app).data_folder());
    let data = storage::root(&app)?;
    if overlap(&dir, &data) {
        return Err(format!(
            "This Mac's own library is in that folder ({}). Move it back out first, or choose another folder.",
            data.display()
        ));
    }
    let folder = engine::count_folder(&dir).map_err(|e| format!("{} can't be read: {e}", dir.display()))?;
    let plan = Plan {
        place: place(&dir),
        path: dir.display().to_string(),
        folder,
        here: engine::count_local(&data),
        starter: engine::has_starter_only(&data),
    };
    *hold(&sync.picked) = Some(dir);
    Ok(Some(plan))
}

/// Start syncing with the folder `sync_pick` chose. Keeps a copy of this
/// Mac's library first.
#[tauri::command(async)]
pub fn sync_connect(app: AppHandle, sync: State<'_, Sync>) -> CmdResult<()> {
    let dir = hold(&sync.picked).take().ok_or("no folder was chosen")?;
    let data = storage::root(&app)?;
    let mut engine = hold(&sync.engine);
    back_up(&data)?;
    fs::create_dir_all(&dir).map_err(|e| format!("{} can't be made: {e}", dir.display()))?;
    *engine = Some(Engine::connect(&data, &dir, engine::new_name(), hardware())?);
    publish(&app, &sync, describe(engine.as_ref(), None));
    drop(engine);
    wake(&sync, Wake::Round);
    Ok(())
}

/// Copy the library to `backups/before-sync-<date>`.
fn back_up(data: &Path) -> CmdResult<()> {
    // Without the lock, as copying can take a while: every file is swapped in whole.
    let backups = data.join("backups");
    let base = format!("before-sync-{}", storage::today());
    let dir = (1..)
        .map(|n| backups.join(if n == 1 { base.clone() } else { format!("{base}-{n}") }))
        .find(|p| !p.exists())
        .expect("a free name");
    let copy = || -> std::io::Result<()> {
        fs::create_dir_all(dir.join("scenes"))?;
        for name in ["library.json", "library.excalidrawlib"] {
            if data.join(name).exists() {
                fs::copy(data.join(name), dir.join(name))?;
            }
        }
        for file in fs::read_dir(data.join("scenes"))?.flatten() {
            fs::copy(file.path(), dir.join("scenes").join(file.file_name()))?;
        }
        Ok(())
    };
    copy().map_err(|e| format!("a copy of this library couldn't be made, so nothing was changed: {e}"))
}

/// Stop syncing. The library here and the files in the folder both stay.
#[tauri::command(async)]
pub fn sync_stop(app: AppHandle, sync: State<'_, Sync>) -> CmdResult<()> {
    forget(&app, &sync);
    match fs::remove_file(storage::root(&app)?.join(state::FILE)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// Let go of the folder without touching `sync.json`.
fn forget(app: &AppHandle, sync: &Sync) {
    let mut engine = hold(&sync.engine);
    *engine = None;
    publish(app, sync, describe(None, None));
}

/// Before the whole data folder is replaced (Copy Real Library into Dev).
pub fn detach(app: &AppHandle) {
    forget(app, &app.state::<Sync>());
}

#[tauri::command]
pub fn sync_reveal(sync: State<'_, Sync>) -> CmdResult<()> {
    let path = hold(&sync.status).path.clone();
    if path.is_empty() {
        return Err("sync is off".into());
    }
    crate::export::reveal(Path::new(&path))
}

/// What arrived from other Macs. The web view saves everything first, applies
/// this, saves the library, then calls `sync_commit`.
#[tauri::command(async)]
pub fn sync_take(sync: State<'_, Sync>) -> CmdResult<Option<Batch>> {
    hold(&sync.engine).as_mut().map_or(Ok(None), Engine::take)
}

/// Give back what `sync_take` returned: the user was faster, or saving failed.
#[tauri::command(async)]
pub fn sync_cancel(sync: State<'_, Sync>, seq: u64) {
    if let Some(engine) = hold(&sync.engine).as_mut() {
        engine.cancel(seq);
    }
    wake(&sync, Wake::Round);
}

/// Returns the canvases whose drawing was replaced.
#[tauri::command(async)]
pub fn sync_commit(app: AppHandle, sync: State<'_, Sync>, seq: u64, skipped: Vec<String>) -> CmdResult<Vec<String>> {
    let mut engine = hold(&sync.engine);
    let current = engine.as_mut().ok_or("sync is off")?;
    let replaced = current.commit(seq, &skipped);
    // Know which drawings are still missing before an editor opens on one.
    let trouble = current.quick_round().err();
    publish(&app, &sync, describe(engine.as_ref(), trouble));
    drop(engine);
    wake(&sync, Wake::Round);
    replaced
}

/// Bring the folder up to date before quitting, for as long as `FLUSH`.
#[tauri::command(async)]
pub fn sync_flush(sync: State<'_, Sync>) {
    if !hold(&sync.status).on {
        return;
    }
    let (done, wait) = channel();
    wake(&sync, Wake::Flush(done));
    let _ = wait.recv_timeout(FLUSH);
}

fn wake(sync: &Sync, what: Wake) {
    let _ = hold(&sync.wake).send(what);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn places_have_everyday_names() {
        let name = |p: &str| place(Path::new(p));
        assert_eq!(name("/Users/me/Library/Mobile Documents/com~apple~CloudDocs/Excalispace"), "iCloud Drive");
        assert_eq!(name("/Users/me/Library/CloudStorage/GoogleDrive-me@example.com/My Drive/Excalispace"), "Google Drive");
        assert_eq!(name("/Users/me/Library/CloudStorage/OneDrive-Home/Excalispace"), "OneDrive");
        assert_eq!(name("/Users/me/Dropbox/Excalispace"), "Dropbox");
        assert_eq!(name("/Volumes/Share/Drawings/Excalispace"), "Drawings");
    }

    #[test]
    fn picks_a_folder_inside_and_never_the_library_itself() {
        let root = std::env::temp_dir().join(format!("excalispace-pick-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let (cloud, data) = (root.join("cloud"), root.join("support/Excalispace"));
        fs::create_dir_all(&cloud).unwrap();
        fs::create_dir_all(&data).unwrap();
        let inside = folder_in(&cloud, "Excalispace");
        assert_eq!(inside, cloud.join("Excalispace"));
        assert_eq!(folder_in(&inside, "Excalispace"), inside);
        assert!(!overlap(&inside, &data));
        assert!(overlap(&data, &data) && overlap(&data.join("sync"), &data) && overlap(&root, &data));
        // The data folder moved into iCloud Drive with a link left in its place.
        #[cfg(unix)]
        {
            fs::remove_dir(&data).unwrap();
            fs::create_dir_all(&inside).unwrap();
            std::os::unix::fs::symlink(&inside, &data).unwrap();
            assert!(overlap(&inside, &data));
        }
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_backup_holds_the_whole_library_and_never_replaces_one() {
        let data = std::env::temp_dir().join(format!("excalispace-before-{}", std::process::id()));
        let _ = fs::remove_dir_all(&data);
        fs::create_dir_all(data.join("scenes")).unwrap();
        fs::write(data.join("library.json"), "{}").unwrap();
        fs::write(data.join("scenes/a.excalidraw"), "a").unwrap();
        back_up(&data).unwrap();
        back_up(&data).unwrap();
        let made: Vec<PathBuf> = fs::read_dir(data.join("backups")).unwrap().map(|e| e.unwrap().path()).collect();
        assert_eq!(made.len(), 2);
        for dir in made {
            assert_eq!(fs::read_to_string(dir.join("library.json")).unwrap(), "{}");
            assert_eq!(fs::read_to_string(dir.join("scenes/a.excalidraw")).unwrap(), "a");
        }
        fs::remove_dir_all(&data).unwrap();
    }
}
