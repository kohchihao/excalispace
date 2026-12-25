//! Two pretend Macs and a pretend iCloud, put through random edits, moves,
//! deletions and offline spells. Afterwards both must hold the same library,
//! and every edit must be in it, unless someone who had seen it deleted it.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::time::Duration;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use super::engine::{self, Batch, Engine};

/// xorshift: the same story every time for the same seed.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % sides as u64) as usize
    }
    fn chance(&mut self, percent: usize) -> bool {
        self.roll(100) < percent
    }
    fn pick<T: Clone>(&mut self, from: &[T]) -> Option<T> {
        (!from.is_empty()).then(|| from[self.roll(from.len())].clone())
    }
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

struct Mac {
    data: PathBuf,
    dir: PathBuf,
    engine: Engine,
    online: bool,
}

impl Mac {
    fn new(root: &Path, name: &str) -> Self {
        let data = root.join(name).join("data");
        let dir = root.join(name).join("cloud");
        fs::create_dir_all(data.join("scenes")).unwrap();
        fs::create_dir_all(&dir).unwrap();
        let library = json!({
            "version": 1, "activeSpaceId": format!("s-{name}"), "lastCanvasBySpace": {},
            "spaces": [{"id": format!("s-{name}"), "name": "Personal", "icon": "P", "color": "#5b8def", "order": "a0"}],
            "nodes": [{"id": format!("n-{name}"), "spaceId": format!("s-{name}"), "parentId": null, "kind": "canvas",
                       "name": "Untitled", "order": "a0", "createdAt": 0, "updatedAt": 0}],
        });
        fs::write(data.join("library.json"), library.to_string()).unwrap();
        let mut engine = Engine::connect(&data, &dir, name.to_string(), String::new()).unwrap();
        engine.grace = Duration::ZERO;
        Self { data, dir, engine, online: true }
    }

    fn library(&self) -> Value {
        read_json(&self.data.join("library.json")).unwrap()
    }
    fn save(&self, library: &Value) {
        fs::write(self.data.join("library.json"), library.to_string()).unwrap();
    }
    fn list(&self, kind: &str) -> Vec<String> {
        let library = self.library();
        let key = if kind == "space" { "spaces" } else { "nodes" };
        let items = library[key].as_array().unwrap().iter();
        items.filter(|n| kind == "space" || n["kind"] == kind).map(|n| n["id"].as_str().unwrap().to_string()).collect()
    }
    fn change(&self, id: &str, now: i64, edit: impl Fn(&mut Value)) {
        let mut library = self.library();
        for key in ["spaces", "nodes"] {
            for x in library[key].as_array_mut().unwrap() {
                if x["id"] == id {
                    edit(x);
                    x["changedAt"] = now.into();
                }
            }
        }
        repair(&mut library);
        self.save(&library);
    }
    fn add(&self, node: Value) {
        let mut library = self.library();
        let key = if node.get("kind").is_some() { "nodes" } else { "spaces" };
        library[key].as_array_mut().unwrap().push(node);
        self.save(&library);
    }

    fn scene(&self, id: &str) -> Option<Value> {
        read_json(&self.data.join("scenes").join(format!("{id}.excalidraw")))
    }
    fn strokes(&self, id: &str) -> BTreeSet<String> {
        let scene = self.scene(id).unwrap_or_default();
        let elements = scene["elements"].as_array().cloned().unwrap_or_default();
        elements.iter().map(|e| e["id"].as_str().unwrap().to_string()).collect()
    }
    fn draw(&self, id: &str, stroke: &str) {
        let mut scene = self.scene(id).unwrap_or_else(|| json!({"elements": [], "appState": {}, "files": {}}));
        scene["elements"].as_array_mut().unwrap().push(json!({"id": stroke, "version": 1, "versionNonce": 7}));
        fs::write(self.data.join("scenes").join(format!("{id}.excalidraw")), scene.to_string()).unwrap();
    }

