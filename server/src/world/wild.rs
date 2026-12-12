//! The creatures of the land (the old game's Greenwood, combat.js: its behaviour and numbers). Each area keeps its
//! number of beasts of a kind; one that was killed comes back after a while, of a maturity drawn by chance. A beast
//! wanders in its area; one that is aggressive goes for a player who comes close, any one for whoever struck it; too
//! far outside its area, or the player too far off, it gives up, goes home and is whole again (the leash). Felled by
//! a player it lies a moment, counts in that player's codex and leaves material.
//!
//! A creature goes round what is in its way (trees, rocks, water, the places' solids): straight where nothing is,
//! else by a way searched on a 0.5 m grid within 24 m of it (A*, a bounded number of cells a search, a few searches
//! a tick for all creatures together, the way kept until its goal moved 2 m). Where no way is found it gives up:
//! the chase (it goes home), going home (it stays), a spot to wander to (it stays).
//!
//! As in the old game a creature rests while nobody is near: beyond `sleep` (150 m) from every player it stands still and the
//! house does not think for it; an area nobody has come near yet has no creatures at all.

use super::*;
use crate::creatures::{Creatures, Kind, Maturity};

/// seconds a fallen creature lies before it is gone
const LIE: f32 = 2.0;
/// fighting a player it stops this far off to strike
const ARM: f32 = 2.1;
/// an aggressive one only goes for a player who is in its area or less than this outside it
const TRESPASS: f32 = 10.0;
/// a blow lands only within this of the other's feet, up or down
const TALL: f32 = 2.0;
/// it does not go into water: ground lower than this above the sea
const SHORE: f32 = 0.3;
/// giving up it runs home until it is this near its area's middle
const HOME_NEAR: f32 = 2.0;
/// wandering: seconds it stays before it goes to another spot of its area (lowest, and up to this much more)
const STAY: [f32; 2] = [3.0, 6.0];
/// (dev) a creature put before a player has this much land of its own
const OWN_R: f32 = 10.0;
/// a creature's room among trees and rocks (its radius, metres)
const ROOM: f32 = 0.3;
/// following a searched way it may brush things this much closer (the way's cells are free at ROOM)
const BRUSH: f32 = 0.05;
/// the search: its grid, how far from the creature it looks, the cells one search may open, searches a tick (all
/// creatures together), ticks between one creature's searches
const WAY_GRID: f32 = 0.5;
const WAY_FAR: f32 = 24.0;
const WAY_CELLS: usize = 1500;
pub(super) const WAYS_A_TICK: u32 = 2;
const WAY_EVERY: u32 = HZ / 2;
/// a way is searched anew when its goal moved this far; a straight way is looked at again after these ticks
const WAY_MOVED: f32 = 2.0;
const STRAIGHT_FOR: u32 = HZ / 4;
/// ids of creatures start here, above the raiders'
pub const BEAST_ID0: u32 = places::NPC_ID0 * 3;

pub struct Beast {
    pub id: u32,
    pub pos: [f32; 3],
    pub yaw: u16,
    pub anim: u8,
    /// it moved or turned this tick
    pub changed: bool,
    pub(super) kind: String,
    pub(super) mat: usize,
    /// the area it belongs to (none: put there by hand), its land's middle and reach
    area: Option<usize>,
    home: [f32; 2],
    r: f32,
    pub(super) hp: f32,
    pub(super) max: f32,
    /// the tick from which its next blow may fall
    blow_at: u32,
    /// the player it is after
    pub(super) aggro: Option<u32>,
    /// stunned: until this tick it neither moves nor strikes (a rune's blow, world/spells.rs)
    pub(super) stun_until: u32,
    /// it gave up: on its way home
    pub(super) evade: bool,
    /// fallen: it lies until this tick, then it is gone (0: it lives)
    pub(super) gone: u32,
    /// wandering: where to, and the tick from which it chooses anew
    goal: Option<[f32; 2]>,
    stay_until: u32,
    /// the way it follows (the next point last), the goal it was found or seen free for, until when the straight
    /// way counts as free, when it may search again, steps in a row that were stopped
    way: Vec<[f32; 2]>,
    way_to: [f32; 2],
    straight_until: u32,
    search_at: u32,
    stopped: u8,
}

