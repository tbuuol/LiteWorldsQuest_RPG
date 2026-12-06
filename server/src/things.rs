//! Things that lie about: what the villagers set down and take up again (a stack of wood, a bucket). Each lies at
//! a store of its place (content: "stores": [{"id", "kind": "wood" | "bucket", "at": [x, z], "yaw": rad, "start": n,
//! "max": n, "grow": [hours], "burn": [hours]}]). A store holds 0..max of its kind; while it holds any, there is one
//! thing there (its `n` says how many). A villager's "put" adds one, a "lift" takes one, at a "grow" hour one more is
//! there (the woodcutter's stack), at a "burn" hour one less (the kitchen, the forge, the fire). When the house
//! starts, the day so far is played once (Things::replay); from then on the stores just go on, over midnight too.

use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
pub struct StoreFile {
    pub id: String,
    pub kind: String,
    pub at: [f32; 2],
    #[serde(default)]
    pub yaw: f32,
    #[serde(default)]
    pub start: u32,
    #[serde(default)]
    pub max: Option<u32>,
    #[serde(default)]
    pub grow: Vec<f32>,
    #[serde(default)]
    pub burn: Vec<f32>,
}

pub struct Store {
    pub id: String,
    pub kind: String,
    /// where its thing lies: x, the ground's height, z
    pub pos: [f32; 3],
    pub yaw: f32,
    start: u32,
    max: u32,
    grow: Vec<f32>,
    burn: Vec<f32>,
    pub n: u32,
    /// the id of the thing that lies here (0: nothing does)
    pub thing: u32,
}

/// what a villager's stage does to a store, for playing the day: the hour, the store, +1 or -1
pub type Op = (f32, usize, i32);

#[derive(Default)]
pub struct Things {
    pub stores: Vec<Store>,
    next_id: u32,
}

/// a number for a JSON message: three decimals are enough (millimetres; an angle to a twentieth of a degree)
pub fn r3(v: f32) -> f64 {
    (v as f64 * 1000.0).round() / 1000.0
}

/// was the hour `h` passed on the way from hour `a` to hour `b` (over midnight if b < a)?
fn passed(a: f32, b: f32, h: f32) -> bool {
    if a <= b {
        a < h && h <= b
    } else {
        h > a || h <= b
    }
}

impl Store {
    /// seconds after a villager begins to set down / take up until the thing is there / gone (the clips' moments)
    pub fn put_at(&self) -> f32 {
        if self.kind == "bucket" { 1.25 } else { 1.5 }
    }
    pub fn lift_at(&self) -> f32 {
        if self.kind == "bucket" { 1.2 } else { 1.4 }
    }

    fn message(&self) -> Value {
        json!({"t": "thing", "id": self.thing, "kind": self.kind, "x": r3(self.pos[0]), "y": r3(self.pos[1]), "z": r3(self.pos[2]), "yaw": r3(self.yaw), "n": self.n})
    }
}

impl Things {
    /// A store of a place file; `pos` is where it lies in the world. One of a kind nobody knows is left out.
    pub fn add_store(&mut self, f: StoreFile, pos: [f32; 3]) {
        if f.kind != "wood" && f.kind != "bucket" {
            eprintln!("places: store {}: unknown kind {}", f.id, f.kind);
            return;
        }
        let max = f.max.unwrap_or(f.start.max(1));
        let hours = |v: Vec<f32>| v.into_iter().filter(|h| h.is_finite()).map(|h| h.rem_euclid(24.0)).collect();
        self.stores.push(Store { id: f.id, kind: f.kind, pos, yaw: f.yaw, start: f.start.min(max), max, grow: hours(f.grow), burn: hours(f.burn), n: 0, thing: 0 });
    }

    pub fn find(&self, id: &str) -> Option<usize> {
        self.stores.iter().position(|s| s.id == id)
    }

    /// `d` more (or less) in store `i`, within 0..max. What to tell everyone, if anything changed.
    pub fn add(&mut self, i: usize, d: i32) -> Option<Value> {
        let s = self.stores.get_mut(i)?;
        let n = (s.n as i64 + d as i64).clamp(0, s.max as i64) as u32;
        if n == s.n {
            return None;
        }
        s.n = n;
        if n == 0 {
            let id = std::mem::take(&mut s.thing);
            return Some(json!({"t": "unthing", "id": id}));
        }
        if s.thing == 0 {
            self.next_id += 1;
            s.thing = self.next_id;
        }
        Some(s.message())
    }

