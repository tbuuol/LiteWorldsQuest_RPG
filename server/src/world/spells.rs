//! The ability bar and the runes (content/core/rules/runes.json, whose "about" spells the rules out; the old game's
//! rpg.js, engine.js, combat.js). A player puts runes of the bag on the six places of the bar ({"t": "slot"}) and
//! uses one ({"t": "cast"}): a blow with a multiplier on one foe or several, a stun, a poison that ticks, a taunt,
//! a salve, a battle cry. A rune grows by use (runes.rs). Cooldowns are per player and per rune key, and not kept.

use super::*;
use crate::book::BAR;
use crate::runes::{Rune, Runes};

/// a named foe is accepted this much beyond the rune's range (the trip)
const GRACE: f32 = 2.5;
/// a foe nearer than this is before one whichever way one looks
const CLOSE: f32 = 0.6;
/// a creature's body: this much of its scale counts off its distance
const BODY: f32 = 0.45;
/// a request this long before the cooldown is over is taken (the trip)
const SLACK: f32 = 0.4;
/// how far before one a foe or a friend must be (the cosine between the look and the way to it)
const FRONT_STRIKE: f32 = 0.55;
const FRONT_SWEEP: f32 = 0.3;
const FRONT_HEAL: f32 = 0.6;

/// a poison that runs: the player's, on a being, so much each time, so many times more, the ticks between, the next
pub(super) struct Dot {
    conn: u64,
    on: u32,
    dmg: i64,
    left: u32,
    every: u32,
    at: u32,
}

/// a foe a rune may strike
struct Cand {
    id: u32,
    /// how far (a creature's body counted off), the cosine between the player's look and the way to it
    d: f32,
    cos: f32,
    def: i64,
    level: f64,
    evade: f64,
}

fn ticks(s: f32) -> u32 {
    (s * HZ as f32).ceil() as u32
}

/// the cosine between where one at `pos` looks and the way to (x, z)
fn front(pos: [f32; 3], yaw: u16, x: f32, z: f32) -> f32 {
    let want = (pos[0] - x).atan2(pos[2] - z);
    (want - yaw as f32 / proto::TURN).cos()
}

fn list(a: &[String]) -> String {
    match a {
        [] => String::new(),
        [one] => one.clone(),
        [most @ .., last] => format!("{} or {}", most.join(", "), last),
    }
}

impl World {
    pub fn set_runes(&mut self, r: Option<Runes>) {
        self.runes = r;
    }

    /// A rune of the bag onto a place of the bar ({"t": "slot", "i": 0..5, "uid": <bag entry>|null}): it leaves any
    /// other place it was on and replaces what was there; null empties the place. The book anew, or why not.
    pub(super) fn slot(&mut self, conn: u64, v: &Value) {
        let tick = self.tick;
        let Some(p) = self.players.get_mut(&conn) else { return };
        let Some(i) = v["i"].as_u64().map(|i| i as usize).filter(|i| *i < BAR) else {
            return p.send_text(json!({"t": "no", "why": "there is no such place on the bar"}));
        };
        p.book.bar.resize(BAR, None);
        if v["uid"].is_null() {
            p.book.bar[i] = None;
        } else {
            let uid = v["uid"].as_u64().map(|u| u as u32);
            let rune = uid.and_then(|u| p.book.bag.iter().find(|e| e.0 == u)).is_some_and(|e| match &self.runes {
                Some(r) => r.runes.contains_key(&e.1),
                None => self.rules.item(&e.1).is_some_and(|it| !it["rune"].is_null()),
            });
            if !rune {
                return p.send_text(json!({"t": "no", "why": "that is no rune of yours"}));
            }
            for place in p.book.bar.iter_mut().filter(|x| **x == uid) {
                *place = None;
            }
            p.book.bar[i] = uid;
        }
        (p.learnt, p.rec_at) = (false, tick);
        p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
    }