    /// Delete an item and everything in it. Returns the strokes that went with it.
    fn delete(&self, id: &str) -> BTreeSet<String> {
        let mut library = self.library();
        let nodes = library["nodes"].as_array().unwrap().clone();
        let mut doomed = BTreeSet::from([id.to_string()]);
        loop {
            let more: Vec<String> = nodes
                .iter()
                .filter(|n| doomed.contains(n["parentId"].as_str().unwrap_or("")) || n["spaceId"] == id)
                .map(|n| n["id"].as_str().unwrap().to_string())
                .filter(|n| !doomed.contains(n))
                .collect();
            if more.is_empty() {
                break;
            }
            doomed.extend(more);
        }
        let mut gone = BTreeSet::new();
        for id in &doomed {
            gone.extend(self.strokes(id));
            library["deleted"][id] = 1.into();
            let _ = fs::remove_file(self.data.join("scenes").join(format!("{id}.excalidraw")));
        }
        for key in ["spaces", "nodes"] {
            library[key].as_array_mut().unwrap().retain(|n| !doomed.contains(n["id"].as_str().unwrap()));
        }
        self.save(&library);
        gone
    }

    fn sync(&mut self) {
        self.sync_until(3);
    }

    /// Sync, but quit after `steps` steps of it.
    fn sync_until(&mut self, steps: usize) {
        self.engine.round(true).unwrap();
        if steps == 0 || !self.engine.has_offer() {
            return;
        }
        let Some(batch) = self.engine.take().unwrap() else { return };
        if steps > 1 {
            self.apply(&batch);
        }
        if steps > 2 {
            self.engine.commit(batch.seq, &[]).unwrap();
        } else {
            self.restart();
        }
    }

    /// Start the engine again from what it saved.
    fn restart(&mut self) {
        let saved = super::state::Saved::load(&self.data).unwrap();
        self.engine = Engine::new(&self.data, saved);
        self.engine.grace = Duration::ZERO;
    }

    /// What `applyBatch` in src/lib/applySync.ts does.
    fn apply(&self, batch: &Batch) {
        let mut library = self.library();
        let drop: BTreeSet<&String> = batch.deletes.iter().chain(&batch.starter).collect();
        for key in ["spaces", "nodes"] {
            library[key].as_array_mut().unwrap().retain(|x| !drop.contains(&x["id"].as_str().unwrap().to_string()));
        }
        for item in &batch.items {
            let is_space = item.value["kind"] == "space";
            let list = library[if is_space { "spaces" } else { "nodes" }].as_array_mut().unwrap();
            list.retain(|x| x["id"] != item.id.as_str());
            let mut x = item.value.clone();
            x["id"] = item.id.clone().into();
            x["changedAt"] = item.changed_at.into();
            if !is_space {
                x["spaceId"] = item.space_id.clone().into();
                x["updatedAt"] = item.updated_at.into();
            } else {
                x.as_object_mut().unwrap().remove("kind");
            }
            list.push(x);
            if let Some(deleted) = library.get_mut("deleted").and_then(Value::as_object_mut) {
                deleted.remove(&item.id);
            }
        }
        let nodes = library["nodes"].as_array_mut().unwrap();
        for scene in &batch.scenes {
            let Some(copy_id) = &scene.copy_id else { continue };
            if nodes.iter().any(|n| n["id"] == copy_id.as_str()) {
                continue;
            }
            let mut copy = nodes.iter().find(|n| n["id"] == scene.id.as_str()).unwrap().clone();
            copy["id"] = copy_id.clone().into();
            copy["name"] = format!("{} (copy)", copy["name"].as_str().unwrap()).into();
            nodes.push(copy);
        }
        repair(&mut library);
        self.save(&library);
    }
}

