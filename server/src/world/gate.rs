//! The fight at the gate (the old game's combat.js, its behaviour and numbers): raiders come in waves from outside and
//! make for the point before the main gate. A raider goes for whoever struck it last (a player), else the nearest
//! guard standing, else a player nearby. A guard goes for raiders near where it stands; at no hit points left it
//! goes down and gets up again after a while, with half of them: guards never die. The priest heals whoever near
//! him needs it most, and with many raiders round him calls the blessing of the gate down: friends are healed,
//! raiders burn. A raider a player fells leaves that player material. A guard that fights leaves its day (its day
//! waits, places::Npc::fight) and goes back to where it left it when no raider is near.
//!
//! As in the old game the fight happens only while someone is there to see it: with no player within NEAR of the
//! gate the raiders are gone and the guards are back in their day.

use super::*;
use crate::foes::Foes;
use std::collections::VecDeque;

/// raids come only while a player is within this of the point before the gate (metres)
const NEAR: f32 = 150.0;
/// seconds a fallen raider lies before it is gone
const LIE: f32 = 2.0;
/// raiders go for guards within this of the point before the gate (the others are not at the gate)
const FIELD: f32 = 30.0;
/// a raider keeps after the player who struck it within this; it goes for a player nearer than SIGHT
const CHASE: f32 = 18.0;
const SIGHT: f32 = 12.0;
/// fighting a player a raider stops this far off (about where the player's own reach ends)
const ARM: f32 = 2.1;
/// a blow lands only within this of the other's feet, up or down
const TALL: f32 = 2.0;
/// raiders do not stand inside each other
const APART: f32 = 0.8;
/// the priest: his hit points, and his blessing on one who needs it (points, seconds between, how far)
const PRIEST_HP: i64 = 80;
const HEAL: f32 = 16.0;
const HEAL_EVERY: f32 = 2.2;
const HEAL_REACH: f32 = 11.0;
/// ids of raiders start here, above the villagers'
pub const FOE_ID0: u32 = places::NPC_ID0 * 2;

/// the way a fighter is on: the corners still to go to, where it led when it was found, and when that was
#[derive(Default)]
struct Route {
    pts: VecDeque<[f32; 2]>,
    to: [f32; 2],
    at: u32,
    /// found from outside the goal's place (a straight line to it): once inside, the way is found anew
    out: bool,
}

pub struct Foe {
    pub id: u32,
    pub pos: [f32; 3],
    pub yaw: u16,
    pub anim: u8,
    pub(super) hp: f32,
    /// the tick from which its next blow may fall
    pub(super) blow_at: u32,
    /// the player who struck it last (or taunted it: world/spells.rs)
    pub(super) aggro: Option<u32>,
    /// fallen: it lies until this tick, then it is gone (0: it lives)
    pub(super) gone: u32,
    /// stunned: until this tick it neither moves nor strikes (a rune's blow, world/spells.rs)
    pub(super) stun_until: u32,
    /// it moved or turned this tick
    pub changed: bool,
    pub(super) wear: Value,
    /// what this one holds ({main, off}), and its weapon's kind (which swing is shown)
    pub(super) hold: Value,
    pub(super) skill: String,
    route: Route,
    /// (stationed at a place, world/camp.rs) its kind (rules/foes.json "kinds"); none: a raider of the raids
    pub(super) is: Option<String>,
    /// (stationed) its post (index into Places::posts)
    pub(super) post: Option<usize>,
    /// (stationed) fallen and gone: it is back at this tick (0: it is there)
    pub(super) away: u32,
}

/// the first number of the foes stationed at places (the raiders of the raids count up below it)
pub const POST_ID0: u32 = FOE_ID0 + (1 << 20);

/// a guard in the fight
struct Fighter {
    hp: f32,
    blow_at: u32,
    /// struck down: it lies until this tick (0: it is up)
    down_until: u32,
    /// where its day had it when the fight took it (place, yaw, anim): it goes back there
    left: Option<([f32; 3], u16, u8)>,
    route: Route,
}

pub struct Gate {
    rules: Foes,
    pub foes: Vec<Foe>,
    guards: HashMap<u32, Fighter>,
    /// seconds until the next wave
    wait: f32,
    /// how many raiders came so far
    no: u32,
    /// the ticks from which the priest may bless one again, and call the blessing of the gate again
    heal_at: u32,
    ae_at: u32,
    /// (dev) a wave now
    now: bool,
}

pub(super) fn ticks(s: f32) -> u32 {
    (s * HZ as f32).ceil() as u32
}

pub(super) fn moves(speed: f32) -> u8 {
    if speed >= 2.5 {
        2
    } else {
        1
    }
}

