//! Keeps the library in step with a folder that iCloud Drive, or a service
//! like it, carries between Macs.
//!
//! A round compares this Mac's library, the folder and what the two last
//! agreed on. It writes what is newer here to the folder, and offers what is
//! newer there to the web view, which owns the library while the app runs:
//!
//!   round() → offer → take() → the web view applies it → commit()
//!
//! What this Mac holds is saved before the folder is written, and after the
//! library is, so stopping at any point only means doing a step again.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;
use serde_json::{json, Value};

use super::files::{self, Listed, Stamp};
use super::local::{self, Local};
use super::rules::{self, Clock, Order, OUTSIDE};
use super::state::{Content, Entry, ItemFile, Saved, Seen};
use crate::storage;

const FORMAT: u64 = 1;
const FORMAT_FILE: &str = "excalispace.json";
const SHAPES_FILE: &str = "library.excalidrawlib";
/// A drawing goes to the folder once it has been left alone this long.
const QUIET: Duration = Duration::from_secs(3);
/// How long a deleted space waits for news of items still in it.
const GRACE: Duration = Duration::from_secs(60);
/// How long an item waits for the folder or space it is in, and a damaged file for a good one.
const PATIENCE: Duration = Duration::from_secs(600);
/// How long the web view has to apply an offer.
const APPLY: Duration = Duration::from_secs(60);
/// Files downloaded per round, so what has arrived shows up along the way.
const DOWNLOADS: usize = 24;
const TRASH_DAYS: u64 = 30;

pub struct Engine {
    data: PathBuf,
    pub saved: Saved,
    scene_cache: BTreeMap<String, (Stamp, String)>,
    /// Changed files must keep the same stamp for two looks before they are read.
    settling: BTreeMap<PathBuf, Stamp>,
    /// Files that are all here but make no sense, and since when.
    broken: BTreeMap<PathBuf, (Stamp, Instant)>,
    pub patience: Duration,
    pub grace: Duration,
    /// How many files this round may still download.
    downloads: usize,
    held_items: BTreeSet<String>,
    held_scenes: BTreeSet<String>,
    held_shapes: bool,
    format_seen: Option<Stamp>,
    first_seen: BTreeMap<String, Instant>,
    still_waiting: BTreeSet<String>,
    offer: Offer,
    out: Option<(u64, Instant, Offer)>,
    seq: u64,
    /// Files and items still on their way here.
    pub waiting: usize,
    /// Canvases whose drawing hasn't arrived.
    pub undrawn: Vec<String>,
    /// There is more to do soon, without waiting for a change.
    pub again: bool,
}

#[derive(Default, Clone)]
struct Offer {
    items: BTreeMap<String, ItemFile>,
    deletes: BTreeMap<String, ItemFile>,
    scenes: BTreeMap<String, SceneOffer>,
    shapes: Option<ShapesOffer>,
}

#[derive(Clone)]
struct SceneOffer {
    had: Option<String>,
    theirs: Content,
    /// Ours has edits theirs never saw, so it is kept as a second canvas.
    conflict: bool,
}

#[derive(Clone)]
struct ShapesOffer {
    theirs: Content,
    conflict: bool,
}

impl Offer {
    fn is_empty(&self) -> bool {
        self.items.is_empty() && self.deletes.is_empty() && self.scenes.is_empty() && self.shapes.is_none()
    }
}

