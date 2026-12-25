//! Release and Dev variants, so development never touches the real library.
//!
//! - Release: identifier `app.excalispace.desktop`, data in `Excalispace/`,
//!   Keychain service `app.excalispace.desktop`. Unchanged from the first version.
//! - Dev: any debug build (`tauri dev`), or any build whose identifier isn't the
//!   release one (`npm run app:dev` / `app:build:dev` use tauri.dev.conf.json).
//!   Data in `Excalispace Dev/`, its own Keychain entry, "DEV" badge.
//!
//! The rule is deliberately one-sided: only an optimised build with exactly the
//! release identifier counts as Release, so a dev run can't fall back to the real folder.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};

pub const RELEASE_IDENTIFIER: &str = "app.excalispace.desktop";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Variant {
    Release,
    Dev,
}

impl Variant {
    pub fn detect(identifier: &str, debug_build: bool) -> Self {
        if !debug_build && identifier == RELEASE_IDENTIFIER {
            Variant::Release
        } else {
            Variant::Dev
        }
    }

    /// Folder under the OS data directory (macOS: ~/Library/Application Support).
    pub fn data_folder(self) -> &'static str {
        match self {
            Variant::Release => "Excalispace",
            Variant::Dev => "Excalispace Dev",
        }
    }

    pub fn keychain_service(self) -> &'static str {
        match self {
            Variant::Release => RELEASE_IDENTIFIER,
            Variant::Dev => "app.excalispace.desktop.dev",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Variant::Release => "Excalispace",
            Variant::Dev => "Excalispace Dev",
        }
    }
}

static VARIANT: OnceLock<Variant> = OnceLock::new();

/// The variant of this running app, worked out once from its config.
pub fn of<R: Runtime>(app: &AppHandle<R>) -> Variant {
    *VARIANT.get_or_init(|| Variant::detect(&app.config().identifier, cfg!(debug_assertions)))
}

/// For code without an app handle (the Keychain). `of()` runs first thing in
/// setup; if it somehow hasn't, assume Dev rather than risk the real data.
pub fn current() -> Variant {
    VARIANT.get().copied().unwrap_or(Variant::Dev)
}

#[tauri::command]
pub fn app_variant(app: AppHandle) -> &'static str {
    match of(&app) {
        Variant::Release => "release",
        Variant::Dev => "dev",
    }
}

// ---------------------------------------------------------------------------
// Copy the real library into Dev (Dev builds only, one way)
// ---------------------------------------------------------------------------

#[derive(Serialize, Debug, PartialEq)]
pub struct CopyResult {
    pub canvases: usize,
    /// Where the Dev data from before the copy was kept, if there was any.
    pub previous: Option<String>,
}

/// Copies the real library folder over the Dev one. Only ever reads `src`.
/// The old Dev folder is kept as "<dev> (before copy)", replacing an older one.
pub fn copy_library(src: &Path, dev: &Path) -> Result<CopyResult, String> {
    if src == dev {
        return Err("the real and Dev folders are the same".into());
    }
    if !src.join("library.json").is_file() {
        return Err(format!("No library found in {}", src.display()));
    }
    let name = dev.file_name().and_then(|n| n.to_str()).ok_or("bad Dev folder name")?;
    let staging = dev.with_file_name(format!("{name}.incoming"));
    let previous = dev.with_file_name(format!("{name} (before copy)"));

    let _ = fs::remove_dir_all(&staging);
    copy_dir(src, &staging).map_err(|e| {
        let _ = fs::remove_dir_all(&staging);
        format!("copying {}: {e}", src.display())
    })?;

    let kept = if dev.exists() {
        let _ = fs::remove_dir_all(&previous);
        fs::rename(dev, &previous).map_err(|e| format!("setting aside the old Dev data: {e}"))?;
        Some(previous.display().to_string())
    } else {
        None
    };
    // The copy is not a second Mac on the real library's sync folder.
    let _ = fs::remove_file(staging.join("sync.json"));
    let _ = fs::remove_dir_all(staging.join("sync-trash"));
    fs::rename(&staging, dev).map_err(|e| format!("moving the copy into place: {e}"))?;

    let canvases = fs::read_dir(dev.join("scenes"))
        .map(|d| d.filter_map(Result::ok).filter(|e| e.path().extension().is_some_and(|x| x == "excalidraw")).count())
        .unwrap_or(0);
    Ok(CopyResult { canvases, previous: kept })
}

