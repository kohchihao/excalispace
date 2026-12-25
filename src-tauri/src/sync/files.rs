//! Reading and writing the sync folder.
//!
//! Inside iCloud Drive (and other synced drives macOS manages), reads and
//! writes go through `NSFileCoordinator`, as Apple asks of apps that share
//! files with the sync service. Elsewhere they are plain file calls.

use std::fs;
use std::io::{self, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};

/// Changes whenever a file does: modification time and size.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Stamp(pub u64, pub u32, pub u64);

fn stamp_of(meta: &fs::Metadata) -> Stamp {
    let at = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).unwrap_or_default();
    Stamp(at.as_secs(), at.subsec_nanos(), meta.len())
}

pub fn stamp(path: &Path) -> io::Result<Stamp> {
    fs::metadata(path).map(|m| stamp_of(&m))
}

/// One file as a folder listing shows it.
pub struct Listed {
    pub name: String,
    pub stamp: Stamp,
    /// Only its name is on this Mac; reading it downloads the rest.
    pub elsewhere: bool,
}

/// The files in a folder. Hidden files are left out, except iCloud's
/// placeholders for files not downloaded yet (macOS 13 and earlier), which
/// come back under the name of the real file.
pub fn list(dir: &Path) -> io::Result<Vec<Listed>> {
    let mut out = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let Ok(name) = entry.file_name().into_string() else { continue };
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        if let Some(rest) = name.strip_prefix('.') {
            if let Some(real) = rest.strip_suffix(".icloud") {
                out.push(Listed { name: real.to_string(), stamp: stamp_of(&meta), elsewhere: true });
            }
            continue;
        }
        out.push(Listed { name, stamp: stamp_of(&meta), elsewhere: is_dataless(&meta) });
    }
    Ok(out)
}

#[cfg(target_os = "macos")]
fn is_dataless(meta: &fs::Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    const SF_DATALESS: u32 = 0x4000_0000;
    meta.st_flags() & SF_DATALESS != 0
}

#[cfg(not(target_os = "macos"))]
fn is_dataless(_: &fs::Metadata) -> bool {
    false
}

pub fn read(path: &Path) -> io::Result<String> {
    let mut out = Err(io::Error::other("the file could not be opened"));
    coordinated(path, false, &mut || out = fs::read_to_string(path))?;
    out
}

static TMP: AtomicU64 = AtomicU64::new(0);

/// Swap in a finished file, so nothing ever sees half of one.
pub fn write(path: &Path, text: &str) -> io::Result<Stamp> {
    let n = TMP.fetch_add(1, Ordering::Relaxed);
    let tmp = path.with_file_name(format!(".excalispace-{}-{n}.tmp", std::process::id()));
    // On the disk before the swap, or losing power could leave an empty file.
    let save = || {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(text.as_bytes())?;
        f.sync_all()
    };
    // Its stamp is taken before the swap too: right after it, the file at
    // `path` can already be another Mac's.
    let ours = save().and_then(|()| stamp(&tmp)).inspect_err(|_| drop(fs::remove_file(&tmp)))?;
    let mut out = Err(io::Error::other("the file could not be replaced"));
    let done = coordinated(path, true, &mut || out = fs::rename(&tmp, path));
    let _ = fs::remove_file(&tmp); // still there only if the swap failed
    done?;
    out?;
    Ok(ours)
}

pub fn remove(path: &Path) -> io::Result<()> {
    let mut out = Ok(());
    coordinated(path, true, &mut || out = fs::remove_file(path))?;
    match out {
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

#[cfg(not(target_os = "macos"))]
fn coordinated(_: &Path, _: bool, work: &mut dyn FnMut()) -> io::Result<()> {
    work();
    Ok(())
}

#[cfg(target_os = "macos")]
fn coordinated(path: &Path, writing: bool, work: &mut dyn FnMut()) -> io::Result<()> {
    use std::cell::RefCell;
    use std::ptr::NonNull;

    use objc2_foundation::{
        NSError, NSFileCoordinator, NSFileCoordinatorReadingOptions, NSFileCoordinatorWritingOptions, NSString, NSURL,
    };

    let managed = path.iter().any(|p| p == "Mobile Documents" || p == "CloudStorage");
    let Some(text) = path.to_str().filter(|_| managed) else {
        work();
        return Ok(());
    };
    objc2::rc::autoreleasepool(|_| {
        let url = NSURL::fileURLWithPath(&NSString::from_str(text));
        let coordinator = NSFileCoordinator::new();
        let mut error: Option<objc2::rc::Retained<NSError>> = None;
        // The block runs before this call returns, and at most once.
        let work = RefCell::new(work);
        let block = block2::StackBlock::new(|_: NonNull<NSURL>| (work.borrow_mut())());
        if writing {
            coordinator.coordinateWritingItemAtURL_options_error_byAccessor(
                &url,
                NSFileCoordinatorWritingOptions::ForReplacing,
                Some(&mut error),
                &block,
            );
        } else {
            coordinator.coordinateReadingItemAtURL_options_error_byAccessor(
                &url,
                NSFileCoordinatorReadingOptions::empty(),
                Some(&mut error),
                &block,
            );
        }
        match error {
            Some(e) => Err(io::Error::other(e.localizedDescription().to_string())),
            None => Ok(()),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_whole_files_and_lists_them() {
        // Named like iCloud's folder, so the Mac build goes through the coordinator.
        let dir = std::env::temp_dir().join(format!("excalispace-files-{}", std::process::id())).join("Mobile Documents");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.json");
        write(&file, "{}").unwrap();
        let stamp = write(&file, "{\"a\":1}").unwrap();
        assert_eq!(read(&file).unwrap(), "{\"a\":1}");
        fs::write(dir.join(".b.json.icloud"), "").unwrap();
        fs::write(dir.join(".DS_Store"), "").unwrap();
        let mut all = list(&dir).unwrap();
        all.sort_by(|a, b| a.name.cmp(&b.name));
        let names: Vec<(&str, bool)> = all.iter().map(|l| (l.name.as_str(), l.elsewhere)).collect();
        assert_eq!(names, [("a.json", false), ("b.json", true)]);
        assert_eq!(all[0].stamp, stamp);
        remove(&file).unwrap();
        remove(&file).unwrap(); // already gone is fine
        assert_eq!(read(&file).unwrap_err().kind(), io::ErrorKind::NotFound);
        fs::remove_dir_all(dir.parent().unwrap()).unwrap();
    }
}