/// An offer as the web view gets it. See `applyBatch` in src/lib/applySync.ts.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub seq: u64,
    pub items: Vec<BatchItem>,
    pub deletes: Vec<String>,
    pub scenes: Vec<BatchScene>,
    pub shapes: Option<Vec<Value>>,
    /// The untouched starter library, to be replaced by `items`.
    pub starter: Vec<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BatchItem {
    pub id: String,
    pub value: Value,
    pub space_id: String,
    pub changed_at: i64,
    pub updated_at: i64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BatchScene {
    pub id: String,
    pub updated_at: i64,
    /// The canvas that now holds this Mac's version.
    pub copy_id: Option<String>,
}

enum Put {
    Scene(String),
    Shapes(Vec<Value>),
    Item(String, ItemFile),
    DropScene(String),
}

/// What is in a folder, for the question before connecting.
#[derive(Serialize, Debug, Default, PartialEq)]
pub struct Counts {
    pub spaces: usize,
    pub canvases: usize,
}

fn trouble(e: &io::Error) -> String {
    match e.kind() {
        io::ErrorKind::NotFound => "The sync folder can't be found.".into(),
        io::ErrorKind::PermissionDenied => {
            "macOS doesn't let Excalispace use this folder. Allow it in System Settings › Privacy & Security › Files & Folders.".into()
        }
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => "The disk is full.".into(),
        _ => format!("The sync folder can't be used right now ({e})."),
    }
}

fn parse(path: &Path) -> Option<Value> {
    serde_json::from_str(&files::read(path).ok()?).ok()
}

/// The clock Excalispace keeps in a drawing or shape library, in a key other apps ignore.
fn own_clock(file: &Value) -> Option<Clock> {
    serde_json::from_value(file.pointer("/excalispace/v")?.clone()).ok()
}

/// A file saved by another app has lost its clock. If it holds something new,
/// that counts as one more edit, made outside Excalispace.
fn content(file: &Value, hash: String, before: Option<&Content>) -> Content {
    let updated_at = file.pointer("/excalispace/updatedAt").and_then(Value::as_i64);
    let v = own_clock(file).unwrap_or_else(|| {
        let mut v = before.map(|c| c.v.clone()).unwrap_or_default();
        if before.map_or(true, |c| c.hash != hash) {
            rules::bump(&mut v, OUTSIDE);
        }
        v
    });
    let now = || SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
    Content { v, hash, updated_at: updated_at.unwrap_or_else(now), bare: own_clock(file).is_none() }
}

fn is_valid_id(id: &str) -> bool {
    storage::check_id(id).is_ok()
}

impl Engine {
    pub fn new(data: &Path, saved: Saved) -> Self {
        // Known before the first round, so the editor never opens on one of these.
        let undrawn = |(id, s): (&String, &Seen<ItemFile>)| {
            let missing = !data.join("scenes").join(format!("{id}.excalidraw")).exists();
            (s.file.drawn && !s.file.deleted && missing).then(|| id.clone())
        };
        let undrawn = saved.seen_items.iter().filter_map(undrawn).collect();
        Self {
            data: data.to_path_buf(),
            saved,
            scene_cache: BTreeMap::new(),
            settling: BTreeMap::new(),
            broken: BTreeMap::new(),
            patience: PATIENCE,
            grace: GRACE,
            downloads: DOWNLOADS,
            held_items: BTreeSet::new(),
            held_scenes: BTreeSet::new(),
            held_shapes: false,
            format_seen: None,
            first_seen: BTreeMap::new(),
            still_waiting: BTreeSet::new(),
            offer: Offer::default(),
            out: None,
            seq: 0,
            waiting: 0,
            undrawn,
            again: true,
        }
    }

    /// Start keeping this library in step with `dir`.
    pub fn connect(data: &Path, dir: &Path, me: String, hardware: String) -> Result<Self, String> {
        let mut engine =
            Self::new(data, Saved { dir: dir.to_path_buf(), me, hardware, ..Saved::default() });
        engine.saved.starter = starter(data);
        engine.saved.store(data)?;
        Ok(engine)
    }

    fn item_path(&self, id: &str) -> PathBuf {
        self.saved.dir.join("items").join(format!("{id}.json"))
    }

    fn scene_path(&self, id: &str) -> PathBuf {
        self.saved.dir.join("scenes").join(format!("{id}.excalidraw"))
    }

    fn local_scene(&self, id: &str) -> PathBuf {
        self.data.join("scenes").join(format!("{id}.excalidraw"))
    }

    /// Something is ready for the web view.
    pub fn has_offer(&self) -> bool {
        self.out.is_none() && !self.offer.is_empty()
    }

    /// The canvases whose drawing the offer replaces or removes. The web view
    /// takes the editor off these first.
    pub fn offered_scenes(&self) -> Vec<String> {
        let starter = self.saved.starter.keys().filter(|_| self.offer_has_space());
        self.offer.scenes.keys().chain(self.offer.deletes.keys()).chain(starter).cloned().collect()
    }

    fn offer_has_space(&self) -> bool {
        self.offer.items.values().any(|f| local::is_space(&f.value))
    }

    /// Compare, and write what is newer here. `now` skips the waits that let
    /// files and drawings settle (used when quitting).
    pub fn round(&mut self, now: bool) -> Result<(), String> {
        self.downloads = DOWNLOADS;
        self.run(now)
    }

    /// A round that only uses what is already on this Mac, for when the user is waiting.
    pub fn quick_round(&mut self) -> Result<(), String> {
        self.downloads = 0;
        self.run(false)
    }

    fn run(&mut self, now: bool) -> Result<(), String> {
        let result = self.compare_and_write(now);
        if result.is_err() {
            self.offer = Offer::default(); // it couldn't be applied now
        }
        result
    }

    fn compare_and_write(&mut self, now: bool) -> Result<(), String> {
        self.again = false;
        if let Some((_, since, _)) = &self.out {
            if since.elapsed() < APPLY {
                return Ok(());
            }
            self.out = None;
        }
        // Without the lock: every file is swapped in whole, and a save mustn't
        // wait until a large library has been read.
        let Some(mut local) = local::read(&self.data, &mut self.scene_cache) else { return Ok(()) };
        self.leave_out_starter(&mut local);
        self.scan(now).map_err(|e| trouble(&e))?;
        if self.is_rolled_back() {
            // This library was restored from a backup, so its old name in the
            // clocks now stands for edits it doesn't have.
            self.saved.me = new_name();
        }
        let before = (self.saved.items.clone(), self.saved.scenes.clone(), self.saved.shapes.clone());
        let puts = self.compare(&local);
        let changed = before != (self.saved.items.clone(), self.saved.scenes.clone(), self.saved.shapes.clone());
        if changed || !puts.is_empty() {
            self.saved.store(&self.data)?;
        }
        if !puts.is_empty() {
            let result = self.write(puts, &local, now);
            self.saved.store(&self.data)?;
            result.map_err(|e| trouble(&e))?;
        }
        Ok(())
    }

    /// Until something is done with it, the first-launch library isn't worth syncing.
    fn leave_out_starter(&mut self, local: &mut Local) {
        if self.saved.starter.is_empty() {
            return;
        }
        let untouched = local.scenes.is_empty()
            && local.items.len() == self.saved.starter.len()
            && local.items.iter().all(|(id, item)| self.saved.starter.get(id) == Some(&item.hash));
        if untouched {
            local.items.clear();
        } else {
            self.saved.starter.clear();
        }
    }

    // ----- Reading the folder -----

    fn scan(&mut self, now: bool) -> io::Result<()> {
        let dir = self.saved.dir.clone();
        fs::read_dir(&dir)?; // the folder itself is never made again: it may be a drive that isn't there
        fs::create_dir_all(dir.join("items"))?;
        fs::create_dir_all(dir.join("scenes"))?;
        self.check_format()?;

        self.held_items.clear();
        self.held_scenes.clear();
        self.held_shapes = false;
        self.waiting = 0;
        let items = files::list(&dir.join("items"))?;
        let scenes = files::list(&dir.join("scenes"))?;
        let shapes: Vec<Listed> = files::list(&dir)?.into_iter().filter(|l| l.name.ends_with(".excalidrawlib")).collect();
        let still: BTreeSet<PathBuf> = (items.iter().map(|l| dir.join("items").join(&l.name)))
            .chain(scenes.iter().map(|l| dir.join("scenes").join(&l.name)))
            .chain(shapes.iter().map(|l| dir.join(&l.name)))
            .collect();
        self.settling.retain(|path, _| still.contains(path));
        self.broken.retain(|path, _| still.contains(path));
        let stems = items.iter().chain(&scenes).filter_map(|l| l.name.rsplit_once('.'));
        let known: BTreeSet<String> = stems.map(|(stem, _)| stem.to_string()).collect();

        let mut strays: Vec<(PathBuf, String)> = Vec::new();

        let mut there = BTreeSet::new();
        let mut to_read = Vec::new();
        for l in items {
            let Some(stem) = l.name.strip_suffix(".json") else { continue };
            let path = dir.join("items").join(&l.name);
            if let Some(owner) = owner(stem, &known) {
                strays.extend(owner.map(|id| (path, id.to_string())));
                continue;
            }
            there.insert(stem.to_string());
            if self.saved.seen_items.get(stem).is_some_and(|s| s.stamp == l.stamp) {
                continue;
            }
            if self.is_ready(&path, &l, now) {
                to_read.push((stem.to_string(), path, l));
            } else {
                self.held_items.insert(stem.to_string());
            }
        }
        self.saved.seen_items.retain(|id, _| there.contains(id));
        download(&to_read);
        for (id, path, l) in to_read {
            match parse(&path).and_then(|v| serde_json::from_value::<ItemFile>(v).ok()) {
                Some(file) => drop(self.saved.seen_items.insert(id, Seen { stamp: l.stamp, file })),
                None if self.is_broken(&path, &l) => drop(self.saved.seen_items.remove(&id)),
                None => {
                    self.waiting += 1;
                    self.held_items.insert(id);
                }
            }
        }

        let mut there = BTreeSet::new();
        let mut to_read = Vec::new();
        for l in scenes {
            let Some(stem) = l.name.strip_suffix(".excalidraw") else { continue };
            let path = dir.join("scenes").join(&l.name);
            if let Some(owner) = owner(stem, &known) {
                strays.extend(owner.map(|id| (path, id.to_string())));
                continue;
            }
            there.insert(stem.to_string());
            if self.saved.seen_scenes.get(stem).is_some_and(|s| s.stamp == l.stamp) {
                continue;
            }
            if self.is_ready(&path, &l, now) {
                to_read.push((stem.to_string(), path, l));
            } else {
                self.held_scenes.insert(stem.to_string());
            }
        }
        self.saved.seen_scenes.retain(|id, _| there.contains(id));
        download(&to_read);
        for (id, path, l) in to_read {
            match parse(&path).filter(|v| v.get("elements").is_some_and(Value::is_array)) {
                Some(v) => {
                    let before = self.saved.seen_scenes.get(&id).map(|s| &s.file);
                    let file = content(&v, rules::scene_hash(&v), before);
                    self.saved.seen_scenes.insert(id, Seen { stamp: l.stamp, file });
                }
                None if self.is_broken(&path, &l) => drop(self.saved.seen_scenes.remove(&id)),
                None => {
                    self.waiting += 1;
                    self.held_scenes.insert(id);
                }
            }
        }

        let mut found = false;
        let mut broken_shapes = false;
        for l in shapes {
            let path = dir.join(&l.name);
            if l.name != SHAPES_FILE {
                strays.push((path, String::new()));
                continue;
            }
            found = true;
            if self.saved.seen_shapes.as_ref().is_some_and(|s| s.stamp == l.stamp) {
                continue;
            }
            let file = self.is_ready(&path, &l, now).then(|| parse(&path)).flatten();
            match file.as_ref().and_then(|v| Some((v, v.get("libraryItems")?.as_array()?))) {
                Some((v, items)) => {
                    let file = content(v, rules::shapes_hash(items), self.saved.seen_shapes.as_ref().map(|s| &s.file));
                    self.saved.seen_shapes = Some(Seen { stamp: l.stamp, file });
                }
                None if self.is_broken(&path, &l) => broken_shapes = true,
                None => self.held_shapes = true,
            }
        }
        if !found || broken_shapes {
            self.saved.seen_shapes = None;
        }

        for (path, id) in strays {
            let settled = files::stamp(&path).is_ok_and(|s| now || self.settling.insert(path.clone(), s) == Some(s));
            if !settled {
                self.again = true;
            } else if !self.held_items.contains(&id) && !self.held_scenes.contains(&id) && !self.held_shapes {
                self.fold_in(&path, &id)?;
            }
        }
        Ok(())
    }

    /// Whether a file that couldn't be used is damaged, not just late: all of
    /// it is here, and it has made no sense for a long time. Then it counts as
    /// missing, and a Mac that has the real thing writes it again.
    fn is_broken(&mut self, path: &Path, l: &Listed) -> bool {
        let readable = match files::read(path) {
            Ok(_) => true,
            Err(e) => e.kind() == io::ErrorKind::InvalidData, // not even text
        };
        if l.elsewhere || !readable {
            self.broken.remove(path);
            return false;
        }
        let known = self.broken.entry(path.to_path_buf()).or_insert((l.stamp, Instant::now()));
        if known.0 != l.stamp {
            *known = (l.stamp, Instant::now());
        }
        known.1.elapsed() >= self.patience
    }

    fn is_ready(&mut self, path: &Path, l: &Listed, now: bool) -> bool {
        if !now && self.settling.insert(path.to_path_buf(), l.stamp) != Some(l.stamp) {
            self.again = true;
            return false;
        }
        if l.elsewhere {
            if self.downloads == 0 {
                self.waiting += 1;
                self.again = true;
                return false;
            }
            self.downloads -= 1;
        }
        true
    }

    fn check_format(&mut self) -> io::Result<()> {
        let path = self.saved.dir.join(FORMAT_FILE);
        match files::stamp(&path) {
            Ok(stamp) if self.format_seen == Some(stamp) => Ok(()),
            Ok(stamp) => {
                let format = parse(&path).and_then(|v| v.get("format")?.as_u64());
                if format.is_some_and(|f| f > FORMAT) {
                    return Err(io::Error::other("it was made by a newer Excalispace: update the app on this Mac"));
                }
                self.format_seen = Some(stamp);
                Ok(())
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                let text = json!({"app": "excalispace", "format": FORMAT}).to_string();
                self.format_seen = Some(files::write(&path, &text)?);
                Ok(())
            }
            Err(e) => Err(e),
        }
    }

    /// Deal with a file the sync service added beside the real one because
    /// two versions met: drop it if it is old, else use it or keep it as a copy.
    fn fold_in(&mut self, path: &Path, id: &str) -> io::Result<()> {
        let Some(value) = parse(path) else { return Ok(()) };
        if id.is_empty() {
            let (Some(theirs), Some(extra)) = (
                parse(&self.saved.dir.join(SHAPES_FILE)),
                value.get("libraryItems").and_then(Value::as_array),
            ) else {
                return Ok(());
            };
            let main = theirs.get("libraryItems").and_then(Value::as_array).cloned().unwrap_or_default();
            let joined = rules::join_shapes(&main, extra);
            if joined.len() > main.len() {
                let mut v = rules::merge(&own_clock(&theirs).unwrap_or_default(), &own_clock(&value).unwrap_or_default());
                rules::bump(&mut v, OUTSIDE);
                let mut file = local::shapes_file(&joined);
                file["excalispace"] = json!({"v": v});
                files::write(&self.saved.dir.join(SHAPES_FILE), &file.to_string())?;
            }
        } else if path.extension().is_some_and(|e| e == "json") {
            let Ok(extra) = serde_json::from_value::<ItemFile>(value) else { return Ok(()) };
            let main = self.saved.seen_items.get(id).map(|s| s.file.clone());
            let kept = match main {
                None => Some(extra),
                Some(main) => match rules::compare(&extra.v, &main.v) {
                    Order::Same | Order::Older => None,
                    Order::Newer => Some(extra),
                    Order::Apart => {
                        let v = rules::merge(&extra.v, &main.v);
                        let newer = (!extra.deleted, extra.changed_at, extra.hash()) > (!main.deleted, main.changed_at, main.hash());
                        Some(ItemFile { v, ..if newer { extra } else { main } })
                    }
                },
            };
            if let Some(file) = kept {
                self.put_item(id, file)?;
            }
        } else {
            let hash = rules::scene_hash(&value);
            let main = self.saved.seen_scenes.get(id).map(|s| s.file.clone());
            let extra = content(&value, hash, main.as_ref());
            // Without a clock of its own nothing says it is newer, so it is kept beside the other.
            let order = |m: &Content| if extra.bare { Order::Apart } else { rules::compare(&extra.v, &m.v) };
            match main.as_ref().map(|m| (order(m), m.hash == extra.hash)) {
                Some((Order::Same | Order::Older, _)) | Some((_, true)) => {}
                None | Some((Order::Newer, _)) => {
                    files::write(&self.scene_path(id), &value.to_string())?;
                    self.again = true;
                }
                Some((Order::Apart, false)) => {
                    // Its canvas may not have arrived yet; then this waits.
                    let owner = self.saved.seen_items.get(id).map(|s| s.file.clone());
                    let Some(owner) = owner.filter(|o| o.value.is_object()) else { return Ok(()) };
                    let copy = rules::copy_id(id, &extra.hash);
                    if !self.scene_path(&copy).exists() {
                        // A fresh start: these clocks count edits to the original.
                        let v = Clock::from([(OUTSIDE.to_string(), 1)]);
                        let mut value = value;
                        value["excalispace"] = json!({"v": v, "updatedAt": extra.updated_at});
                        files::write(&self.scene_path(&copy), &value.to_string())?;
                        let mut item = ItemFile { v, drawn: true, deleted: false, ..owner };
                        item.value["name"] = copy_name(&item.value).into();
                        item.scene_v.clear();
                        self.put_item(&copy, item)?;
                    }
                    self.again = true;
                }
            }
        }
        files::remove(path)
    }

    fn is_rolled_back(&self) -> bool {
        let me = &self.saved.me;
        let count = |v: &Clock| v.get(me).copied().unwrap_or(0);
        let known = |e: Option<&Entry>| e.map_or(0, |e| count(&e.v));
        let s = &self.saved;
        s.seen_items.iter().any(|(id, f)| count(&f.file.v) > known(s.items.get(id)))
            || s.seen_scenes.iter().any(|(id, f)| count(&f.file.v) > known(s.scenes.get(id)))
            || s.seen_shapes.iter().any(|f| count(&f.file.v) > known(s.shapes.as_ref()))
    }

    // ----- Deciding -----

    /// Whether `key` has been in the same position for `long`.
    fn has_waited(&mut self, key: String, long: Duration) -> bool {
        self.still_waiting.insert(key.clone());
        self.first_seen.entry(key).or_insert_with(Instant::now).elapsed() >= long
    }

    fn compare(&mut self, local: &Local) -> Vec<Put> {
        let mut puts = Vec::new();
        let mut offer = Offer::default();
        let me = self.saved.me.clone();

        // What changed here since last time.
        for (id, item) in &local.items {
            if !self.held_items.contains(id) {
                note_change(self.saved.items.entry(id.clone()).or_default(), &item.hash, &me);
            }
        }
        for id in &local.deleted {
            let scene_v = self.saved.scenes.get(id).map(|s| s.v.clone()).unwrap_or_default();
            if let Some(entry) = self.saved.items.get_mut(id).filter(|e| !e.deleted && !self.held_items.contains(id)) {
                rules::bump(&mut entry.v, &me);
                *entry = Entry { hash: String::new(), v: std::mem::take(&mut entry.v), deleted: true, scene_v };
            }
        }
        for (id, scene) in &local.scenes {
            if !self.held_scenes.contains(id) {
                note_change(self.saved.scenes.entry(id.clone()).or_default(), &scene.hash, &me);
            }
        }

        // Spaces, folders and canvas entries.
        let ids: BTreeSet<String> = self.saved.items.keys().chain(self.saved.seen_items.keys()).cloned().collect();
        let mut put_items: BTreeMap<String, ItemFile> = BTreeMap::new();
        for id in ids {
            if self.held_items.contains(&id) {
                continue;
            }
            let theirs = self.saved.seen_items.get(&id).map(|s| s.file.clone());
            let here = local.items.get(&id);
            let Some(ours) = self.saved.items.get(&id).cloned() else {
                let theirs = theirs.expect("the id came from one of the two");
                if theirs.deleted {
                    self.saved.items.insert(id, deleted_entry(&theirs, &Clock::new()));
                } else {
                    offer.items.insert(id, theirs);
                }
                continue;
            };
            let Some(theirs) = theirs else {
                match here {
                    _ if ours.deleted => drop(put_items.insert(id.clone(), self.mark(&id, &ours))),
                    Some(item) => drop(put_items.insert(id.clone(), self.entry_file(&id, item, &ours.v, local))),
                    None => drop(self.saved.items.remove(&id)), // gone from both, with no mark
                }
                continue;
            };
            if !ours.deleted && here.is_none() {
                // Missing here, but nobody deleted it here.
                if theirs.deleted {
                    self.saved.items.insert(id, deleted_entry(&theirs, &ours.v));
                } else {
                    offer.items.insert(id, theirs);
                }
                continue;
            }

            let mut v = rules::merge(&ours.v, &theirs.v);
            let mut keep_ours = false;
            if ours.deleted == theirs.deleted && (ours.deleted || ours.hash == theirs.hash()) {
                let behind = v != theirs.v;
                let entry = self.saved.items.get_mut(&id).expect("it is there");
                entry.v = v;
                if ours.deleted {
                    entry.scene_v = rules::merge(&ours.scene_v, &theirs.scene_v);
                }
                let undrawn = !theirs.drawn && local.scenes.contains_key(&id);
                if behind || undrawn {
                    let entry = entry.clone();
                    let file = match here {
                        Some(item) if !entry.deleted => self.entry_file(&id, item, &entry.v, local),
                        _ => self.mark(&id, &entry),
                    };
                    put_items.insert(id, file);
                }
                continue;
            }
            match rules::compare(&ours.v, &theirs.v) {
                Order::Newer => keep_ours = true,
                Order::Older if theirs.deleted => {
                    // An edit to the drawing they never saw outlives the deletion.
                    let edited = local.scenes.contains_key(&id)
                        && self.saved.scenes.get(&id).is_some_and(|s| !rules::covers(&theirs.scene_v, &s.v));
                    if edited {
                        rules::bump(&mut v, &me);
                        keep_ours = true;
                    }
                }
                Order::Older => {}
                Order::Same | Order::Apart => {
                    let ours_wins = match (ours.deleted, theirs.deleted) {
                        (true, _) => false, // a change beats a deletion
                        (false, true) => true,
                        _ => {
                            let item = here.expect("ours is live and here");
                            (item.changed_at, item.hash.clone()) > (theirs.changed_at, theirs.hash())
                        }
                    };
                    if ours_wins {
                        rules::bump(&mut v, &me);
                        keep_ours = true;
                    }
                }
            }
            if keep_ours {
                let entry = self.saved.items.get_mut(&id).expect("it is there");
                entry.v = v;
                let entry = entry.clone();
                let file = match here {
                    Some(item) if !entry.deleted => self.entry_file(&id, item, &entry.v, local),
                    _ => self.mark(&id, &entry),
                };
                put_items.insert(id, file);
            } else if theirs.deleted {
                offer.deletes.insert(id, theirs);
            } else {
                offer.items.insert(id, theirs);
            }
        }

        self.still_waiting.clear();
        self.settle_deletions(local, &mut offer, &mut put_items);
        self.hold_back_early_items(local, &mut offer, &mut put_items);
        self.first_seen.retain(|key, _| self.still_waiting.contains(key));

        // A deleted canvas whose drawing in the folder has edits the deletion never saw comes back.
        let leftover: Vec<String> = self.saved.seen_scenes.keys().cloned().collect();
        for id in leftover {
            let Some(entry) = self.saved.items.get(&id).filter(|e| e.deleted) else { continue };
            let Some(mark) = self.saved.seen_items.get(&id).map(|s| &s.file).filter(|f| f.deleted) else { continue };
            if put_items.contains_key(&id) || self.held_scenes.contains(&id) {
                continue;
            }
            if rules::covers(&entry.scene_v, &self.saved.seen_scenes[&id].file.v) {
                puts.push(Put::DropScene(id));
            } else if mark.value.is_object() {
                let mut v = rules::merge(&entry.v, &mark.v);
                rules::bump(&mut v, OUTSIDE);
                let back = ItemFile { v, deleted: false, drawn: true, scene_v: Clock::new(), gone: BTreeMap::new(), ..mark.clone() };
                put_items.insert(id, back);
            }
        }

        // Drawings.
        self.undrawn.clear();
        let ours = local.items.iter().filter(|(id, i)| i.is_canvas() && !offer.deletes.contains_key(*id));
        let canvases: BTreeSet<String> = (ours.map(|(id, _)| id))
            .chain(offer.items.iter().filter(|(_, f)| local::is_canvas(&f.value)).map(|(id, _)| id))
            .cloned()
            .collect();
        for id in canvases {
            if self.held_scenes.contains(&id) {
                if !local.scenes.contains_key(&id) {
                    self.undrawn.push(id);
                }
                continue;
            }
            let here = local.scenes.get(&id);
            let theirs = self.saved.seen_scenes.get(&id).map(|s| s.file.clone());
            let (Some(theirs), Some(scene)) = (&theirs, here) else {
                if let Some(theirs) = theirs {
                    offer.scenes.insert(id, SceneOffer { had: None, theirs, conflict: false });
                } else if here.is_some() {
                    puts.push(Put::Scene(id));
                } else if self.saved.seen_items.get(&id).is_some_and(|s| s.file.drawn) {
                    self.undrawn.push(id);
                }
                continue;
            };
            let entry = self.saved.scenes.get_mut(&id).expect("noted above");
            if scene.hash == theirs.hash {
                entry.v = rules::merge(&entry.v, &theirs.v);
                if entry.v != theirs.v || theirs.bare {
                    puts.push(Put::Scene(id));
                }
                continue;
            }
            let conflict = match rules::compare(&entry.v, &theirs.v) {
                Order::Newer => {
                    puts.push(Put::Scene(id));
                    continue;
                }
                Order::Older => false,
                Order::Same | Order::Apart => true,
            };
            offer.scenes.insert(id, SceneOffer { had: Some(scene.hash.clone()), theirs: theirs.clone(), conflict });
        }
        self.waiting += self.undrawn.len();

        // The shape library.
        if !self.held_shapes {
            if let Some((hash, _)) = &local.shapes {
                note_change(self.saved.shapes.get_or_insert_with(Entry::default), hash, &me);
            }
            let theirs = self.saved.seen_shapes.as_ref().map(|s| s.file.clone());
            match (&local.shapes, theirs) {
                (None, Some(theirs)) => offer.shapes = Some(ShapesOffer { theirs, conflict: false }),
                (Some((_, items)), None) if !items.is_empty() => puts.push(Put::Shapes(items.clone())),
                (Some((hash, items)), Some(theirs)) => {
                    let entry = self.saved.shapes.as_mut().expect("noted above");
                    if *hash == theirs.hash {
                        entry.v = rules::merge(&entry.v, &theirs.v);
                        if entry.v != theirs.v || theirs.bare {
                            puts.push(Put::Shapes(items.clone()));
                        }
                    } else {
                        match rules::compare(&entry.v, &theirs.v) {
                            Order::Newer => puts.push(Put::Shapes(items.clone())),
                            Order::Older => offer.shapes = Some(ShapesOffer { theirs, conflict: false }),
                            Order::Same | Order::Apart => offer.shapes = Some(ShapesOffer { theirs, conflict: true }),
                        }
                    }
                }
                _ => {}
            }
        }

        self.offer = offer;
        // Drawings go first, so an entry seldom arrives without one, and are
        // removed last, once the mark that they were deleted is there.
        puts.extend(put_items.into_iter().map(|(id, file)| Put::Item(id, file)));
        puts.sort_by_key(|p| match p {
            Put::Scene(_) | Put::Shapes(_) => 0,
            Put::Item(..) => 1,
            Put::DropScene(_) => 2,
        });
        puts
    }

    /// Deleting a space or folder deletes what is in it, but those marks can
    /// arrive later, or something may have been added to it here meanwhile.
    fn settle_deletions(&mut self, local: &Local, offer: &mut Offer, puts: &mut BTreeMap<String, ItemFile>) {
        // Folders before spaces: what a held-back folder keeps is still in its space.
        let mut ids: Vec<(bool, String)> =
            offer.deletes.keys().filter_map(|id| Some((local::is_space(&local.items.get(id)?.value), id.clone()))).collect();
        ids.sort();
        loop {
            let before = offer.deletes.len();
            for (is_space, id) in &ids {
                let Some(mark) = offer.deletes.get(id).cloned() else { continue };
                if !is_space && local.items[id].is_canvas() {
                    continue;
                }
                let inside: Vec<&String> = local
                    .items
                    .iter()
                    .filter(|(child, item)| {
                        *child != id
                            && !offer.deletes.contains_key(*child)
                            && if *is_space { item.space == *id } else { item.value.get("parentId").and_then(Value::as_str) == Some(id) }
                    })
                    .map(|(child, _)| child)
                    .collect();
                // Deleted along with it, and their own marks are on the way. One
                // already covered is here because a later edit brought it back.
                let expected = |child: &String| {
                    let known = self.saved.items.get(child).map(|e| &e.v);
                    mark.gone.get(child).is_some_and(|v| known.map_or(true, |k| !rules::covers(k, v)))
                };
                if inside.iter().any(|child| expected(child)) {
                    offer.deletes.remove(id);
                    self.waiting += 1;
                    continue;
                }
                let added = *is_space && (!inside.is_empty() || offer.items.values().any(|f| f.space == *id));
                if !added {
                    continue; // what is left in a deleted folder moves to the top level (repairLibrary)
                }
                offer.deletes.remove(id);
                if self.has_waited(format!("space {id}"), self.grace) {
                    let me = self.saved.me.clone();
                    let entry = self.saved.items.get_mut(id).expect("it is here");
                    entry.v = rules::merge(&entry.v, &mark.v);
                    rules::bump(&mut entry.v, &me);
                    let v = entry.v.clone();
                    puts.insert(id.clone(), self.entry_file(id, &local.items[id], &v, local));
                }
            }
            if offer.deletes.len() == before {
                break;
            }
        }
    }

    /// An item can arrive before the folder or space it is in. It waits for
    /// it, or it would be moved to the top level for good. If its space was
    /// deleted, by someone who didn't know of the item, the space comes back.
    fn hold_back_early_items(&mut self, local: &Local, offer: &mut Offer, puts: &mut BTreeMap<String, ItemFile>) {
        let mut early = BTreeMap::new();
        loop {
            let is_here = |id: &str| {
                offer.items.contains_key(id) || (local.items.contains_key(id) && !offer.deletes.contains_key(id))
            };
            let was_deleted = |id: &str| offer.deletes.contains_key(id) || self.saved.items.get(id).is_some_and(|e| e.deleted);
            let missing: Vec<String> = offer
                .items
                .iter()
                .filter(|(_, file)| !local::is_space(&file.value))
                .filter(|(_, file)| match file.value.get("parentId").and_then(Value::as_str) {
                    Some(parent) if is_here(parent) => false,
                    Some(parent) if !was_deleted(parent) => true,
                    _ => !is_here(&file.space),
                })
                .map(|(id, _)| id.clone())
                .collect();
            if missing.is_empty() {
                break;
            }
            for id in missing {
                let file = offer.items.remove(&id).expect("listed above");
                early.insert(id, file);
            }
        }
        let nothing_else = self.held_items.is_empty();
        for (id, file) in early {
            self.waiting += 1;
            let parent = file.value.get("parentId").and_then(Value::as_str);
            let is_deleted = |id: &str| self.saved.items.get(id).filter(|e| e.deleted);
            let orphan = parent.map_or(true, |p| is_deleted(p).is_some());
            let mark = self.saved.seen_items.get(&file.space).map(|s| &s.file).filter(|f| f.deleted && f.value.is_object());
            if let (true, Some(entry), Some(mark)) = (orphan, is_deleted(&file.space), mark) {
                let mut v = rules::merge(&entry.v, &mark.v);
                rules::bump(&mut v, OUTSIDE);
                puts.insert(file.space.clone(), ItemFile { v, deleted: false, gone: BTreeMap::new(), ..mark.clone() });
            } else if nothing_else && self.has_waited(format!("item {id}"), self.patience) {
                // What it needs never came. Better at the top level than nowhere.
                offer.items.insert(id, file);
            }
        }
    }

    // ----- Writing the folder -----

    fn entry_file(&self, id: &str, item: &local::Item, v: &Clock, local: &Local) -> ItemFile {
        ItemFile {
            v: v.clone(),
            changed_at: item.changed_at,
            updated_at: item.updated_at,
            space: item.space.clone(),
            drawn: local.scenes.contains_key(id)
                || self.saved.seen_scenes.contains_key(id)
                || self.saved.seen_items.get(id).is_some_and(|s| s.file.drawn),
            value: item.value.clone(),
            ..ItemFile::default()
        }
    }

    /// The file that says an item was deleted.
    fn mark(&self, id: &str, entry: &Entry) -> ItemFile {
        let last = self.saved.seen_items.get(id).map(|s| s.file.clone()).unwrap_or_default();
        let gone = |(other, e): (&String, &Entry)| {
            let file = &self.saved.seen_items.get(other)?.file;
            let inside = file.space == id || file.value.get("parentId").and_then(Value::as_str) == Some(id);
            (e.deleted && other != id && inside).then(|| (other.clone(), e.v.clone()))
        };
        ItemFile {
            v: entry.v.clone(),
            deleted: true,
            scene_v: entry.scene_v.clone(),
            gone: self.saved.items.iter().filter_map(gone).collect(),
            ..last
        }
    }

    fn put_item(&mut self, id: &str, file: ItemFile) -> io::Result<()> {
        let text = serde_json::to_string_pretty(&file)?;
        let stamp = files::write(&self.item_path(id), &text)?;
        self.saved.seen_items.insert(id.to_string(), Seen { stamp, file });
        Ok(())
    }

    /// Whether a file is still as it was when compared. If not, the next round decides again.
    fn is_as_seen(&mut self, path: &Path, seen: Option<Stamp>) -> bool {
        let now = files::stamp(path).ok();
        let damaged = now.is_some() && now == self.broken.get(path).map(|(stamp, _)| *stamp);
        let same = now == seen || (seen.is_none() && damaged);
        self.again |= !same;
        same
    }

    fn write(&mut self, puts: Vec<Put>, local: &Local, now: bool) -> io::Result<()> {
        for put in puts {
            match put {
                Put::Item(id, file) => {
                    let seen = self.saved.seen_items.get(&id).map(|s| s.stamp);
                    if self.is_as_seen(&self.item_path(&id), seen) {
                        self.put_item(&id, file)?;
                    }
                }
                Put::Scene(id) => self.put_scene(&id, local, now)?,
                Put::Shapes(items) => {
                    let path = self.saved.dir.join(SHAPES_FILE);
                    let seen = self.saved.seen_shapes.as_ref().map(|s| s.stamp);
                    let Some(v) = self.saved.shapes.as_ref().map(|e| e.v.clone()) else { continue };
                    if self.is_as_seen(&path, seen) {
                        let mut file = local::shapes_file(&items);
                        file["excalispace"] = json!({"v": v});
                        let stamp = files::write(&path, &file.to_string())?;
                        let file = Content { v, hash: rules::shapes_hash(&items), updated_at: 0, bare: false };
                        self.saved.seen_shapes = Some(Seen { stamp, file });
                    }
                }
                Put::DropScene(id) => {
                    let seen = self.saved.seen_scenes.get(&id).map(|s| s.stamp);
                    if self.is_as_seen(&self.scene_path(&id), seen) {
                        files::remove(&self.scene_path(&id))?;
                        self.saved.seen_scenes.remove(&id);
                    }
                }
            }
        }
        Ok(())
    }

    fn put_scene(&mut self, id: &str, local: &Local, now: bool) -> io::Result<()> {
        let source = self.local_scene(id);
        let changed = fs::metadata(&source).and_then(|m| m.modified()).ok();
        if !now && changed.and_then(|t| t.elapsed().ok()).is_some_and(|age| age < QUIET) {
            return Ok(()); // still being drawn on
        }
        let Some(entry) = self.saved.scenes.get(id).cloned() else { return Ok(()) };
        let text = {
            let _guard = storage::lock();
            fs::read_to_string(&source)
        };
        let Some(mut scene) = text.ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) else { return Ok(()) };
        if rules::scene_hash(&scene) != entry.hash {
            self.scene_cache.remove(id); // it changed since, even if its date didn't
            self.again = true;
            return Ok(());
        }
        let updated_at = local.items.get(id).map_or(0, |i| i.updated_at);
        if let Some(view) = scene.get_mut("appState").and_then(Value::as_object_mut) {
            for key in VIEWPORT {
                view.remove(key); // each Mac keeps its own place
            }
        }
        scene["excalispace"] = json!({"v": entry.v, "updatedAt": updated_at});
        let seen = self.saved.seen_scenes.get(id).map(|s| s.stamp);
        if self.is_as_seen(&self.scene_path(id), seen) {
            let stamp = files::write(&self.scene_path(id), &scene.to_string())?;
            let file = Content { v: entry.v, hash: entry.hash, updated_at, bare: false };
            self.saved.seen_scenes.insert(id.to_string(), Seen { stamp, file });
        }
        Ok(())
    }

    // ----- Bringing changes here -----

    /// Compare once more, now that the web view has saved everything, and hand
    /// over what to apply. This Mac's version of a canvas both changed is
    /// copied to a new file first.
    pub fn take(&mut self) -> Result<Option<Batch>, String> {
        self.out = None;
        self.quick_round()?;
        let mut offer = std::mem::take(&mut self.offer);
        let mut scenes = Vec::new();
        let mut skip = Vec::new();
        for (id, s) in &offer.scenes {
            let mut copy = None;
            if let (true, Some(had)) = (s.conflict, &s.had) {
                let copy_id = rules::copy_id(id, had);
                let _guard = storage::lock();
                if hash_at(&self.local_scene(id)).as_ref() != Some(had) {
                    skip.push(id.clone());
                    continue;
                }
                if !self.local_scene(&copy_id).exists() {
                    let text = fs::read_to_string(self.local_scene(id)).map_err(|e| e.to_string())?;
                    storage::write_atomic(&self.local_scene(&copy_id), &text)?;
                }
                copy = Some(copy_id);
            }
            scenes.push(BatchScene { id: id.clone(), updated_at: s.theirs.updated_at, copy_id: copy });
        }
        for id in skip {
            offer.scenes.remove(&id);
        }
        let mut shapes = None;
        if let Some(s) = &offer.shapes {
            let items = files::read(&self.saved.dir.join(SHAPES_FILE)).ok().and_then(|t| local::shapes_in(&t));
            match items.filter(|items| rules::shapes_hash(items) == s.theirs.hash) {
                Some(theirs) if s.conflict => {
                    let ours = fs::read_to_string(self.data.join(SHAPES_FILE)).ok().and_then(|t| local::shapes_in(&t));
                    shapes = Some(rules::join_shapes(&theirs, &ours.unwrap_or_default()));
                }
                Some(theirs) => shapes = Some(theirs),
                None => offer.shapes = None,
            }
        }
        if offer.is_empty() {
            return Ok(None);
        }
        self.seq += 1;
        let arrives = offer.items.values().any(|f| local::is_space(&f.value));
        let batch = Batch {
            seq: self.seq,
            items: offer
                .items
                .iter()
                .map(|(id, f)| BatchItem {
                    id: id.clone(),
                    value: f.value.clone(),
                    space_id: f.space.clone(),
                    changed_at: f.changed_at,
                    updated_at: f.updated_at,
                })
                .collect(),
            deletes: offer.deletes.keys().cloned().collect(),
            scenes,
            shapes,
            starter: if arrives { self.saved.starter.keys().cloned().collect() } else { Vec::new() },
        };
        self.out = Some((self.seq, Instant::now(), offer));
        Ok(Some(batch))
    }

    /// The web view won't apply the batch it took. It is offered again.
    pub fn cancel(&mut self, seq: u64) {
        if self.out.take_if(|(s, _, _)| *s == seq).is_some() {
            self.again = true;
        }
    }

    /// The web view has applied a batch and saved the library. Replace the
    /// drawings and remember what this Mac now holds. `skipped` items had been
    /// changed here in the meantime. Returns the drawings that were replaced.
    pub fn commit(&mut self, seq: u64, skipped: &[String]) -> Result<Vec<String>, String> {
        let Some((_, _, offer)) = self.out.take_if(|(s, _, _)| *s == seq) else {
            return Err("this change is out of date".into());
        };
        self.again = true;
        let skipped = |id: &String| skipped.contains(id);
        if offer.items.values().any(|f| local::is_space(&f.value)) {
            self.saved.starter.clear();
        }
        for (id, file) in offer.items.iter().filter(|(id, _)| !skipped(id)) {
            let before = self.saved.items.get(id).map(|e| e.v.clone()).unwrap_or_default();
            let entry = Entry { hash: file.hash(), v: rules::merge(&before, &file.v), ..Entry::default() };
            self.saved.items.insert(id.clone(), entry);
        }
        for (id, file) in offer.deletes.iter().filter(|(id, _)| !skipped(id)) {
            let before = self.saved.items.get(id).map(|e| e.v.clone()).unwrap_or_default();
            self.saved.items.insert(id.clone(), deleted_entry(file, &before));
            let _guard = storage::lock();
            self.trash(id)?;
            let _ = fs::remove_file(self.data.join("thumbnails").join(format!("{id}.png")));
        }
        let mut replaced = Vec::new();
        for (id, s) in &offer.scenes {
            if self.replace_scene(id, s)? {
                let before = self.saved.scenes.get(id).map(|e| e.v.clone()).unwrap_or_default();
                let v = rules::merge(&before, &s.theirs.v);
                self.saved.scenes.insert(id.clone(), Entry { hash: s.theirs.hash.clone(), v, ..Entry::default() });
                replaced.push(id.clone());
            }
        }
        if let Some(s) = &offer.shapes {
            // After a conflict the joined library differs from this hash, so
            // the next round writes it back as a change made here.
            let before = self.saved.shapes.as_ref().map(|e| e.v.clone()).unwrap_or_default();
            let v = rules::merge(&before, &s.theirs.v);
            self.saved.shapes = Some(Entry { hash: s.theirs.hash.clone(), v, ..Entry::default() });
        }
        self.saved.store(&self.data)?;
        Ok(replaced)
    }

    fn replace_scene(&mut self, id: &str, s: &SceneOffer) -> Result<bool, String> {
        let Some(mut scene) = parse(&self.scene_path(id)) else { return Ok(false) };
        if rules::scene_hash(&scene) != s.theirs.hash {
            return Ok(false); // changed again; the next round has it
        }
        if let Some(map) = scene.as_object_mut() {
            map.remove("excalispace");
        }
        let _guard = storage::lock();
        let path = self.local_scene(id);
        let ours: Option<Value> = fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok());
        if s.had.is_none() {
            self.trash(id)?; // left behind by a canvas that isn't in the library, or unreadable
        } else if ours.as_ref().map(rules::scene_hash) != s.had {
            return Ok(false);
        }
        if let (Some(view), Some(ours)) = (scene.get_mut("appState").and_then(Value::as_object_mut), &ours) {
            for key in VIEWPORT {
                if let Some(value) = ours.pointer(&format!("/appState/{key}")) {
                    view.insert(key.into(), value.clone());
                }
            }
        }
        storage::write_atomic(&path, &scene.to_string())?;
        let _ = fs::remove_file(self.data.join("thumbnails").join(format!("{id}.png")));
        Ok(true)
    }

    /// Set aside a drawing another Mac deleted.
    fn trash(&self, id: &str) -> Result<(), String> {
        let path = self.local_scene(id);
        if !path.exists() {
            return Ok(());
        }
        let dir = self.data.join("sync-trash");
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let target = (0..).map(|n| dir.join(format!("{id}-{n}.excalidraw"))).find(|p| !p.exists()).expect("a free name");
        fs::rename(&path, &target).map_err(|e| format!("moving {}: {e}", path.display()))?;
        // The rename keeps the old date; the 30 days start now.
        let _ = fs::File::options().append(true).open(&target).and_then(|f| f.set_modified(SystemTime::now()));
        Ok(())
    }

    /// Drop drawings that have been in the trash for a month.
    pub fn empty_trash(&self) {
        let Ok(dir) = fs::read_dir(self.data.join("sync-trash")) else { return };
        for file in dir.flatten() {
            let age = file.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
            if age.is_some_and(|a| a > Duration::from_secs(TRASH_DAYS * 86_400)) {
                let _ = fs::remove_file(file.path());
            }
        }
    }
}