/// One tick's walk of a fighter toward `to`, round what is solid (the villagers' ways), until it is `keep` from it.
/// Whether it still walks. A new way is found when it has none, or its goal moved (twice a second at most).
pub(super) fn go_to3(places: &Places, ground: &Ground, tick: u32, f: &mut Foe, to: [f32; 2], y: f32, speed: f32, keep: f32) -> bool {
    go(places, ground, tick, &mut f.pos, &mut f.yaw, &mut f.route, to, Some(y), speed, keep)
}

/// a foe stationed at a place, as it stands there whole
pub(super) fn posted(id: u32, is: &str, post: usize, pos: [f32; 3], k: &crate::foes::Kind, wear: Value, hold: Value, skill: String) -> Foe {
    Foe { id, pos, yaw: 0, anim: 0, hp: k.hp, blow_at: 0, aggro: None, gone: 0, stun_until: 0, changed: true, wear, hold, skill, route: Route::default(), is: Some(is.to_string()), post: Some(post), away: 0 }
}

#[allow(clippy::too_many_arguments)]
fn go(places: &Places, ground: &Ground, tick: u32, pos: &mut [f32; 3], yaw: &mut u16, r: &mut Route, to: [f32; 2], to_y: Option<f32>, speed: f32, keep: f32) -> bool {
    let d = (to[0] - pos[0]).hypot(to[1] - pos[2]);
    // (one that is to end on another level, a deck above or below, is not there by being near in plan)
    let level = to_y.is_none_or(|y| (y - pos[1]).abs() < 1.0);
    // (a centimetre's grace: the last step ends at `keep` as near as the numbers allow)
    if d <= keep + 0.01 && level {
        r.pts.clear();
        if d > 0.01 {
            *yaw = places::yaw_toward(*pos, to[0], to[1]);
        }
        return false;
    }
    let here = [pos[0], pos[2]];
    if r.pts.is_empty() || ((to[0] - r.to[0]).hypot(to[1] - r.to[1]) > 1.0 && tick.wrapping_sub(r.at) >= HZ / 2) || (r.out && tick.wrapping_sub(r.at) >= HZ / 2 && places.same_grid(here, to)) {
        r.pts = places.way3(ground, *pos, to, to_y).0.into();
        (r.to, r.at, r.out) = (to, tick, !places.same_grid(here, to));
    }
    let mut left = if level { (speed / HZ as f32).min(d - keep) } else { speed / HZ as f32 };
    while left > 0.0 {
        let Some(&[mut tx, mut tz]) = r.pts.front() else { break };
        // the way's end is the goal itself: where it is now
        if r.pts.len() == 1 && !places.is_inside(to[0], to[1]) {
            (tx, tz) = (to[0], to[1]);
        }
        let (dx, dz) = (tx - pos[0], tz - pos[2]);
        let dd = dx.hypot(dz);
        if dd > 0.001 {
            *yaw = places::yaw_toward(*pos, tx, tz);
        }
        if dd <= left {
            (pos[0], pos[2]) = (tx, tz);
            left -= dd;
            r.pts.pop_front();
        } else {
            (pos[0], pos[2]) = (pos[0] + dx / dd * left, pos[2] + dz / dd * left);
            left = 0.0;
        }
    }
    pos[1] = places.on(ground, pos[0], pos[2], pos[1]);
    true
}

impl Gate {
    /// what a newcomer is told of a raider
    pub fn spawn_text(&self, f: &Foe) -> Value {
        let k = self.kind(f);
        let mut v = json!({"t": "spawn", "id": f.id, "kind": "npc", "foe": true, "name": k.name, "figure": format!("raider-{}", f.id - FOE_ID0),
            "wear": f.wear, "hold": f.hold, "hp": [f.hp.ceil() as i64, k.hp.ceil() as i64]});
        if f.gone != 0 {
            v["down"] = json!(true);
        }
        // one stationed at a place: which kind it is (rules/foes.json "kinds"), one of the mighty, what it is drawn as
        if let Some(id) = &f.is {
            v["is"] = json!(id);
            if k.boss {
                v["boss"] = json!(true);
            }
            if !k.model.is_null() {
                v["model"] = k.model.clone();
            }
        }
        v
    }

    /// what this foe can do: its kind's rules (a raider of the raids: the raider's)
    pub(super) fn kind(&self, f: &Foe) -> &crate::foes::Kind {
        f.is.as_ref().and_then(|id| self.rules.kinds.get(id)).unwrap_or(&self.rules.raider)
    }

    /// the same by a foe's number (one that is not there: the raider's)
    pub(super) fn kind_of(&self, id: u32) -> &crate::foes::Kind {
        self.foes.iter().find(|f| f.id == id).map(|f| self.kind(f)).unwrap_or(&self.rules.raider)
    }

    pub(super) fn rules(&self) -> &Foes {
        &self.rules
    }