/// Plain recursive copy. Symlinks are skipped so nothing outside `src` is pulled in.
fn copy_dir(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let to = dst.join(entry.file_name());
        if kind.is_dir() {
            copy_dir(&entry.path(), &to)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), &to)?;
        }
    }
    Ok(())
}

fn folder_for(app: &AppHandle, variant: Variant) -> Result<PathBuf, String> {
    Ok(app.path().data_dir().map_err(|e| e.to_string())?.join(variant.data_folder()))
}

#[tauri::command]
pub fn copy_release_into_dev(app: AppHandle) -> Result<CopyResult, String> {
    if of(&app) != Variant::Dev {
        return Err("Copying into Dev only works in Excalispace Dev".into());
    }
    crate::sync::detach(&app);
    copy_library(&folder_for(&app, Variant::Release)?, &folder_for(&app, Variant::Dev)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_an_optimised_build_with_the_release_id_is_release() {
        assert_eq!(Variant::detect(RELEASE_IDENTIFIER, false), Variant::Release);
        assert_eq!(Variant::detect(RELEASE_IDENTIFIER, true), Variant::Dev);
        assert_eq!(Variant::detect("app.excalispace.desktop.dev", false), Variant::Dev);
        assert_eq!(Variant::detect("", false), Variant::Dev);
    }

    #[test]
    fn variants_never_share_a_folder_or_keychain_entry() {
        assert_ne!(Variant::Release.data_folder(), Variant::Dev.data_folder());
        assert_ne!(Variant::Release.keychain_service(), Variant::Dev.keychain_service());
        assert_eq!(Variant::Release.data_folder(), "Excalispace"); // existing data stays put
    }

    fn write(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn listing(dir: &Path) -> Vec<(String, String)> {
        let mut out = vec![];
        for e in fs::read_dir(dir).unwrap().filter_map(Result::ok) {
            if e.file_type().unwrap().is_dir() {
                out.extend(listing(&e.path()));
            } else {
                out.push((e.path().display().to_string(), fs::read_to_string(e.path()).unwrap()));
            }
        }
        out.sort();
        out
    }

    #[test]
    fn copies_real_into_dev_and_keeps_old_dev_without_touching_real() {
        let base = std::env::temp_dir().join(format!("excalispace-variant-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let real = base.join("Excalispace");
        let dev = base.join("Excalispace Dev");
        write(&real.join("library.json"), "{\"real\":true}");
        write(&real.join("scenes/a.excalidraw"), "a");
        write(&real.join("scenes/b.excalidraw"), "b");
        write(&real.join("sync.json"), "{}");
        write(&dev.join("library.json"), "{\"dev\":true}");
        let before = listing(&real);

        let result = copy_library(&real, &dev).unwrap();
        assert_eq!(result.canvases, 2);
        assert_eq!(fs::read_to_string(dev.join("library.json")).unwrap(), "{\"real\":true}");
        assert!(!dev.join("sync.json").exists(), "Dev must not join the real sync folder");
        let previous = base.join("Excalispace Dev (before copy)");
        assert_eq!(result.previous.as_deref(), Some(previous.display().to_string().as_str()));
        assert_eq!(fs::read_to_string(previous.join("library.json")).unwrap(), "{\"dev\":true}");
        assert_eq!(listing(&real), before, "the real library must not change");
        assert!(!base.join("Excalispace Dev.incoming").exists());

        // A second copy replaces the kept one rather than piling up.
        copy_library(&real, &dev).unwrap();
        assert_eq!(fs::read_to_string(previous.join("library.json")).unwrap(), "{\"real\":true}");
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn refuses_without_a_real_library() {
        let base = std::env::temp_dir().join(format!("excalispace-variant-empty-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("Excalispace")).unwrap();
        assert!(copy_library(&base.join("Excalispace"), &base.join("Excalispace Dev")).is_err());
        assert!(!base.join("Excalispace Dev").exists());
        let _ = fs::remove_dir_all(&base);
    }
}
