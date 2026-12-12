//! The places of the content modules (content/<module>/places/*.json): what nobody walks through (the baked solids),
//! the house doors (open or shut, the same for everyone; a shut door is solid), where a new traveller first stands
//! (the baked spawn), who lives there (the villagers), where things lie about (the stores, things.rs) and where one
//! can sit (the seats). The client draws the same files; the house decides with them.

use crate::ground::Ground;
use crate::pace::Heights;
use crate::proto;
use crate::things::{self, Things};
use serde::Deserialize;
use std::path::Path;

/// a box on the ground, turned about y as three.js turns it: centre x/z, half size x/z, turn (degrees), height
#[derive(Clone, Copy)]
pub struct Solid {
    cx: f32,
    cz: f32,
    hx: f32,
    hz: f32,
    c: f32,
    s: f32,
}

pub struct Npc {
    pub id: u32,
    pub name: String,
    /// the baked figure (content/<module>/people/<figure>.glb)
    pub figure: String,
    pub pos: [f32; 3],
    pub yaw: u16,
    pub home_yaw: u16,
    pub turns: bool,
    pub lines: Vec<String>,
    /// its day: what it does from which hour on (sorted by hour; never empty)
    pub day: Vec<Stage>,
    /// the stage it is in (usize::MAX before the first tick)
    pub stage: usize,
    /// where it still has to go, in order
    pub route: std::collections::VecDeque<[f32; 2]>,
    pub moving: bool,
    /// it stands still until this tick (someone speaks to it)
    pub pause_until: u32,
    /// what the snapshot says of it: bits 0-1 how it moves (0 stands, 1 walks, 2 runs), bit 2 it talks (TALKS),
    /// bits 4-7 what it does (ACT_*)
    pub anim: u8,
    /// the doors it opened on its way and shuts behind it (indices into Places::doors)
    pub opened: Vec<usize>,
    /// the end of its route lies inside something (a bed, a seat): from the last free spot it is there in one step
    pub hop: Option<[f32; 2]>,
    /// it is getting up until this tick (0: it is not)
    pub rise: u32,
    /// ... from a seat (not from its bed): once up it stands before the seat
    pub from_seat: bool,
    /// how fast its body walks (pace.rs): its stages' speeds are times this
    pub pace: f32,
    /// what its stage still does to a store: the tick it happens at (0: not there yet), the store, +1 or -1
    pub op: Option<(u32, usize, i32)>,
    /// the stage whose store was already dealt with (the day was played up to it)
    pub op_done: Option<usize>,
    /// its anim (without the talking) as last seen, and the tick it became that: for a newcomer's "since"
    pub anim_seen: u8,
    pub anim_tick: u32,
    /// what it is at the gate: ROLE_GUARD, ROLE_PRIEST, or 0 (a villager like any other)
    pub role: u8,
    /// the priest's blessing, where the place gives it
    pub ae: Option<Ae>,
    /// it fights (or lies struck down): the gate fight moves it, its day waits (world/gate.rs)
    pub fight: bool,
}

pub const ROLE_GUARD: u8 = 1;
pub const ROLE_PRIEST: u8 = 2;

/// how far before a seat one stands (where the feet are while sitting; metres), where no place file says it
/// ("clips": {"sit_ahead": m}, the clips' own measure)
const SIT_AHEAD: f32 = 0.42;
/// seconds a villager takes to get up from a seat where no place file gives the clip's length ("clips")
const STAND_UP: f32 = 2.0;

/// the point `ahead` before a seat at `at` whose sitter looks along `yaw` (radians, atan2(dx, dz))
pub fn seat_front(at: [f32; 2], yaw: f32, ahead: f32) -> [f32; 2] {
    [at[0] + yaw.sin() * ahead, at[1] + yaw.cos() * ahead]
}

/// what a villager does where it stays
pub const ACT_STAND: u8 = 0;
pub const ACT_GUARD: u8 = 1;
pub const ACT_SIT: u8 = 2;
pub const ACT_CHOP: u8 = 3;
pub const ACT_FORGE: u8 = 4;
pub const ACT_COOK: u8 = 5;
pub const ACT_SLEEP: u8 = 6;
pub const ACT_EAT: u8 = 7;
pub const ACT_GIVE: u8 = 8;
/// not for staying: what the snapshot says of one who carries something on its way (the basket)
pub const ACT_CARRY: u8 = 9;
/// not for staying: one who gets up from its bed (a moment before it leaves it)
pub const ACT_RISE: u8 = 10;
/// not for staying: on its way with a bucket, with an armful of logs
pub const ACT_BUCKET: u8 = 11;
pub const ACT_WOOD: u8 = 12;
/// at the well's crank; setting down what it carried; taking up what it will carry
pub const ACT_DRAW: u8 = 13;
pub const ACT_PUT: u8 = 14;
pub const ACT_LIFT: u8 = 15;
/// the bit of the snapshot's anim that says: it talks (to whoever is with it); with ACT_LIFT: what it takes up is
/// a bucket, not logs ("do": "lift_bucket")
pub const TALKS: u8 = 4;

