//! Importing existing drawings.
//!
//! Two sources:
//! - A folder (or files) of `.excalidraw` files on disk. The user picks them in
//!   the system dialog; subfolders become folders.
//! - Excalidraw+ through its REST API (https://plus.excalidraw.com/docs/api),
//!   with the user's own API key. The key is kept in the OS keychain (macOS
//!   Keychain) and never handed back to the web view.
//!
//! The web view drives the import (preview, then one scene at a time) and writes
//! each scene through the normal storage commands.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;

type CmdResult<T> = Result<T, String>;

/// Biggest single file we read (scenes with many images can be large).
const MAX_FILE_BYTES: u64 = 100 * 1024 * 1024;
/// Stop scanning after this many files, so a wrong pick (like the home folder) stays quick.
const MAX_FILES: usize = 5000;
const SCENE_EXTENSION: &str = "excalidraw";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FoundFile {
    path: String,
    /// Folder names from the picked folder down to the file.
    folders: Vec<String>,
    /// File name without the extension.
    name: String,
    size: u64,
    /// Milliseconds since 1970.
    modified: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    files: Vec<FoundFile>,
    /// True when MAX_FILES was reached.
    truncated: bool,
}

fn is_scene(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case(SCENE_EXTENSION))
}

fn found(path: &Path, folders: Vec<String>) -> Option<FoundFile> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_FILE_BYTES {
        return None;
    }
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_millis() as u64);
    Some(FoundFile {
        path: path.to_string_lossy().into_owned(),
        folders,
        name: path.file_stem()?.to_string_lossy().into_owned(),
        size: meta.len(),
        modified,
    })
}

fn walk(dir: &Path, folders: &mut Vec<String>, out: &mut Vec<FoundFile>) -> bool {
    let Ok(entries) = fs::read_dir(dir) else { return true };
    let mut entries: Vec<_> = entries.flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        if out.len() >= MAX_FILES {
            return false;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        // Skip hidden folders and dependency folders.
        if name.starts_with('.') || name == "node_modules" {
            continue;
        }
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        // Don't follow symlinked folders: they can loop.
        if kind.is_dir() {
            folders.push(name);
            let more = walk(&path, folders, out);
            folders.pop();
            if !more {
                return false;
            }
        } else if is_scene(&path) {
            if let Some(f) = found(&path, folders.clone()) {
                out.push(f);
            }
        }
    }
    true
}

/// List the .excalidraw files under a folder the user picked.
#[tauri::command]
pub fn scan_import_folder(path: String) -> CmdResult<ScanResult> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err(format!("{path} is not a folder"));
    }
    let mut files = Vec::new();
    let complete = walk(&root, &mut Vec::new(), &mut files);
    Ok(ScanResult { files, truncated: !complete })
}

/// Details for individual .excalidraw files the user picked.
#[tauri::command]
pub fn describe_import_files(paths: Vec<String>) -> Vec<FoundFile> {
    paths.iter().map(PathBuf::from).filter(|p| is_scene(p)).filter_map(|p| found(&p, Vec::new())).collect()
}

/// Read one picked file, checking it is an Excalidraw scene.
#[tauri::command]
pub fn read_import_file(path: String) -> CmdResult<String> {
    let path = PathBuf::from(path);
    if !is_scene(&path) {
        return Err("only .excalidraw files can be imported".into());
    }
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_FILE_BYTES {
        return Err("file is larger than 100 MB".into());
    }
    let text = fs::read_to_string(&path).map_err(|e| format!("reading {}: {e}", path.display()))?;
    check_scene(&text)?;
    Ok(text)
}

fn check_scene(text: &str) -> CmdResult<()> {
    let v: Value = serde_json::from_str(text).map_err(|e| format!("not valid JSON: {e}"))?;
    let ok = v.get("type").and_then(Value::as_str) == Some("excalidraw") && v.get("elements").is_some_and(Value::is_array);
    if ok { Ok(()) } else { Err("not an Excalidraw scene".into()) }
}

// ---------------------------------------------------------------------------
// Excalidraw+ API
// ---------------------------------------------------------------------------

const KEYCHAIN_ACCOUNT: &str = "excalidraw-plus-api-key";
const API_BASE: &str = "https://api.excalidraw.com/api/v1";
const PAGE_SIZE: u32 = 100;
const MAX_RETRIES: u32 = 5;