/// what became of a tick's walk
#[derive(PartialEq, Clone, Copy, Debug)]
enum Went {
    Walks,
    /// it is as near as it wanted
    There,
    /// it stands this tick (its search waits its turn)
    Waits,
    /// no way
    Stuck,
}

#[derive(Default, Clone)]
struct AreaState {
    /// ticks at which one more comes
    due: Vec<u32>,
    started: bool,
}

pub struct Wild {
    rules: Creatures,
    pub beasts: Vec<Beast>,
    areas: Vec<AreaState>,
    /// how many came so far
    no: u32,
}

fn ticks(s: f32) -> u32 {
    (s * HZ as f32).ceil() as u32
}

impl Wild {
    fn name(k: &Kind, m: &Maturity) -> String {
        if m.name.is_empty() {
            k.name.clone()
        } else {
            format!("{} {}", m.name, k.name)
        }
    }

    /// what a newcomer is told of a creature
    pub fn spawn_text(&self, b: &Beast) -> Value {
        let (k, m) = (&self.rules.kinds[&b.kind], &self.rules.maturity[b.mat]);
        json!({"t": "spawn", "id": b.id, "kind": "beast", "beast": b.kind, "model": k.model, "name": Wild::name(k, m), "scale": (m.scale as f64 * 100.0).round() / 100.0,
            "hp": [b.hp.ceil() as i64, b.max.ceil() as i64], "down": b.gone != 0})
    }

    /// one more creature of a kind and maturity, standing at (x, z)
    #[allow(clippy::too_many_arguments)]
    fn make(&mut self, ground: &Ground, kind: &str, mat: usize, area: Option<usize>, home: [f32; 2], r: f32, x: f32, z: f32, yaw: u16) {
        let (k, m) = (&self.rules.kinds[kind], &self.rules.maturity[mat]);
        let max = (k.hp * m.hp).round().max(1.0);
        self.beasts.push(Beast {
            id: BEAST_ID0 + self.no % (1 << 20),
            pos: [x, ground.height(x, z), z],
            yaw,
            anim: 0,
            changed: true,
            kind: kind.to_string(),
            mat,
            area,
            home,
            r,
            hp: max,
            max,
            blow_at: 0,
            aggro: None,
            stun_until: 0,
            evade: false,
            gone: 0,
            goal: None,
            stay_until: 0,
            way: Vec::new(),
            way_to: [x, z],
            straight_until: 0,
            search_at: 0,
            stopped: 0,
        });
        self.no = self.no.wrapping_add(1);
    }
}

/// where creatures go: the places, the ground, what stands on the land
#[derive(Clone, Copy)]
struct Terrain<'a> {
    places: &'a Places,
    ground: &'a Ground,
    land: Option<&'a crate::land::Land>,
}

