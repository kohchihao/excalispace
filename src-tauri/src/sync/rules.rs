//! The decisions behind sync, with no files involved: which version of a thing
//! is newer, whether two versions hold the same content, and what a "(copy)"
//! is called.

use std::collections::BTreeMap;

use serde_json::Value;

/// How many times each Mac has changed a file. A version whose clock covers
/// another's was made by someone who had seen the other.
pub type Clock = BTreeMap<String, u64>;

/// The clock entry for changes no Mac can claim: edits made in another app, and
/// repairs that every Mac makes the same way.
pub const OUTSIDE: &str = "outside";

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Order {
    Same,
    /// Ours includes theirs, and more.
    Newer,
    /// Theirs includes ours, and more.
    Older,
    /// Each has changes the other never saw.
    Apart,
}

pub fn covers(a: &Clock, b: &Clock) -> bool {
    b.iter().all(|(mac, n)| a.get(mac).copied().unwrap_or(0) >= *n)
}

pub fn compare(ours: &Clock, theirs: &Clock) -> Order {
    match (covers(ours, theirs), covers(theirs, ours)) {
        (true, true) => Order::Same,
        (true, false) => Order::Newer,
        (false, true) => Order::Older,
        (false, false) => Order::Apart,
    }
}

pub fn merge(a: &Clock, b: &Clock) -> Clock {
    let mut out = a.clone();
    for (mac, n) in b {
        let mine = out.entry(mac.clone()).or_insert(0);
        *mine = (*mine).max(*n);
    }
    out
}

pub fn bump(clock: &mut Clock, mac: &str) {
    *clock.entry(mac.to_string()).or_insert(0) += 1;
}

/// FNV-1a as hex. Kept in files that outlive the app version, so it can't be
/// Rust's own hasher, which may change.
pub fn hash(text: &str) -> String {
    let h = text.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3));
    format!("{h:016x}")
}

/// JSON with sorted keys, so equal content always gives equal text.
pub fn canonical(value: &Value) -> String {
    match value {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let fields: Vec<String> =
                keys.into_iter().map(|k| format!("{}:{}", Value::from(k.as_str()), canonical(&map[k]))).collect();
            format!("{{{}}}", fields.join(","))
        }
        Value::Array(items) => format!("[{}]", items.iter().map(canonical).collect::<Vec<_>>().join(",")),
        other => other.to_string(),
    }
}

/// What a drawing holds, as a hash: its elements' versions, background and
/// images, which is what `contentSignature` in CanvasView.tsx counts as an
/// edit. Scroll and zoom don't count, or looking around would be a change.
pub fn scene_hash(scene: &Value) -> String {
    let mut parts: Vec<String> = scene
        .get("elements")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|el| !el.get("isDeleted").and_then(Value::as_bool).unwrap_or(false))
        .map(|el| match el.get("id").and_then(Value::as_str) {
            Some(id) => format!(
                "{id}:{}:{}",
                el.get("version").and_then(Value::as_i64).unwrap_or(1),
                el.get("versionNonce").and_then(Value::as_i64).unwrap_or(0)
            ),
            None => canonical(el),
        })
        .collect();
    parts.sort();
    if let Some(files) = scene.get("files").and_then(Value::as_object) {
        let mut ids: Vec<&String> = files.keys().collect();
        ids.sort();
        parts.extend(ids.into_iter().map(|id| format!("file:{id}")));
    }
    let background = scene.pointer("/appState/viewBackgroundColor").and_then(Value::as_str).unwrap_or("");
    parts.push(format!("background:{background}"));
    hash(&parts.join("\n"))
}

/// The shape library as a hash, whatever order its shapes are in.
pub fn shapes_hash(items: &[Value]) -> String {
    let mut all: Vec<String> = items.iter().map(canonical).collect();
    all.sort();
    hash(&all.join("\n"))
}

/// Theirs, then every shape only we have.
pub fn join_shapes(theirs: &[Value], ours: &[Value]) -> Vec<Value> {
    let key = |item: &Value| item.get("id").and_then(Value::as_str).map_or_else(|| canonical(item), str::to_string);
    let mut out = theirs.to_vec();
    let mut seen: std::collections::BTreeSet<String> = theirs.iter().map(key).collect();
    out.extend(ours.iter().filter(|item| seen.insert(key(item))).cloned());
    out
}

/// The id of the canvas that keeps a losing version. Every Mac picks the same
/// one, so a conflict both notice still gives one copy.
pub fn copy_id(id: &str, content_hash: &str) -> String {
    format!("c{}", &hash(&format!("{id}/{content_hash}"))[..15])
}

/// The canvas a file such as `abc 2.excalidraw` or `abc (conflicted copy).json`
/// belongs to. Services add these when two versions meet.
pub fn stray_of(stem: &str) -> Option<&str> {
    let end = stem.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-'))?;
    (end > 0).then(|| &stem[..end])
}

