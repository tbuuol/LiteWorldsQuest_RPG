//! The places beyond the village: who sleeps while nobody is near, and the foes stationed at places (a place file's
//! "foes": [{id, kind, at, y, leash, back}], their kinds in rules/foes.json "kinds"). A stationed foe stands at its
//! post, goes for a player who comes within its kind's `aggro` (or struck it), never farther than `leash` from the
//! post, goes back whole when nobody is left to fight, and is back `back` seconds after it fell. One of the mighty
//! (a kind with "boss": true) leaves runes: the only way runes come into the world (gate.rs, foe_takes).
//! They are foes of the gate fight's list (so blows, runes' effects and what newcomers are told are the raiders'),
//! with a post; they walk the villagers' ways, over floors and stairs too; one with "deck": true stays on the level
//! of its post. One with
//! "path": false does not walk at all: it stands at its post, turns to whoever it fights and strikes who is in reach.

use super::gate::{self, FOE_ID0, POST_ID0};
use super::*;

/// a place is awake while a player is within this of its rim (its middle and reach: places.rs, Zone)
const WAKE: f32 = 220.0;
/// how near its post a foe that went back counts as there (metres)
const HOME: f32 = 0.2;
/// a foe strikes a player whose feet are no more than this above or below its own
const LEVEL: f32 = 2.0;
/// it does not come nearer to a player than an arm's length
const ARM: f32 = 1.2;

impl World {
    /// The foes of the places stand at their posts (the house starts; the rules were set).
    pub(super) fn station(&mut self) {
        let Some(g) = self.gate.as_mut() else { return };
        g.foes.retain(|f| f.post.is_none());
        for (i, post) in self.places.posts.iter().enumerate() {
            let Some(k) = g.rules().kinds.get(&post.kind).cloned() else {
                eprintln!("lwq-house: the foe {}: no kind '{}' in rules/foes.json", post.id, post.kind);
                continue;
            };
            let pos = [post.at[0], self.places.spot_y(&self.ground, post.at[0], post.at[1], post.y), post.at[1]];
            let wear = if k.wear.is_empty() { json!([]) } else { k.wear[i % k.wear.len()].clone() };
            let (hold, skill) = match k.holds.get(i % k.holds.len().max(1)) {
                Some(h) => (json!({"main": h["main"], "off": h["off"]}), h["skill"].as_str().unwrap_or(&k.skill).to_string()),
                None => (k.hold.clone(), k.skill.clone()),
            };
            debug_assert!(POST_ID0 > FOE_ID0);
            g.foes.push(gate::posted(POST_ID0 + i as u32, &post.kind, i, pos, &k, wear, hold, skill));
        }
    }

    /// Which places are awake: those a player is near. One that wakes has everyone where the hour has them (and what
    /// lies about as the day so far left it); in one that falls asleep the foes are back at their posts, whole.
    pub(super) fn wake(&mut self) {
        let n = self.places.zones.len();
        if self.awake.len() != n {
            self.awake = vec![!self.sleep; n];
        }
        if !self.sleep {
            return;
        }
        let mut things = false;
        for i in 0..n {
            let z = &self.places.zones[i];
            let ([cx, cz], reach) = (z.centre, z.radius + WAKE);
            let near = self.players.values().any(|p| (p.pos[0] - cx).hypot(p.pos[2] - cz) <= reach);
            if near == self.awake[i] {
                continue;
            }
            self.awake[i] = near;
            if near {
                for v in self.places.npcs.iter_mut().filter(|v| v.zone == i && !v.fight) {
                    // as when the house starts: the next tick puts it where its day has it at this hour
                    (v.stage, v.moving, v.hop, v.rise, v.op, v.anim) = (usize::MAX, false, None, 0, None, 0);
                    v.route.clear();
                    things |= v.day.iter().any(|s| s.store.is_some());
                    self.npc_changed.insert(v.id);
                }
            } else if let Some(g) = self.gate.as_mut() {
                let (rules, posts) = (g.rules().kinds.clone(), &self.places.posts);
                for f in g.foes.iter_mut().filter(|f| f.gone == 0 && f.post.is_some_and(|p| posts[p].zone == i)) {
                    let post = &posts[f.post.unwrap()];
                    let hp = f.is.as_ref().and_then(|k| rules.get(k)).map(|k| k.hp).unwrap_or(f.hp);
                    f.pos = [post.at[0], self.places.spot_y(&self.ground, post.at[0], post.at[1], post.y), post.at[1]];
                    (f.hp, f.aggro, f.anim, f.changed) = (hp, None, 0, true);
                }
            }
        }
        if things {
            let said = self.replay_things();
            self.tell_all(said);
        }
    }