    /// The clock went from hour `a` to hour `b`: what grew and what burnt on the way. What to tell everyone.
    pub fn hours(&mut self, a: f32, b: f32) -> Vec<Value> {
        let mut todo = Vec::new();
        for (i, s) in self.stores.iter().enumerate() {
            todo.extend(s.grow.iter().filter(|h| passed(a, b, **h)).map(|_| (i, 1)));
            todo.extend(s.burn.iter().filter(|h| passed(a, b, **h)).map(|_| (i, -1)));
        }
        todo.into_iter().filter_map(|(i, d)| self.add(i, d)).collect()
    }

    /// Play the day from its start to `hour`: every store begins with its `start`, then what grew, burnt, was set
    /// down and taken up until then happens in the order of time. What to tell everyone (first what is gone).
    pub fn replay(&mut self, hour: f32, ops: &[Op]) -> Vec<Value> {
        let mut out: Vec<Value> = Vec::new();
        let mut events: Vec<Op> = Vec::new();
        for (i, s) in self.stores.iter_mut().enumerate() {
            if s.thing != 0 {
                out.push(json!({"t": "unthing", "id": std::mem::take(&mut s.thing)}));
            }
            s.n = s.start;
            events.extend(s.grow.iter().map(|h| (*h, i, 1)));
            events.extend(s.burn.iter().map(|h| (*h, i, -1)));
        }
        events.extend(ops.iter().copied());
        events.retain(|e| e.0 <= hour);
        events.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (_, i, d) in events {
            if let Some(s) = self.stores.get_mut(i) {
                s.n = (s.n as i64 + d as i64).clamp(0, s.max as i64) as u32;
            }
        }
        for s in self.stores.iter_mut().filter(|s| s.n > 0) {
            self.next_id += 1;
            s.thing = self.next_id;
            out.push(s.message());
        }
        out
    }

    /// everything that lies about now, for a newcomer: [{id, kind, x, y, z, yaw, n}]
    pub fn list(&self) -> Vec<Value> {
        self.stores
            .iter()
            .filter(|s| s.thing != 0)
            .map(|s| json!({"id": s.thing, "kind": s.kind, "x": r3(s.pos[0]), "y": r3(s.pos[1]), "z": r3(s.pos[2]), "yaw": r3(s.yaw), "n": s.n}))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn things() -> Things {
        let mut t = Things::default();
        let files: Vec<StoreFile> = serde_json::from_str(
            r#"[{"id": "block", "kind": "wood", "at": [1, 2], "yaw": 0.5, "start": 2, "max": 4, "grow": [7, 8, 9, 10], "burn": []},
                {"id": "kitchen", "kind": "wood", "at": [3, 4], "yaw": 0, "start": 1, "max": 3, "grow": [], "burn": [6, 12, 18]},
                {"id": "well", "kind": "bucket", "at": [5, 6], "yaw": 0, "start": 0, "max": 1},
                {"id": "odd", "kind": "sword", "at": [0, 0]}]"#,
        )
        .unwrap();
        for f in files {
            let pos = [f.at[0], 10.0, f.at[1]];
            t.add_store(f, pos);
        }
        t
    }

    #[test]
    fn stores_of_a_file() {
        let t = things();
        assert_eq!(t.stores.len(), 3); // the unknown kind is left out
        assert_eq!(t.find("kitchen"), Some(1));
        assert_eq!(t.find("odd"), None);
        assert_eq!((t.stores[0].put_at(), t.stores[0].lift_at()), (1.5, 1.4));
        assert_eq!((t.stores[2].put_at(), t.stores[2].lift_at()), (1.25, 1.2));
    }

