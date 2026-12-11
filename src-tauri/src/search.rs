//! Search the words written inside drawings: text elements and frame names.
//!
//! Each scene's words are cached by file modification time, so a search after
//! the first one only re-reads canvases that changed.

use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

use serde::Serialize;
use serde_json::Value;
use tauri::AppHandle;

type CmdResult<T> = Result<T, String>;

const MAX_HITS: usize = 50;
const SNIPPET_CHARS: usize = 70;

#[derive(Serialize, Debug, PartialEq)]
pub struct SearchHit {
    pub id: String,
    pub snippet: String,
}

type Cache = HashMap<String, (SystemTime, Vec<String>)>;

fn cache() -> &'static Mutex<Cache> {
    static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// The words a scene shows: live text elements and frame names, whitespace collapsed.
pub fn scene_words(json: &str) -> Vec<String> {
    let Ok(scene) = serde_json::from_str::<Value>(json) else {
        return Vec::new();
    };
    let Some(elements) = scene.get("elements").and_then(Value::as_array) else {
        return Vec::new();
    };
    elements
        .iter()
        .filter(|el| !el.get("isDeleted").and_then(Value::as_bool).unwrap_or(false))
        .filter_map(|el| match el.get("type").and_then(Value::as_str) {
            Some("text") => el.get("originalText").or_else(|| el.get("text")).and_then(Value::as_str),
            Some("frame") | Some("magicframe") => el.get("name").and_then(Value::as_str),
            _ => None,
        })
        .map(|t| t.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|t| !t.is_empty())
        .collect()
}

/// A short piece of `text` around the first match of `needle` (already lowercased).
fn snippet(text: &str, needle: &str) -> Option<String> {
    let lower = text.to_lowercase();
    // Lowercasing can change byte lengths, so work in chars.
    let chars: Vec<char> = text.chars().collect();
    let lower_chars: Vec<char> = lower.chars().collect();
    if lower_chars.len() != chars.len() {
        return lower.contains(needle).then(|| text.chars().take(SNIPPET_CHARS).collect());
    }
    let needle_chars: Vec<char> = needle.chars().collect();
    let at = lower_chars.windows(needle_chars.len()).position(|w| w == needle_chars.as_slice())?;
    let start = at.saturating_sub(SNIPPET_CHARS / 3);
    let end = (start + SNIPPET_CHARS).min(chars.len());
    let mut out: String = chars[start..end].iter().collect();
    if start > 0 {
        out = format!("…{out}");
    }
    if end < chars.len() {
        out.push('…');
    }
    Some(out)
}

/// Search every `<id>.excalidraw` file in `dir`. Newest files first.
pub fn search_dir(dir: &Path, query: &str) -> CmdResult<Vec<SearchHit>> {
    let needle = query.trim().to_lowercase();
    if needle.is_empty() {
        return Ok(Vec::new());
    }
    let mut files: Vec<(String, SystemTime, std::path::PathBuf)> = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("excalidraw") {
            continue;
        }
        let Some(id) = path.file_stem().and_then(|s| s.to_str()).map(str::to_string) else {
            continue;
        };
        let modified = entry.metadata().and_then(|m| m.modified()).unwrap_or(SystemTime::UNIX_EPOCH);
        files.push((id, modified, path));
    }
    files.sort_by(|a, b| b.1.cmp(&a.1));

    let mut cache = cache().lock().map_err(|_| "search cache poisoned".to_string())?;
    cache.retain(|id, _| files.iter().any(|f| &f.0 == id));
    let mut hits = Vec::new();
    for (id, modified, path) in files {
        let fresh = matches!(cache.get(&id), Some((m, _)) if *m == modified);
        if !fresh {
            let words = fs::read_to_string(&path).map(|j| scene_words(&j)).unwrap_or_default();
            cache.insert(id.clone(), (modified, words));
        }
        let words = &cache[&id].1;
        if let Some(s) = words.iter().find_map(|w| snippet(w, &needle)) {
            hits.push(SearchHit { id, snippet: s });
            if hits.len() >= MAX_HITS {
                break;
            }
        }
    }
    Ok(hits)
}

/// Canvases whose drawings contain `query`, with the matching words.
#[tauri::command]
pub async fn search_scenes(app: AppHandle, query: String) -> CmdResult<Vec<SearchHit>> {
    let dir = crate::storage::root(&app)?.join("scenes");
    tauri::async_runtime::spawn_blocking(move || search_dir(&dir, &query))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCENE: &str = r#"{"type":"excalidraw","elements":[
        {"type":"text","text":"Payment\nretries","originalText":"Payment\nretries"},
        {"type":"text","text":"gone","isDeleted":true},
        {"type":"frame","name":"Checkout flow"},
        {"type":"rectangle"}
    ]}"#;

    #[test]
    fn reads_text_and_frame_names() {
        assert_eq!(scene_words(SCENE), vec!["Payment retries", "Checkout flow"]);
        assert!(scene_words("not json").is_empty());
    }

    #[test]
    fn finds_words_case_insensitively() {
        let dir = std::env::temp_dir().join(format!("excalispace-search-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("abc.excalidraw"), SCENE).unwrap();
        fs::write(dir.join("notes.txt"), "Payment").unwrap();
        let hits = search_dir(&dir, "RETRIES").unwrap();
        assert_eq!(hits, vec![SearchHit { id: "abc".into(), snippet: "Payment retries".into() }]);
        assert!(search_dir(&dir, "gone").unwrap().is_empty());
        assert!(search_dir(&dir, "  ").unwrap().is_empty());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn trims_long_text_around_the_match() {
        let long = format!("{} needle {}", "a".repeat(100), "b".repeat(100));
        let s = snippet(&long, "needle").unwrap();
        assert!(s.starts_with('…') && s.ends_with('…') && s.contains("needle"));
    }
}
