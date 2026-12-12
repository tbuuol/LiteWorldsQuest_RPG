//! Crafting in the world (the rules: craft.rs): at a bench of the place, of the kind the recipe is made at. The work
//! takes the recipe's time, seen by everyone as work; a step away, a blow or sitting down breaks it off and nothing
//! is used up. Done, the old rule decides (the blueprint's rating, success or failure, the quality, a blueprint that
//! turns up), and the maker is told what came of it and the book anew. Taking a thing apart at its bench is done at once.

use super::*;
use crate::craft::{self, Craft};

/// how near a bench one must stand (metres)
const NEAR: f32 = 3.5;
/// a step further than this from where the work began breaks it off
const STEP: f32 = 0.5;

/// a player at a bench
pub(super) struct Crafting {
    recipe: String,
    bp: Option<u32>,
    from: [f32; 2],
    start: u32,
    until: u32,
}

impl World {
    /// The rules of crafting (recipes.json), or none: then nothing is crafted.
    pub fn set_craft(&mut self, c: Option<Craft>) {
        self.craft = c;
    }

    /// The bench of that name if the player stands by it and it is of that kind; else why not.
    fn at_bench(&self, p: &Player, bench: &str, station: &str) -> Result<[f32; 2], String> {
        let c = self.craft.as_ref().ok_or("nothing is made here")?;
        let need = || format!("you need {} for that", c.station_name(station));
        let b = self.places.benches.iter().find(|b| b.0 == bench).ok_or_else(need)?;
        if b.1 != station {
            return Err(need());
        }
        if (p.pos[0] - b.2).hypot(p.pos[2] - b.3) > NEAR {
            return Err("you are too far from the bench".into());
        }
        Ok([b.2, b.3])
    }

    /// {"t": "craft", "bench", "recipe", "bp": <bag number> | null}: begin to make it, or say why not.
    pub(super) fn craft(&mut self, conn: u64, v: &Value) {
        let tick = self.tick;
        let Some(c) = self.craft.as_ref() else { return };
        let Some(p) = self.players.get(&conn) else { return };
        let no = |why: &str| p.send_text(json!({"t": "no", "why": why}));
        if p.down_until != 0 || p.seat.is_some() || p.rise != 0 {
            return no("you cannot do that now");
        }
        if p.work.is_some() || p.crafting.is_some() {
            return no("you are already at it");
        }
        let rid = v["recipe"].as_str().unwrap_or("");
        let named = v["bp"].as_u64().map(|u| u as u32);
        let Some(rc) = c.recipes.get(rid) else { return no("there is no such recipe") };
        let at = match self.at_bench(p, v["bench"].as_str().unwrap_or(""), &rc.station) {
            Ok(at) => at,
            Err(why) => return no(&why),
        };
        if let Err(why) = c.check(&self.rules, &p.book, rid, named) {
            return no(&why);
        }
        let time = rc.time;
        let work = Crafting { recipe: rid.to_string(), bp: named, from: [p.pos[0], p.pos[2]], start: tick, until: tick + (time * HZ as f32).ceil() as u32 };
        let id = p.id;
        self.unblock(conn);
        self.tell_seeing(&[id], &json!({"t": "work", "id": id, "do": "forge", "dur": time, "at": at}));
        if let Some(p) = self.players.get_mut(&conn) {
            p.crafting = Some(work);
        }
    }

    /// {"t": "salvage", "bench", "uid"}: take a thing of the bag apart at its bench: what comes back, and the book anew.
    pub(super) fn salvage(&mut self, conn: u64, v: &Value) {
        let Some(c) = self.craft.as_ref() else { return };
        let Some(p) = self.players.get(&conn) else { return };
        let no = |why: &str| p.send_text(json!({"t": "no", "why": why}));
        if p.down_until != 0 || p.seat.is_some() || p.rise != 0 {
            return no("you cannot do that now");
        }
        if p.work.is_some() || p.crafting.is_some() {
            return no("you are already at it");
        }
        let uid = v["uid"].as_u64().unwrap_or(0) as u32;
        if !p.book.bag.iter().any(|e| e.0 == uid) {
            return no("it is not in your bag");
        }
        let Some(station) = c.salvage_at(&self.rules, &p.book, uid) else { return no("nobody knows how it was made") };
        if let Err(why) = self.at_bench(p, v["bench"].as_str().unwrap_or(""), &station) {
            return no(&why);
        }
        let tick = self.tick;
        let Some(p) = self.players.get_mut(&conn) else { return };
        match c.salvage(&self.rules, &mut p.book, uid, self.dice.as_mut()) {
            Err(why) => p.send_text(json!({"t": "no", "why": why})),
            Ok((got, bp)) => {
                let got: Vec<Value> = got.into_iter().map(|(m, n)| json!([m, n])).collect();
                let mut msg = json!({"t": "loot", "got": got});
                if let Some(e) = bp {
                    msg["bp"] = json!([e.1, e.2]);
                }
                p.send_text(msg);
                p.max = self.rules.max_hp(&p.book);
                (p.learnt, p.rec_at) = (false, tick);
                p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
                self.store.save(&p.key, &p.tag, p.saved());
            }
        }
    }

