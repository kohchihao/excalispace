//! What this Mac remembers between launches (`sync.json` in the data folder)
//! and the shape of the files in the sync folder.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::files::Stamp;
use super::rules::{self, Clock};

pub const FILE: &str = "sync.json";

/// The version of a thing this Mac holds.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub hash: String,
    pub v: Clock,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub deleted: bool,
    /// For a deleted canvas: the drawing it had. A later one brings it back.
    #[serde(default, skip_serializing_if = "Clock::is_empty")]
    pub scene_v: Clock,
}

/// `items/<id>.json`: a space, folder or canvas entry, or the mark that it was deleted.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemFile {
    pub v: Clock,
    #[serde(default)]
    pub changed_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    /// The space it is in, also for items inside folders (their value leaves it out).
    #[serde(default)]
    pub space: String,
    /// The canvas has a drawing, which may arrive later than this file.
    #[serde(default)]
    pub drawn: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub deleted: bool,
    #[serde(default, skip_serializing_if = "Clock::is_empty")]
    pub scene_v: Clock,
    /// For a deleted space or folder: what was deleted from it, whose own
    /// marks may arrive later than this one, and the clocks on those marks.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub gone: BTreeMap<String, Clock>,
    /// Kept in a deletion mark too, so the item can come back.
    #[serde(default)]
    pub value: Value,
}

impl ItemFile {
    pub fn hash(&self) -> String {
        if self.deleted {
            String::new()
        } else {
            rules::hash(&rules::canonical(&self.value))
        }
    }
}

/// What the folder's copy of a drawing, or of the shape library, says about itself.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Content {
    pub v: Clock,
    pub hash: String,
    #[serde(default)]
    pub updated_at: i64,
    /// Another app saved it, without a clock. It gets one once this Mac holds
    /// it, or a Mac that connects later would work out a different one.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub bare: bool,
}

/// A file as last read. It isn't read again until its stamp changes, so files
/// iCloud has moved off this Mac stay off it.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Seen<T> {
    pub stamp: Stamp,
    pub file: T,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub dir: PathBuf,
    /// This Mac's name in clocks. New for every connection, and when the data
    /// folder turns up on another Mac or goes back in time.
    pub me: String,
    pub hardware: String,
    pub items: BTreeMap<String, Entry>,
    pub scenes: BTreeMap<String, Entry>,
    pub shapes: Option<Entry>,
    pub seen_items: BTreeMap<String, Seen<ItemFile>>,
    pub seen_scenes: BTreeMap<String, Seen<Content>>,
    pub seen_shapes: Option<Seen<Content>>,
    /// The untouched first-launch library (id → hash), which gives way to the folder's.
    #[serde(default)]
    pub starter: BTreeMap<String, String>,
}

impl Saved {
    pub fn load(data: &Path) -> Option<Self> {
        serde_json::from_str(&std::fs::read_to_string(data.join(FILE)).ok()?).ok()
    }

    pub fn store(&self, data: &Path) -> Result<(), String> {
        let text = serde_json::to_string(self).map_err(|e| e.to_string())?;
        crate::storage::write_atomic(&data.join(FILE), &text)
    }
}