    /// Three runes alike become one of the next rank ({"t": "fuse", "with": <a rune scholar>, "uid": <a rune of the
    /// bag>}): at a scholar one could speak to, that rune and two more of the same kind and rank are taken (those not
    /// on the bar first), and one of the next rank is in the bag, on the bar where the named one was. The highest
    /// rank fusing reaches (runes.json rank.fuseMax; 5) grows no further.
    pub(super) fn fuse(&mut self, conn: u64, v: &Value) {
        let tick = self.tick;
        let Some(p) = self.players.get_mut(&conn) else { return };
        let scholar = v["with"].as_u64().and_then(|id| (id as u32).checked_sub(places::NPC_ID0)).and_then(|i| self.places.npcs.get(i as usize));
        let Some(n) = scholar.filter(|n| n.fuses && (n.pos[0] - p.pos[0]).hypot(n.pos[2] - p.pos[2]) <= TALK && n.anim >> 4 != places::ACT_SLEEP) else {
            return p.send_text(json!({"t": "no", "why": "there is no rune scholar with you"}));
        };
        let _ = n;
        let Some(runes) = &self.runes else { return p.send_text(json!({"t": "no", "why": "nobody knows runes here"})) };
        let uid = v["uid"].as_u64().map(|u| u as u32);
        let Some(e) = uid.and_then(|u| p.book.bag.iter().find(|e| e.0 == u)).filter(|e| runes.runes.contains_key(&e.1)) else {
            return p.send_text(json!({"t": "no", "why": "that is no rune of yours"}));
        };
        let (uid, id, rank) = (e.0, e.1.clone(), runes.rank(&e.2).0);
        if rank >= runes.fuse_max.min(runes.max) {
            return p.send_text(json!({"t": "no", "why": "this rune cannot grow further"}));
        }
        // two more of the same kind and rank: those not on the bar first
        let mut more: Vec<u32> = p.book.bag.iter().filter(|e| e.0 != uid && e.1 == id && runes.rank(&e.2).0 == rank).map(|e| e.0).collect();
        more.sort_by_key(|u| p.book.bar.contains(&Some(*u)));
        if more.len() < 2 {
            return p.send_text(json!({"t": "no", "why": "you need three alike"}));
        }
        more.truncate(2);
        p.book.bag.retain(|e| !more.contains(&e.0));
        for place in p.book.bar.iter_mut().filter(|x| x.is_some_and(|u| more.contains(&u))) {
            *place = None;
        }
        if let Some(e) = p.book.bag.iter_mut().find(|e| e.0 == uid) {
            e.2 = json!({"rk": rank + 1, "rx": 0});
        }
        (p.learnt, p.rec_at) = (false, tick);
        p.send_text(json!({"t": "fused", "rune": id, "rank": rank + 1, "uid": uid}));
        p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
    }

    /// why the player cannot use this rune now (runes.json: needs), if so
    fn lacks(&self, book: &Book, r: &Rune) -> Option<String> {
        let st = self.rules.stats(book);
        if let Some(w) = &r.weapons {
            if !w.iter().any(|k| st["skill"] == k.as_str()) {
                return Some(format!("needs {}", list(w)));
            }
        }
        if r.shield && self.rules.hold(book)["off"]["model"] != "shield" {
            return Some("needs a shield in the left hand".into());
        }
        for (key, level) in &r.prof {
            let id = match key.as_str() {
                "hit" => st["hitProf"].as_str().unwrap_or(""),
                "dmg" => st["dmgProf"].as_str().unwrap_or(""),
                k => k,
            };
            if st["prof"][id].as_f64().unwrap_or(0.0) < *level {
                return Some(format!("needs {} level {}", self.rules.prof_name(id), level));
            }
        }
        for (m, n) in &r.cost {
            if book.mat.get(m).copied().unwrap_or(0) < *n {
                let name = self.rules.item(m).and_then(|it| it["name"].as_str()).unwrap_or(m);
                return Some(format!("needs a {name}"));
            }
        }
        None
    }

    /// the raiders and creatures that live, as a player at `pos` looking `yaw` has them before it
    fn foes_about(&self, pos: [f32; 3], yaw: u16) -> Vec<Cand> {
        let mut all = Vec::new();
        if let Some(g) = &self.gate {
            for f in g.foes.iter().filter(|f| f.gone == 0) {
                let (def, level, evade) = World::foe_def(g, f);
                all.push(Cand { id: f.id, d: (f.pos[0] - pos[0]).hypot(f.pos[2] - pos[2]), cos: front(pos, yaw, f.pos[0], f.pos[2]), def, level, evade });
            }
        }
        if let Some(w) = &self.wild {
            for b in w.beasts.iter().filter(|b| b.gone == 0) {
                let (def, level, evade, scale) = World::beast_def(w, b);
                let d = ((b.pos[0] - pos[0]).hypot(b.pos[2] - pos[2]) - BODY * scale).max(0.0);
                all.push(Cand { id: b.id, d, cos: front(pos, yaw, b.pos[0], b.pos[2]), def, level, evade });
            }
        }
        all.sort_by(|a, b| a.d.total_cmp(&b.d));
        all
    }