    /// (dev) {"t": "give", "item", "n"}: a thing, a blueprint ('bp:<recipe>') or n of a material into the sender's book.
    pub(super) fn give(&mut self, conn: u64, v: &Value) {
        let tick = self.tick;
        let Some(p) = self.players.get_mut(&conn) else { return };
        let id = v["item"].as_str().unwrap_or("");
        let n = v["n"].as_u64().unwrap_or(1).clamp(1, 1000) as u32;
        let bp = id.strip_prefix(craft::BP).is_some_and(|r| self.craft.as_ref().is_some_and(|c| c.recipes.contains_key(r)));
        match self.rules.material(id) {
            Some(true) => *p.book.mat.entry(id.to_string()).or_insert(0) += n,
            Some(false) | None if bp || self.rules.item(id).is_some() => {
                for _ in 0..n.min(20) {
                    let extra = if bp { json!({"qr": 0}) } else { Value::Null };
                    p.book.bag.push(crate::book::Entry(p.book.n, id.to_string(), extra));
                    p.book.n += 1;
                }
            }
            _ => return p.send_text(json!({"t": "no", "why": "there is no such thing"})),
        }
        (p.learnt, p.rec_at) = (false, tick);
        p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
    }

    /// Each tick: work at a bench broken off, or done.
    pub(super) fn craft_tick(&mut self) {
        let tick = self.tick;
        let Some(c) = self.craft.take() else { return };
        let mut said: Vec<(Vec<u32>, Value)> = Vec::new();
        for p in self.players.values_mut() {
            let Some(w) = p.crafting.as_ref() else { continue };
            let hurt = p.hurt_at != 0 && p.hurt_at >= w.start;
            if p.down_until != 0 || p.seat.is_some() || hurt || (p.pos[0] - w.from[0]).hypot(p.pos[2] - w.from[1]) > STEP {
                p.crafting = None;
                said.push((vec![p.id], json!({"t": "work", "id": p.id, "do": null})));
                continue;
            }
            if tick < w.until {
                continue;
            }
            let Some(w) = p.crafting.take() else { continue };
            match c.craft(&self.rules, &mut p.book, &w.recipe, w.bp, self.dice.as_mut()) {
                Err(why) => p.send_text(json!({"t": "no", "why": why})),
                Ok(m) => {
                    let lost: Vec<Value> = m.lost.iter().map(|(k, n)| json!([k, n])).collect();
                    p.send_text(json!({
                        "t": "made", "recipe": w.recipe, "ok": m.ok,
                        "item": m.item.as_ref().map(|e| json!([e.0, e.1, e.2])),
                        "mat": m.mat.as_ref().map(|(k, n)| json!([k, n])),
                        "q": m.q,
                        "bp": m.bp.as_ref().map(|e| json!([e.1, e.2])),
                        "lost": lost, "qr": m.qr,
                    }));
                    // a thing made: the quests that ask for it count it (as many as were made)
                    let made = m.item.as_ref().map(|e| (e.1.clone(), 1)).or(m.mat.clone()).filter(|_| m.ok);
                    if let (Some(q), Some((what, n))) = (&self.quests, made) {
                        let (_, met) = q.note(&self.rules, &mut p.book, crate::quests::Ev::Make(&what, n));
                        for id in met {
                            p.send_text(json!({"t": "quest", "id": id, "s": "ready"}));
                        }
                    }
                    p.max = self.rules.max_hp(&p.book);
                    (p.learnt, p.rec_at) = (false, tick);
                    p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
                    self.store.save(&p.key, &p.tag, p.saved());
                }
            }
        }
        self.craft = Some(c);
        for (ids, msg) in said {
            self.tell_seeing(&ids, &msg);
        }
    }
}