/// Debug builds can point at a local stand-in server for testing; release builds always use the real API.
fn api_base() -> String {
    #[cfg(debug_assertions)]
    if let Ok(base) = std::env::var("EXCALISPACE_PLUS_API_BASE") {
        return base.trim_end_matches('/').to_string();
    }
    API_BASE.to_string()
}

fn keychain() -> CmdResult<keyring::Entry> {
    // Dev builds keep their own entry, so testing never changes the real key.
    keyring::Entry::new(crate::variant::current().keychain_service(), KEYCHAIN_ACCOUNT).map_err(keychain_error)
}

fn keychain_error(e: keyring::Error) -> String {
    match e {
        keyring::Error::PlatformFailure(_) | keyring::Error::NoStorageAccess(_) => {
            "Your system keychain isn't available, so the API key can't be kept on this computer.".into()
        }
        other => format!("Keychain error: {other}"),
    }
}

fn stored_key() -> CmdResult<Option<String>> {
    // Debug builds only: lets the importer be tested on machines with no keychain.
    #[cfg(debug_assertions)]
    if let Ok(key) = std::env::var("EXCALISPACE_PLUS_API_KEY") {
        return Ok(Some(key));
    }
    match keychain()?.get_password() {
        Ok(k) => Ok(Some(k)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(keychain_error(e)),
    }
}

/// Whether an Excalidraw+ key is saved. The key itself never leaves Rust.
#[tauri::command]
pub fn plus_has_key() -> CmdResult<bool> {
    Ok(stored_key()?.is_some())
}

#[tauri::command]
pub fn plus_set_key(key: String) -> CmdResult<()> {
    let key = key.trim();
    if key.is_empty() || key.len() > 512 || key.chars().any(char::is_whitespace) {
        return Err("that doesn't look like an API key".into());
    }
    let entry = keychain()?;
    entry
        .set_password(key)
        .map_err(keychain_error)?;
    // Read it back: some keychains accept a write and then lose it.
    match entry.get_password() {
        Ok(saved) if saved == key => Ok(()),
        _ => Err("Couldn't save the key in your system keychain".into()),
    }
}

#[tauri::command]
pub fn plus_clear_key() -> CmdResult<()> {
    match keychain()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(keychain_error(e)),
    }
}

/// GET a path under the API base with the saved key. Waits and retries on 429.
async fn api_get(client: &reqwest::Client, path_and_query: &str) -> CmdResult<Value> {
    let key = stored_key()?.ok_or("No Excalidraw+ API key saved")?;
    let url = format!("{}{}", api_base(), path_and_query);
    for attempt in 0..=MAX_RETRIES {
        let res = client
            .get(&url)
            .bearer_auth(&key)
            .send()
            .await
            .map_err(|e| format!("couldn't reach Excalidraw+: {e}"))?;
        let status = res.status();
        if status.as_u16() == 429 && attempt < MAX_RETRIES {
            let wait = res
                .headers()
                .get("retry-after")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(2 << attempt)
                .min(60);
            tokio::time::sleep(Duration::from_secs(wait)).await;
            continue;
        }
        if status.as_u16() == 401 {
            return Err("Excalidraw+ didn't accept the API key".into());
        }
        if status.as_u16() == 403 {
            return Err("this API key can't read that".into());
        }
        if !status.is_success() {
            return Err(format!("Excalidraw+ answered {status}"));
        }
        return res.json::<Value>().await.map_err(|e| format!("unexpected answer from Excalidraw+: {e}"));
    }
    Err("Excalidraw+ kept asking to slow down; try again in a minute".into())
}

/// Every item of an offset-paginated list endpoint ({ data, hasNextPage }).
async fn api_list(client: &reqwest::Client, path: &str) -> CmdResult<Vec<Value>> {
    let mut out = Vec::new();
    let mut offset = 0u32;
    loop {
        let page = api_get(client, &format!("{path}?limit={PAGE_SIZE}&offset={offset}")).await?;
        let data = page.get("data").and_then(Value::as_array).cloned().unwrap_or_default();
        let count = data.len() as u32;
        out.extend(data);
        let more = page.get("hasNextPage").and_then(Value::as_bool).unwrap_or(false);
        if !more || count == 0 {
            return Ok(out);
        }
        offset += count;
    }
}

fn client() -> CmdResult<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent("Excalispace")
        .build()
        .map_err(|e| e.to_string())
}