impl Terrain<'_> {
    /// may a creature stand at (x, z)? On the land, out of the water, in nothing solid (trees and rocks: `room` off).
    fn free(&self, x: f32, z: f32, room: f32) -> bool {
        self.ground.inside(x, z) && self.ground.height(x, z) >= self.ground.sea + SHORE && !self.places.is_inside(x, z) && !self.land.is_some_and(|l| l.hit(x, z, room))
    }

    /// the same for the search: the places by their grid of ways (as fast as the land's)
    fn free_cell(&self, x: f32, z: f32) -> bool {
        self.ground.inside(x, z) && self.ground.height(x, z) >= self.ground.sea + SHORE && self.places.cell_free(x, z) && !self.land.is_some_and(|l| l.hit(x, z, ROOM))
    }

    /// is the straight way from a toward b free for `len` metres? (looked at every 25 cm)
    fn straight(&self, a: [f32; 2], b: [f32; 2], len: f32) -> bool {
        let d = (b[0] - a[0]).hypot(b[1] - a[1]);
        if d < 0.01 || len <= 0.0 {
            return true;
        }
        let n = (len / 0.25).ceil().max(1.0) as usize;
        (1..=n).all(|i| {
            let t = len * i as f32 / n as f32 / d;
            self.free(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, ROOM)
        })
    }

    /// A way from a to within `keep` of b round everything, the next point last; where b cannot be reached (too far,
    /// walled off), to the nearest spot found, if that is at least a metre nearer than a. None: no way.
    fn way(&self, a: [f32; 2], b: [f32; 2], keep: f32) -> Option<Vec<[f32; 2]>> {
        use std::cmp::Reverse;
        use std::collections::BinaryHeap;
        let at = |c: (i32, i32)| [c.0 as f32 * WAY_GRID, c.1 as f32 * WAY_GRID];
        let start = ((a[0] / WAY_GRID).round() as i32, (a[1] / WAY_GRID).round() as i32);
        let near = keep.max(WAY_GRID * 0.75);
        let far = |c: (i32, i32)| {
            let p = at(c);
            (p[0] - b[0]).hypot(p[1] - b[1])
        };
        // each cell: (cost so far, the cell it was come to from, free)
        let mut seen: HashMap<(i32, i32), (f32, (i32, i32), bool)> = HashMap::new();
        let mut open: BinaryHeap<Reverse<(u32, (i32, i32))>> = BinaryHeap::new();
        seen.insert(start, (0.0, start, true));
        open.push(Reverse(((far(start) * 100.0) as u32, start)));
        let (mut best, mut best_far) = (start, far(start));
        let from_far = best_far;
        let mut goal = None;
        let mut opened = 0;
        while let Some(Reverse((_, c))) = open.pop() {
            let d = far(c);
            if d <= near {
                goal = Some(c);
                break;
            }
            if d < best_far {
                (best, best_far) = (c, d);
            }
            opened += 1;
            if opened > WAY_CELLS {
                break;
            }
            let g = seen[&c].0;
            let is_free = |seen: &mut HashMap<(i32, i32), (f32, (i32, i32), bool)>, n: (i32, i32)| match seen.get(&n) {
                Some(s) => s.2,
                None => {
                    let p = at(n);
                    let f = (p[0] - a[0]).hypot(p[1] - a[1]) <= WAY_FAR && self.free_cell(p[0], p[1]);
                    seen.insert(n, (f32::MAX, n, f));
                    f
                }
            };
            for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                let n = (c.0 + dx, c.1 + dz);
                if !is_free(&mut seen, n) {
                    continue;
                }
                // never across a corner
                if dx != 0 && dz != 0 && (!is_free(&mut seen, (c.0 + dx, c.1)) || !is_free(&mut seen, (c.0, c.1 + dz))) {
                    continue;
                }
                let cost = g + if dx != 0 && dz != 0 { WAY_GRID * 1.4142 } else { WAY_GRID };
                let e = seen.get_mut(&n).unwrap();
                if cost < e.0 {
                    (e.0, e.1) = (cost, c);
                    open.push(Reverse((((cost + far(n)) * 100.0) as u32, n)));
                }
            }
        }
        let end = match goal {
            Some(c) => c,
            None if best_far <= from_far - 1.0 => best,
            None => return None,
        };
        let mut way = Vec::new();
        let mut c = end;
        while c != start {
            way.push(at(c));
            c = seen[&c].1;
        }
        Some(way)
    }
}