    /// One tick of the foes stationed at places.
    pub(super) fn camp_tick(&mut self) {
        if self.places.posts.is_empty() {
            return;
        }
        let Some(mut g) = self.gate.take() else { return };
        let tick = self.tick;
        let kinds = g.rules().kinds.clone();
        struct Pl {
            conn: u64,
            id: u32,
            pos: [f32; 3],
        }
        let pls: Vec<Pl> = self.players.values().filter(|p| p.down_until == 0).map(|p| Pl { conn: p.conn, id: p.id, pos: p.pos }).collect();
        let mut said: Vec<(Vec<u32>, Value)> = Vec::new();
        let mut blows: Vec<(u64, u32, i64)> = Vec::new();
        for f in g.foes.iter_mut() {
            let Some(post) = f.post.and_then(|i| self.places.posts.get(i)) else { continue };
            let Some(k) = f.is.as_ref().and_then(|id| kinds.get(id)) else { continue };
            if !self.awake.get(post.zone).copied().unwrap_or(true) {
                continue;
            }
            let home = [post.at[0], self.places.spot_y(&self.ground, post.at[0], post.at[1], post.y), post.at[1]];
            if f.gone != 0 {
                if f.away == 0 && tick >= f.gone {
                    // it lay its moment: gone, until it is back
                    f.away = tick.wrapping_add(gate::ticks(post.back)).max(1);
                } else if f.away != 0 && tick >= f.away {
                    (f.gone, f.away, f.hp, f.pos, f.aggro, f.anim, f.stun_until, f.changed) = (0, 0, k.hp, home, None, 0, 0, true);
                }
                continue;
            }
            if tick < f.stun_until {
                if f.anim != 0 {
                    (f.anim, f.changed) = (0, true);
                }
                continue;
            }
            // who to fight: whoever struck it, else the nearest player it notices; only who is within its leash
            let at = f.pos;
            // (one who stays on its deck fights only who is on that level; others follow whom they fight up and down
            // the stairs, but notice only who is on their own level)
            let within = |p: &Pl| (p.pos[0] - home[0]).hypot(p.pos[2] - home[2]) <= post.leash + k.reach && (!post.deck || (p.pos[1] - home[1]).abs() < 1.0);
            let fair = |p: &Pl| within(p) && (p.pos[1] - at[1]).abs() < LEVEL;
            let far = |p: &Pl| (p.pos[0] - at[0]).hypot(p.pos[2] - at[2]);
            let mut target = f.aggro.and_then(|a| pls.iter().find(|p| p.id == a && within(p) && (p.pos[1] - home[1]).abs() <= post.leash));
            if target.is_none() {
                f.aggro = None;
                target = pls.iter().filter(|p| fair(p) && far(p) <= k.aggro).min_by(|a, b| far(a).total_cmp(&far(b)));
                // (whom it went for it follows, up and down the stairs too, as long as its leash lets it)
                f.aggro = target.map(|p| p.id);
            }
            let before = (f.pos, f.yaw, f.anim);
            match target {
                Some(p) => {
                    // toward the player, but no farther from the post than the leash
                    let (dx, dz) = (p.pos[0] - home[0], p.pos[2] - home[2]);
                    let d = dx.hypot(dz);
                    let to = if d > post.leash { [home[0] + dx / d * post.leash, home[2] + dz / d * post.leash] } else { [p.pos[0], p.pos[2]] };
                    let keep = if d > post.leash { 0.05 } else { (k.reach * 0.85).max(ARM) };
                    // (one that does not walk stands where it is and only turns)
                    // (toward where the player stands; held at the leash it stays on its own level)
                    let to_y = if d > post.leash { f.pos[1] } else { p.pos[1] };
                    let walking = post.path && self.foe_step(f, post.deck.then_some(home[1]), to, to_y, k.speed, keep);
                    f.anim = if walking { gate::moves(k.speed) } else { 0 };
                    if !walking {
                        f.yaw = places::yaw_toward(f.pos, p.pos[0], p.pos[2]);
                        if tick >= f.blow_at && (p.pos[0] - f.pos[0]).hypot(p.pos[2] - f.pos[2]) <= k.reach.max(ARM) + 0.3 && (p.pos[1] - f.pos[1]).abs() < LEVEL {
                            f.blow_at = tick + gate::ticks(k.swing);
                            let lands = k.hit >= 1.0 || self.dice.roll() < k.hit;
                            let roll = k.dmg[0] + (self.dice.roll() * (k.dmg[1] - k.dmg[0] + 1) as f64).floor() as i64;
                            blows.push((p.conn, f.id, if lands { roll } else { -1 }));
                        }
                    }
                }
                None => {
                    // nobody to fight: back to the post, whole again
                    if f.hp < k.hp {
                        f.hp = k.hp;
                        said.push((vec![f.id], json!({"t": "hp", "id": f.id, "hp": [k.hp.ceil() as i64, k.hp.ceil() as i64]})));
                    }
                    let walking = post.path && (f.pos[0] - home[0]).hypot(f.pos[2] - home[2]) > HOME && self.foe_step(f, post.deck.then_some(home[1]), [home[0], home[2]], home[1], k.speed * 0.6, 0.05);
                    f.anim = if walking { gate::moves(k.speed * 0.6) } else { 0 };
                }
            }
            if before != (f.pos, f.yaw, f.anim) {
                f.changed = true;
            }
        }
        self.gate = Some(g);
        for (ids, msg) in said {
            self.tell_seeing(&ids, &msg);
        }
        for (conn, foe, d) in blows {
            self.foe_blow(conn, foe, d);
        }
    }

    /// One tick's walk of a stationed foe toward `to` on the surface at height `to_y` until it is `keep` from it;
    /// whether it still walks. By the villagers' ways, over floors and stairs. `deck`: the level it must stay on (a
    /// step that would take it off that level is not made).
    fn foe_step(&self, f: &mut gate::Foe, deck: Option<f32>, to: [f32; 2], to_y: f32, speed: f32, keep: f32) -> bool {
        let before = (f.pos, f.yaw);
        let walking = gate::go_to3(&self.places, &self.ground, self.tick, f, to, to_y, speed, keep);
        if deck.is_some_and(|y| (f.pos[1] - y).abs() > 0.3) {
            (f.pos, f.yaw) = before;
            return false;
        }
        walking
    }
}