fn str_field(v: &Value, key: &str) -> Value {
    v.get(key).filter(|x| x.is_string()).cloned().unwrap_or(Value::Null)
}

/// Collections and scenes (metadata only) visible to the key, trimmed to what the importer needs.
#[tauri::command]
pub async fn plus_list() -> CmdResult<Value> {
    let client = client()?;
    let collections: Vec<Value> = api_list(&client, "/collections")
        .await?
        .into_iter()
        .filter(|c| !c.get("isDeleted").and_then(Value::as_bool).unwrap_or(false))
        .map(|c| {
            serde_json::json!({
                "id": str_field(&c, "id"),
                "name": str_field(&c, "name"),
                "emoji": c.pointer("/emoji/native").cloned().unwrap_or(Value::Null),
                "sortOrder": str_field(&c, "sortOrder"),
            })
        })
        .collect();
    let scenes: Vec<Value> = api_list(&client, "/scenes")
        .await?
        .into_iter()
        // Each item is { metadata, readOnlyLinks, sharedSlidesLinks }.
        .filter_map(|s| s.get("metadata").cloned())
        .filter(|m| !m.get("isDeleted").and_then(Value::as_bool).unwrap_or(false))
        .map(|m| {
            serde_json::json!({
                "id": str_field(&m, "id"),
                "name": str_field(&m, "name"),
                "collection": str_field(&m, "collection"),
                "pinned": m.get("pinned").and_then(Value::as_bool).unwrap_or(false),
                "created": str_field(&m, "created"),
                "updated": str_field(&m, "updated"),
                "isUntitled": m.get("isUntitled").and_then(Value::as_bool).unwrap_or(false),
            })
        })
        .collect();
    Ok(serde_json::json!({ "collections": collections, "scenes": scenes }))
}

/// One scene's content as a standard .excalidraw JSON string.
#[tauri::command]
pub async fn plus_fetch_scene(id: String) -> CmdResult<String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("bad scene id".into());
    }
    let client = client()?;
    let mut scene = api_get(&client, &format!("/scenes/{id}/content")).await?;
    let obj = scene.as_object_mut().ok_or("scene content isn't an object")?;
    let failed = obj.remove("filesFailedToEmbed");
    obj.remove("sceneVersion");
    obj.insert("type".into(), "excalidraw".into());
    obj.insert("source".into(), "excalispace-import".into());
    obj.entry("files").or_insert_with(|| serde_json::json!({}));
    obj.entry("appState").or_insert_with(|| serde_json::json!({}));
    let text = serde_json::to_string(&scene).map_err(|e| e.to_string())?;
    check_scene(&text)?;
    // Tell the caller about images that didn't come through, without failing the scene.
    let missing = failed.and_then(|f| f.as_array().map(Vec::len)).unwrap_or(0);
    Ok(serde_json::json!({ "json": text, "missingFiles": missing }).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_nested_folders_and_skips_hidden() {
        let dir = std::env::temp_dir().join(format!("excalispace-scan-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("Work/Clients")).unwrap();
        fs::create_dir_all(dir.join(".git")).unwrap();
        let scene = r#"{"type":"excalidraw","version":2,"elements":[]}"#;
        fs::write(dir.join("a.excalidraw"), scene).unwrap();
        fs::write(dir.join("Work/Clients/b.excalidraw"), scene).unwrap();
        fs::write(dir.join(".git/c.excalidraw"), scene).unwrap();
        fs::write(dir.join("notes.txt"), "x").unwrap();

        let res = scan_import_folder(dir.to_string_lossy().into()).unwrap();
        let mut names: Vec<_> = res.files.iter().map(|f| (f.folders.join("/"), f.name.clone())).collect();
        names.sort();
        assert_eq!(names, vec![("".into(), "a".into()), ("Work/Clients".into(), "b".into())]);
        assert!(res.files.iter().all(|f| read_import_file(f.path.clone()).is_ok()));
        assert!(read_import_file(dir.join("notes.txt").to_string_lossy().into()).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rejects_non_scenes() {
        assert!(check_scene(r#"{"type":"excalidraw","elements":[]}"#).is_ok());
        assert!(check_scene(r#"{"type":"excalidrawlib","libraryItems":[]}"#).is_err());
        assert!(check_scene("nope").is_err());
    }
}