    /// A player uses the rune on a place of the bar ({"t": "cast", "i": 0..5, "on": <a being>|null}). Not while down
    /// or seated; while its cooldown runs the request is passed over without a word. What is missing is told
    /// ({"t": "no", "why"}). Carried out, everyone who sees the player is told ({"t": "cast", "by", "i", "rune",
    /// "cd", "on": [who is struck or healed]}), then what it did: blows, a stun ({"t": "state", "id", "stun"}), a
    /// healing, the battle cry ({"t": "buff", "id", "mul", "for"}). The rune is one use older.
    pub(super) fn cast(&mut self, conn: u64, v: &Value) {
        // (with the weapons put away the first asking only draws them)
        if !self.ready(conn) {
            return;
        }
        let tick = self.tick;
        let Some(runes) = self.runes.take() else { return };
        self.cast_with(&runes, conn, v, tick);
        self.runes = Some(runes);
    }

    fn cast_with(&mut self, runes: &Runes, conn: u64, v: &Value, tick: u32) {
        let Some(p) = self.players.get(&conn) else { return };
        if p.down_until != 0 || p.seat.is_some() {
            return;
        }
        let no = |p: &Player, why: &str| p.send_text(json!({"t": "no", "why": why}));
        let Some(i) = v["i"].as_u64().map(|i| i as usize).filter(|i| *i < BAR) else { return };
        let Some((uid, id, extra)) = p.book.bar.get(i).copied().flatten().and_then(|u| p.book.bag.iter().find(|e| e.0 == u)).map(|e| (e.0, e.1.clone(), e.2.clone())) else {
            return no(p, "no rune in that place");
        };
        let Some(r) = runes.runes.get(&id) else { return no(p, "that rune does nothing") };
        if let Some(why) = &r.wait {
            return no(p, why);
        }
        if p.cds.get(&r.key).is_some_and(|at| tick.saturating_add(ticks(SLACK)) < *at) {
            return;
        }
        if let Some(why) = self.lacks(&p.book, r) {
            return no(p, &why);
        }
        let (pid, pos, yaw) = (p.id, p.pos, p.yaw);
        let (rk, _) = runes.rank(&extra);
        let (up, cd) = (runes.up(rk), runes.cd(r, rk));
        let named = v["on"].as_u64().map(|n| n as u32);

        // whom it is for; with nobody a sweep is not carried out, nor a blow at nothing one looks at
        let mut foes: Vec<Cand> = Vec::new();
        let mut friend: Option<u64> = None;
        match r.kind.as_str() {
            "strike" => {
                let all = self.foes_about(pos, yaw);
                match named {
                    // (a named foe out of reach, or gone: the blow goes into the air)
                    Some(n) => foes.extend(all.into_iter().find(|c| c.id == n && c.d <= r.range + GRACE)),
                    None => match all.into_iter().find(|c| c.d <= r.range && (c.d <= CLOSE || c.cos >= FRONT_STRIKE)) {
                        Some(c) => foes.push(c),
                        None => return no(p, "No foe in reach."),
                    },
                }
            }
            "sweep" => {
                let all = self.foes_about(pos, yaw);
                foes.extend(all.into_iter().filter(|c| c.d <= r.range && (r.around || c.d <= CLOSE || c.cos >= FRONT_SWEEP)).take(r.most.max(1)));
                if foes.is_empty() {
                    return no(p, if r.around { "No foe around you." } else { "No foe in reach." });
                }
            }
            "taunt" => foes.extend(self.foes_about(pos, yaw).into_iter().filter(|c| c.d <= r.range)),
            "heal" => {
                let far = |q: &Player| (q.pos[0] - pos[0]).hypot(q.pos[2] - pos[2]);
                friend = Some(conn);
                match named.filter(|n| *n != pid) {
                    Some(n) => match self.players.values().find(|q| q.id == n && q.down_until == 0 && far(q) <= r.range + GRACE) {
                        Some(q) => friend = Some(q.conn),
                        None => return no(p, "too far away"),
                    },
                    None => {
                        let other = self
                            .players
                            .values()
                            .filter(|q| q.id != pid && q.down_until == 0 && far(q) <= r.range && front(pos, yaw, q.pos[0], q.pos[2]) >= FRONT_HEAL)
                            .min_by(|a, b| far(a).total_cmp(&far(b)));
                        if let Some(q) = other {
                            friend = Some(q.conn);
                        }
                    }
                }
            }
            _ => {}
        }

        // carried out: the cost is used up, the cooldown runs, the rune is one use older
        let Some(p) = self.players.get_mut(&conn) else { return };
        for (m, n) in &r.cost {
            if let Some(have) = p.book.mat.get_mut(m) {
                *have = have.saturating_sub(*n);
                if *have == 0 {
                    p.book.mat.remove(m);
                }
            }
        }
        p.cds.insert(r.key.clone(), tick + ticks(cd as f32));
        let mut own: Vec<Value> = Vec::new();
        if let Some(e) = p.book.bag.iter_mut().find(|e| e.0 == uid) {
            if let Some(n) = runes.used(&mut e.2) {
                let name = self.rules.item(&id).and_then(|it| it["name"].as_str()).unwrap_or(&r.name);
                own.push(json!({"t": "rank", "uid": uid, "rune": id, "rk": n, "text": format!("{name} is rank {n} now")}));
            }
        }
        p.learnt = true;
        let boost = if tick < p.boost.1 { p.boost.0 as f64 } else { 1.0 };
        let on: Vec<u32> = match r.kind.as_str() {
            "heal" => friend.and_then(|c| self.players.get(&c)).map(|q| vec![q.id]).unwrap_or_default(),
            _ => foes.iter().map(|c| c.id).collect(),
        };
        self.tell_seeing(&[pid], &json!({"t": "cast", "by": pid, "i": i, "rune": id, "cd": cd, "on": on}));

        let mut said: Vec<(Vec<u32>, Value)> = Vec::new();
        match r.kind.as_str() {
            "strike" | "sweep" => {
                let (mut gate, mut wild) = (self.gate.take(), self.wild.take());
                for c in &foes {
                    let Some(p) = self.players.get_mut(&conn) else { break };
                    let mut b = fight::strike_mul(&self.rules, &mut p.book, c.def, c.level, 1.0, r.mul * up * boost, self.dice.as_mut());
                    if b.how == "hit" && c.evade > 0.0 && self.dice.roll() < c.evade {
                        (b.how, b.dmg) = ("dodge", 0);
                    }
                    p.max = self.rules.max_hp(&p.book);
                    let beast = c.id >= wild::BEAST_ID0;
                    if beast {
                        if let Some(w) = wild.as_mut() {
                            self.beast_takes(w, conn, c.id, b.how, b.dmg, &id, None, &mut said, &mut own);
                        }
                    } else if let Some(g) = gate.as_mut() {
                        self.foe_takes(g, conn, c.id, b.how, b.dmg, &id, None, &mut said, &mut own);
                    }
                    if b.how != "hit" {
                        continue;
                    }
                    // what it leaves on a foe that still stands: a stun (a longer one stays), a poison
                    let stun = match (beast, wild.as_mut(), gate.as_mut()) {
                        (true, Some(w), _) => w.beasts.iter_mut().find(|x| x.id == c.id && x.gone == 0).map(|x| &mut x.stun_until),
                        (false, _, Some(g)) => g.foes.iter_mut().find(|x| x.id == c.id && x.gone == 0).map(|x| &mut x.stun_until),
                        _ => None,
                    };
                    let Some(stun) = stun else { continue };
                    if r.stun > 0.0 {
                        let s = (r.stun * up) as f32;
                        if tick + ticks(s) > *stun {
                            *stun = tick + ticks(s);
                            said.push((vec![pid, c.id], json!({"t": "state", "id": c.id, "stun": (s * 100.0).round() / 100.0})));
                        }
                    }
                    if let Some((share, n, every)) = r.dot.filter(|d| d.1 > 0 && b.dmg > 0) {
                        let every = ticks(every).max(1);
                        self.dots.push(Dot { conn, on: c.id, dmg: ((b.dmg as f64 * share).round() as i64).max(1), left: n, every, at: tick + every });
                    }
                }
                (self.gate, self.wild) = (gate, wild);
            }
            "taunt" => {
                if let Some(g) = self.gate.as_mut() {
                    for f in g.foes.iter_mut().filter(|f| on.contains(&f.id)) {
                        f.aggro = Some(pid);
                    }
                }
                if let Some(w) = self.wild.as_mut() {
                    for b in w.beasts.iter_mut().filter(|b| on.contains(&b.id)) {
                        (b.aggro, b.evade) = (Some(pid), false);
                    }
                }
            }
            "heal" => {
                if let (Some(h), Some(to)) = (&r.heal, friend) {
                    let Some(p) = self.players.get_mut(&conn) else { return };
                    let level = self.rules.profs(&p.book).get(&h.prof).copied().unwrap_or(0.0);
                    let int = self.rules.attrs(&p.book).get("int").copied().unwrap_or(10) as f64;
                    let n = (h.base + h.per_level * level + (int - 10.0) * h.per_int).round().max(0.0);
                    let gains: Vec<(&str, f64)> = h.learn.iter().map(|(k, g)| (k.as_str(), *g)).collect();
                    self.rules.learn(&mut p.book, &gains, 1.0);
                    p.max = self.rules.max_hp(&p.book);
                    if let Some(q) = self.players.get_mut(&to).filter(|q| q.down_until == 0) {
                        q.hp = (q.hp + n as f32).min(q.max as f32);
                        said.push((vec![pid, q.id], json!({"t": "heal", "by": pid, "on": [q.id], "n": n as i64})));
                    }
                }
            }
            "buff" => {
                if let Some((mul, last)) = r.buff {
                    let m = 1.0 + (mul - 1.0) * up;
                    let Some(p) = self.players.get_mut(&conn) else { return };
                    p.boost = (m as f32, tick + ticks(last));
                    p.send_text(json!({"t": "buff", "id": pid, "mul": (m * 1000.0).round() / 1000.0, "for": last}));
                }
            }
            _ => {}
        }
        for (ids, msg) in said {
            self.tell_seeing(&ids, &msg);
        }
        if let Some(p) = self.players.get(&conn) {
            for msg in own {
                p.send_text(msg);
            }
        }
    }

