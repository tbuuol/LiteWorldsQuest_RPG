//! Gathering in the world (the rules: gather.rs): wood from the trees, ore from the veins, stone from the rocks,
//! flowers and ferns. The house knows every thing one by one: the veins (veins.json) by their names, and what grows
//! and lies on the land (land.rs) by its number: a tree, a tuft of flowers, a fern, a boulder, a rock face, a stone.
//! The player names the thing; the house checks that it is there, near enough, the tool in a hand (an axe, a
//! pickaxe, a sickle: the kind of work says which) and the skill enough for this kind of thing. The work takes its
//! time: a step away or a blow breaks it off and nothing is gained. Done, the yield is rolled into the book's
//! materials and the skill learnt. Then:
//!  - a vein gives nothing for a while (to anyone), as before (`spent`);
//!  - a tree has one blow more; at its last it falls (`gone`, with the way it falls) and stands again after its
//!    time (`back`); blows on a tree nobody finished felling are forgotten after that same time;
//!  - a flower or a fern is picked and gone, and back after its time;
//!  - a rock stays where it is and gives nothing for its time.
//! What is gone or spent is not kept over a restart.

use super::*;
use crate::gather::{self, Gather};

/// how near one must stand: to a thing of the land (to its bark, its surface), to a vein (metres)
const NEAR: f32 = 3.0;
const NEAR_VEIN: f32 = 3.5;
/// what stands on the land is gathered only by one within this height of the ground it stands on, where floors lie
/// above or below the land (a cave, a deck)
const GATHER_TALL: f32 = 2.0;
/// a step further than this from where the work began breaks it off
const STEP: f32 = 0.5;
/// who is this near a vein is told that it is spent (metres); the old game's sight of the land
const TOLD: f32 = 150.0;

/// what is gathered from
#[derive(Clone, PartialEq)]
enum On {
    Vein(String),
    Tree(u32),
    Plant(u32),
    /// a fern
    Fern(u32),
    /// a boulder, a rock face, a stone
    Rock(u32),
}

/// a player at work
pub(super) struct Work {
    /// the kind of work (gather.json kinds): what it teaches, what quests count
    kind: String,
    on: On,
    at: [f32; 2],
    /// what a take gives, the seconds until the thing is back, a tree's blows
    yields: Vec<(String, f64, f64)>,
    back: f32,
    hits: u32,
    /// where the player stood, and when it began and will be done (ticks)
    from: [f32; 2],
    start: u32,
    until: u32,
}

struct Spent {
    kind: String,
    on: String,
    until: u32,
}

pub(super) struct Harvest {
    rules: Gather,
    /// veins that give nothing now, by their name
    spent: HashMap<String, Spent>,
    /// how often a vein was gathered from since it last was whole (kinds with more than one charge)
    used: HashMap<String, u32>,
    /// felled trees, picked flowers, picked ferns: the tick each is back
    gone_tree: HashMap<u32, u32>,
    gone_plant: HashMap<u32, u32>,
    gone_fern: HashMap<u32, u32>,
    /// blows a standing tree has taken, and the tick they are forgotten
    chopped: HashMap<u32, (u32, u32)>,
    /// rocks that give nothing now: until this tick
    worked: HashMap<u32, u32>,
}

#[cfg(test)]
impl Harvest {
    /// (tests) a kind of vein wants this much skill
    pub(super) fn min_of(&mut self, kind: &str, min: f64) {
        self.rules.kinds.get_mut(kind).unwrap().min = min;
    }
}

fn tool_name(tool: &str) -> &str {
    match tool {
        "axe" => "an axe",
        "pick" => "a pickaxe",
        "sickle" => "a sickle",
        other => other,
    }
}

impl World {
    /// The rules of gathering (gather.json, veins.json), or none: then nothing is gathered.
    pub fn set_gather(&mut self, g: Option<Gather>) {
        self.harvest = g.map(|rules| Harvest {
            rules,
            spent: HashMap::new(),
            used: HashMap::new(),
            gone_tree: HashMap::new(),
            gone_plant: HashMap::new(),
            gone_fern: HashMap::new(),
            chopped: HashMap::new(),
            worked: HashMap::new(),
        });
    }

    /// The veins spent now, as a newcomer is told them: [{kind, at, on, for (seconds left)}].
    pub(super) fn spent_now(&self) -> Value {
        let tick = self.tick;
        let list: Vec<Value> = self
            .harvest
            .iter()
            .flat_map(|h| h.spent.values())
            .filter(|s| s.until > tick)
            .map(|s| json!({"kind": s.kind, "at": null, "on": s.on, "for": (((s.until - tick) as f32 / HZ as f32) * 10.0).round() / 10.0}))
            .collect();
        Value::Array(list)
    }