/// What `repairLibrary` in src/lib/repair.ts does.
fn repair(library: &mut Value) {
    if library["spaces"].as_array().unwrap().is_empty() {
        library["spaces"] = json!([{"id": "s-new", "name": "Personal", "icon": "P", "color": "#5b8def", "order": "a0"}]);
    }
    let mut spaces: Vec<(String, String)> = library["spaces"].as_array().unwrap().iter()
        .map(|s| (s["order"].as_str().unwrap().to_string(), s["id"].as_str().unwrap().to_string())).collect();
    spaces.sort();
    let nodes = library["nodes"].as_array().unwrap().clone();
    let folders: BTreeSet<&str> = nodes.iter().filter(|n| n["kind"] == "folder").map(|n| n["id"].as_str().unwrap()).collect();
    let mut parent: BTreeMap<String, Option<String>> = nodes.iter()
        .map(|n| (n["id"].as_str().unwrap().to_string(), n["parentId"].as_str().filter(|p| folders.contains(p)).map(str::to_string)))
        .collect();
    for id in parent.keys().cloned().collect::<Vec<_>>() {
        let mut trail = vec![id.clone()];
        while let Some(up) = parent[trail.last().unwrap()].clone() {
            if let Some(at) = trail.iter().position(|t| *t == up) {
                parent.insert(trail[at..].iter().min().unwrap().clone(), None);
                break;
            }
            trail.push(up);
        }
    }
    let space_of: BTreeMap<String, String> =
        nodes.iter().map(|n| (n["id"].as_str().unwrap().to_string(), n["spaceId"].as_str().unwrap().to_string())).collect();
    for n in library["nodes"].as_array_mut().unwrap() {
        let id = n["id"].as_str().unwrap().to_string();
        let mut top = id.clone();
        while let Some(up) = &parent[&top] {
            top = up.clone();
        }
        let space = &space_of[&top];
        let space = if spaces.iter().any(|(_, s)| s == space) { space } else { &spaces[0].1 };
        n["spaceId"] = space.clone().into();
        n["parentId"] = parent[&id].clone().map_or(Value::Null, Value::from);
    }
}

type Files = BTreeMap<String, String>;

fn files_in(dir: &Path) -> Files {
    let mut out = Files::new();
    for sub in ["", "items", "scenes"] {
        let Ok(entries) = fs::read_dir(dir.join(sub)) else { continue };
        for e in entries.flatten().filter(|e| e.path().is_file()) {
            let name = format!("{sub}/{}", e.file_name().to_str().unwrap());
            out.insert(name, fs::read_to_string(e.path()).unwrap());
        }
    }
    out
}

/// iCloud, as an app sees it: files go up and down one at a time and in any
/// order. When both sides changed a file, one of them silently wins, and now
/// and then the other is kept as "name 2.ext".
struct Cloud {
    files: Files,
    /// Per Mac: each file as that Mac and iCloud last agreed.
    agreed: Vec<Files>,
}

impl Cloud {
    fn carry(&mut self, n: usize, mac: &Mac, dice: &mut Dice, all: bool) {
        if !mac.online {
            return;
        }
        fs::create_dir_all(mac.dir.join("items")).unwrap();
        fs::create_dir_all(mac.dir.join("scenes")).unwrap();
        let local = files_in(&mac.dir);
        let names: BTreeSet<String> = local.keys().chain(self.files.keys()).chain(self.agreed[n].keys()).cloned().collect();
        for name in names {
            if !all && dice.chance(40) {
                continue;
            }
            let (here, there, base) = (local.get(&name).cloned(), self.files.get(&name).cloned(), self.agreed[n].get(&name).cloned());
            let up = if here == there {
                None
            } else if there == base {
                Some(true)
            } else if here == base {
                Some(false)
            } else {
                // An edit beats a deletion; else anyone may win.
                let up = there.is_none() || (here.is_some() && dice.chance(50));
                if let (Some(here), Some(there), true) = (&here, &there, dice.chance(30)) {
                    let (stem, ext) = name.rsplit_once('.').unwrap();
                    let loser = if up { there } else { here };
                    self.files.insert(format!("{stem} 2.{ext}"), loser.clone());
                }
                Some(up)
            };
            match up {
                Some(true) => match here {
                    Some(text) => drop(self.files.insert(name.clone(), text)),
                    None => drop(self.files.remove(&name)),
                },
                Some(false) => match there {
                    Some(text) => fs::write(mac.dir.join(name.trim_start_matches('/')), text).unwrap(),
                    None => drop(fs::remove_file(mac.dir.join(name.trim_start_matches('/')))),
                },
                None => {}
            }
            match self.files.get(&name) {
                Some(text) => drop(self.agreed[n].insert(name, text.clone())),
                None => drop(self.agreed[n].remove(&name)),
            }
        }
    }
}