    /// what a newcomer is told of a guard or the priest beyond what it is told of any villager: its hit points; of a
    /// guard in the fight what it holds, of one struck down that it lies
    pub fn npc_extra(&self, n: &places::Npc, v: &mut Value) {
        if n.role == places::ROLE_PRIEST {
            v["hp"] = json!([PRIEST_HP, PRIEST_HP]);
        } else if n.role == places::ROLE_GUARD {
            let max = self.rules.guard.hp.ceil() as i64;
            let st = self.guards.get(&n.id);
            v["hp"] = json!([st.map(|s| s.hp.ceil() as i64).unwrap_or(max), max]);
            if n.fight {
                v["hold"] = self.rules.guard.hold.clone();
            }
            if st.is_some_and(|s| s.down_until != 0) {
                v["down"] = json!(true);
            }
        }
    }
}

impl World {
    /// The rules of the gate fight (foes.json), or none: then, and where no place says where raiders come from, there
    /// are no raids.
    pub fn set_foes(&mut self, f: Option<Foes>) {
        self.gate = match (f, &self.places.raid) {
            (Some(rules), raid) if raid.is_some() || !self.places.posts.is_empty() => {
                if raid.is_none() {
                    eprintln!("lwq-house: no place says where raiders come from: no raids");
                }
                Some(Gate { wait: rules.raid.first, rules, foes: Vec::new(), guards: HashMap::new(), no: 0, heal_at: 0, ae_at: 0, now: false })
            }
            (Some(_), None) => {
                eprintln!("lwq-house: no place says where raiders come from: no raids");
                None
            }
            _ => None,
        };
        self.station();
    }

    /// (dev) a wave now
    pub(super) fn raid_now(&mut self) {
        if let Some(g) = self.gate.as_mut() {
            g.now = true;
        }
    }

    /// to everyone who is one of these or sees one of them
    pub(super) fn tell_seeing(&self, ids: &[u32], msg: &Value) {
        for q in self.players.values() {
            if ids.iter().any(|i| q.id == *i || q.known.contains(i)) {
                q.send_text(msg.clone());
            }
        }
    }