    /// What of the land is gone now, as a newcomer is told it: {"tree": [..], "plant": [..], "clutter": [..]}.
    pub(super) fn gone_now(&self) -> Value {
        let list = |m: Option<&HashMap<u32, u32>>| {
            let mut v: Vec<u32> = m.map(|m| m.keys().copied().collect()).unwrap_or_default();
            v.sort_unstable();
            v
        };
        let h = self.harvest.as_ref();
        json!({"tree": list(h.map(|h| &h.gone_tree)), "plant": list(h.map(|h| &h.gone_plant)), "clutter": list(h.map(|h| &h.gone_fern))})
    }

    /// A player begins to gather: {"t": "gather", "on": "<vein>"}, or "tree": i, "plant": i, "clutter": i (a thing of
    /// the land by its number). Refused with the reason; accepted, everyone who sees the player sees the work.
    pub(super) fn gather(&mut self, conn: u64, v: &Value) {
        let tick = self.tick;
        let Some(h) = self.harvest.as_ref() else { return };
        let Some(p) = self.players.get(&conn) else { return };
        let no = |why: &str| p.send_text(json!({"t": "no", "why": why}));
        if p.down_until != 0 || p.seat.is_some() || p.rise != 0 {
            return no("you cannot do that now");
        }
        if p.work.is_some() || p.crafting.is_some() {
            return no("you are already at it");
        }
        const NOTHING: &str = "there is nothing there";
        let (px, pz) = (p.pos[0], p.pos[2]);
        let num = |key: &str| v[key].as_u64().and_then(|i| u32::try_from(i).ok());
        let land = self.land.as_ref();
        // which thing: (the kind of work, what it is, where, how far off, the least skill, what it gives, back, hits, reach)
        let (kind, on, at, far, min, yields, back, hits, near) = if let Some(name) = v["on"].as_str() {
            let Some(vein) = h.rules.veins.iter().find(|x| x.id == name) else { return no("there is nothing to gather") };
            let Some(k) = h.rules.kinds.get(&vein.kind) else { return no("there is nothing to gather") };
            (vein.kind.clone(), On::Vein(name.to_string()), vein.at, (px - vein.at[0]).hypot(pz - vein.at[1]), k.min, k.yields.clone(), k.spent, 1, NEAR_VEIN)
        } else if let Some(i) = num("tree") {
            let (Some(l), Some(k)) = (land, h.rules.kinds.get("tree")) else { return no(NOTHING) };
            let Some(t) = l.tree_kind(i).and_then(|kind| h.rules.trees.get(kind)) else { return no(NOTHING) };
            if h.gone_tree.contains_key(&i) {
                return no(NOTHING);
            }
            let tree = l.trees[i as usize];
            ("tree".to_string(), On::Tree(i), [tree.x, tree.z], l.to_tree(i, px, pz).unwrap_or(f32::MAX), t.min, t.yields(k), t.back.unwrap_or(k.spent), t.hits, NEAR)
        } else if let Some(i) = num("plant") {
            let (Some(l), Some(k)) = (land, h.rules.kinds.get("herb")) else { return no(NOTHING) };
            let Some(t) = l.plant_kind(i).and_then(|kind| h.rules.plants.get(kind)) else { return no(NOTHING) };
            if h.gone_plant.contains_key(&i) {
                return no(NOTHING);
            }
            let pl = l.plants[i as usize];
            ("herb".to_string(), On::Plant(i), [pl.x, pl.z], (px - pl.x).hypot(pz - pl.z), t.min, t.yields(k), t.back.unwrap_or(k.spent), 1, NEAR)
        } else if let Some(i) = num("clutter") {
            let Some(l) = land else { return no(NOTHING) };
            let Some(what) = l.clutter_kind(i) else { return no(NOTHING) };
            let c = l.clutter[i as usize];
            let far = l.to_clutter(i, px, pz).unwrap_or(f32::MAX);
            if what == "fern" {
                let (Some(k), Some(t)) = (h.rules.kinds.get("herb"), h.rules.plants.get("fern")) else { return no(NOTHING) };
                if h.gone_fern.contains_key(&i) {
                    return no(NOTHING);
                }
                ("herb".to_string(), On::Fern(i), [c.x, c.z], far, t.min, t.yields(k), t.back.unwrap_or(k.spent), 1, NEAR)
            } else {
                let (Some(k), Some(t)) = (h.rules.kinds.get("stone"), h.rules.rocks.get(what)) else { return no(NOTHING) };
                ("stone".to_string(), On::Rock(i), [c.x, c.z], far, t.min, t.yields(k), t.back.unwrap_or(k.spent), 1, NEAR)
            }
        } else if v.get("kind").is_some() {
            // (the old way, a kind and a spot: the house knows every thing now)
            return no(NOTHING);
        } else {
            return no("there is nothing to gather");
        };
        let Some(k) = h.rules.kinds.get(&kind) else { return no("there is nothing to gather") };
        // what grows and lies on the land is not reached from a hall under it or a deck over it
        if self.places.layered(px, pz) && (p.pos[1] - self.ground.height(at[0], at[1])).abs() >= GATHER_TALL {
            return no(NOTHING);
        }
        if far > k.reach.unwrap_or(near) {
            return no("you are too far away to reach it");
        }
        match &on {
            On::Vein(name) if h.spent.get(&format!("v:{name}")).is_some_and(|s| s.until > tick) => return no("there is nothing left here for now"),
            On::Rock(i) if h.worked.get(i).is_some_and(|until| *until > tick) => {
                p.send_text(json!({"t": "spent", "clutter": i, "for": (((h.worked[i] - tick) as f32 / HZ as f32) * 10.0).round() / 10.0}));
                return no("this rock is worked out for now");
            }
            _ => {}
        }
        // the kind's tool, in either hand (the thing's `tool`, else its model)
        if let Some(tool) = &k.tool {
            if !self.rules.has_tool(&p.book, tool) {
                return no(&format!("you need {} in your hand for that", tool_name(tool)));
            }
        }
        // enough of the skill for this kind of thing
        if p.book.sk.get(&k.skill).copied().unwrap_or(0.0) < min {
            return no(&format!("you need {min} {} for that", k.skill));
        }
        let (verb, time) = (k.verb.clone(), k.time);
        let mut msg = json!({"t": "work", "id": p.id, "do": verb, "dur": time, "at": at});
        match &on {
            On::Tree(i) => msg["tree"] = json!(i),
            On::Plant(i) => msg["plant"] = json!(i),
            On::Fern(i) | On::Rock(i) => msg["clutter"] = json!(i),
            On::Vein(_) => {}
        }
        let work = Work { kind, on, at, yields, back, hits, from: [px, pz], start: tick, until: tick + (time * HZ as f32).ceil() as u32 };
        let id = p.id;
        // a tool that is put away is drawn for the work; a shield held up comes down
        let draw = k.tool.is_some() && !p.drawn;
        self.unblock(conn);
        if draw {
            self.draw(conn, true);
        }
        self.tell_seeing(&[id], &msg);
        if let Some(p) = self.players.get_mut(&conn) {
            p.work = Some(work);
        }
    }