    /// Each tick: the poisons that are due take their share, as blows of the player whose they are; one whose foe
    /// is gone, or whose player left, is over.
    pub(super) fn spell_tick(&mut self) {
        let tick = self.tick;
        if self.dots.is_empty() {
            return;
        }
        let mut dots = std::mem::take(&mut self.dots);
        let (mut gate, mut wild) = (self.gate.take(), self.wild.take());
        let mut said: Vec<(Vec<u32>, Value)> = Vec::new();
        let mut owns: Vec<(u64, Vec<Value>)> = Vec::new();
        dots.retain_mut(|d| {
            if !self.players.contains_key(&d.conn) {
                return false;
            }
            let lives = if d.on >= wild::BEAST_ID0 {
                wild.as_ref().is_some_and(|w| w.beasts.iter().any(|b| b.id == d.on && b.gone == 0))
            } else {
                gate.as_ref().is_some_and(|g| g.foes.iter().any(|f| f.id == d.on && f.gone == 0))
            };
            if !lives {
                return false;
            }
            if tick < d.at {
                return true;
            }
            let mut own = Vec::new();
            if d.on >= wild::BEAST_ID0 {
                if let Some(w) = wild.as_mut() {
                    self.beast_takes(w, d.conn, d.on, "hit", d.dmg, "poison", None, &mut said, &mut own);
                }
            } else if let Some(g) = gate.as_mut() {
                self.foe_takes(g, d.conn, d.on, "hit", d.dmg, "poison", None, &mut said, &mut own);
            }
            owns.push((d.conn, own));
            d.left -= 1;
            d.at = tick + d.every;
            d.left > 0
        });
        (self.gate, self.wild) = (gate, wild);
        self.dots = dots;
        for (ids, msg) in said {
            self.tell_seeing(&ids, &msg);
        }
        for (conn, own) in owns {
            if let Some(p) = self.players.get(&conn) {
                for msg in own {
                    p.send_text(msg);
                }
            }
        }
    }
}