/// One tick's walk straight toward `to` until it is `keep` from it. Whether it still walks: it stops where water or
/// something solid is in its way (one who stands in a tree that grew again may step out of it).
fn step(t: Terrain, b: &mut Beast, to: [f32; 2], speed: f32, keep: f32, room: f32) -> bool {
    let (dx, dz) = (to[0] - b.pos[0], to[1] - b.pos[2]);
    let d = dx.hypot(dz);
    if d > 0.01 {
        b.yaw = places::yaw_toward(b.pos, to[0], to[1]);
    }
    if d <= keep + 0.01 {
        return false;
    }
    let s = (speed / HZ as f32).min(d - keep);
    let (x, z) = (b.pos[0] + dx / d * s, b.pos[2] + dz / d * s);
    let room = if t.land.is_some_and(|l| l.hit(b.pos[0], b.pos[2], room)) { -10.0 } else { room };
    if !t.free(x, z, room) {
        return false;
    }
    b.pos = [x, t.ground.height(x, z), z];
    true
}

/// One tick's walk toward `to` until it is `keep` from it, round what is in the way. `searches`: how many ways may
/// still be searched this tick (by all creatures).
fn walk(t: Terrain, tick: u32, searches: &mut u32, b: &mut Beast, to: [f32; 2], speed: f32, keep: f32) -> Went {
    let here = [b.pos[0], b.pos[2]];
    let d = (to[0] - here[0]).hypot(to[1] - here[1]);
    if d <= keep + 0.01 {
        b.way.clear();
        if d > 0.01 {
            b.yaw = places::yaw_toward(b.pos, to[0], to[1]);
        }
        return Went::There;
    }
    if (to[0] - b.way_to[0]).hypot(to[1] - b.way_to[1]) > WAY_MOVED {
        b.way.clear();
        b.straight_until = 0;
    }
    if b.way.is_empty() && tick >= b.straight_until {
        if t.straight(here, to, (d - keep).min(WAY_FAR)) {
            (b.straight_until, b.way_to) = (tick + STRAIGHT_FOR, to);
        } else if tick < b.search_at || *searches == 0 {
            return Went::Waits;
        } else {
            *searches -= 1;
            b.search_at = tick + WAY_EVERY;
            match t.way(here, to, keep) {
                Some(way) if !way.is_empty() => (b.way, b.way_to) = (way, to),
                _ => return Went::Stuck,
            }
        }
    }
    let Some(&next) = b.way.last() else {
        // straight
        if !step(t, b, to, speed, keep, ROOM) {
            b.straight_until = 0;
            b.stopped += 1;
            if b.stopped > 4 {
                b.stopped = 0;
                return Went::Stuck;
            }
            return Went::Waits;
        }
        b.stopped = 0;
        return Went::Walks;
    };
    // along the way: a corner is cut where the point after the next is in plain sight
    let mut next = next;
    if b.way.len() >= 2 {
        let after = b.way[b.way.len() - 2];
        let far = (after[0] - here[0]).hypot(after[1] - here[1]);
        if far <= 6.0 && t.straight(here, after, far) {
            b.way.pop();
            next = after;
        }
    }
    if !step(t, b, next, speed, 0.0, BRUSH) {
        if (next[0] - here[0]).hypot(next[1] - here[1]) <= 0.02 {
            b.way.pop();
            return Went::Walks;
        }
        // something came into the way (a tree grew again): anew
        b.way.clear();
        b.straight_until = 0;
        b.stopped += 1;
        if b.stopped > 4 {
            b.stopped = 0;
            return Went::Stuck;
        }
        return Went::Waits;
    }
    b.stopped = 0;
    if (next[0] - b.pos[0]).hypot(next[1] - b.pos[2]) <= 0.02 {
        b.way.pop();
        if b.way.is_empty() {
            b.straight_until = 0;
        }
    }
    Went::Walks
}

impl World {
    /// The rules of the creatures (creatures.json), or none: then there are none.
    pub fn set_creatures(&mut self, c: Option<Creatures>) {
        self.wild = c.map(|rules| Wild { areas: vec![AreaState::default(); rules.areas.len()], rules, beasts: Vec::new(), no: 0 });
    }