/// a part of a villager's day (content: "day": [{"from": hour, "at": [x, z], "via": [[x, z] ...], "face": [x, z],
/// "do": "stand" | "guard" | "sit" | "chop" | "forge" | "cook" | "sleep" | "eat" | "give" | "draw" | "put" | "lift" | "lift_bucket",
/// "lift": metres, "round": [[x, z] ...], "speed": m/s, "carry": true | "basket" | "bucket" | "wood",
/// "talk": true, "store": "<store id>"}]). Without "via" it finds its own way (Places::way). A "sit" is reached by
/// the point before the seat (seat_front); "put" adds one to its "store", "lift" / "lift_bucket" take one from it.
pub struct Stage {
    pub from: f32,
    /// where it stays (after going there by `via`)
    pub at: [f32; 2],
    pub via: Vec<[f32; 2]>,
    /// which way it looks there
    pub yaw: u16,
    pub act: u8,
    /// how far above the ground it is there (a seat higher than the clip's)
    pub lift: f32,
    /// a round it goes again and again instead of staying anywhere
    pub round: Vec<[f32; 2]>,
    pub speed: f32,
    /// what it carries on the way there (0: nothing, else ACT_CARRY, ACT_BUCKET or ACT_WOOD)
    pub carry: u8,
    /// it talks while it is there
    pub talk: bool,
    /// the store it sets something down in or takes something up from there (index into Things::stores), and
    /// which of the two (+1, -1)
    pub store: Option<(usize, i32)>,
}

impl Stage {
    /// where it stands before it sits down here (`ahead`: Places::sit_ahead)
    pub fn front(&self, ahead: f32) -> [f32; 2] {
        seat_front(self.at, self.yaw as f32 / proto::TURN, ahead)
    }
}

/// "carry" in a day: true (the basket) or what is carried
#[derive(Deserialize)]
#[serde(untagged)]
enum CarryFile {
    Flag(bool),
    Kind(String),
}

#[derive(Deserialize)]
struct StageFile {
    #[serde(default)]
    from: f32,
    #[serde(default)]
    at: Option<[f32; 2]>,
    #[serde(default)]
    via: Vec<[f32; 2]>,
    #[serde(default)]
    face: Option<[f32; 2]>,
    #[serde(default, rename = "do")]
    act: String,
    #[serde(default)]
    lift: f32,
    #[serde(default)]
    round: Vec<[f32; 2]>,
    #[serde(default)]
    speed: Option<f32>,
    #[serde(default)]
    carry: Option<CarryFile>,
    #[serde(default)]
    talk: bool,
    #[serde(default)]
    store: Option<String>,
}

/// a villager's body as its place describes it; the house only needs what its pace comes from
#[derive(Deserialize)]
struct BodyFile {
    #[serde(default)]
    gender: Option<f32>,
    #[serde(default)]
    height: Option<f32>,
}

#[derive(Deserialize)]
struct NpcFile {
    #[serde(default)]
    id: String,
    name: String,
    pos: [f32; 2],
    #[serde(default, rename = "lookAt")]
    look_at: Option<[f32; 2]>,
    #[serde(default)]
    face: Option<[f32; 2]>,
    #[serde(default, rename = "talkTurn")]
    talk_turn: bool,
    #[serde(default)]
    lines: Vec<String>,
    #[serde(default)]
    day: Vec<StageFile>,
    #[serde(default)]
    body: Option<BodyFile>,
    /// the priest's blessing of the gate (the old game's numbers, kept in the place file)
    #[serde(default)]
    ae: Option<Ae>,
}

/// The blessing of the gate: with at least `min` raiders within `radius` of him the priest calls it down, every
/// `every` seconds at most: friends there are healed by `heal`, raiders burn for `dmg`.
#[derive(Deserialize, Clone, Copy)]
pub struct Ae {
    pub radius: f32,
    pub min: usize,
    pub every: f32,
    pub heal: f32,
    pub dmg: f32,
}

/// where raiders come from and what they make for ({from: [[x, z]], front: [x, z]})
#[derive(Deserialize)]
struct RaidFile {
    from: Vec<[f32; 2]>,
    front: [f32; 2],
}

#[derive(Deserialize)]
struct BenchFile {
    id: String,
    kind: String,
    at: [f32; 2],
}

#[derive(Deserialize)]
struct DummyFile {
    id: String,
    at: [f32; 2],
}

#[derive(Deserialize)]
struct SeatFile {
    id: String,
    at: [f32; 2],
    #[serde(default)]
    yaw: f32,
    #[serde(default)]
    lift: f32,
    #[serde(default)]
    open: bool,
}

/// a place to sit: where the sitter is, which way it looks (radians, a villager's yaw: atan2(dx, dz)), how far above
/// the ground it sits, and whether players may sit there
pub struct Seat {
    pub id: String,
    pub at: [f32; 2],
    pub yaw: f32,
    pub lift: f32,
    pub open: bool,
}

impl Seat {
    pub fn front(&self, ahead: f32) -> [f32; 2] {
        seat_front(self.at, self.yaw, ahead)
    }
}