    /// One tick of the fight at the gate.
    pub(super) fn gate_tick(&mut self) {
        let Some(mut gate) = self.gate.take() else { return };
        let Some((from, front)) = self.places.raid.clone() else {
            self.gate = Some(gate);
            return;
        };
        let tick = self.tick;
        let mut npcs = std::mem::take(&mut self.places.npcs);
        // what is told (to whoever sees one of these), raiders' blows on players (who, by whom, the roll; -1: it
        // missed), the priest's healing of players
        let mut said: Vec<(Vec<u32>, Value)> = Vec::new();
        let mut blows: Vec<(u64, u32, i64)> = Vec::new();
        let mut heals: Vec<(u64, f32)> = Vec::new();
        struct Pl {
            conn: u64,
            id: u32,
            pos: [f32; 3],
            share: f32,
            up: bool,
        }
        let pls: Vec<Pl> =
            self.players.values().map(|p| Pl { conn: p.conn, id: p.id, pos: p.pos, share: p.hp / (p.max as f32).max(1.0), up: p.down_until == 0 }).collect();
        let near = gate.now || pls.iter().any(|p| (p.pos[0] - front[0]).hypot(p.pos[2] - front[1]) <= NEAR);
        let Gate { rules, foes, guards, wait, no, heal_at, ae_at, now } = &mut gate;
        let roll_of = |dmg: [i64; 2], r: f64| dmg[0] + (r * (dmg[1] - dmg[0] + 1) as f64).floor() as i64;
        let fell = |f: &mut Foe, said: &mut Vec<(Vec<u32>, Value)>| {
            f.gone = tick.wrapping_add(ticks(LIE)).max(1);
            (f.anim, f.changed) = (0, true);
            said.push((vec![f.id], json!({"t": "down", "id": f.id})));
        };
        if !near {
            // nobody there: no fight. The raiders are gone, the guards back in their day, whole
            foes.retain(|f| f.post.is_some());
            for n in npcs.iter_mut().filter(|n| n.fight) {
                if let Some((pos, yaw, anim)) = guards.get_mut(&n.id).and_then(|s| s.left.take()) {
                    (n.pos, n.yaw, n.anim) = (pos, yaw, anim);
                }
                n.fight = false;
                self.npc_changed.insert(n.id);
            }
            guards.clear();
            *wait = rules.raid.first;
        } else {
            // a wave: each raider at the next of the points in turn, a little apart
            // (only in the raid's hours, the night: outside them no wave comes, and who is there fights on)
            let hours = rules.raid.at(self.hour());
            if hours {
                *wait -= 1.0 / HZ as f32;
            } else {
                *wait = rules.raid.first;
            }
            if (hours && *wait <= 0.0) || *now {
                *now = false;
                let [a, b] = rules.raid.every;
                *wait = a + (b - a) * self.dice.roll() as f32;
                let [lo, hi] = rules.raid.size;
                let n = lo + (self.dice.roll() * (hi - lo + 1) as f64).floor() as u32;
                let first = (self.dice.roll() * from.len() as f64).floor() as usize;
                let mut living = foes.iter().filter(|f| f.gone == 0 && f.post.is_none()).count();
                for i in 0..n as usize {
                    if living >= rules.raid.max {
                        break;
                    }
                    living += 1;
                    let pt = from[(first + i) % from.len()];
                    let a = *no as f32 * 2.4;
                    let (x, z) = (pt[0] + a.sin() * 1.2, pt[1] + a.cos() * 1.2);
                    let pos = [x, self.ground.height(x, z), z];
                    // each one dressed and armed as one of the kind's variants, by chance (where there is a choice)
                    let mut pick = |n: usize| if n > 1 { ((self.dice.roll() * n as f64).floor() as usize).min(n - 1) } else { 0 };
                    let wear = if rules.raider.wear.is_empty() { json!([]) } else { rules.raider.wear[pick(rules.raider.wear.len())].clone() };
                    let (hold, skill) = match rules.raider.holds.get(pick(rules.raider.holds.len())) {
                        Some(h) => (json!({"main": h["main"], "off": h["off"]}), h["skill"].as_str().unwrap_or(&rules.raider.skill).to_string()),
                        None => (rules.raider.hold.clone(), rules.raider.skill.clone()),
                    };
                    foes.push(Foe {
                        id: FOE_ID0 + *no % (1 << 20),
                        pos,
                        yaw: places::yaw_toward(pos, front[0], front[1]),
                        anim: 0,
                        hp: rules.raider.hp,
                        blow_at: 0,
                        aggro: None,
                        gone: 0,
                        stun_until: 0,
                        changed: true,
                        wear,
                        hold,
                        skill,
                        route: Route::default(),
                        is: None,
                        post: None,
                        away: 0,
                    });
                    *no = no.wrapping_add(1);
                }
            }

            // the raiders
            let awake = |n: &places::Npc| n.fight || (n.rise == 0 && n.anim >> 4 != places::ACT_SLEEP && n.anim >> 4 != places::ACT_SIT);
            let kind = &rules.raider;
            for i in 0..foes.len() {
                // (those stationed at places have their own tick: world/camp.rs)
                if foes[i].gone != 0 || foes[i].post.is_some() {
                    continue;
                }
                if tick < foes[i].stun_until {
                    // stunned: it stands and does nothing
                    if foes[i].anim != 0 {
                        (foes[i].anim, foes[i].changed) = (0, true);
                    }
                    continue;
                }
                let at = foes[i].pos;
                let far = |x: f32, z: f32| (x - at[0]).hypot(z - at[2]);
                // who to fight: whoever struck it last, else the nearest guard standing, else a player nearby
                let mut player: Option<usize> = None;
                let mut guard: Option<usize> = None;
                if let Some(a) = foes[i].aggro {
                    player = pls.iter().position(|p| p.id == a && p.up && far(p.pos[0], p.pos[2]) < CHASE);
                    if player.is_none() {
                        foes[i].aggro = None;
                    }
                }
                if player.is_none() {
                    guard = (0..npcs.len())
                        .filter(|&j| {
                            let n = &npcs[j];
                            n.role == places::ROLE_GUARD
                                && awake(n)
                                && !guards.get(&n.id).is_some_and(|s| s.down_until != 0)
                                && (n.pos[0] - front[0]).hypot(n.pos[2] - front[1]) < FIELD
                        })
                        .min_by(|&a, &b| far(npcs[a].pos[0], npcs[a].pos[2]).total_cmp(&far(npcs[b].pos[0], npcs[b].pos[2])));
                }
                if player.is_none() && guard.is_none() {
                    player = (0..pls.len())
                        .filter(|&j| pls[j].up && far(pls[j].pos[0], pls[j].pos[2]) < SIGHT)
                        .min_by(|&a, &b| far(pls[a].pos[0], pls[a].pos[2]).total_cmp(&far(pls[b].pos[0], pls[b].pos[2])));
                }
                let (to, keep) = match (player, guard) {
                    (Some(j), _) => ([pls[j].pos[0], pls[j].pos[2]], (kind.reach * 0.85).max(ARM)),
                    (_, Some(j)) => ([npcs[j].pos[0], npcs[j].pos[2]], kind.reach * 0.85),
                    _ => (front, kind.reach * 0.85),
                };
                let f = &mut foes[i];
                let before = (f.pos, f.yaw, f.anim);
                let walking = go(&self.places, &self.ground, tick, &mut f.pos, &mut f.yaw, &mut f.route, to, None, kind.speed, keep);
                f.anim = if walking { moves(kind.speed) } else { 0 };
                if before != (f.pos, f.yaw, f.anim) {
                    f.changed = true;
                }
                if walking || tick < f.blow_at {
                    continue;
                }
                if let Some(j) = player {
                    if (pls[j].pos[1] - f.pos[1]).abs() < TALL {
                        f.blow_at = tick + ticks(kind.swing);
                        let lands = kind.hit >= 1.0 || self.dice.roll() < kind.hit;
                        blows.push((pls[j].conn, f.id, if lands { roll_of(kind.dmg, self.dice.roll()) } else { -1 }));
                    }
                } else if let Some(j) = guard {
                    f.blow_at = tick + ticks(kind.swing);
                    let n = &mut npcs[j];
                    let max = rules.guard.hp;
                    let st = guards.entry(n.id).or_insert_with(|| Fighter { hp: max, blow_at: 0, down_until: 0, left: None, route: Route::default() });
                    let lands = kind.hit >= 1.0 || self.dice.roll() < kind.hit;
                    let d = if lands { roll_of(kind.dmg, self.dice.roll()) } else { 0 };
                    st.hp = (st.hp - d as f32).max(0.0);
                    said.push((
                        vec![f.id, n.id],
                        json!({"t": "blow", "by": f.id, "on": n.id, "how": if lands { "hit" } else { "miss" }, "dmg": d, "hp": st.hp.ceil() as i64, "max": max.ceil() as i64, "skill": f.skill}),
                    ));
                    if st.hp <= 0.0 {
                        // a guard goes down, and gets up again
                        st.down_until = tick.wrapping_add(ticks(rules.guard.rise)).max(1);
                        if !n.fight {
                            st.left = Some((n.pos, n.yaw, n.anim));
                            n.fight = true;
                        }
                        n.anim = 0;
                        self.npc_changed.insert(n.id);
                        said.push((vec![n.id], json!({"t": "down", "id": n.id})));
                    }
                }
            }
            for i in 0..foes.len() {
                for j in i + 1..foes.len() {
                    if foes[i].gone != 0 || foes[j].gone != 0 || foes[i].post.is_some() || foes[j].post.is_some() {
                        continue;
                    }
                    let (dx, dz) = (foes[j].pos[0] - foes[i].pos[0], foes[j].pos[2] - foes[i].pos[2]);
                    let d = dx.hypot(dz);
                    if d > 0.0 && d < APART {
                        let k = (APART - d) / 2.0 / d;
                        (foes[i].pos[0], foes[i].pos[2]) = (foes[i].pos[0] - dx * k, foes[i].pos[2] - dz * k);
                        (foes[j].pos[0], foes[j].pos[2]) = (foes[j].pos[0] + dx * k, foes[j].pos[2] + dz * k);
                        (foes[i].changed, foes[j].changed) = (true, true);
                    }
                }
            }

            // the guards
            let kind = &rules.guard;
            for n in npcs.iter_mut().filter(|n| n.role == places::ROLE_GUARD) {
                if let Some(st) = guards.get_mut(&n.id).filter(|s| s.down_until != 0) {
                    if tick < st.down_until {
                        continue;
                    }
                    (st.down_until, st.hp) = (0, (kind.hp * kind.rise_hp).round().max(1.0));
                    said.push((vec![n.id], json!({"t": "up", "id": n.id, "pos": n.pos, "yaw": n.yaw as f32 / proto::TURN, "hp": [st.hp.ceil() as i64, kind.hp.ceil() as i64]})));
                }
                if !awake(n) {
                    continue;
                }
                let post = guards.get(&n.id).and_then(|s| s.left).map(|l| [l.0[0], l.0[2]]).unwrap_or([n.pos[0], n.pos[2]]);
                let foe = (0..foes.len())
                    .filter(|&i| foes[i].gone == 0 && (foes[i].pos[0] - post[0]).hypot(foes[i].pos[2] - post[1]) < kind.leash)
                    .min_by(|&a, &b| {
                        let far = |i: usize| (foes[i].pos[0] - n.pos[0]).hypot(foes[i].pos[2] - n.pos[2]);
                        far(a).total_cmp(&far(b))
                    });
                let before = (n.pos, n.yaw, n.anim);
                if let Some(i) = foe {
                    let st = guards.entry(n.id).or_insert_with(|| Fighter { hp: kind.hp, blow_at: 0, down_until: 0, left: None, route: Route::default() });
                    if !n.fight {
                        st.left = Some((n.pos, n.yaw, n.anim));
                        n.fight = true;
                        said.push((vec![n.id], json!({"t": "hold", "id": n.id, "hold": kind.hold})));
                    }
                    let f = &mut foes[i];
                    let walking = go(&self.places, &self.ground, tick, &mut n.pos, &mut n.yaw, &mut st.route, [f.pos[0], f.pos[2]], None, kind.speed, kind.reach * 0.85);
                    n.anim = if walking { moves(kind.speed) } else { 0 };
                    if !walking && tick >= st.blow_at {
                        st.blow_at = tick + ticks(kind.swing);
                        let lands = kind.hit >= 1.0 || self.dice.roll() < kind.hit;
                        let d = if lands { roll_of(kind.dmg, self.dice.roll()) } else { 0 };
                        f.hp = (f.hp - d as f32).max(0.0);
                        said.push((
                            vec![n.id, f.id],
                            json!({"t": "blow", "by": n.id, "on": f.id, "how": if lands { "hit" } else { "miss" }, "dmg": d, "hp": f.hp.ceil() as i64, "max": rules.raider.hp.ceil() as i64, "skill": kind.skill}),
                        ));
                        if f.hp <= 0.0 {
                            fell(f, &mut said);
                        }
                    }
                } else if n.fight {
                    // no raider near: back to where its day had it, and on with the day
                    let st = guards.get_mut(&n.id);
                    let back = st.as_ref().and_then(|s| s.left);
                    let walking = match (back, st) {
                        (Some((pos, _, _)), Some(st)) => go(&self.places, &self.ground, tick, &mut n.pos, &mut n.yaw, &mut st.route, [pos[0], pos[2]], None, kind.speed * 0.6, 0.15),
                        _ => false,
                    };
                    if walking {
                        n.anim = moves(kind.speed * 0.6);
                    } else {
                        if let Some((pos, yaw, anim)) = back {
                            (n.pos, n.yaw, n.anim) = (pos, yaw, anim);
                        }
                        if let Some(st) = guards.get_mut(&n.id) {
                            st.left = None;
                        }
                        n.fight = false;
                        said.push((vec![n.id], json!({"t": "hold", "id": n.id, "hold": {"main": null, "off": null}})));
                    }
                }
                if before != (n.pos, n.yaw, n.anim) {
                    self.npc_changed.insert(n.id);
                }
            }

            // the priest (awake): the blessing of the gate, else a blessing on whoever needs it most
            let awake = &self.awake;
            // (of the places that are awake: the first priest there is; healing is by nearness to him)
            let priest = npcs.iter().find(|n| n.role == places::ROLE_PRIEST && n.rise == 0 && n.anim >> 4 != places::ACT_SLEEP && awake.get(n.zone).copied().unwrap_or(true)).map(|n| (n.id, n.pos, n.ae));
            if let Some((pid, at, ae)) = priest {
                let far = |p: [f32; 3]| (p[0] - at[0]).hypot(p[2] - at[2]);
                let half = (rules.guard.hp * rules.guard.rise_hp).round().max(1.0);
                let gmax = rules.guard.hp;
                let mut called = false;
                if let Some(ae) = ae {
                    let burn: Vec<usize> = (0..foes.len()).filter(|&i| foes[i].gone == 0 && far(foes[i].pos) <= ae.radius).collect();
                    if tick >= *ae_at && burn.len() >= ae.min.max(1) {
                        called = true;
                        *ae_at = tick + ticks(ae.every);
                        *heal_at = (*heal_at).max(tick + ticks(1.5));
                        for i in burn {
                            let f = &mut foes[i];
                            f.hp = (f.hp - ae.dmg).max(0.0);
                            said.push((
                                vec![pid, f.id],
                                json!({"t": "blow", "by": pid, "on": f.id, "how": "hit", "dmg": ae.dmg.round() as i64, "hp": f.hp.ceil() as i64, "max": rules.raider.hp.ceil() as i64, "skill": "blessing"}),
                            ));
                            if f.hp <= 0.0 {
                                fell(f, &mut said);
                            }
                        }
                        let mut on: Vec<u32> = Vec::new();
                        for n in npcs.iter().filter(|n| n.role == places::ROLE_GUARD && far(n.pos) <= ae.radius) {
                            let Some(st) = guards.get_mut(&n.id) else { continue };
                            if st.down_until != 0 {
                                (st.down_until, st.hp) = (0, half);
                                said.push((vec![n.id], json!({"t": "up", "id": n.id, "pos": n.pos, "yaw": n.yaw as f32 / proto::TURN, "hp": [half as i64, gmax.ceil() as i64]})));
                            } else if st.hp < gmax {
                                st.hp = (st.hp + ae.heal).min(gmax);
                            } else {
                                continue;
                            }
                            on.push(n.id);
                        }
                        for p in pls.iter().filter(|p| p.up && far(p.pos) <= ae.radius) {
                            heals.push((p.conn, ae.heal));
                            on.push(p.id);
                        }
                        let mut who = on.clone();
                        who.push(pid);
                        said.push((who, json!({"t": "heal", "by": pid, "on": on, "n": ae.heal.round() as i64, "all": true})));
                    }
                }
                if !called && tick >= *heal_at {
                    // a guard who is down first, then the lowest share of hit points among guards and players near him
                    let mut worst = 1.0f32;
                    let mut best: Option<(u32, Option<u64>)> = None;
                    for n in npcs.iter().filter(|n| n.role == places::ROLE_GUARD && far(n.pos) < HEAL_REACH) {
                        let Some(st) = guards.get(&n.id) else { continue };
                        let share = if st.down_until != 0 { -1.0 } else { st.hp / gmax };
                        if share < worst {
                            (worst, best) = (share, Some((n.id, None)));
                        }
                    }
                    for p in pls.iter().filter(|p| p.up && far(p.pos) < HEAL_REACH * 0.7) {
                        if p.share < worst {
                            (worst, best) = (p.share, Some((p.id, Some(p.conn))));
                        }
                    }
                    if let Some((id, conn)) = best.filter(|_| worst < 0.97) {
                        *heal_at = tick + ticks(HEAL_EVERY);
                        match conn {
                            Some(c) => heals.push((c, HEAL)),
                            None => {
                                if let (Some(st), Some(n)) = (guards.get_mut(&id), npcs.iter().find(|n| n.id == id)) {
                                    if st.down_until != 0 {
                                        (st.down_until, st.hp) = (0, half);
                                        said.push((vec![id], json!({"t": "up", "id": id, "pos": n.pos, "yaw": n.yaw as f32 / proto::TURN, "hp": [half as i64, gmax.ceil() as i64]})));
                                    } else {
                                        st.hp = (st.hp + HEAL).min(gmax);
                                    }
                                }
                            }
                        }
                        said.push((vec![pid, id], json!({"t": "heal", "by": pid, "on": [id], "n": HEAL as i64})));
                    }
                }
            }
            foes.retain(|f| f.gone == 0 || tick < f.gone || f.post.is_some());
        }
        self.places.npcs = npcs;
        self.gate = Some(gate);
        for (ids, msg) in said {
            self.tell_seeing(&ids, &msg);
        }
        for (conn, foe, d) in blows {
            self.foe_blow(conn, foe, d);
        }
        for (conn, n) in heals {
            if let Some(p) = self.players.get_mut(&conn).filter(|p| p.down_until == 0) {
                p.hp = (p.hp + n).min(p.max as f32);
            }
        }
    }