    /// (dev) one creature of a kind 6 m before the player, of the maturity named (else drawn by chance)
    pub(super) fn beast_now(&mut self, conn: u64, kind: &str, mat: Option<usize>) {
        let Some(p) = self.players.get(&conn) else { return };
        let Some(mut wild) = self.wild.take() else { return };
        if wild.rules.kinds.contains_key(kind) {
            let a = p.yaw as f32 / proto::TURN;
            let (x, z) = (p.pos[0] - a.sin() * 6.0, p.pos[2] - a.cos() * 6.0);
            let mat = mat.filter(|m| *m < wild.rules.maturity.len()).unwrap_or_else(|| wild.rules.draw(self.dice.roll()));
            let yaw = places::yaw_toward([x, 0.0, z], p.pos[0], p.pos[2]);
            wild.make(&self.ground, kind, mat, None, [x, z], OWN_R, x, z, yaw);
        }
        self.wild = Some(wild);
    }

    /// One tick of the creatures.
    pub(super) fn wild_tick(&mut self) {
        let Some(mut wild) = self.wild.take() else { return };
        let tick = self.tick;
        struct Pl {
            conn: u64,
            id: u32,
            pos: [f32; 3],
            up: bool,
        }
        let pls: Vec<Pl> = self.players.values().map(|p| Pl { conn: p.conn, id: p.id, pos: p.pos, up: p.down_until == 0 }).collect();
        let (sleep, chase, haste) = (wild.rules.sleep, wild.rules.chase, wild.rules.home);
        let terrain = Terrain { places: &self.places, ground: &self.ground, land: self.land.as_ref() };
        let mut searches = WAYS_A_TICK;
        // a creature's blows on players: who, by which creature, the roll (less than 0: it missed), its level
        let mut blows: Vec<(u64, u32, i64, f64)> = Vec::new();

        // the areas someone is near keep their number: a dead one comes back after its kind's while
        for i in 0..wild.rules.areas.len() {
            let a = wild.rules.areas[i].clone();
            if !pls.iter().any(|p| (p.pos[0] - a.at[0]).hypot(p.pos[2] - a.at[1]) <= sleep + a.r) {
                continue;
            }
            let have = wild.beasts.iter().filter(|b| b.area == Some(i)).count();
            let respawn = wild.rules.kinds[&a.kind].respawn;
            while have + wild.areas[i].due.len() < a.n {
                let at = if wild.areas[i].started { tick.wrapping_add(ticks(respawn)) } else { tick };
                wild.areas[i].due.push(at);
            }
            wild.areas[i].started = true;
            let now = wild.areas[i].due.iter().filter(|t| **t <= tick).count();
            wild.areas[i].due.retain(|t| *t > tick);
            for _ in 0..now {
                // a spot of its own in the area: on land, in nothing solid (a few tries; else it comes a second later)
                let spot = (0..8).find_map(|_| {
                    let (ang, far) = (self.dice.roll() as f32 * std::f32::consts::TAU, (self.dice.roll() as f32).sqrt() * a.r);
                    let (x, z) = (a.at[0] + ang.sin() * far, a.at[1] + ang.cos() * far);
                    terrain.free(x, z, ROOM).then_some((x, z))
                });
                let Some((x, z)) = spot else {
                    wild.areas[i].due.push(tick + HZ);
                    continue;
                };
                let mat = wild.rules.draw(self.dice.roll());
                let yaw = (self.dice.roll() * 65536.0) as u32 as u16;
                wild.make(&self.ground, &a.kind, mat, Some(i), a.at, a.r, x, z, yaw);
            }
        }

        let Wild { rules, beasts, .. } = &mut wild;
        for b in beasts.iter_mut() {
            if b.gone != 0 {
                continue;
            }
            let before = (b.pos, b.yaw, b.anim);
            // asleep: nobody within `sleep` of it (east-west and north-south, as the old game counted)
            if !pls.iter().any(|p| (p.pos[0] - b.pos[0]).abs() < sleep && (p.pos[2] - b.pos[2]).abs() < sleep) {
                b.anim = 0;
                b.changed |= before.2 != 0;
                continue;
            }
            if tick < b.stun_until {
                // stunned: it stands and does nothing
                b.anim = 0;
                b.changed |= before.2 != 0;
                continue;
            }
            let (k, m) = (&rules.kinds[&b.kind], &rules.maturity[b.mat]);
            let far = |b: &Beast, p: &Pl| (p.pos[0] - b.pos[0]).hypot(p.pos[2] - b.pos[2]);
            let outside = |b: &Beast, x: f32, z: f32| ((x - b.home[0]).hypot(z - b.home[1]) - b.r).max(0.0);
            // the one it is after: still there, near enough, and it not too far out of its land
            let mut tgt: Option<usize> = None;
            if let Some(a) = b.aggro {
                tgt = pls.iter().position(|p| p.id == a && p.up && far(b, p) <= chase);
                if tgt.is_none() || outside(b, b.pos[0], b.pos[2]) > k.leash {
                    (b.aggro, b.evade, tgt) = (None, true, None);
                }
            }
            if tgt.is_none() && !b.evade && k.aggro > 0.0 {
                tgt = (0..pls.len())
                    .filter(|&j| pls[j].up && far(b, &pls[j]) < k.aggro && outside(b, pls[j].pos[0], pls[j].pos[2]) < TRESPASS)
                    .min_by(|&x, &y| far(b, &pls[x]).total_cmp(&far(b, &pls[y])));
                b.aggro = tgt.map(|j| pls[j].id);
            }
            if b.evade {
                // home, and whole again
                b.hp = b.max;
                let home = b.home;
                match walk(terrain, tick, &mut searches, b, home, k.runs() * haste, HOME_NEAR) {
                    Went::Walks => b.anim = 2,
                    Went::Waits => b.anim = 0,
                    Went::There | Went::Stuck => (b.evade, b.anim, b.goal, b.stay_until) = (false, 0, None, tick + ticks(STAY[0])),
                }
            } else if let Some(j) = tgt {
                let p = &pls[j];
                let went = walk(terrain, tick, &mut searches, b, [p.pos[0], p.pos[2]], k.runs(), ARM.max(k.reach * 0.85));
                let reaches = far(b, p) <= ARM.max(k.reach) + 0.3 && (p.pos[1] - b.pos[1]).abs() < TALL;
                if went == Went::Walks {
                    b.anim = 2;
                } else if went == Went::Stuck && !reaches {
                    // no way to the player: it gives up, goes home and is whole again
                    (b.aggro, b.evade, b.anim) = (None, true, 0);
                } else {
                    b.anim = 0;
                    if went != Went::Waits && tick >= b.blow_at && reaches {
                        b.blow_at = tick + ticks(k.swing);
                        let lands = k.hit >= 1.0 || self.dice.roll() < k.hit;
                        let d = if lands {
                            let roll = k.dmg[0] + (self.dice.roll() * (k.dmg[1] - k.dmg[0] + 1) as f64).floor() as i64;
                            ((roll as f32 * m.dmg).round() as i64).max(1)
                        } else {
                            -1
                        };
                        blows.push((p.conn, b.id, d, (k.level + m.level).max(0.0)));
                    }
                }
            } else {
                // wandering: now and then to another spot of its land, at its walk
                if tick >= b.stay_until {
                    b.stay_until = tick + ticks(STAY[0] + STAY[1] * self.dice.roll() as f32);
                    let (ang, far) = (self.dice.roll() as f32 * std::f32::consts::TAU, (self.dice.roll() as f32).sqrt() * b.r);
                    let g = [b.home[0] + ang.sin() * far, b.home[1] + ang.cos() * far];
                    // (a spot in the water or in a rock is no goal)
                    b.goal = terrain.free(g[0], g[1], ROOM).then_some(g);
                }
                let went = match b.goal {
                    Some(g) => walk(terrain, tick, &mut searches, b, g, k.speed, 0.3),
                    None => Went::There,
                };
                if went == Went::There || went == Went::Stuck {
                    b.goal = None;
                }
                b.anim = if went == Went::Walks { 1 } else { 0 };
            }
            if before != (b.pos, b.yaw, b.anim) {
                b.changed = true;
            }
        }
        beasts.retain(|b| b.gone == 0 || tick < b.gone);
        self.wild = Some(wild);
        for (conn, by, d, level) in blows {
            self.beast_blow(conn, by, d, level);
        }
    }