/// of the clips what the house needs: how long getting up from a seat takes (seconds), how far before the seat
/// the figure stands then (metres)
#[derive(Deserialize)]
struct ClipsFile {
    #[serde(default)]
    stand_up: Option<f32>,
    #[serde(default)]
    sit_ahead: Option<f32>,
}

#[derive(Deserialize)]
struct DoorFile {
    id: String,
    at: [f32; 2],
    solid: [f32; 6],
}

/// a house door: where one stands to open it, the box it fills when shut
pub struct Door {
    pub id: String,
    pub at: [f32; 2],
    solid: Solid,
    pub open: bool,
}

/// something one switches on and off (candles): where one stands to reach it
#[derive(Deserialize)]
struct SwitchFile {
    id: String,
    at: [f32; 2],
}

pub struct Switch {
    pub id: String,
    pub at: [f32; 2],
    pub on: bool,
}

#[derive(Deserialize)]
struct PlaceFile {
    #[serde(default)]
    origin: [f32; 2],
    #[serde(default)]
    solids: Vec<[f32; 6]>,
    #[serde(default)]
    doors: Vec<DoorFile>,
    #[serde(default)]
    switches: Vec<SwitchFile>,
    #[serde(default)]
    spawn: Option<[f32; 3]>,
    #[serde(default)]
    npcs: Vec<NpcFile>,
    #[serde(default)]
    guards: Vec<NpcFile>,
    /// the priest: a villager like the others (once he healed the guards at the gate)
    #[serde(default)]
    priest: Option<NpcFile>,
    #[serde(default)]
    stores: Vec<things::StoreFile>,
    #[serde(default)]
    seats: Vec<SeatFile>,
    /// practice dummies: things one may strike ({id, at, yaw})
    #[serde(default)]
    dummies: Vec<DummyFile>,
    /// benches things are made at ({id, kind: the station, at})
    #[serde(default)]
    benches: Vec<BenchFile>,
    #[serde(default)]
    clips: Option<ClipsFile>,
    /// the gate fight: where raiders appear and the point before the main gate they make for
    #[serde(default)]
    raid: Option<RaidFile>,
}

/// ids of villagers start here, far above any player id
pub const NPC_ID0: u32 = 1 << 24;
/// the player's radius for the house: a little less than the client's 0.32 m, so prediction never gets corrected
const BODY: f32 = 0.24;

pub fn yaw_toward(from: [f32; 3], to_x: f32, to_z: f32) -> u16 {
    // as the client turns figures: atan2(dx, dz)
    let a = (to_x - from[0]).atan2(to_z - from[2]);
    ((a * proto::TURN).rem_euclid(65536.0)) as u16
}

pub struct Places {
    solids: Vec<Solid>,
    /// where a villager can walk, for finding ways: cells of WAY_CELL from (x0, z0), `w` in a row; true = free
    /// (doors count as free: a villager opens them)
    free: Vec<bool>,
    x0: f32,
    z0: f32,
    w: usize,
    pub doors: Vec<Door>,
    pub switches: Vec<Switch>,
    /// where a new traveller first stands: x, z, yaw (radians); the first place that names one
    pub spawn: Option<[f32; 3]>,
    pub npcs: Vec<Npc>,
    /// what lies about (wood, buckets) in the places' stores
    pub things: Things,
    pub seats: Vec<Seat>,
    /// practice dummies: (id, x, z)
    pub dummies: Vec<(String, f32, f32)>,
    /// benches things are made at: (id, kind, x, z)
    pub benches: Vec<(String, String, f32, f32)>,
    /// the gate fight: the points raiders appear at, and the point before the main gate they make for
    pub raid: Option<(Vec<[f32; 2]>, [f32; 2])>,
    /// seconds it takes to get up from a seat (the clip's length)
    pub stand_up: f32,
    /// how far before a seat one stands (metres)
    pub sit_ahead: f32,
}

/// the grid villagers find their ways on (metres), how far round the solids it reaches, a villager's radius on it
const WAY_CELL: f32 = 0.25;
const WAY_RIM: f32 = 12.0;
const WAY_BODY: f32 = 0.3;

/// how near one must stand to a door to open or shut it (metres)
pub const DOOR_REACH: f32 = 2.6;

impl Solid {
    /// does a body of radius `r` at (x, z) touch the box?
    fn hit(&self, x: f32, z: f32, r: f32) -> bool {
        let (dx, dz) = (x - self.cx, z - self.cz);
        let (lx, lz) = (dx * self.c - dz * self.s, dx * self.s + dz * self.c); // into the box's frame
        let (ex, ez) = (lx.abs() - self.hx, lz.abs() - self.hz);
        let (ox, oz) = (ex.max(0.0), ez.max(0.0));
        ox * ox + oz * oz < r * r
    }
}

fn solid_of([cx, cz, hx, hz, deg, _h]: [f32; 6], ox: f32, oz: f32) -> Solid {
    let a = deg.to_radians();
    Solid { cx: cx + ox, cz: cz + oz, hx, hz, c: a.cos(), s: a.sin() }
}

