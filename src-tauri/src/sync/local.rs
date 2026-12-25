//! This Mac's library, as sync sees it: read from the data folder the app
//! already keeps, never written here.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::Path;

use serde_json::{json, Map, Value};

use super::files::{self, Stamp};
use super::rules;

pub struct Item {
    /// The parts that sync (see `space_value` and `node_value`).
    pub value: Value,
    pub hash: String,
    pub changed_at: i64,
    pub updated_at: i64,
    /// The space it is in; its own id for a space.
    pub space: String,
}

impl Item {
    pub fn is_canvas(&self) -> bool {
        is_canvas(&self.value)
    }
}

pub fn is_canvas(value: &Value) -> bool {
    value.get("kind").and_then(Value::as_str) == Some("canvas")
}

pub fn is_space(value: &Value) -> bool {
    value.get("kind").and_then(Value::as_str) == Some("space")
}

pub struct Scene {
    pub hash: String,
}

#[derive(Default)]
pub struct Local {
    pub items: BTreeMap<String, Item>,
    /// Deleted by the user here, not just missing.
    pub deleted: BTreeSet<String>,
    pub scenes: BTreeMap<String, Scene>,
    pub shapes: Option<(String, Vec<Value>)>,
}

fn copy_fields(from: &Value, kind: &str, keys: &[&str]) -> Map<String, Value> {
    let mut out = Map::new();
    out.insert("kind".into(), kind.into());
    for key in keys {
        // Missing, null and false all mean "not set".
        match from.get(*key) {
            None | Some(Value::Null) | Some(Value::Bool(false)) => {}
            Some(v) => drop(out.insert((*key).into(), v.clone())),
        }
    }
    out
}

/// Keep both in step with src/lib/syncFields.ts.
fn space_value(space: &Value) -> Value {
    Value::Object(copy_fields(space, "space", &["name", "icon", "glyph", "color", "order"]))
}

fn node_value(node: &Value) -> Value {
    let kind = node.get("kind").and_then(Value::as_str).unwrap_or("canvas");
    let mut out = copy_fields(node, kind, &["name", "parentId", "order", "pinned", "archivedAt", "createdAt", "source"]);
    if !out.contains_key("parentId") {
        // What is inside a folder goes wherever the folder goes.
        if let Some(space) = node.get("spaceId") {
            out.insert("spaceId".into(), space.clone());
        }
    }
    Value::Object(out)
}

fn time(v: &Value, key: &str) -> i64 {
    v.get(key).and_then(Value::as_f64).unwrap_or(0.0) as i64
}

type SceneCache = BTreeMap<String, (Stamp, String)>;

/// Read the library. `None` when there is none, or it can't be understood:
/// then nothing can be said about what changed or was deleted.
pub fn read(data: &Path, cache: &mut SceneCache) -> Option<Local> {
    let library: Value = serde_json::from_str(&fs::read_to_string(data.join("library.json")).ok()?).ok()?;
    let mut local = Local::default();
    for space in library.get("spaces")?.as_array()? {
        let id = space.get("id")?.as_str()?;
        add(&mut local, id, space_value(space), time(space, "changedAt"), 0, id);
    }
    for node in library.get("nodes")?.as_array()? {
        let (id, space) = (node.get("id")?.as_str()?, node.get("spaceId").and_then(Value::as_str).unwrap_or(""));
        add(&mut local, id, node_value(node), time(node, "changedAt"), time(node, "updatedAt"), space);
    }
    if let Some(deleted) = library.get("deleted").and_then(Value::as_object) {
        local.deleted = deleted.keys().filter(|id| !local.items.contains_key(*id)).cloned().collect();
    }

    let mut fresh = SceneCache::new();
    for (id, item) in &local.items {
        if !item.is_canvas() {
            continue;
        }
        let path = data.join("scenes").join(format!("{id}.excalidraw"));
        let Ok(stamp) = files::stamp(&path) else { continue };
        let hash = match cache.remove(id) {
            Some((s, h)) if s == stamp => h,
            _ => match fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()) {
                Some(scene) => rules::scene_hash(&scene),
                None => continue,
            },
        };
        fresh.insert(id.clone(), (stamp, hash.clone()));
        local.scenes.insert(id.clone(), Scene { hash });
    }
    *cache = fresh;

    if let Ok(text) = fs::read_to_string(data.join("library.excalidrawlib")) {
        local.shapes = shapes_in(&text).map(|items| (rules::shapes_hash(&items), items));
    }
    Some(local)
}

fn add(local: &mut Local, id: &str, value: Value, changed_at: i64, updated_at: i64, space: &str) {
    let hash = rules::hash(&rules::canonical(&value));
    local.items.insert(id.to_string(), Item { value, hash, changed_at, updated_at, space: space.to_string() });
}

pub fn shapes_in(text: &str) -> Option<Vec<Value>> {
    let file: Value = serde_json::from_str(text).ok()?;
    file.get("libraryItems")?.as_array().cloned()
}

pub fn shapes_file(items: &[Value]) -> Value {
    json!({"type": "excalidrawlib", "version": 2, "source": "excalispace", "libraryItems": items})
}