    /// A creature's blow on a player (`d`: what it rolled; less than 0: it missed): dodged, or taken less the player's
    /// armour (fight.rs struck). Everyone who sees either is told; at no hit points left the player goes down.
    fn beast_blow(&mut self, conn: u64, by: u32, d: i64, level: f64) {
        let from = self.wild.as_ref().and_then(|w| w.beasts.iter().find(|b| b.id == by)).map(|b| b.pos);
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
        self.tell_seeing(&[pid, by], &json!({"t": "blow", "by": by, "on": pid, "how": how, "dmg": dmg, "hp": hp, "max": max, "skill": "bite"}));
        if dmg > 0 {
            self.hurt(conn, dmg as f32);
        }
    }

    /// A player strikes a creature ({"t": "hit", "on": <its number>}): it counts if the player is up, the creature
    /// within reach and before the player, and the last blow long enough ago. The creature goes for whoever struck
    /// it. Felled, it lies a moment, counts in the codex of the one who felled it and leaves that one material (each
    /// thing by its own chance), told with the book anew.
    pub(super) fn hit_beast(&mut self, conn: u64, id: u32, hand: &str) {
        let Some(mut wild) = self.wild.take() else { return };
        let (said, own) = self.strike_beast(&mut wild, conn, id, hand);
        self.wild = Some(wild);
        for (ids, msg) in said {
            self.tell_seeing(&ids, &msg);
        }
        if let Some(p) = self.players.get(&conn) {
            for msg in own {
                p.send_text(msg);
            }
        }
    }