impl Places {
    pub fn load(content: &Path, ground: &Ground, heights: &Heights) -> Places {
        let mut files: Vec<_> = std::fs::read_dir(content)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|m| std::fs::read_dir(m.path().join("places")).ok())
            .flatten()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|e| e == "json"))
            .collect();
        files.sort();
        let mut out = Places::empty();
        for f in files {
            match std::fs::read(&f).map_err(|e| e.to_string()).and_then(|b| out.add(&b, ground, heights)) {
                Ok(()) => {}
                Err(e) => eprintln!("place {}: {e}", f.display()),
            }
        }
        out.grid();
        eprintln!(
            "places: {} solids, {} doors, {} villagers, {} stores, {} seats",
            out.solids.len(),
            out.doors.len(),
            out.npcs.len(),
            out.things.stores.len(),
            out.seats.len()
        );
        out
    }

    fn empty() -> Places {
        Places {
            solids: Vec::new(),
            free: Vec::new(),
            x0: 0.0,
            z0: 0.0,
            w: 0,
            doors: Vec::new(),
            switches: Vec::new(),
            spawn: None,
            npcs: Vec::new(),
            things: Things::default(),
            seats: Vec::new(),
            dummies: Vec::new(),
            benches: Vec::new(),
            raid: None,
            stand_up: STAND_UP,
            sit_ahead: SIT_AHEAD,
        }
    }

    /// the places of these files' texts (as `load` reads them from the content modules)
    #[cfg(test)]
    pub fn of(files: &[&str], ground: &Ground, heights: &Heights) -> Places {
        let mut out = Places::empty();
        for f in files {
            out.add(f.as_bytes(), ground, heights).expect("a place file");
        }
        out.grid();
        out
    }

    /// one place file more
    fn add(&mut self, file: &[u8], ground: &Ground, heights: &Heights) -> Result<(), String> {
        let out = self;
        let p: PlaceFile = serde_json::from_slice(file).map_err(|e| e.to_string())?;
        {
            let [ox, oz] = p.origin;
            // (the stores first: the villagers' days name them)
            for s in p.stores {
                let (x, z) = (s.at[0] + ox, s.at[1] + oz);
                out.things.add_store(s, [x, ground.height(x, z), z]);
            }
            for d in p.dummies {
                out.dummies.push((d.id, d.at[0] + ox, d.at[1] + oz));
            }
            for b in p.benches {
                out.benches.push((b.id, b.kind, b.at[0] + ox, b.at[1] + oz));
            }
            for s in p.seats {
                out.seats.push(Seat { id: s.id, at: [s.at[0] + ox, s.at[1] + oz], yaw: s.yaw, lift: s.lift, open: s.open });
            }
            if let Some(s) = p.clips.as_ref().and_then(|c| c.stand_up).filter(|s| s.is_finite() && *s > 0.0) {
                out.stand_up = s.min(10.0);
            }
            if let Some(a) = p.clips.as_ref().and_then(|c| c.sit_ahead).filter(|a| a.is_finite() && *a >= 0.0) {
                out.sit_ahead = a.min(1.0);
            }
            for s in p.solids {
                out.solids.push(solid_of(s, ox, oz));
            }
            for d in p.doors {
                out.doors.push(Door { id: d.id, at: [d.at[0] + ox, d.at[1] + oz], solid: solid_of(d.solid, ox, oz), open: false });
            }
            for s in p.switches {
                out.switches.push(Switch { id: s.id, at: [s.at[0] + ox, s.at[1] + oz], on: true });
            }
            if let (None, Some([x, z, yaw])) = (out.spawn, p.spawn) {
                out.spawn = Some([x + ox, z + oz, yaw]);
            }
            if let Some(r) = p.raid.filter(|r| !r.from.is_empty() && out.raid.is_none()) {
                out.raid = Some((r.from.iter().map(|[x, z]| [x + ox, z + oz]).collect(), [r.front[0] + ox, r.front[1] + oz]));
            }
            let all = p.npcs.into_iter().map(|n| (0, n)).chain(p.guards.into_iter().map(|n| (ROLE_GUARD, n))).chain(p.priest.map(|n| (ROLE_PRIEST, n)));
            for (role, n) in all {
                let (x, z) = (n.pos[0] + ox, n.pos[1] + oz);
                let pos = [x, ground.height(x, z), z];
                let yaw = match n.look_at.or(n.face) {
                    Some([lx, lz]) => yaw_toward([n.pos[0], 0.0, n.pos[1]], lx, lz),
                    None => 0,
                };
                let id = NPC_ID0 + out.npcs.len() as u32;
                let things = &out.things;
                // its day; one that has none stays where it is all day
                let mut day: Vec<Stage> = n
                    .day
                    .into_iter()
                    .map(|d| {
                        let at = d.at.map(|[ax, az]| [ax + ox, az + oz]).unwrap_or([x, z]);
                        Stage {
                            from: d.from.rem_euclid(24.0),
                            at,
                            via: d.via.iter().map(|[ax, az]| [ax + ox, az + oz]).collect(),
                            yaw: d.face.map(|[lx, lz]| yaw_toward([at[0], 0.0, at[1]], lx + ox, lz + oz)).unwrap_or(yaw),
                            act: match d.act.as_str() {
                                "guard" => ACT_GUARD,
                                "sit" => ACT_SIT,
                                "chop" => ACT_CHOP,
                                "forge" => ACT_FORGE,
                                "cook" => ACT_COOK,
                                "sleep" => ACT_SLEEP,
                                "eat" => ACT_EAT,
                                "give" => ACT_GIVE,
                                "draw" => ACT_DRAW,
                                "put" => ACT_PUT,
                                "lift" | "lift_bucket" => ACT_LIFT,
                                _ => ACT_STAND,
                            },
                            lift: d.lift,
                            round: d.round.iter().map(|[ax, az]| [ax + ox, az + oz]).collect(),
                            speed: d.speed.unwrap_or(1.4).clamp(0.3, 6.0),
                            carry: match &d.carry {
                                Some(CarryFile::Flag(true)) => ACT_CARRY,
                                Some(CarryFile::Kind(k)) if k == "basket" => ACT_CARRY,
                                Some(CarryFile::Kind(k)) if k == "bucket" => ACT_BUCKET,
                                Some(CarryFile::Kind(k)) if k == "wood" => ACT_WOOD,
                                _ => 0,
                            },
                            talk: d.talk || d.act == "lift_bucket",
                            // (a file from before there were stores names none: nothing lies about, as before)
                            store: d.store.as_deref().and_then(|s| {
                                let delta = match d.act.as_str() {
                                    "put" => 1,
                                    "lift" | "lift_bucket" => -1,
                                    _ => return None,
                                };
                                let i = things.find(s);
                                if i.is_none() {
                                    eprintln!("places: {}: no store {s}", n.name);
                                }
                                i.map(|i| (i, delta))
                            }),
                        }
                    })
                    .collect();
                if day.is_empty() {
                    day.push(Stage { from: 0.0, at: [x, z], via: Vec::new(), yaw, act: ACT_STAND, lift: 0.0, round: Vec::new(), speed: 1.4, carry: 0, talk: false, store: None });
                }
                day.sort_by(|a, b| a.from.total_cmp(&b.from));
                out.npcs.push(Npc {
                    id,
                    name: n.name,
                    figure: n.id,
                    pos,
                    yaw,
                    home_yaw: yaw,
                    turns: n.talk_turn,
                    lines: n.lines,
                    day,
                    stage: usize::MAX,
                    route: Default::default(),
                    moving: false,
                    pause_until: 0,
                    anim: 0,
                    opened: Vec::new(),
                    hop: None,
                    rise: 0,
                    from_seat: false,
                    pace: heights.of_body(n.body.as_ref().and_then(|b| b.gender), n.body.as_ref().and_then(|b| b.height)),
                    op: None,
                    op_done: None,
                    anim_seen: u8::MAX,
                    anim_tick: 0,
                    role,
                    ae: n.ae,
                    fight: false,
                });
            }
        }
        Ok(())
    }

    /// what the villagers' days do to the stores, for playing a day (Things::replay): each at its stage's hour
    pub fn day_ops(&self) -> Vec<things::Op> {
        self.npcs.iter().flat_map(|n| n.day.iter().filter_map(|s| s.store.map(|(i, d)| (s.from, i, d)))).collect()
    }

    /// is a body at (x, z) inside something solid (a shut door too)?
    fn blocked(&self, x: f32, z: f32) -> bool {
        self.solids.iter().any(|b| b.hit(x, z, BODY)) || self.doors.iter().any(|d| !d.open && d.solid.hit(x, z, BODY))
    }

    /// does (x, z) lie inside something solid for a villager (a bed, a seat)?
    pub fn is_inside(&self, x: f32, z: f32) -> bool {
        self.solids.iter().any(|s| s.hit(x, z, WAY_BODY - 0.02))
    }

    /// is the way grid's cell at (x, z) free? (beyond the grid everything is)
    pub fn cell_free(&self, x: f32, z: f32) -> bool {
        let (cx, cz) = (((x - self.x0) / WAY_CELL).floor(), ((z - self.z0) / WAY_CELL).floor());
        if self.w == 0 || cx < 0.0 || cz < 0.0 || cx as usize >= self.w {
            return true;
        }
        self.free.get(cz as usize * self.w + cx as usize).copied().unwrap_or(true)
    }

    /// The first free spot straight ahead of `front`, the point before a seat whose sitter looks along `yaw`
    /// (radians): searched in steps of 5 cm, at most 1 m. One who gets up goes there first and finds its way from
    /// there; one who comes to sit ends its way there and steps straight up to the seat (never across the bench).
    pub fn seat_out(&self, front: [f32; 2], yaw: f32) -> Option<[f32; 2]> {
        (0..=20).map(|i| seat_front(front, yaw, i as f32 * 0.05)).find(|p| self.cell_free(p[0], p[1]) && !self.is_inside(p[0], p[1]))
    }

    /// (tests) the solid a point lies in
    #[cfg(test)]
    pub fn in_solid(&self, x: f32, z: f32) -> Option<[f32; 4]> {
        self.solids.iter().find(|s| s.hit(x, z, 0.005)).map(|s| [s.cx, s.cz, s.hx, s.hz])
    }

    /// the grid of free cells, once the solids are known
    fn grid(&mut self) {
        if self.solids.is_empty() {
            return;
        }
        let (mut ax, mut az, mut bx, mut bz) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for s in &self.solids {
            let r = s.hx.hypot(s.hz);
            (ax, az, bx, bz) = (ax.min(s.cx - r), az.min(s.cz - r), bx.max(s.cx + r), bz.max(s.cz + r));
        }
        (self.x0, self.z0) = (ax - WAY_RIM, az - WAY_RIM);
        self.w = ((bx - ax + 2.0 * WAY_RIM) / WAY_CELL).ceil() as usize;
        let h = ((bz - az + 2.0 * WAY_RIM) / WAY_CELL).ceil() as usize;
        self.free = (0..self.w * h)
            .map(|i| {
                let [x, z] = self.spot(i);
                !self.solids.iter().any(|b| b.hit(x, z, WAY_BODY))
            })
            .collect();
    }

    fn spot(&self, i: usize) -> [f32; 2] {
        [self.x0 + ((i % self.w) as f32 + 0.5) * WAY_CELL, self.z0 + ((i / self.w) as f32 + 0.5) * WAY_CELL]
    }

    /// the free cell nearest to (x, z)
    fn cell_near(&self, x: f32, z: f32) -> Option<usize> {
        let h = self.free.len() / self.w.max(1);
        let (cx, cz) = (((x - self.x0) / WAY_CELL).floor() as i32, ((z - self.z0) / WAY_CELL).floor() as i32);
        let mut best: Option<(f32, usize)> = None;
        for r in 0..24i32 {
            for dz in -r..=r {
                for dx in -r..=r {
                    if dx.abs().max(dz.abs()) != r {
                        continue;
                    }
                    let (gx, gz) = (cx + dx, cz + dz);
                    if gx < 0 || gz < 0 || gx as usize >= self.w || gz as usize >= h {
                        continue;
                    }
                    let i = gz as usize * self.w + gx as usize;
                    if self.free[i] {
                        let [sx, sz] = self.spot(i);
                        let d = (sx - x).hypot(sz - z);
                        if best.is_none_or(|(b, _)| d < b) {
                            best = Some((d, i));
                        }
                    }
                }
            }
            // a ring further out may still hold a nearer cell (corners), one more ring settles it
            if let Some((d, i)) = best {
                if d <= r as f32 * WAY_CELL {
                    return Some(i);
                }
            }
        }
        best.map(|(_, i)| i)
    }

    /// may a villager go straight from a to b? (walls and things only; doors it opens)
    fn clear(&self, a: [f32; 2], b: [f32; 2]) -> bool {
        let n = ((b[0] - a[0]).hypot(b[1] - a[1]) / 0.1).ceil().max(1.0) as usize;
        (0..=n).all(|i| {
            let t = i as f32 / n as f32;
            let (x, z) = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
            !self.solids.iter().any(|s| s.hit(x, z, WAY_BODY - 0.02))
        })
    }

    /// A villager's way from a to b round everything solid (doors count as open): the corners to go to, in order.
    /// The second value says the way's last step leads into something solid (a bed, a seat): no walking there.
    /// Where a or b lie inside something the way starts or ends at the nearest free spot.
    pub fn way(&self, a: [f32; 2], b: [f32; 2]) -> (Vec<[f32; 2]>, bool) {
        let inside = |p: [f32; 2]| self.solids.iter().any(|s| s.hit(p[0], p[1], WAY_BODY - 0.02));
        let (Some(from), Some(to)) = (self.cell_near(a[0], a[1]), self.cell_near(b[0], b[1])) else { return (vec![b], false) };
        if self.free.is_empty() || (!inside(a) && !inside(b) && self.clear(a, b)) {
            return (vec![b], false);
        }
        // A* over the grid, eight ways, never across a blocked corner
        let (w, h) = (self.w as i32, (self.free.len() / self.w) as i32);
        let far = |i: usize| {
            let (dx, dz) = (((i as i32 % w) - (to as i32 % w)).abs() as f32, ((i as i32 / w) - (to as i32 / w)).abs() as f32);
            (dx.max(dz) + 0.4142 * dx.min(dz)) * 10.0
        };
        let mut cost = vec![u32::MAX; self.free.len()];
        let mut prev = vec![u32::MAX; self.free.len()];
        let mut open = std::collections::BinaryHeap::new();
        cost[from] = 0;
        open.push(std::cmp::Reverse((far(from) as u32, from)));
        while let Some(std::cmp::Reverse((_, i))) = open.pop() {
            if i == to {
                break;
            }
            let (x, z) = (i as i32 % w, i as i32 / w);
            for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                let (nx, nz) = (x + dx, z + dz);
                if nx < 0 || nz < 0 || nx >= w || nz >= h {
                    continue;
                }
                let j = (nz * w + nx) as usize;
                if !self.free[j] || (dx != 0 && dz != 0 && (!self.free[(z * w + nx) as usize] || !self.free[(nz * w + x) as usize])) {
                    continue;
                }
                let c = cost[i] + if dx != 0 && dz != 0 { 14 } else { 10 };
                if c < cost[j] {
                    cost[j] = c;
                    prev[j] = i as u32;
                    open.push(std::cmp::Reverse((c + far(j) as u32, j)));
                }
            }
        }
        if cost[to] == u32::MAX {
            return (vec![b], false); // no way round: straight, as before there were ways
        }
        let mut cells = vec![self.spot(to)];
        let mut i = to;
        while prev[i] != u32::MAX {
            i = prev[i] as usize;
            cells.push(self.spot(i));
        }
        cells.reverse();
        if !inside(b) {
            cells.push(b);
        }
        // only the corners: from each point straight to the farthest one in sight
        let mut out = Vec::new();
        let mut at = if inside(a) { cells[0] } else { a };
        if inside(a) {
            out.push(at);
        }
        let mut k = 0;
        loop {
            let mut far = k;
            for j in (k..cells.len()).rev() {
                if self.clear(at, cells[j]) {
                    far = j;
                    break;
                }
            }
            at = cells[far];
            out.push(at);
            if far == cells.len() - 1 {
                break;
            }
            k = far + 1;
        }
        if inside(b) {
            out.push(b);
        }
        (out, inside(b))
    }

    /// shut again the doors of `list` (indices) that lie more than `far` behind (x, z) with nobody of `people` in
    /// them; their ids. What stays in the list is still to shut.
    pub fn shut_behind(&mut self, list: &mut Vec<usize>, x: f32, z: f32, people: &[[f32; 2]]) -> Vec<String> {
        let mut ids = Vec::new();
        list.retain(|&i| {
            let d = &mut self.doors[i];
            if !d.open {
                return false; // someone else shut it
            }
            let (cx, cz) = (d.solid.cx, d.solid.cz);
            if (cx - x).hypot(cz - z) < 1.5 || people.iter().any(|p| (cx - p[0]).hypot(cz - p[1]) < 1.3) {
                return true;
            }
            d.open = false;
            ids.push(d.id.clone());
            false
        });
        ids
    }

    /// open or shut the door `id` for someone standing at (x, z); the door's new state, or None (no such door, too far)
    pub fn toggle_door(&mut self, id: &str, x: f32, z: f32) -> Option<bool> {
        let d = self.doors.iter_mut().find(|d| d.id == id)?;
        if (d.at[0] - x).hypot(d.at[1] - z) > DOOR_REACH {
            return None;
        }
        d.open = !d.open;
        Some(d.open)
    }

    /// a villager at (x, z) finds its way shut: the shut doors within its reach open; their ids, and into `mine`
    /// their indices
    pub fn open_doors_near(&mut self, x: f32, z: f32, mine: &mut Vec<usize>) -> Vec<String> {
        let mut ids = Vec::new();
        for (i, d) in self.doors.iter_mut().enumerate().filter(|(_, d)| !d.open && (d.at[0] - x).hypot(d.at[1] - z) <= DOOR_REACH) {
            d.open = true;
            ids.push(d.id.clone());
            mine.push(i);
        }
        ids
    }

    /// set the doors and switches as they were kept ({id: open/on}; doors not named stay shut, switches on)
    pub fn set_door_states(&mut self, m: &serde_json::Map<String, serde_json::Value>) {
        for d in &mut self.doors {
            d.open = m.get(&d.id).and_then(|v| v.as_bool()).unwrap_or(false);
        }
        for s in &mut self.switches {
            s.on = m.get(&s.id).and_then(|v| v.as_bool()).unwrap_or(true);
        }
    }

    /// switch `id` on or off for someone standing at (x, z); its new state, or None (no such switch, too far)
    pub fn toggle_switch(&mut self, id: &str, x: f32, z: f32) -> Option<bool> {
        let s = self.switches.iter_mut().find(|s| s.id == id)?;
        if (s.at[0] - x).hypot(s.at[1] - z) > DOOR_REACH {
            return None;
        }
        s.on = !s.on;
        Some(s.on)
    }

    /// every switch's state, for a newcomer: {id: on}
    pub fn switch_states(&self) -> serde_json::Map<String, serde_json::Value> {
        self.switches.iter().map(|s| (s.id.clone(), serde_json::Value::Bool(s.on))).collect()
    }

    /// doors and switches together, to keep
    pub fn kept_states(&self) -> serde_json::Map<String, serde_json::Value> {
        let mut m = self.door_states();
        m.extend(self.switch_states());
        m
    }

    /// every door's state, for a newcomer: {id: open}
    pub fn door_states(&self) -> serde_json::Map<String, serde_json::Value> {
        self.doors.iter().map(|d| (d.id.clone(), serde_json::Value::Bool(d.open))).collect()
    }

    /// may a body walk in a straight line from a to b? (checked every 10 cm, so no wall is stepped through)
    pub fn path_free(&self, ax: f32, az: f32, bx: f32, bz: f32) -> bool {
        if self.solids.is_empty() {
            return true;
        }
        let n = ((bx - ax).hypot(bz - az) / 0.1).ceil().max(1.0) as usize;
        // starting inside something (an older save, a teleport) must not lock the player in
        let start_blocked = self.blocked(ax, az);
        (1..=n).all(|i| {
            let t = i as f32 / n as f32;
            let (x, z) = (ax + (bx - ax) * t, az + (bz - az) * t);
            start_blocked || !self.blocked(x, z)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const H: Heights = Heights { m: 1.7577, f: 1.6228 };

    #[test]
    fn stores_seats_and_clips_of_a_file() {
        let g = Ground::flat(100.0, 3.0);
        let p = Places::of(
            &[r#"{"origin": [10, 20],
                "stores": [{"id": "block", "kind": "wood", "at": [1, 2], "yaw": 1.5, "start": 2, "max": 6, "grow": [7], "burn": []},
                           {"id": "well", "kind": "bucket", "at": [3, 4], "yaw": 0, "start": 0, "max": 1, "grow": [], "burn": []}],
                "seats": [{"id": "bench1a", "at": [0, -2], "yaw": 0, "lift": 0.1, "open": true},
                          {"id": "throne", "at": [5, 5], "yaw": 1.5707964, "lift": 0.2, "open": false}],
                "clips": {"sit_down": 1.9, "stand_up": 1.6},
                "npcs": [{"id": "tobin", "name": "Tobin", "pos": [0, 0], "body": {"gender": 1.0, "height": 0.65},
                          "day": [{"from": 0, "at": [0, 0]},
                                  {"from": 10.5, "at": [1, 1], "do": "lift", "store": "block"},
                                  {"from": 10.6, "at": [3, 3], "do": "put", "store": "nowhere", "carry": "wood"},
                                  {"from": 10.7, "at": [3, 3], "do": "lift_bucket", "store": "well"},
                                  {"from": 10.8, "at": [3, 3], "do": "put", "store": "well", "carry": "bucket"},
                                  {"from": 11, "at": [3, 3], "do": "cook", "store": "well"},
                                  {"from": 19, "at": [0, -2], "face": [0, 0], "do": "sit", "lift": 0.1}]},
                         {"id": "mara", "name": "Mara", "pos": [1, 0], "body": {"gender": 0.0, "height": 0.4}},
                         {"id": "nobody", "name": "Nobody", "pos": [2, 0]}]}"#],
            &g,
            &H,
        );
        assert_eq!(p.things.stores.len(), 2);
        assert_eq!(p.things.stores[0].pos, [11.0, 3.0, 22.0]);
        assert_eq!(p.things.stores[0].yaw, 1.5);
        assert_eq!(p.seats.len(), 2);
        assert_eq!((p.seats[0].at, p.seats[0].open, p.seats[1].open), ([10.0, 18.0], true, false));
        assert_eq!(p.stand_up, 1.6);
        // the stages name their stores; one that names none known, or does nothing to a store, has none
        let day = &p.npcs[0].day;
        assert_eq!(day.iter().map(|s| s.store).collect::<Vec<_>>(), [None, Some((0, -1)), None, Some((1, -1)), Some((1, 1)), None, None]);
        assert_eq!(p.day_ops(), [(10.5, 0, -1), (10.7, 1, -1), (10.8, 1, 1)]);
        // before a seat: SIT_AHEAD along the way the sitter looks (here +z), where the file does not say how far
        assert_eq!(p.sit_ahead, 0.42);
        let f = day[6].front(p.sit_ahead);
        assert!((f[0] - 10.0).abs() < 1e-3 && (f[1] - 18.42).abs() < 1e-3, "{f:?}");
        let f = p.seats[1].front(0.16);
        assert!((f[0] - 15.16).abs() < 1e-3 && (f[1] - 25.0).abs() < 1e-3, "{f:?}");
        let q = Places::of(&[r#"{"clips": {"sit_down": 1.6, "stand_up": 1.3, "sit_ahead": 0.16}}"#], &g, &H);
        assert_eq!((q.stand_up, q.sit_ahead), (1.3, 0.16));
        // each body's pace
        assert!((p.npcs[0].pace - H.pace("m", 0.3)).abs() < 1e-5);
        assert!((p.npcs[1].pace - H.pace("f", -0.2)).abs() < 1e-5);
        assert!((p.npcs[2].pace - H.pace("m", 0.0)).abs() < 1e-5);
    }

    #[test]
    fn a_file_from_before() {
        let g = Ground::flat(100.0, 0.0);
        let p = Places::of(
            &[r#"{"npcs": [{"id": "a", "name": "A", "pos": [0, 0],
                 "day": [{"from": 0, "at": [0, 0]}, {"from": 8, "at": [1, 1], "do": "lift_bucket"}, {"from": 9, "at": [2, 2], "do": "put", "carry": "bucket"}]}]}"#],
            &g,
            &H,
        );
        assert!(p.things.stores.is_empty() && p.seats.is_empty() && p.day_ops().is_empty());
        assert_eq!(p.stand_up, STAND_UP);
        assert!(p.npcs[0].day.iter().all(|s| s.store.is_none()));
    }
}