const VIEWPORT: [&str; 3] = ["scrollX", "scrollY", "zoom"];

fn note_change(entry: &mut Entry, hash: &str, me: &str) {
    if entry.deleted || entry.v.is_empty() || entry.hash != hash {
        rules::bump(&mut entry.v, me);
        *entry = Entry { hash: hash.to_string(), v: std::mem::take(&mut entry.v), ..Entry::default() };
    }
}

fn deleted_entry(mark: &ItemFile, before: &Clock) -> Entry {
    Entry { hash: String::new(), v: rules::merge(before, &mark.v), deleted: true, scene_v: mark.scene_v.clone() }
}

fn hash_at(path: &Path) -> Option<String> {
    Some(rules::scene_hash(&serde_json::from_str(&fs::read_to_string(path).ok()?).ok()?))
}

/// "Plan" → "Plan (copy)". Keep in step with `conflictName` in src/lib/applySync.ts.
fn copy_name(value: &Value) -> String {
    format!("{} (copy)", value.get("name").and_then(Value::as_str).unwrap_or("Untitled"))
}

/// `None` for a file that is what its name says. Else it was put there by the
/// sync service, beside the inner id if that can be told.
fn owner<'a>(stem: &'a str, known: &BTreeSet<String>) -> Option<Option<&'a str>> {
    if is_valid_id(stem) {
        rules::conflict_of(stem, known).map(Some)
    } else {
        Some(rules::stray_of(stem))
    }
}