    /// A raider's blow on a player (`d`: what it rolled; less than 0: it missed): dodged, or taken less the player's
    /// armour (fight.rs struck). Everyone who sees either is told; at no hit points left the player goes down.
    pub(super) fn foe_blow(&mut self, conn: u64, foe: u32, d: i64) {
        let Some(g) = self.gate.as_ref() else { return };
        let level = g.kind_of(foe).level;
        let (skill, from) = g.foes.iter().find(|f| f.id == foe).map(|f| (f.skill.clone(), Some(f.pos))).unwrap_or((g.rules.raider.skill.clone(), None));
        let Some(p) = self.players.get_mut(&conn).filter(|p| p.down_until == 0) else { return };
        let (how, dmg) = if d < 0 {
            ("miss", 0)
        } else {
            let (x, dodged) = fight::struck(&self.rules, &mut p.book, d as f64, level, self.dice.as_mut());
            p.learnt = true;
            p.max = self.rules.max_hp(&p.book);
            if dodged {
                ("dodge", 0)
            } else {
                p.blocked(from, x)
            }
        };
        let (pid, max) = (p.id, p.max);
        let hp = (p.hp - dmg as f32).max(0.0).ceil() as i64;
        self.tell_seeing(&[pid, foe], &json!({"t": "blow", "by": foe, "on": pid, "how": how, "dmg": dmg, "hp": hp, "max": max, "skill": skill}));
        if dmg > 0 {
            self.hurt(conn, dmg as f32);
        }
    }