fn scratch(name: &str) -> PathBuf {
    let shm = Path::new("/dev/shm"); // in memory where there is one, as every write is flushed
    let base = if shm.is_dir() { shm.to_path_buf() } else { std::env::temp_dir() };
    let root = base.join(format!("excalispace-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    root
}

/// The library as both should see it, without what each Mac keeps to itself.
fn shape_of(mac: &Mac) -> Value {
    let library = mac.library();
    let mut out: Vec<Value> = Vec::new();
    for key in ["spaces", "nodes"] {
        for x in library[key].as_array().unwrap() {
            let id = x["id"].as_str().unwrap();
            out.push(json!([id, x["name"], x["parentId"], x["spaceId"], x["order"], x["pinned"].as_bool().unwrap_or(false), mac.strokes(id)]));
        }
    }
    out.sort_by_key(|v| v.to_string());
    out.into()
}

fn story(seed: u64, steps: usize) {
    let root = scratch(&format!("story-{seed}"));
    let mut dice = Dice(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut macs = [Mac::new(&root, "mini"), Mac::new(&root, "laptop")];
    let mut cloud = Cloud { files: Files::new(), agreed: vec![Files::new(), Files::new()] };
    let mut drawn: BTreeSet<String> = BTreeSet::new();
    let mut deleted: BTreeSet<String> = BTreeSet::new();

    for step in 0..steps {
        let now = step as i64;
        let m = dice.roll(2);
        let mac = &mut macs[m];
        let (canvases, folders, spaces) = (mac.list("canvas"), mac.list("folder"), mac.list("space"));
        match dice.roll(20) {
            0..=5 => {
                if let Some(id) = dice.pick(&canvases) {
                    // Of a length of its own: file times here are too coarse to tell two quick writes apart.
                    let stroke = format!("e{seed}-{step}{}", ".".repeat(step));
                    mac.draw(&id, &stroke);
                    drawn.insert(stroke);
                }
            }
            6 | 7 => {
                let kind = if dice.chance(70) { "canvas" } else { "folder" };
                let space = dice.pick(&spaces).unwrap();
                mac.add(json!({"id": format!("n{step}"), "kind": kind, "name": format!("N{step}"), "spaceId": space, "parentId": null,
                               "order": format!("a{}", dice.roll(4)), "createdAt": now, "updatedAt": now, "changedAt": now}));
            }
            8 => mac.add(json!({"id": format!("s{step}"), "name": format!("S{step}"), "icon": "S", "color": "#fff", "order": "a1", "changedAt": now})),
            9..=11 => {
                let all: Vec<String> = canvases.iter().chain(&folders).cloned().collect();
                if let (Some(id), Some(into)) = (dice.pick(&all), dice.pick(&folders)) {
                    if id != into {
                        mac.change(&id, now, |x| x["parentId"] = into.clone().into());
                    }
                }
            }
            12 => {
                if let (Some(id), Some(space)) = (dice.pick(&canvases), dice.pick(&spaces)) {
                    mac.change(&id, now, |x| {
                        x["parentId"] = Value::Null;
                        x["spaceId"] = space.clone().into();
                    });
                }
            }
            13 => {
                if let Some(id) = dice.pick(&canvases) {
                    mac.change(&id, now, |x| x["name"] = format!("R{step}").into());
                }
            }
            14 => {
                let all: Vec<String> = canvases.iter().chain(&folders).cloned().collect();
                if let Some(id) = dice.pick(&all) {
                    deleted.extend(mac.delete(&id));
                }
            }
            15 if spaces.len() > 1 && dice.chance(40) => deleted.extend(mac.delete(&dice.pick(&spaces).unwrap())),
            16 => mac.online = !mac.online,
            17 => mac.restart(),
            _ => {}
        }
        for n in 0..2 {
            if dice.chance(60) {
                let steps = if dice.chance(10) { dice.roll(3) } else { 3 };
                macs[n].sync_until(steps);
            }
            if dice.chance(60) {
                cloud.carry(n, &macs[n], &mut dice, false);
            }
        }
    }

    macs.iter_mut().for_each(|m| m.online = true);
    let mut quiet = 0;
    for _ in 0..60 {
        let before = (shape_of(&macs[0]), shape_of(&macs[1]), cloud.files.clone());
        for n in 0..2 {
            macs[n].sync();
            cloud.carry(n, &macs[n], &mut dice, true);
        }
        quiet = if before == (shape_of(&macs[0]), shape_of(&macs[1]), cloud.files.clone()) { quiet + 1 } else { 0 };
        if quiet == 3 {
            break;
        }
    }
    assert_eq!(quiet, 3, "seed {seed}: the Macs never stopped exchanging changes");
    let (a, b) = (shape_of(&macs[0]), shape_of(&macs[1]));
    let only = |x: &Value, y: &Value| -> Vec<Value> {
        x.as_array().unwrap().iter().filter(|v| !y.as_array().unwrap().contains(v)).cloned().collect()
    };
    if a != b && std::env::var("SYNC_SEED").is_ok() {
        for v in only(&a, &b).iter().chain(&only(&b, &a)) {
            let id = v[0].as_str().unwrap();
            for mac in &macs {
                let s = &mac.engine.saved;
                eprintln!("{id} me {}\n item {:?}\n seen {:?}\n scene {:?}\n seen {:?}\n waiting {} undrawn {:?} files {:?}", s.me, s.items.get(id), s.seen_items.get(id),
                    s.scenes.get(id), s.seen_scenes.get(id), mac.engine.waiting, mac.engine.undrawn, files_in(&mac.dir).keys().filter(|k| k.contains(id)).collect::<Vec<_>>());
            }
        }
    }
    assert!(a == b, "seed {seed}: the libraries differ\nmini: {:?}\nlaptop: {:?}", only(&a, &b), only(&b, &a));
    let kept: BTreeSet<String> = macs[0].list("canvas").iter().flat_map(|id| macs[0].strokes(id)).collect();
    let lost: Vec<&String> = drawn.iter().filter(|s| !kept.contains(*s) && !deleted.contains(*s)).collect();
    assert!(lost.is_empty(), "seed {seed}: strokes lost: {lost:?}");
    let _ = fs::remove_dir_all(&root);
}

#[test]
fn two_macs_end_up_the_same_and_lose_nothing() {
    // SYNC_STORIES=5000 for a long run, SYNC_FROM to skip some, SYNC_SEED=n to replay one.
    let env = |name: &str| std::env::var(name).ok().and_then(|s| s.parse::<u64>().ok());
    if let Some(seed) = env("SYNC_SEED") {
        return story(seed, 60);
    }
    // Every write is flushed, which takes far longer on a real disk.
    let count = env("SYNC_STORIES").unwrap_or(if Path::new("/dev/shm").is_dir() { 200 } else { 24 });
    let from = env("SYNC_FROM").unwrap_or(0);
    std::thread::scope(|scope| {
        for worker in 0..4 {
            scope.spawn(move || (from + 1..=from + count).filter(|s| s % 4 == worker).for_each(|seed| story(seed, 60)));
        }
    });
}

/// Two connected Macs that both have canvas "c", drawn once.
fn pair(name: &str) -> (PathBuf, [Mac; 2], Cloud, Dice) {
    let root = scratch(name);
    let mut macs = [Mac::new(&root, "mini"), Mac::new(&root, "laptop")];
    let mut cloud = Cloud { files: Files::new(), agreed: vec![Files::new(), Files::new()] };
    let mut dice = Dice(7);
    macs[0].add(json!({"id": "c", "kind": "canvas", "name": "Plan", "spaceId": "s-mini", "parentId": null, "order": "a1", "createdAt": 0, "updatedAt": 5}));
    macs[0].draw("c", "first");
    settle(&mut macs, &mut cloud, &mut dice);
    (root, macs, cloud, dice)
}

fn settle(macs: &mut [Mac; 2], cloud: &mut Cloud, dice: &mut Dice) {
    for _ in 0..8 {
        for n in 0..2 {
            macs[n].sync();
            cloud.carry(n, &macs[n], dice, true);
        }
    }
}

fn names(mac: &Mac) -> Vec<String> {
    let mut out: Vec<String> =
        mac.library()["nodes"].as_array().unwrap().iter().map(|n| n["name"].as_str().unwrap().to_string()).collect();
    out.sort();
    out
}

#[test]
fn a_second_mac_gets_the_library_in_place_of_its_untouched_one() {
    let (root, macs, ..) = pair("second");
    assert_eq!(names(&macs[1]), ["Plan", "Untitled"]);
    assert_eq!(macs[1].list("space"), ["s-mini"]);
    assert!(macs[1].strokes("c").contains("first"));
    assert_eq!(engine::count_folder(&macs[1].dir).unwrap(), engine::Counts { spaces: 1, canvases: 2 });
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn edits_on_both_while_offline_are_both_kept_once() {
    let (root, mut macs, mut cloud, mut dice) = pair("offline");
    macs[1].online = false;
    macs[0].draw("c", "mini");
    macs[1].draw("c", "laptop");
    settle(&mut macs, &mut cloud, &mut dice);
    macs[1].online = true;
    settle(&mut macs, &mut cloud, &mut dice);
    assert_eq!(names(&macs[0]), ["Plan", "Plan (copy)", "Untitled"]);
    assert_eq!(shape_of(&macs[0]), shape_of(&macs[1]));
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn an_emptied_folder_is_filled_again() {
    let (root, mut macs, mut cloud, mut dice) = pair("emptied");
    let before = shape_of(&macs[0]);
    for mac in &macs {
        fs::remove_dir_all(mac.dir.join("items")).unwrap();
        fs::remove_dir_all(mac.dir.join("scenes")).unwrap();
    }
    cloud.files.clear();
    settle(&mut macs, &mut cloud, &mut dice);
    assert_eq!(shape_of(&macs[0]), before);
    assert_eq!(shape_of(&macs[1]), before);
    assert!(macs[0].dir.join("scenes/c.excalidraw").exists());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_missing_folder_or_library_changes_nothing() {
    let (root, mut macs, ..) = pair("missing");
    let before = shape_of(&macs[0]);
    fs::rename(&macs[0].dir, root.join("away")).unwrap();
    assert!(macs[0].engine.round(true).is_err());
    assert_eq!(shape_of(&macs[0]), before);
    fs::rename(root.join("away"), &macs[0].dir).unwrap();

    let library = macs[0].library();
    fs::remove_file(macs[0].data.join("library.json")).unwrap();
    macs[0].engine.round(true).unwrap();
    macs[0].save(&library);
    macs[0].sync();
    assert_eq!(shape_of(&macs[0]), before);
    assert!(!files_in(&macs[0].dir).values().any(|t| t.contains("\"deleted\"")));
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_library_restored_from_a_backup_keeps_new_edits_from_both() {
    let (root, mut macs, mut cloud, mut dice) = pair("restored");
    let old: Vec<(PathBuf, String)> = ["library.json", "sync.json", "scenes/c.excalidraw"]
        .map(|f| (macs[0].data.join(f), fs::read_to_string(macs[0].data.join(f)).unwrap()))
        .into();
    macs[0].draw("c", "after the backup");
    settle(&mut macs, &mut cloud, &mut dice);
    old.iter().for_each(|(path, text)| fs::write(path, text).unwrap());
    macs[0].restart();
    macs[0].draw("c", "after the restore");
    settle(&mut macs, &mut cloud, &mut dice);
    let all: BTreeSet<String> = macs[1].list("canvas").iter().flat_map(|id| macs[1].strokes(id)).collect();
    assert!(all.contains("after the backup") && all.contains("after the restore"), "{all:?}");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_drawing_saved_by_another_app_comes_in_and_keeps_our_view() {
    let (root, mut macs, mut cloud, mut dice) = pair("outside");
    let path = macs[0].data.join("scenes/c.excalidraw");
    let mut scene = read_json(&path).unwrap();
    scene["appState"] = json!({"scrollX": 0.1, "zoom": {"value": 2}});
    fs::write(&path, scene.to_string()).unwrap();
    let elements = json!([{"id": "first", "version": 2, "versionNonce": 9, "x": 1.0715660391465442}]);
    fs::write(macs[0].dir.join("scenes/c.excalidraw"), json!({"elements": elements, "appState": {}}).to_string()).unwrap();
    settle(&mut macs, &mut cloud, &mut dice);
    let ours = macs[0].scene("c").unwrap();
    assert_eq!(ours["elements"], elements);
    assert_eq!(ours["appState"], json!({"scrollX": 0.1, "zoom": {"value": 2}}));
    assert!(ours.get("excalispace").is_none());
    assert_eq!(macs[1].scene("c").unwrap()["elements"], elements);
    assert_eq!(names(&macs[1]), ["Plan", "Untitled"]);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_newer_format_is_left_alone() {
    let (root, mut macs, ..) = pair("format");
    fs::write(macs[0].dir.join("excalispace.json"), "{\"format\": 99}").unwrap();
    macs[0].draw("c", "more");
    assert!(macs[0].engine.round(true).unwrap_err().contains("newer Excalispace"));
    assert!(!fs::read_to_string(macs[0].dir.join("scenes/c.excalidraw")).unwrap().contains("more"));
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn shapes_from_both_are_joined() {
    let (root, mut macs, mut cloud, mut dice) = pair("shapes");
    for (n, mac) in macs.iter().enumerate() {
        let file = super::local::shapes_file(&[json!({"id": format!("shape{n}")})]);
        fs::write(mac.data.join("library.excalidrawlib"), file.to_string()).unwrap();
    }
    for _ in 0..6 {
        for n in 0..2 {
            macs[n].engine.round(true).unwrap();
            if let Some(batch) = macs[n].engine.take().unwrap() {
                if let Some(shapes) = &batch.shapes {
                    fs::write(macs[n].data.join("library.excalidrawlib"), super::local::shapes_file(shapes).to_string()).unwrap();
                }
                macs[n].engine.commit(batch.seq, &[]).unwrap();
            }
            cloud.carry(n, &macs[n], &mut dice, true);
        }
    }
    for mac in &macs {
        let text = fs::read_to_string(mac.data.join("library.excalidrawlib")).unwrap();
        assert_eq!(super::local::shapes_in(&text).unwrap().len(), 2, "{text}");
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_deleted_drawing_waits_in_the_trash_on_the_other_mac() {
    let (root, mut macs, mut cloud, mut dice) = pair("trash");
    macs[0].delete("c");
    settle(&mut macs, &mut cloud, &mut dice);
    assert_eq!(names(&macs[1]), ["Untitled"]);
    assert!(!macs[1].dir.join("scenes/c.excalidraw").exists());
    assert!(macs[1].data.join("sync-trash/c-0.excalidraw").exists());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_damaged_file_is_written_again_by_a_mac_that_has_it() {
    let (root, mut macs, mut cloud, mut dice) = pair("damaged");
    let files = ["items/c.json", "scenes/c.excalidraw"];
    for name in files {
        fs::write(macs[0].dir.join(name), "").unwrap();
    }
    macs[0].sync();
    macs[0].sync();
    for name in files {
        assert_eq!(fs::read_to_string(macs[0].dir.join(name)).unwrap(), "", "it may still be on its way");
    }
    macs.iter_mut().for_each(|m| m.engine.patience = Duration::ZERO);
    settle(&mut macs, &mut cloud, &mut dice);
    for mac in &macs {
        assert_eq!(names(mac), ["Plan", "Untitled"]);
        assert_eq!(mac.engine.waiting, 0);
        for name in files {
            assert!(!fs::read_to_string(mac.dir.join(name)).unwrap().is_empty());
        }
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_batch_given_back_is_offered_again_at_once() {
    let (root, mut macs, mut cloud, _) = pair("cancel");
    macs[0].draw("c", "second");
    macs[0].engine.round(true).unwrap();
    macs[0].engine.round(true).unwrap();
    for n in 0..2 {
        cloud.carry(n, &macs[n], &mut Dice(1), true);
    }
    macs[1].engine.round(true).unwrap();
    let first = macs[1].engine.take().unwrap().expect("the new drawing");
    macs[1].engine.round(true).unwrap();
    assert!(!macs[1].engine.has_offer(), "it is being applied");
    macs[1].engine.cancel(first.seq);
    macs[1].engine.round(true).unwrap();
    assert!(macs[1].engine.has_offer());
    assert!(macs[1].engine.commit(first.seq, &[]).is_err());
    fs::remove_dir_all(root).unwrap();
}

/// The canvas as another app would save it: no clock, one more shape.
fn save_elsewhere(mac: &Mac, file: &str, shape: &str) {
    let elements = json!([{"id": "first", "version": 1}, {"id": shape, "version": 1}]);
    fs::write(mac.dir.join("scenes").join(file), json!({"elements": elements, "appState": {}}).to_string()).unwrap();
}

#[test]
fn a_conflict_file_from_another_app_never_replaces_an_edit() {
    let (root, mut macs, mut cloud, mut dice) = pair("conflict-file");
    macs[1].draw("c", "stroke");
    settle(&mut macs, &mut cloud, &mut dice);
    save_elsewhere(&macs[0], "c (conflicted copy).excalidraw", "outside");
    settle(&mut macs, &mut cloud, &mut dice);
    for mac in &macs {
        assert!(mac.scene("c").unwrap().to_string().contains("stroke"));
        assert_eq!(names(mac), ["Plan", "Plan (copy)", "Untitled"]);
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn a_drawing_from_another_app_gets_a_clock() {
    let (root, mut macs, mut cloud, mut dice) = pair("bare");
    save_elsewhere(&macs[0], "c.excalidraw", "outside");
    settle(&mut macs, &mut cloud, &mut dice);
    let v = &read_json(&macs[1].dir.join("scenes/c.excalidraw")).unwrap()["excalispace"]["v"];
    assert!(v["mini"].is_u64() && v["outside"].is_u64(), "{v}");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn trouble_with_the_folder_takes_back_the_offer_and_keeps_what_is_undrawn() {
    let (root, mut macs, mut cloud, _) = pair("trouble");
    macs[0].draw("c", "second");
    macs[0].engine.round(true).unwrap();
    for n in 0..2 {
        cloud.carry(n, &macs[n], &mut Dice(1), true);
    }
    macs[1].engine.round(true).unwrap();
    assert!(macs[1].engine.has_offer());
    fs::rename(&macs[1].dir, root.join("away")).unwrap();
    assert!(macs[1].engine.round(true).is_err());
    assert!(!macs[1].engine.has_offer());
    // Starting without the folder, with a drawing that never arrived.
    fs::remove_file(macs[1].data.join("scenes/c.excalidraw")).unwrap();
    macs[1].restart();
    assert_eq!(macs[1].engine.undrawn, ["c"]);
    assert!(macs[1].engine.round(true).is_err());
    assert_eq!(macs[1].engine.undrawn, ["c"]);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn quitting_does_not_settle_a_deleted_space_early() {
    let (root, mut macs, mut cloud, mut dice) = pair("early");
    let mut library = macs[0].library();
    library["spaces"].as_array_mut().unwrap().push(json!({"id": "s2", "name": "Work", "icon": "W", "color": "#fff", "order": "a2"}));
    library["nodes"].as_array_mut().unwrap().iter_mut().find(|n| n["id"] == "c").unwrap()["spaceId"] = "s2".into();
    macs[0].save(&library);
    settle(&mut macs, &mut cloud, &mut dice);
    // The canvas moves out and the space goes, but only the second news has arrived.
    library["spaces"].as_array_mut().unwrap().retain(|s| s["id"] != "s2");
    library["nodes"].as_array_mut().unwrap().iter_mut().find(|n| n["id"] == "c").unwrap()["spaceId"] = "s-mini".into();
    library["deleted"] = json!({"s2": 9});
    macs[0].save(&library);
    macs[0].engine.round(true).unwrap();
    fs::copy(macs[0].dir.join("items/s2.json"), macs[1].dir.join("items/s2.json")).unwrap();
    macs[1].engine.grace = Duration::from_secs(60);
    macs[1].engine.round(true).unwrap();
    assert_eq!(read_json(&macs[1].dir.join("items/s2.json")).unwrap()["deleted"], true);
    fs::remove_dir_all(root).unwrap();
}