    #[test]
    fn replay_plays_the_day_in_order() {
        let mut t = things();
        // at 10.5 a bundle is taken from the block and at 10.6 set down in the kitchen; the bucket goes to the well at 8
        let ops = [(10.6, 1, 1), (10.5, 0, -1), (8.0, 2, 1), (15.0, 2, -1)];
        t.replay(5.0, &ops);
        assert_eq!(t.stores.iter().map(|s| s.n).collect::<Vec<_>>(), [2, 1, 0]);
        assert_eq!(t.list().len(), 2);
        t.replay(6.5, &ops);
        assert_eq!(t.stores.iter().map(|s| s.n).collect::<Vec<_>>(), [2, 0, 0]);
        // block: 2, +1 at 7, +1 at 8 (full), 9 and 10 change nothing, -1 at 10.5; kitchen: 1, -1 at 6, +1 at 10.6
        let said = t.replay(11.0, &ops);
        assert_eq!(t.stores.iter().map(|s| s.n).collect::<Vec<_>>(), [3, 1, 1]);
        assert!(said.iter().any(|m| m["t"] == "thing" && m["kind"] == "bucket" && m["x"] == 5.0 && m["y"] == 10.0 && m["z"] == 6.0 && m["n"] == 1));
        // the order of time, not of the list: the kitchen burns at 12 what came at 10.6
        t.replay(12.0, &ops);
        assert_eq!(t.stores[1].n, 0);
        t.replay(23.9, &ops);
        assert_eq!(t.stores.iter().map(|s| s.n).collect::<Vec<_>>(), [3, 0, 0]);
    }

    #[test]
    fn replay_again_tells_what_is_gone() {
        let mut t = things();
        t.replay(5.0, &[(8.0, 2, 1)]);
        let before: Vec<u64> = t.list().iter().map(|m| m["id"].as_u64().unwrap()).collect();
        assert_eq!(before.len(), 2);
        let said = t.replay(11.0, &[(8.0, 2, 1)]);
        let gone: Vec<u64> = said.iter().filter(|m| m["t"] == "unthing").map(|m| m["id"].as_u64().unwrap()).collect();
        assert_eq!(gone, before);
        let now: Vec<u64> = said.iter().filter(|m| m["t"] == "thing").map(|m| m["id"].as_u64().unwrap()).collect();
        assert_eq!(now.len(), 2);
        assert!(now.iter().all(|id| !before.contains(id) && *id >= 1));
    }

    #[test]
    fn add_tells_everyone() {
        let mut t = things();
        t.replay(0.0, &[]);
        // a bucket is set down: a new thing with an id of its own
        let m = t.add(2, 1).unwrap();
        assert_eq!(m["t"], "thing");
        assert_eq!(m["kind"], "bucket");
        assert_eq!(m["n"], 1);
        let id = m["id"].as_u64().unwrap();
        assert!(id >= 1 && t.list().iter().any(|x| x["id"] == id));
        // full: nothing changes, nothing is said
        assert!(t.add(2, 1).is_none());
        // taken up: gone
        let m = t.add(2, -1).unwrap();
        assert_eq!((m["t"].as_str(), m["id"].as_u64()), (Some("unthing"), Some(id)));
        assert!(t.add(2, -1).is_none());
        // a stack only changes its n and keeps its id
        let a = t.add(0, 1).unwrap();
        let b = t.add(0, -1).unwrap();
        assert_eq!((a["n"].as_u64(), b["n"].as_u64()), (Some(3), Some(2)));
        assert_eq!(a["id"], b["id"]);
        assert_eq!(a["yaw"], 0.5);
        assert!(t.add(9, 1).is_none());
    }

    #[test]
    fn hours_pass() {
        assert!(passed(6.9, 7.0, 7.0) && !passed(7.0, 7.1, 7.0) && !passed(6.0, 6.9, 7.0));
        assert!(passed(23.9, 0.1, 0.0) && passed(23.9, 0.1, 23.95) && !passed(23.9, 0.1, 12.0));
        let mut t = things();
        t.replay(6.5, &[]);
        assert_eq!(t.stores[0].n, 2);
        assert!(t.hours(6.5, 6.9).is_empty());
        let said = t.hours(6.9, 7.01);
        assert_eq!(said.len(), 1);
        assert_eq!(said[0]["n"], 3);
        assert!(t.hours(7.01, 7.02).is_empty());
        // the kitchen had 1 and burnt it at 6; nothing left to burn at 12
        assert!(t.hours(11.9, 12.1).is_empty());
        // the day does not start anew at midnight
        let n = t.stores[0].n;
        t.hours(23.99, 0.01);
        assert_eq!(t.stores[0].n, n);
    }
}