    #[allow(clippy::type_complexity)]
    fn strike_beast(&mut self, wild: &mut Wild, conn: u64, id: u32, hand: &str) -> (Vec<(Vec<u32>, Value)>, Vec<Value>) {
        let mut said = Vec::new();
        let mut own = Vec::new();
        let tick = self.tick;
        let Some(p) = self.players.get_mut(&conn) else { return (said, own) };
        let Some(b) = wild.beasts.iter_mut().find(|b| b.id == id && b.gone == 0) else { return (said, own) };
        let (k, m) = (&wild.rules.kinds[&b.kind], &wild.rules.maturity[b.mat]);
        let Some(arm) = p.arm(&self.rules, hand, tick) else { return (said, own) };
        if (p.pos[0] - b.pos[0]).hypot(p.pos[2] - b.pos[2]) > fight::REACH || (p.pos[1] - b.pos[1]).abs() >= TALL || !fight::faces(p.pos, p.yaw, b.pos[0], b.pos[2]) {
            return (said, own);
        }
        p.swung(arm, tick);
        let boost = if tick < p.boost.1 { p.boost.0 as f64 } else { 1.0 };
        let mut blow = fight::strike_hand(&self.rules, &mut p.book, arm.stat, k.def, (k.level + m.level).max(0.0), 1.0, boost, self.dice.as_mut());
        if blow.how == "hit" && k.evade > 0.0 && self.dice.roll() < k.evade {
            (blow.how, blow.dmg) = ("dodge", 0);
        }
        p.learnt = true;
        p.max = self.rules.max_hp(&p.book);
        self.beast_takes(wild, conn, id, blow.how, blow.dmg, arm.skill(&blow.skill), Some(arm.wire), &mut said, &mut own);
        (said, own)
    }

    /// what a rune needs to know of a creature (world/spells.rs): its defence, level, chance to dodge, and size
    pub(super) fn beast_def(wild: &Wild, b: &Beast) -> (i64, f64, f64, f32) {
        let (k, m) = (&wild.rules.kinds[&b.kind], &wild.rules.maturity[b.mat]);
        (k.def, (k.level + m.level).max(0.0), k.evade as f64, m.scale)
    }

