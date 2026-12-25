//! "Export all canvases" to a folder tree, and "Show data folder".

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::storage;

type CmdResult<T> = Result<T, String>;

#[derive(Deserialize)]
pub struct ExportEntry {
    id: String,
    /// Folder names, then the file name (planned in src/lib/exportPlan.ts).
    path: Vec<String>,
}

#[derive(Serialize)]
pub struct ExportResult {
    folder: String,
    exported: usize,
    /// Canvases never drawn on, so with no file to copy.
    empty: usize,
}

/// One path component from the web view: a plain name, nothing that climbs or splits.
fn check_component(part: &str) -> CmdResult<()> {
    let bad = part.is_empty()
        || part == "."
        || part == ".."
        || part.len() > 255
        || part.chars().any(|c| matches!(c, '/' | '\\' | ':' | '\0'));
    if bad {
        Err(format!("unsafe name in export path: {part:?}"))
    } else {
        Ok(())
    }
}

/// A new folder under `dest` named `base`, or `base 2`, `base 3`… if taken.
fn fresh_folder(dest: &Path, base: &str) -> CmdResult<PathBuf> {
    for n in 1..1000 {
        let name = if n == 1 { base.to_string() } else { format!("{base} {n}") };
        let candidate = dest.join(name);
        if !candidate.exists() {
            fs::create_dir(&candidate).map_err(|e| format!("creating {}: {e}", candidate.display()))?;
            return Ok(candidate);
        }
    }
    Err("couldn't find a free folder name".into())
}

fn export_into(root: &Path, entries: &[ExportEntry], scene_for: impl Fn(&str) -> CmdResult<PathBuf>) -> CmdResult<(usize, usize)> {
    let (mut exported, mut empty) = (0, 0);
    for entry in entries {
        let source = scene_for(&entry.id)?;
        entry.path.iter().try_for_each(|p| check_component(p))?;
        if entry.path.is_empty() {
            return Err("empty export path".into());
        }
        if !source.exists() {
            empty += 1;
            continue;
        }
        let target = entry.path.iter().fold(root.to_path_buf(), |p, part| p.join(part));
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("creating {}: {e}", parent.display()))?;
        }
        fs::copy(&source, &target).map_err(|e| format!("copying to {}: {e}", target.display()))?;
        exported += 1;
    }
    Ok((exported, empty))
}

/// Copy every canvas into a new dated folder inside `dest`, laid out as the sidebar shows them.
#[tauri::command]
pub fn export_canvases(app: AppHandle, dest: String, date: String, entries: Vec<ExportEntry>) -> CmdResult<ExportResult> {
    let dest = PathBuf::from(dest);
    if !dest.is_dir() {
        return Err("that folder doesn't exist".into());
    }
    check_component(&date)?;
    let root = fresh_folder(&dest, &format!("Excalispace export {date}"))?;
    let (exported, empty) = export_into(&root, &entries, |id| storage::scene_path(&app, id))?;
    if let Ok(mut last) = LAST_EXPORT.lock() {
        *last = Some(root.clone());
    }
    Ok(ExportResult { folder: root.display().to_string(), exported, empty })
}

/// Open a folder in Finder (or the system file manager).
pub(crate) fn reveal(path: &Path) -> CmdResult<()> {
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    let program = "xdg-open";
    std::process::Command::new(program)
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("couldn't open {}: {e}", path.display()))
}

#[tauri::command]
pub fn reveal_data_folder(app: AppHandle) -> CmdResult<()> {
    reveal(&storage::root(&app)?)
}

static LAST_EXPORT: std::sync::Mutex<Option<PathBuf>> = std::sync::Mutex::new(None);

/// Show the folder the last export wrote. Takes no path, so the web view can't open anything else.
#[tauri::command]
pub fn reveal_last_export() -> CmdResult<()> {
    let last = LAST_EXPORT.lock().map_err(|_| "export state poisoned".to_string())?.clone();
    match last {
        Some(path) if path.is_dir() => reveal(&path),
        _ => Err("nothing exported yet".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_names_that_climb_or_split() {
        for bad in ["", ".", "..", "a/b", "a\\b", "a:b"] {
            assert!(check_component(bad).is_err(), "{bad:?}");
        }
        assert!(check_component("Clients (2).excalidraw").is_ok());
    }

    #[test]
    fn exports_into_nested_folders_and_skips_empty_canvases() {
        let tmp = std::env::temp_dir().join(format!("excalispace-export-{}", std::process::id()));
        let scenes = tmp.join("scenes");
        fs::create_dir_all(&scenes).unwrap();
        fs::write(scenes.join("c1.excalidraw"), "{\"type\":\"excalidraw\"}").unwrap();
        let root = fresh_folder(&tmp, "Excalispace export 2026-12-11").unwrap();
        assert!(fresh_folder(&tmp, "Excalispace export 2026-12-11").unwrap().ends_with("Excalispace export 2026-12-11 2"));
        let entries = vec![
            ExportEntry { id: "c1".into(), path: vec!["Work".into(), "Clients".into(), "Acme.excalidraw".into()] },
            ExportEntry { id: "c2".into(), path: vec!["Work".into(), "Blank.excalidraw".into()] },
        ];
        let counts = export_into(&root, &entries, |id| Ok(scenes.join(format!("{id}.excalidraw")))).unwrap();
        assert_eq!(counts, (1, 1));
        assert!(root.join("Work/Clients/Acme.excalidraw").is_file());
        let bad = vec![ExportEntry { id: "c1".into(), path: vec!["..".into(), "x.excalidraw".into()] }];
        assert!(export_into(&root, &bad, |id| Ok(scenes.join(format!("{id}.excalidraw")))).is_err());
        fs::remove_dir_all(&tmp).unwrap();
    }
}