    /// A player strikes a raider ({"t": "hit", "on": <its number>}): as a blow on a dummy it counts if the player is
    /// up, the raider within reach and before the player, and the last blow long enough ago. The raider goes for
    /// whoever struck it. Felled, it lies a moment and leaves the one who felled it material (the old game's loot:
    /// each thing by its own chance; only what is counted, not worn), told with the book anew.
    pub(super) fn hit_foe(&mut self, conn: u64, id: u32, hand: &str) {
        let Some(mut gate) = self.gate.take() else { return };
        let (said, own) = self.strike_foe(&mut gate, conn, id, hand);
        self.gate = Some(gate);
        for (ids, msg) in said {
            self.tell_seeing(&ids, &msg);
        }
        // what it left, after the blow that felled it
        if let Some(p) = self.players.get(&conn) {
            for msg in own {
                p.send_text(msg);
            }
        }
    }

    /// (what everyone who sees it is told, what the striker alone is told after that)
    #[allow(clippy::type_complexity)]
    fn strike_foe(&mut self, gate: &mut Gate, conn: u64, id: u32, hand: &str) -> (Vec<(Vec<u32>, Value)>, Vec<Value>) {
        let mut said = Vec::new();
        let mut own = Vec::new();
        let tick = self.tick;
        let k = gate.kind_of(id).clone();
        let Some(p) = self.players.get_mut(&conn) else { return (said, own) };
        let Some(f) = gate.foes.iter_mut().find(|f| f.id == id && f.gone == 0) else { return (said, own) };
        let Some(arm) = p.arm(&self.rules, hand, tick) else { return (said, own) };
        if (p.pos[0] - f.pos[0]).hypot(p.pos[2] - f.pos[2]) > fight::REACH || (p.pos[1] - f.pos[1]).abs() >= TALL || !fight::faces(p.pos, p.yaw, f.pos[0], f.pos[2]) {
            return (said, own);
        }
        p.swung(arm, tick);
        let boost = if tick < p.boost.1 { p.boost.0 as f64 } else { 1.0 };
        let mut b = fight::strike_hand(&self.rules, &mut p.book, arm.stat, k.def, k.level, 1.0, boost, self.dice.as_mut());
        if b.how == "hit" && k.evade > 0.0 && self.dice.roll() < k.evade {
            (b.how, b.dmg) = ("dodge", 0);
        }
        p.learnt = true;
        p.max = self.rules.max_hp(&p.book);
        self.foe_takes(gate, conn, id, b.how, b.dmg, arm.skill(&b.skill), Some(arm.wire), &mut said, &mut own);
        (said, own)
    }