    /// A creature takes a player's blow (a plain one, a rune's, a tick of poison): told to whoever sees either; at no
    /// hit points left it lies, counts in the codex of the one who felled it and leaves material.
    #[allow(clippy::too_many_arguments, clippy::type_complexity)]
    pub(super) fn beast_takes(&mut self, wild: &mut Wild, conn: u64, id: u32, how: &str, dmg: i64, skill: &str, hand: Option<&str>, said: &mut Vec<(Vec<u32>, Value)>, own: &mut Vec<Value>) {
        let tick = self.tick;
        let Some(p) = self.players.get_mut(&conn) else { return };
        let Some(b) = wild.beasts.iter_mut().find(|b| b.id == id && b.gone == 0) else { return };
        let k = &wild.rules.kinds[&b.kind];
        if dmg > 0 {
            b.hp = (b.hp - dmg as f32).max(0.0);
            (b.aggro, b.evade) = (Some(p.id), false);
        }
        let mut blow = json!({"t": "blow", "by": p.id, "on": b.id, "how": how, "dmg": dmg, "hp": b.hp.ceil() as i64, "max": b.max.ceil() as i64, "skill": skill});
        if let Some(h) = hand {
            blow["hand"] = json!(h);
        }
        said.push((vec![p.id, b.id], blow));
        if b.hp > 0.0 {
            return;
        }
        b.gone = tick.wrapping_add(ticks(LIE)).max(1);
        (b.anim, b.changed) = (0, true);
        said.push((vec![b.id], json!({"t": "down", "id": b.id})));
        // one more of its kind in the codex
        p.book.cx.entry(b.kind.clone()).or_insert([0, 0])[0] += 1;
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
        if !got.is_empty() {
            own.push(json!({"t": "loot", "got": got}));
        }
        // the quests that ask for its kind count it
        if let Some(q) = &self.quests {
            let (_, met) = q.note(&self.rules, &mut p.book, crate::quests::Ev::Kill(&b.kind));
            own.extend(met.into_iter().map(|id| json!({"t": "quest", "id": id, "s": "ready"})));
        }
        (p.learnt, p.rec_at) = (false, tick);
        own.push(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
    }

    /// The player takes the next codex reward of a kind that waits ({"t": "codex", "kind", "skill"}): the rank must be
    /// reached and not taken yet, the skill one the codex allows. Its points go to that skill; the book is told anew,
    /// or why not.
    pub(super) fn codex(&mut self, conn: u64, kind: &str, skill: &str) {
        let Some(p) = self.players.get_mut(&conn) else { return };
        let Some((cx, own)) = self.wild.as_ref().and_then(|w| Some((w.rules.codex.as_ref()?, w.rules.kinds.get(kind).map(|k| &k.codex)))) else {
            p.send_text(json!({"t": "no", "why": "there is no codex here"}));
            return;
        };
        // the skills this kind teaches, if it names any; else any the codex allows
        let allowed = own.filter(|o| !o.is_empty()).unwrap_or(&cx.skills);
        let [kills, taken] = p.book.cx.get(kind).copied().unwrap_or([0, 0]);
        let why = if taken >= cx.reached(kills) {
            Some("no codex reward is waiting there")
        } else if !allowed.iter().any(|s| s == skill) {
            Some("that skill is not taught by this creature")
        } else {
            None
        };
        if let Some(why) = why {
            p.send_text(json!({"t": "no", "why": why}));
            return;
        }
        self.rules.add_points(&mut p.book, skill, cx.points(taken));
        p.book.cx.insert(kind.to_string(), [kills, taken + 1]);
        p.max = self.rules.max_hp(&p.book);
        (p.learnt, p.rec_at) = (false, self.tick);
        p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
        let (key, tag, saved) = (p.key.clone(), p.tag.clone(), p.saved());
        self.store.save(&key, &tag, saved);
    }
}