/// Start the download of files that aren't on this Mac side by side, then
/// return once they are. Failures show when the file is read.
fn download(files: &[(String, PathBuf, Listed)]) {
    let far: Vec<&PathBuf> = files.iter().filter(|(_, _, l)| l.elsewhere).map(|(_, p, _)| p).collect();
    std::thread::scope(|s| {
        for path in &far {
            s.spawn(move || files::read(path).is_ok());
        }
    });
}

/// The library as first launch makes it (`defaultLibrary` in store.ts), if nothing was done with it.
fn starter(data: &Path) -> BTreeMap<String, String> {
    let Some(local) = local::read(data, &mut BTreeMap::new()) else { return BTreeMap::new() };
    let name = |v: &Value| v.get("name").and_then(Value::as_str).unwrap_or("").to_string();
    let mut names: Vec<String> = local.items.values().map(|i| name(&i.value)).collect();
    names.sort();
    if !local.scenes.is_empty() || names != ["Personal", "Untitled"] {
        return BTreeMap::new();
    }
    local.items.into_iter().map(|(id, item)| (id, item.hash)).collect()
}

pub fn has_starter_only(data: &Path) -> bool {
    !starter(data).is_empty()
}

/// Count what this Mac has, or what a sync folder has.
pub fn count_local(data: &Path) -> Counts {
    let Some(local) = local::read(data, &mut BTreeMap::new()) else { return Counts::default() };
    let spaces = local.items.values().filter(|i| local::is_space(&i.value)).count();
    Counts { spaces, canvases: local.items.values().filter(|i| i.is_canvas()).count() }
}

pub fn count_folder(dir: &Path) -> io::Result<Counts> {
    let mut counts = Counts::default();
    let listed = match files::list(&dir.join("items")) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(counts),
        other => other?,
    };
    for l in listed {
        let Some(file) = parse(&dir.join("items").join(&l.name)).and_then(|v| serde_json::from_value::<ItemFile>(v).ok()) else {
            continue;
        };
        if !file.deleted {
            counts.spaces += usize::from(local::is_space(&file.value));
            counts.canvases += usize::from(local::is_canvas(&file.value));
        }
    }
    Ok(counts)
}

/// A name for a Mac in clocks: random, so it says nothing about the Mac.
pub fn new_name() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut h = RandomState::new().build_hasher();
    h.write_u128(SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_nanos()));
    format!("m{:012x}", h.finish() & 0xffff_ffff_ffff)
}