    /// A raider takes a player's blow (a plain one, a rune's, a tick of poison): told to whoever sees either; at no
    /// hit points left it lies, and leaves the one who felled it material. What everyone is told goes to `said`,
    /// what the striker alone is told after that to `own`.
    #[allow(clippy::too_many_arguments, clippy::type_complexity)]
    pub(super) fn foe_takes(&mut self, gate: &mut Gate, conn: u64, id: u32, how: &str, dmg: i64, skill: &str, hand: Option<&str>, said: &mut Vec<(Vec<u32>, Value)>, own: &mut Vec<Value>) {
        let tick = self.tick;
        let k = gate.kind_of(id).clone();
        let Some(p) = self.players.get_mut(&conn) else { return };
        let Some(f) = gate.foes.iter_mut().find(|f| f.id == id && f.gone == 0) else { return };
        let is = f.is.clone();
        if dmg > 0 {
            f.hp = (f.hp - dmg as f32).max(0.0);
            f.aggro = Some(p.id);
        }
        let mut blow = json!({"t": "blow", "by": p.id, "on": f.id, "how": how, "dmg": dmg, "hp": f.hp.ceil() as i64, "max": k.hp.ceil() as i64, "skill": skill});
        if let Some(h) = hand {
            blow["hand"] = json!(h);
        }
        said.push((vec![p.id, f.id], blow));
        if f.hp > 0.0 {
            return;
        }
        f.gone = tick.wrapping_add(ticks(LIE)).max(1);
        (f.anim, f.changed) = (0, true);
        said.push((vec![f.id], json!({"t": "down", "id": f.id})));
        let mut got: Vec<Value> = Vec::new();
        for (item, chance) in &k.loot {
            if self.rules.material(item) != Some(true) {
                continue;
            }
            if self.dice.roll() < *chance {
                *p.book.mat.entry(item.clone()).or_insert(0) += 1;
                got.push(json!([item, 1]));
            }
        }
        // one of the mighty: the runes it leaves, each by its own chance, at the first rank (the only way runes come)
        if k.boss {
            for (rune, chance) in &k.runes {
                if self.rules.material(rune) != Some(false) {
                    continue;
                }
                if self.dice.roll() < *chance {
                    p.book.bag.push(crate::book::Entry(p.book.n, rune.clone(), json!({"rk": 1, "rx": 0})));
                    p.book.n += 1;
                    got.push(json!([rune, 1]));
                }
            }
        }
        // a raider felled (or one of a kind stationed somewhere): the quests that ask for it count it
        let mut counted = false;
        if let Some(q) = &self.quests {
            let (any, met) = q.note(&self.rules, &mut p.book, crate::quests::Ev::Kill(is.as_deref().unwrap_or("raider")));
            counted = any;
            own.extend(met.into_iter().map(|id| json!({"t": "quest", "id": id, "s": "ready"})));
        }
        if !got.is_empty() {
            own.push(json!({"t": "loot", "got": got}));
            (p.learnt, p.rec_at) = (false, tick);
            own.push(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
        } else if counted {
            p.learnt = true;
        }
    }

    /// what a rune needs to know of the raiders (world/spells.rs): their defence, level, and chance to dodge
    pub(super) fn foe_def(gate: &Gate, f: &Foe) -> (i64, f64, f64) {
        let k = gate.kind(f);
        (k.def, k.level, k.evade)
    }
}