/// The same for `<id>-MacBook.json`, as OneDrive names them, which could be an
/// id itself. `known` are the names beside it. Ids we make are 12 characters or
/// more, and none starts with another and a dash.
pub fn conflict_of<'a>(stem: &'a str, known: &std::collections::BTreeSet<String>) -> Option<&'a str> {
    stem.match_indices('-').map(|(at, _)| &stem[..at]).find(|id| id.len() >= 12 && known.contains(*id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn clock(entries: &[(&str, u64)]) -> Clock {
        entries.iter().map(|(m, n)| (m.to_string(), *n)).collect()
    }

    #[test]
    fn clocks_tell_newer_from_apart() {
        let base = clock(&[("mini", 2), ("laptop", 1)]);
        assert_eq!(compare(&base, &base), Order::Same);
        assert_eq!(compare(&clock(&[("mini", 3), ("laptop", 1)]), &base), Order::Newer);
        assert_eq!(compare(&clock(&[("mini", 2)]), &base), Order::Older);
        // Each edited while the other was offline.
        let mini = clock(&[("mini", 3), ("laptop", 1)]);
        let laptop = clock(&[("mini", 2), ("laptop", 2)]);
        assert_eq!(compare(&mini, &laptop), Order::Apart);
        assert_eq!(compare(&merge(&mini, &laptop), &mini), Order::Newer);
        assert_eq!(compare(&merge(&mini, &laptop), &laptop), Order::Newer);
    }

    #[test]
    fn scroll_and_zoom_are_not_an_edit() {
        let scene = |x: i32, version: i32| {
            json!({"elements": [{"id": "a", "version": version, "versionNonce": 5}],
                   "appState": {"scrollX": x, "zoom": {"value": x}, "viewBackgroundColor": "#fff"}})
        };
        assert_eq!(scene_hash(&scene(1, 1)), scene_hash(&scene(900, 1)));
        assert_ne!(scene_hash(&scene(1, 1)), scene_hash(&scene(1, 2)));
    }

    #[test]
    fn deleted_elements_do_not_count_but_images_and_background_do() {
        let base = json!({"elements": []});
        let gone = json!({"elements": [{"id": "a", "isDeleted": true}]});
        assert_eq!(scene_hash(&base), scene_hash(&gone));
        assert_ne!(scene_hash(&base), scene_hash(&json!({"elements": [], "files": {"f1": {}}})));
        assert_ne!(scene_hash(&base), scene_hash(&json!({"appState": {"viewBackgroundColor": "#000"}})));
    }

    #[test]
    fn canonical_ignores_key_order() {
        let a: Value = serde_json::from_str(r#"{"b":1,"a":[{"d":2,"c":"x"}]}"#).unwrap();
        let b: Value = serde_json::from_str(r#"{"a":[{"c":"x","d":2}],"b":1}"#).unwrap();
        assert_eq!(canonical(&a), canonical(&b));
        assert_eq!(canonical(&a), r#"{"a":[{"c":"x","d":2}],"b":1}"#);
    }

    #[test]
    fn numbers_survive_a_round_trip() {
        // Needs serde_json's float_roundtrip; without it some coordinates move.
        for text in ["[1.0715660391465442,-354.23828125000006]", "[0.1,1e-7,123456789.12345679,5e-324]"] {
            let v: Value = serde_json::from_str(text).unwrap();
            let again: Value = serde_json::from_str(&v.to_string()).unwrap();
            for (x, original) in again.as_array().unwrap().iter().zip(text.trim_matches(['[', ']']).split(',')) {
                assert_eq!(x.as_f64().unwrap(), original.parse::<f64>().unwrap());
            }
        }
    }

    #[test]
    fn shapes_join_without_repeats() {
        let theirs = [json!({"id": "1"}), json!({"id": "2"})];
        let ours = [json!({"id": "2"}), json!({"id": "3"})];
        assert_eq!(join_shapes(&theirs, &ours).len(), 3);
        assert_eq!(shapes_hash(&join_shapes(&theirs, &ours)), shapes_hash(&join_shapes(&ours, &theirs)));
    }

    #[test]
    fn copies_and_strays_are_named_predictably() {
        let id = copy_id("abc_-1", "h");
        assert_eq!(id, copy_id("abc_-1", "h"));
        assert_ne!(id, copy_id("abc_-1", "g"));
        assert!(id.chars().all(|c| c.is_ascii_alphanumeric()));
        assert_eq!(stray_of("abc_-1"), None);
        assert_eq!(stray_of("abc_-1 2"), Some("abc_-1"));
        assert_eq!(stray_of("abc (Mini's conflicted copy)"), Some("abc"));
        assert_eq!(stray_of("abc.sync-conflict-2026"), Some("abc"));
        assert_eq!(stray_of(" 2"), None);
        let known = ["V1StGXR8_Z5j", "V1StGXR8_Z5j-MacBook", "ab-defghijkl", "short"].map(String::from).into();
        assert_eq!(conflict_of("V1StGXR8_Z5j-MacBook", &known), Some("V1StGXR8_Z5j"));
        assert_eq!(conflict_of("ab-defghijkl-Mini-2", &known), Some("ab-defghijkl"));
        assert_eq!(conflict_of("ab-defghijkl", &known), None);
        assert_eq!(conflict_of("short-1", &known), None);
    }
}