    /// Each tick: what is back (trees, flowers, ferns), work broken off (a step away, a blow, struck down), work
    /// done (the yield, the learning, what becomes of the thing).
    pub(super) fn harvest_tick(&mut self) {
        let tick = self.tick;
        let Some(mut h) = self.harvest.take() else { return };
        h.spent.retain(|_, s| s.until > tick);
        h.chopped.retain(|_, c| c.1 > tick);
        h.worked.retain(|_, until| *until > tick);
        // to everyone, wherever they are
        let mut all: Vec<Value> = Vec::new();
        for (what, map) in [("tree", &mut h.gone_tree), ("plant", &mut h.gone_plant), ("clutter", &mut h.gone_fern)] {
            let mut ids: Vec<u32> = map.iter().filter(|(_, until)| **until <= tick).map(|(i, _)| *i).collect();
            if ids.is_empty() {
                continue;
            }
            ids.sort_unstable();
            map.retain(|_, until| *until > tick);
            if what == "tree" {
                if let Some(l) = self.land.as_mut() {
                    ids.iter().for_each(|i| l.raise(*i));
                }
            }
            all.push(json!({"t": "back", "what": what, "ids": ids}));
        }
        let mut said: Vec<(Vec<u32>, Value)> = Vec::new();
        let mut spent: Vec<([f32; 2], Value)> = Vec::new();
        for p in self.players.values_mut() {
            let Some(w) = p.work.as_ref() else { continue };
            let hurt = p.hurt_at != 0 && p.hurt_at >= w.start;
            if p.down_until != 0 || p.seat.is_some() || hurt || (p.pos[0] - w.from[0]).hypot(p.pos[2] - w.from[1]) > STEP {
                p.work = None;
                said.push((vec![p.id], json!({"t": "work", "id": p.id, "do": null})));
                continue;
            }
            if tick < w.until {
                continue;
            }
            let Some(w) = p.work.take() else { continue };
            let Some(k) = h.rules.kinds.get(&w.kind) else { continue };
            // someone else emptied, felled or picked it meanwhile: nothing
            let there = match &w.on {
                On::Vein(name) => !h.spent.contains_key(&format!("v:{name}")),
                On::Tree(i) => !h.gone_tree.contains_key(i),
                On::Plant(i) => !h.gone_plant.contains_key(i),
                On::Fern(i) => !h.gone_fern.contains_key(i),
                On::Rock(i) => !h.worked.contains_key(i),
            };
            let mut got: Vec<Value> = Vec::new();
            if there {
                let level = self.rules.profs(&p.book).get(&k.prof).copied().unwrap_or(0.0);
                for (item, n) in gather::roll(&w.yields, level, self.dice.as_mut()) {
                    if self.rules.material(&item) != Some(true) {
                        continue;
                    }
                    *p.book.mat.entry(item.clone()).or_insert(0) += n;
                    got.push(json!([item, n]));
                }
                let mut gains: Vec<(&str, f64)> = k.at.iter().map(|(a, g)| (a.as_str(), *g)).collect();
                gains.push((k.skill.as_str(), 1.0));
                self.rules.learn(&mut p.book, &gains, fight::effort(k.level, level));
                p.max = self.rules.max_hp(&p.book);
                let back = tick + ((w.back * HZ as f32).ceil() as u32).max(1);
                match &w.on {
                    On::Vein(name) => {
                        let key = format!("v:{name}");
                        let used = h.used.entry(key.clone()).or_insert(0);
                        *used += 1;
                        if *used >= k.charges {
                            h.used.remove(&key);
                            h.spent.insert(key, Spent { kind: w.kind.clone(), on: name.clone(), until: tick + (k.spent * HZ as f32).ceil() as u32 });
                            spent.push((w.at, json!({"t": "spent", "kind": w.kind, "at": null, "on": name, "for": k.spent})));
                        }
                    }
                    On::Tree(i) => {
                        let c = h.chopped.entry(*i).or_insert((0, back));
                        *c = (c.0 + 1, back);
                        if c.0 >= w.hits {
                            h.chopped.remove(i);
                            h.gone_tree.insert(*i, back);
                            if let Some(l) = self.land.as_mut() {
                                l.fell(*i);
                            }
                            // it falls away from the one who felled it: the way (sin, cos) of this angle
                            let fall = (w.at[0] - w.from[0]).atan2(w.at[1] - w.from[1]);
                            all.push(json!({"t": "gone", "what": "tree", "ids": [i], "fall": (fall as f64 * 1000.0).round() / 1000.0}));
                        }
                    }
                    On::Plant(i) => {
                        h.gone_plant.insert(*i, back);
                        all.push(json!({"t": "gone", "what": "plant", "ids": [i]}));
                    }
                    On::Fern(i) => {
                        h.gone_fern.insert(*i, back);
                        all.push(json!({"t": "gone", "what": "clutter", "ids": [i]}));
                    }
                    On::Rock(i) => {
                        h.worked.insert(*i, back);
                        p.send_text(json!({"t": "spent", "clutter": i, "for": w.back}));
                    }
                }
            }
            p.send_text(json!({"t": "loot", "got": got}));
            // a take that gave something: the quests that ask for its kind count it
            if let Some(q) = self.quests.as_ref().filter(|_| !got.is_empty()) {
                let (_, met) = q.note(&self.rules, &mut p.book, crate::quests::Ev::Gather(&w.kind));
                for id in met {
                    p.send_text(json!({"t": "quest", "id": id, "s": "ready"}));
                }
            }
            (p.learnt, p.rec_at) = (false, tick);
            p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
        }
        self.harvest = Some(h);
        for (ids, msg) in said {
            self.tell_seeing(&ids, &msg);
        }
        // a spent vein: told to everyone near enough to come by it
        for (at, msg) in spent {
            for q in self.players.values() {
                if (q.pos[0] - at[0]).hypot(q.pos[2] - at[1]) <= TOLD {
                    q.send_text(msg.clone());
                }
            }
        }
        for msg in all {
            for q in self.players.values() {
                q.send_text(msg.clone());
            }
        }
    }
}
