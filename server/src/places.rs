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
    /// from which height to which it is solid (a place file's "y": [lo, hi]; none: at every height)
    lo: f32,
    hi: f32,
    /// it stands in the way of one who walks on the terrain there (its heights reach into such a body)
    low: bool,
}

/// how tall a body is for what is solid only at some heights (metres, feet to head)
pub const TALL: f32 = 1.8;
/// what is solid only up to this far above one's feet is stepped over (metres)
pub const SILL: f32 = 0.3;
/// how high a step one takes onto another surface (metres)
pub const STEP: f32 = 0.5;

/// a surface to stand on that is not the terrain (a deck, a cave's floor, a stair): level, or rising along x or z
pub struct Floor {
    #[allow(dead_code)]
    pub id: String,
    rect: [f32; 4],
    y: [f32; 2],
    /// 0 level, 1 rising along x, 2 along z
    along: u8,
}

impl Floor {
    /// (tests) its middle: x, height there, z
    #[cfg(test)]
    pub fn middle(&self) -> [f32; 3] {
        let (x, z) = ((self.rect[0] + self.rect[2]) / 2.0, (self.rect[1] + self.rect[3]) / 2.0);
        [x, self.height(x, z), z]
    }
    fn has(&self, x: f32, z: f32) -> bool {
        x >= self.rect[0] && x <= self.rect[2] && z >= self.rect[1] && z <= self.rect[3]
    }
    fn height(&self, x: f32, z: f32) -> f32 {
        let t = match self.along {
            1 => (x - self.rect[0]) / (self.rect[2] - self.rect[0]).max(0.001),
            2 => (z - self.rect[1]) / (self.rect[3] - self.rect[1]).max(0.001),
            _ => 0.0,
        };
        self.y[0] + (self.y[1] - self.y[0]) * t.clamp(0.0, 1.0)
    }
}

/// a foe stationed at a place (a place file's "foes"): of which kind (rules/foes.json "kinds"), where it stands (y:
/// the height of the floor it stands on; none: the terrain), how far from there it goes, seconds until it is back
/// after it fell
#[derive(Clone)]
pub struct Post {
    pub id: String,
    pub kind: String,
    pub at: [f32; 2],
    pub y: Option<f32>,
    pub leash: f32,
    pub back: f32,
    pub zone: usize,
    /// does it walk? ("path": false: it stands where it is and only turns to whoever it fights)
    pub path: bool,
    /// it never leaves the level it stands on ("deck": true: no stair, no gangway)
    pub deck: bool,
}

/// One place file's part of the world: its solids (a range of Places::solids), the box they lie in, the grid
/// villagers find their ways on there, and where its middle is (for who sleeps while nobody is near).
pub struct Zone {
    /// the place file's "id" (none: "")
    pub id: String,
    s0: usize,
    s1: usize,
    /// the box round its solids (x0, z0, x1, z1), a body's width wider
    bbox: [f32; 4],
    /// where a villager can walk: cells of WAY_CELL from (x0, z0), `w` in a row; true = free (doors count as free)
    free: Vec<bool>,
    x0: f32,
    z0: f32,
    w: usize,
    /// its middle and how far its things reach from there (metres)
    pub centre: [f32; 2],
    pub radius: f32,
    /// where the place has floors: what there is to stand on in every cell
    lay: Option<Layers>,
}

/// A place with floors (a ship, a cave): every cell's standing surfaces, lowest first (`k` to a cell; NAN: none
/// there), and whether a walker's body has room on each. Neighbouring cells' surfaces no more than a step apart are
/// joined: so a stair joins two decks.
struct Layers {
    k: usize,
    h: Vec<f32>,
    ok: Vec<bool>,
}

/// how far below the sea's level the terrain is still waded through by those who walk (metres); deeper is no ground
/// for them
pub const DEEP: f32 = 1.2;

pub struct Npc {
    /// the place it belongs to (index into Places::zones)
    pub zone: usize,
    /// a rune scholar: it fuses runes ("fuses": true)
    pub fuses: bool,
    /// the guild master: the day's orders are taken and claimed with it ("dailies": true)
    pub dailies: bool,
    /// the town clerk: it shows the town's plots ("plots": true)
    pub plots: bool,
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
    /// the height of the surface it stands on there ("y"; none: the terrain, or over water the lowest floor)
    pub y: Option<f32>,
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
    y: Option<f32>,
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
    /// the height of the surface it stands on at `pos` (none: as a stage's)
    #[serde(default)]
    y: Option<f32>,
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
    /// a rune scholar: three runes alike become one of the next rank with it
    #[serde(default)]
    fuses: bool,
    /// the guild master (daily orders), the town clerk (the plan of the plots)
    #[serde(default)]
    dailies: bool,
    #[serde(default)]
    plots: bool,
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
    /// the height of the floor it stands on (none: the terrain)
    #[serde(default)]
    y: Option<f32>,
}

/// a place to sit: where the sitter is, which way it looks (radians, a villager's yaw: atan2(dx, dz)), how far above
/// the ground it sits, and whether players may sit there
pub struct Seat {
    pub id: String,
    pub at: [f32; 2],
    pub yaw: f32,
    pub lift: f32,
    pub open: bool,
    /// the height of the floor it stands on (none: the terrain)
    pub y: Option<f32>,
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
    /// the place's name in the data (a quest's "reach" goal names it)
    #[serde(default)]
    id: String,
    #[serde(default)]
    origin: [f32; 2],
    #[serde(default)]
    solids: Vec<SolidFile>,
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
    /// surfaces to stand on besides the terrain, where the terrain is no ground, the foes stationed here
    #[serde(default)]
    floors: Vec<FloorFile>,
    /// landing stages ({id, rect, y}): floors like the others (the client draws them as planks on piles)
    #[serde(default)]
    docks: Vec<FloorFile>,
    #[serde(default)]
    holes: Vec<[f32; 4]>,
    #[serde(default)]
    foes: Vec<PostFile>,
    /// what the client draws as boxes ({box: [cx, cz, hx, hz, turn], y: [lo, hi]}): each is solid there too
    #[serde(default)]
    blocks: Vec<SolidFile>,
    /// a town's plots ({id, kind, next: the neighbours' ids, ...}): kept for the day they can be bought; the rest of a
    /// town's plan (wall, streets, squares, fountain, halls) is the client's and the bake's, not read here
    #[serde(default)]
    plots: Vec<PlotFile>,
}

#[derive(Deserialize)]
struct PlotFile {
    id: String,
    #[serde(default)]
    kind: String,
    #[serde(default)]
    next: Vec<String>,
    /// what it will cost in: "tLTC" or "tBTC" (none: tBTC in the noble quarter, else tLTC)
    #[serde(default)]
    coin: Option<String>,
    /// the quarter of the town it lies in ("core", "harbour", "lower", "noble"; none: not told)
    #[serde(default)]
    quarter: Option<String>,
}

/// what a plot may be for: a house, a shop, a workshop, a large plot of the noble quarter ("large": the older name
/// of it, still read)
pub const PLOT_KINDS: &[&str] = &["home", "shop", "workshop", "noble", "large"];
/// what a plot may cost in (the user 2026-12-13: the noble quarter in tBTC, the rest in tLTC; in the beta)
pub const PLOT_COINS: &[&str] = &["tLTC", "tBTC"];

/// A plot of a town: what it is for (PLOT_KINDS), what it costs in, its quarter, and the plots it shares a side with.
/// (kept for the day plots can be bought: nothing reads them yet)
#[allow(dead_code)]
pub struct Plot {
    pub id: String,
    pub kind: String,
    pub next: Vec<String>,
    pub zone: usize,
    pub coin: String,
    pub quarter: Option<String>,
}

/// a solid of a place file: [cx, cz, hx, hz, turn, height], the same with lo and hi after it (solid only from lo
/// to hi), or {"box": [the six], "y": [lo, hi]}
/// (heights are the world's own, as the terrain's: not above the ground there)
#[derive(Deserialize)]
#[serde(transparent)]
struct SolidFile(serde_json::Value);

impl SolidFile {
    fn read(&self) -> Result<([f32; 6], Option<[f32; 2]>), String> {
        let n = |v: &serde_json::Value| v.as_f64().map(|x| x as f32);
        let pair = |v: &serde_json::Value| Some([n(v.get(0)?)?, n(v.get(1)?)?]);
        let (list, y) = match &self.0 {
            serde_json::Value::Array(a) => (a.as_slice(), a.get(6).and_then(pair)),
            o => (o["box"].as_array().map(|a| a.as_slice()).unwrap_or(&[]), pair(&o["y"])),
        };
        // (a drawn block's box has no height of its own: five numbers)
        if list.len() < 5 || list.iter().take(5).any(|v| n(v).is_none()) {
            return Err("a solid is [cx, cz, hx, hz, turn, height] (with [lo, hi] after it, or as {box, y})".into());
        }
        let v = |i: usize| list.get(i).and_then(n).unwrap_or(0.0);
        Ok(([v(0), v(1), v(2), v(3), v(4), v(5)], y))
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum FloorY {
    Level(f32),
    Rise([f32; 2]),
}

#[derive(Deserialize)]
struct FloorFile {
    #[serde(default)]
    id: String,
    rect: [f32; 4],
    y: FloorY,
    #[serde(default)]
    along: Option<String>,
}

#[derive(Deserialize)]
struct PostFile {
    id: String,
    kind: String,
    at: [f32; 2],
    #[serde(default)]
    y: Option<f32>,
    #[serde(default = "post_leash")]
    leash: f32,
    #[serde(default = "post_back")]
    back: f32,
    #[serde(default = "yes")]
    path: bool,
    #[serde(default)]
    deck: bool,
}

fn yes() -> bool {
    true
}

fn post_leash() -> f32 {
    20.0
}
fn post_back() -> f32 {
    600.0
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
    /// the places, one per file, each with its own solids and way grid
    pub zones: Vec<Zone>,
    /// the surfaces above or below the terrain, and where the terrain is no ground (x0, z0, x1, z1)
    pub floors: Vec<Floor>,
    holes: Vec<[f32; 4]>,
    /// the foes stationed at the places
    pub posts: Vec<Post>,
    /// the plots of the towns (nothing is for sale yet)
    pub plots: Vec<Plot>,
    /// ids taken so far, by what they name: no two places may use the same
    ids: std::collections::HashSet<String>,
    /// (while the places are read) what grows and lies on the land of the module being read: a place is held against it
    flora: Option<crate::plan::Flora>,
    /// what was wrong with the files (an id used twice): the house does not start with any
    pub errors: Vec<String>,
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
/// how many cells one search for a way may look at before it gives up (the village's whole grid is about a quarter
/// of a million cells: no search there was ever stopped by this; a town many times its size costs no more)
const WAY_MAX: usize = 250_000;

thread_local! {
    /// how many cells the last search for a way looked at (for the tests' numbers)
    pub static WAY_LOOKED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// how far beyond the box round both ends a search for a way looks (metres)
const WAY_ROUND: f32 = 64.0;

/// what a search for a way knows of the cells of its window, kept between searches: a cell's entries count only
/// where its mark is the running search's number
#[derive(Default)]
struct Scratch {
    mark: Vec<u32>,
    cost: Vec<u32>,
    prev: Vec<u32>,
    run: u32,
}

thread_local! {
    static WAY_SCRATCH: std::cell::RefCell<Scratch> = std::cell::RefCell::new(Scratch::default());
}

/// how near one must stand to a door to open or shut it (metres)
pub const DOOR_REACH: f32 = 2.6;

impl Solid {
    /// the lowest and the highest ground under the box (its corners and its middle)
    fn ground_span(&self, ground: &Ground) -> (f32, f32) {
        let mut span = (f32::MAX, f32::MIN);
        for (a, b) in [(0.0, 0.0), (1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
            let (lx, lz) = (a * self.hx, b * self.hz);
            // (out of the box's frame: the inverse of `hit`'s turn)
            let h = ground.height(self.cx + lx * self.c + lz * self.s, self.cz - lx * self.s + lz * self.c);
            span = (span.0.min(h), span.1.max(h));
        }
        span
    }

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
    Solid { cx: cx + ox, cz: cz + oz, hx, hz, c: a.cos(), s: a.sin(), lo: f32::NEG_INFINITY, hi: f32::INFINITY, low: true }
}

impl Solid {
    /// does it reach into a body whose feet are at `feet`? (what ends no more than SILL above the feet is stepped
    /// over: a hull's side that ends at the deck does not stop one on the last of the gangway, a little below it)
    fn at(&self, feet: f32) -> bool {
        self.lo < feet + TALL && self.hi > feet + SILL
    }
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
            .filter(|p| p.extension().is_some_and(|e| e == "json") && p.file_name().is_some_and(|n| n != "index.json"))
            .collect();
        files.sort();
        // (a module's places/index.json {"places": [ids]} says which of the files are places; without it all are)
        files.retain(|p| {
            let listed = std::fs::read(p.with_file_name("index.json")).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
            let Some(list) = listed.as_ref().and_then(|v| v["places"].as_array()) else { return true };
            p.file_stem().and_then(|s| s.to_str()).is_some_and(|id| list.iter().any(|x| x == id || x["id"] == id))
        });
        let mut out = Places::empty();
        let mut module: Option<std::path::PathBuf> = None;
        for f in files {
            let m = f.parent().and_then(|d| d.parent()).map(|d| d.join("flora"));
            if m != module {
                out.flora = m.as_deref().and_then(crate::plan::Flora::load);
                module = m;
            }
            match std::fs::read(&f).map_err(|e| e.to_string()).and_then(|b| out.add(&b, ground, heights)) {
                Ok(()) => {}
                Err(e) => {
                    eprintln!("place {}: {e}", f.display());
                    if e.contains("twice") {
                        out.errors.push(format!("{}: {e}", f.display()));
                    }
                }
            }
        }
        out.flora = None;
        eprintln!(
            "places: {} places, {} floors, {} stationed foes; {} solids, {} doors, {} villagers, {} stores, {} seats",
            out.zones.len(),
            out.floors.len(),
            out.posts.len(),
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
            zones: Vec::new(),
            floors: Vec::new(),
            holes: Vec::new(),
            posts: Vec::new(),
            plots: Vec::new(),
            ids: Default::default(),
            flora: None,
            errors: Vec::new(),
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
        out
    }

    /// one place file more
    fn add(&mut self, file: &[u8], ground: &Ground, heights: &Heights) -> Result<(), String> {
        let out = self;
        // what the author leaves to the house is reckoned first (plan.rs: furniture, solids, doors, seats, days)
        let mut v: serde_json::Value = serde_json::from_slice(file).map_err(|e| e.to_string())?;
        if let Some(plan) = crate::plan::complete(&mut v, Some(ground)) {
            for b in plan.check(&v, &crate::plan::Lay { ground: Some(ground), flora: out.flora.as_ref() }) {
                eprintln!("place {}: does not fit: {b}", v["id"].as_str().unwrap_or("?"));
            }
        }
        let mut p: PlaceFile = serde_json::from_value(v).map_err(|e| e.to_string())?;
        // (a dock the bake has also written among the floors is that floor: once)
        let floors: std::collections::HashSet<String> = p.floors.iter().map(|f| f.id.clone()).collect();
        p.docks.retain(|d| d.id.is_empty() || !floors.contains(&d.id));
        let place_id = p.id.clone();
        // no id of this file may be one another place has (or this one, twice): looked at before anything is taken
        {
            let mut mine = std::collections::HashSet::new();
            let people = p.npcs.iter().chain(p.guards.iter()).chain(p.priest.iter()).filter(|n| !n.id.is_empty()).map(|n| ("villager", n.id.as_str()));
            let all = people
                .chain(p.doors.iter().map(|d| ("door", d.id.as_str())))
                .chain(p.seats.iter().map(|d| ("seat", d.id.as_str())))
                .chain(p.benches.iter().map(|d| ("bench", d.id.as_str())))
                .chain(p.dummies.iter().map(|d| ("dummy", d.id.as_str())))
                .chain(p.switches.iter().map(|d| ("switch", d.id.as_str())))
                .chain(p.floors.iter().chain(p.docks.iter()).filter(|f| !f.id.is_empty()).map(|d| ("floor", d.id.as_str())))
                .chain(p.foes.iter().map(|d| ("foe", d.id.as_str())));
            for (what, id) in all {
                let key = format!("{what} {id}");
                if out.ids.contains(&key) || !mine.insert(key.clone()) {
                    return Err(format!("the {key} is there twice"));
                }
            }
            for s in p.solids.iter().chain(p.blocks.iter()) {
                s.read()?;
            }
            out.ids.extend(mine);
        }
        let zone = out.zones.len();
        let s0 = out.solids.len();
        let (f0, h0) = (out.floors.len(), out.holes.len());
        // everything that has a place in this file: the box round it tells where the place is
        let mut spots: Vec<[f32; 2]> = Vec::new();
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
                out.seats.push(Seat { id: s.id, at: [s.at[0] + ox, s.at[1] + oz], yaw: s.yaw, lift: s.lift, open: s.open, y: s.y });
            }
            if let Some(s) = p.clips.as_ref().and_then(|c| c.stand_up).filter(|s| s.is_finite() && *s > 0.0) {
                out.stand_up = s.min(10.0);
            }
            if let Some(a) = p.clips.as_ref().and_then(|c| c.sit_ahead).filter(|a| a.is_finite() && *a >= 0.0) {
                out.sit_ahead = a.min(1.0);
            }
            for s in p.solids.iter().chain(p.blocks.iter()) {
                let (b, y) = s.read()?;
                let mut s = solid_of(b, ox, oz);
                if let Some([lo, hi]) = y {
                    (s.lo, s.hi) = (lo.min(hi), lo.max(hi));
                    let g = ground.height(s.cx, s.cz);
                    s.low = s.at(g);
                } else if b[5] > 0.0 {
                    // only its height (the user 2026-12-13: walls were in the way of flyers far above them): from a
                    // metre under the lowest ground under it to its height over the highest (a wall on a slope, a
                    // retaining wall: its crown); the same as the client's places.js solidOf
                    let (lo, hi) = s.ground_span(ground);
                    // (a low one, a fire pit's ring: no sill to step over, in the way as ever)
                    (s.lo, s.hi) = (lo - 1.0, hi + b[5].max(0.5));
                }
                let r = s.hx.hypot(s.hz);
                spots.extend([[s.cx - r, s.cz - r], [s.cx + r, s.cz + r]]);
                out.solids.push(s);
            }
            for f in p.plots {
                if !PLOT_KINDS.contains(&f.kind.as_str()) {
                    out.errors.push(format!("{}: plot {}: no such kind {:?}", p.id, f.id, f.kind));
                    continue;
                }
                let noble = f.kind == "noble" || f.kind == "large" || f.quarter.as_deref() == Some("noble");
                let coin = f.coin.unwrap_or_else(|| if noble { "tBTC" } else { "tLTC" }.to_string());
                if !PLOT_COINS.contains(&coin.as_str()) {
                    out.errors.push(format!("{}: plot {}: no such coin {coin:?}", p.id, f.id));
                    continue;
                }
                out.plots.push(Plot { id: f.id, kind: f.kind, next: f.next, zone, coin, quarter: f.quarter });
            }
            for f in p.floors.into_iter().chain(p.docks) {
                let [a, b, c, d] = f.rect;
                let rect = [a.min(c) + ox, b.min(d) + oz, a.max(c) + ox, b.max(d) + oz];
                let (y, along) = match (f.y, f.along.as_deref()) {
                    (FloorY::Level(h), _) => ([h, h], 0),
                    (FloorY::Rise(r), Some("z")) => (r, 2),
                    (FloorY::Rise(r), _) => (r, 1),
                };
                spots.extend([[rect[0], rect[1]], [rect[2], rect[3]]]);
                out.floors.push(Floor { id: f.id, rect, y, along });
            }
            for [a, b, c, d] in p.holes {
                out.holes.push([a.min(c) + ox, b.min(d) + oz, a.max(c) + ox, b.max(d) + oz]);
            }
            for f in p.foes {
                spots.push([f.at[0] + ox, f.at[1] + oz]);
                out.posts.push(Post { id: f.id, kind: f.kind, at: [f.at[0] + ox, f.at[1] + oz], y: f.y, leash: f.leash.max(1.0), back: f.back.max(1.0), zone, path: f.path, deck: f.deck });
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
                spots.push([x, z]);
                let pos = [x, out.spot_y(ground, x, z, n.y), z];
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
                            y: d.y,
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
                    day.push(Stage { from: 0.0, at: [x, z], via: Vec::new(), yaw, act: ACT_STAND, lift: 0.0, y: n.y, round: Vec::new(), speed: 1.4, carry: 0, talk: false, store: None });
                }
                day.sort_by(|a, b| a.from.total_cmp(&b.from));
                out.npcs.push(Npc {
                    zone,
                    fuses: n.fuses,
                    dailies: n.dailies,
                    plots: n.plots,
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
        let (mut ax, mut az, mut bx, mut bz) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for [x, z] in &spots {
            (ax, az, bx, bz) = (ax.min(*x), az.min(*z), bx.max(*x), bz.max(*z));
        }
        if spots.is_empty() {
            (ax, az, bx, bz) = (0.0, 0.0, 0.0, 0.0);
        }
        let mut z = Zone {
            id: place_id,
            s0,
            s1: out.solids.len(),
            bbox: [ax - 1.0, az - 1.0, bx + 1.0, bz + 1.0],
            free: Vec::new(),
            x0: 0.0,
            z0: 0.0,
            w: 0,
            centre: [(ax + bx) / 2.0, (az + bz) / 2.0],
            radius: (bx - ax).hypot(bz - az) / 2.0,
            lay: None,
        };
        z.grid(&out.solids[s0..], &out.floors[f0..], &out.holes[h0..], ground);
        out.zones.push(z);
        Ok(())
    }

    /// the solids of the places (x, z) lies in or beside
    fn near(&self, x: f32, z: f32) -> impl Iterator<Item = &Solid> {
        self.zones.iter().filter(move |q| x >= q.bbox[0] && x <= q.bbox[2] && z >= q.bbox[1] && z <= q.bbox[3]).flat_map(|q| self.solids[q.s0..q.s1].iter())
    }

    /// the place one is at: the first whose things lie about (x, z) (its box), by Places::zones
    pub fn place_at(&self, x: f32, z: f32) -> Option<usize> {
        self.zones.iter().position(|q| q.s1 > q.s0 && x >= q.bbox[0] && x <= q.bbox[2] && z >= q.bbox[1] && z <= q.bbox[3])
    }

    /// the place whose way grid holds (x, z)
    fn zone_at(&self, x: f32, z: f32) -> Option<&Zone> {
        self.zones.iter().find(|q| q.holds(x, z))
    }

    /// Where one stands at (x, z) whose feet were at `feet` a moment ago: the highest surface there that is no more
    /// than a step above the feet. The terrain counts where it is no hole; where no floor lies at all it is the
    /// ground however high (the land outside the places, as ever). None: nothing to stand on there.
    pub fn stand(&self, ground: &Ground, x: f32, z: f32, feet: f32) -> Option<f32> {
        let mut best: Option<f32> = None;
        let mut covered = false;
        for f in self.floors.iter().filter(|f| f.has(x, z)) {
            covered = true;
            let h = f.height(x, z);
            if h <= feet + STEP && best.is_none_or(|b| h > b) {
                best = Some(h);
            }
        }
        if !self.holes.iter().any(|r| x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) {
            let h = ground.height(x, z);
            if (!covered || h <= feet + STEP) && best.is_none_or(|b| h > b) {
                best = Some(h);
            }
        }
        best
    }

    /// The height of the surface meant at (x, z): with `hint` the surface nearest to that height; without, the
    /// terrain where it is ground above the sea, else the lowest floor there (a deck over the water).
    pub fn spot_y(&self, ground: &Ground, x: f32, z: f32, hint: Option<f32>) -> f32 {
        let g = ground.height(x, z);
        let hole = self.holes.iter().any(|r| x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]);
        let floors = self.floors.iter().filter(|f| f.has(x, z)).map(|f| f.height(x, z));
        match hint {
            Some(y) => floors.chain((!hole).then_some(g)).min_by(|a, b| (a - y).abs().total_cmp(&(b - y).abs())).unwrap_or(y),
            None if !hole && g >= ground.sea => g,
            None => floors.min_by(|a, b| a.total_cmp(b)).unwrap_or(g),
        }
    }

    /// the height one whose feet were at `feet` has at (x, z): the standing rule; where nothing carries, as before
    pub fn on(&self, ground: &Ground, x: f32, z: f32, feet: f32) -> f32 {
        if self.floors.is_empty() && self.holes.is_empty() {
            return ground.height(x, z);
        }
        self.stand(ground, x, z, feet).unwrap_or(feet)
    }

    /// does (x, z) lie inside something solid for a villager whose feet are at `feet`?
    pub fn inside_at(&self, x: f32, z: f32, feet: f32) -> bool {
        self.near(x, z).any(|s| s.at(feet) && s.hit(x, z, WAY_BODY - 0.02))
    }

    /// does one place's way grid hold both points? (then a way between them is searched on it; else it is straight)
    pub fn same_grid(&self, a: [f32; 2], b: [f32; 2]) -> bool {
        self.zones.iter().any(|q| q.holds(a[0], a[1]) && q.holds(b[0], b[1]))
    }

    /// does a floor or a hole lie at (x, z)? (else the terrain is all there is)
    pub fn layered(&self, x: f32, z: f32) -> bool {
        self.floors.iter().any(|f| f.has(x, z)) || self.holes.iter().any(|r| x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3])
    }

    /// what the villagers' days do to the stores, for playing a day (Things::replay): each at its stage's hour
    pub fn day_ops(&self) -> Vec<things::Op> {
        self.npcs.iter().flat_map(|n| n.day.iter().filter_map(|s| s.store.map(|(i, d)| (s.from, i, d)))).collect()
    }

    /// is a body at (x, z) inside something solid (a shut door too)?
    fn blocked(&self, x: f32, z: f32, feet: f32) -> bool {
        self.near(x, z).any(|b| b.at(feet) && b.hit(x, z, BODY)) || self.doors.iter().any(|d| !d.open && d.solid.hit(x, z, BODY))
    }

    /// does (x, z) lie inside something solid for a villager (a bed, a seat)?
    pub fn is_inside(&self, x: f32, z: f32) -> bool {
        self.near(x, z).any(|s| s.low && s.hit(x, z, WAY_BODY - 0.02))
    }

    /// is the way grid's cell at (x, z) free? (beyond the grids everything is)
    pub fn cell_free(&self, x: f32, z: f32) -> bool {
        self.zone_at(x, z).is_none_or(|q| q.cell_free(x, z))
    }

    /// The first free spot straight ahead of `front`, the point before a seat whose sitter looks along `yaw`
    /// (radians): searched in steps of 5 cm, at most 1 m. One who gets up goes there first and finds its way from
    /// there; one who comes to sit ends its way there and steps straight up to the seat (never across the bench).
    pub fn seat_out(&self, front: [f32; 2], yaw: f32) -> Option<[f32; 2]> {
        (0..=20).map(|i| seat_front(front, yaw, i as f32 * 0.05)).find(|p| self.cell_free(p[0], p[1]) && !self.is_inside(p[0], p[1]))
    }

    /// (tests) what there is to stand on in the way grid's cell at (x, z): each height and whether a body has room
    #[cfg(test)]
    pub fn layers_at(&self, x: f32, z: f32) -> Vec<(f32, bool)> {
        let Some(q) = self.zones.iter().find(|q| q.lay.is_some() && q.holds(x, z)) else { return Vec::new() };
        let lay = q.lay.as_ref().unwrap();
        let c = ((z - q.z0) / WAY_CELL).floor() as usize * q.w + ((x - q.x0) / WAY_CELL).floor() as usize;
        (0..lay.k).map(|l| (lay.h[c * lay.k + l], lay.ok[c * lay.k + l])).filter(|(h, _)| h.is_finite()).collect()
    }

    /// (tests) the solid a point lies in
    #[cfg(test)]
    pub fn in_solid(&self, x: f32, z: f32) -> Option<[f32; 4]> {
        self.solids.iter().find(|s| s.low && s.hit(x, z, 0.005)).map(|s| [s.cx, s.cz, s.hx, s.hz])
    }
}

impl Zone {
    fn holds(&self, x: f32, z: f32) -> bool {
        let (cx, cz) = (((x - self.x0) / WAY_CELL).floor(), ((z - self.z0) / WAY_CELL).floor());
        self.w != 0 && cx >= 0.0 && cz >= 0.0 && (cx as usize) < self.w && (cz as usize) < self.free.len() / self.w
    }

    fn cell_free(&self, x: f32, z: f32) -> bool {
        let (cx, cz) = (((x - self.x0) / WAY_CELL).floor(), ((z - self.z0) / WAY_CELL).floor());
        if self.w == 0 || cx < 0.0 || cz < 0.0 || cx as usize >= self.w {
            return true;
        }
        self.free.get(cz as usize * self.w + cx as usize).copied().unwrap_or(true)
    }

    /// the grid of free cells round the place's solids (those in the way of one on the terrain): every solid marks
    /// the cells it reaches; water too deep to wade is no way either. A place with floors has its layers besides.
    fn grid(&mut self, solids: &[Solid], floors: &[Floor], holes: &[[f32; 4]], ground: &Ground) {
        let (mut ax, mut az, mut bx, mut bz) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
        for s in solids.iter().filter(|s| s.low || !floors.is_empty()) {
            let r = s.hx.hypot(s.hz);
            (ax, az, bx, bz) = (ax.min(s.cx - r), az.min(s.cz - r), bx.max(s.cx + r), bz.max(s.cz + r));
        }
        for f in floors {
            (ax, az, bx, bz) = (ax.min(f.rect[0]), az.min(f.rect[1]), bx.max(f.rect[2]), bz.max(f.rect[3]));
        }
        if ax > bx {
            return;
        }
        (self.x0, self.z0) = (ax - WAY_RIM, az - WAY_RIM);
        self.w = ((bx - ax + 2.0 * WAY_RIM) / WAY_CELL).ceil() as usize;
        let h = ((bz - az + 2.0 * WAY_RIM) / WAY_CELL).ceil() as usize;
        self.free = vec![true; self.w * h];
        let cell = |v: f32, o: f32, n: usize| (((v - o) / WAY_CELL).floor().max(0.0) as usize).min(n.saturating_sub(1));
        for s in solids.iter().filter(|s| s.low) {
            let r = s.hx.hypot(s.hz) + WAY_BODY + WAY_CELL;
            let (i0, i1) = (cell(s.cx - r, self.x0, self.w), cell(s.cx + r, self.x0, self.w));
            let (j0, j1) = (cell(s.cz - r, self.z0, h), cell(s.cz + r, self.z0, h));
            for j in j0..=j1 {
                for i in i0..=i1 {
                    let k = j * self.w + i;
                    if self.free[k] {
                        let [x, z] = self.spot(k);
                        if s.hit(x, z, WAY_BODY) {
                            self.free[k] = false;
                        }
                    }
                }
            }
        }
        // deep water is no way for one who walks
        let deep = ground.sea - DEEP;
        for k in 0..self.free.len() {
            if self.free[k] {
                let [x, z] = self.spot(k);
                if ground.height(x, z) < deep {
                    self.free[k] = false;
                }
            }
        }
        if floors.is_empty() {
            return;
        }
        // the layers: what there is to stand on in each cell (the terrain where it is no hole and not deep under
        // water, and every floor over the cell's middle), lowest first
        let n = self.w * h;
        let mut per: Vec<Vec<f32>> = Vec::with_capacity(n);
        let mut most = 1;
        for k in 0..n {
            let [x, z] = self.spot(k);
            let mut v: Vec<f32> = Vec::new();
            if !holes.iter().any(|r| x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) {
                let g = ground.height(x, z);
                if g >= deep {
                    v.push(g);
                }
            }
            v.extend(floors.iter().filter(|f| f.has(x, z)).map(|f| f.height(x, z)));
            v.sort_by(|a, b| a.total_cmp(b));
            v.dedup_by(|a, b| (*a - *b).abs() < 0.05);
            most = most.max(v.len());
            per.push(v);
        }
        let mut lay = Layers { k: most, h: vec![f32::NAN; n * most], ok: vec![false; n * most] };
        for (k, v) in per.iter().enumerate() {
            for (l, y) in v.iter().enumerate() {
                (lay.h[k * most + l], lay.ok[k * most + l]) = (*y, true);
            }
        }
        for s in solids {
            let r = s.hx.hypot(s.hz) + WAY_BODY + WAY_CELL;
            let (i0, i1) = (cell(s.cx - r, self.x0, self.w), cell(s.cx + r, self.x0, self.w));
            let (j0, j1) = (cell(s.cz - r, self.z0, h), cell(s.cz + r, self.z0, h));
            for j in j0..=j1 {
                for i in i0..=i1 {
                    let k = j * self.w + i;
                    let [x, z] = self.spot(k);
                    if !s.hit(x, z, WAY_BODY) {
                        continue;
                    }
                    for l in 0..most {
                        let y = lay.h[k * most + l];
                        if y.is_finite() && s.at(y) {
                            lay.ok[k * most + l] = false;
                        }
                    }
                }
            }
        }
        self.lay = Some(lay);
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

}

impl Places {
    /// may a villager go straight from a to b? (walls and things only; doors it opens)
    fn clear(&self, a: [f32; 2], b: [f32; 2]) -> bool {
        let n = ((b[0] - a[0]).hypot(b[1] - a[1]) / 0.1).ceil().max(1.0) as usize;
        (0..=n).all(|i| {
            let t = i as f32 / n as f32;
            let (x, z) = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
            !self.is_inside(x, z)
        })
    }

    /// A villager's way from a to b round everything solid (doors count as open): the corners to go to, in order.
    /// The second value says the way's last step leads into something solid (a bed, a seat): no walking there.
    /// Where a or b lie inside something the way starts or ends at the nearest free spot.
    pub fn way(&self, a: [f32; 2], b: [f32; 2]) -> (Vec<[f32; 2]>, bool) {
        let inside = |p: [f32; 2]| self.is_inside(p[0], p[1]);
        // the place both ends lie in: its grid is searched (between two places, or outside them all: straight)
        let Some(q) = self.zones.iter().find(|q| q.holds(a[0], a[1]) && q.holds(b[0], b[1])) else { return (vec![b], false) };
        let (Some(from), Some(to)) = (q.cell_near(a[0], a[1]), q.cell_near(b[0], b[1])) else { return (vec![b], false) };
        if q.free.is_empty() || (!inside(a) && !inside(b) && self.clear(a, b)) {
            return (vec![b], false);
        }
        // A* over the grid, eight ways, never across a blocked corner
        let (w, h) = (q.w as i32, (q.free.len() / q.w) as i32);
        let far = |i: usize| {
            let (dx, dz) = (((i as i32 % w) - (to as i32 % w)).abs() as f32, ((i as i32 / w) - (to as i32 / w)).abs() as f32);
            (dx.max(dz) + 0.4142 * dx.min(dz)) * 10.0
        };
        // (the search looks only at a window of the grid: the box round both ends and WAY_ROUND beyond it, which in
        // the village is the whole grid; what it knows of a cell lies in arrays kept between searches, marked with
        // the search's number, so nothing is cleared or made anew: a search costs what it looks at, however large
        // the place is; and it looks at no more than WAY_MAX cells)
        let m = (WAY_ROUND / WAY_CELL) as i32;
        let (fx, fz, tx, tz) = (from as i32 % w, from as i32 / w, to as i32 % w, to as i32 / w);
        let (wx0, wz0) = ((fx.min(tx) - m).max(0), (fz.min(tz) - m).max(0));
        let (ww, wh) = ((fx.max(tx) + m).min(w - 1) - wx0 + 1, (fz.max(tz) + m).min(h - 1) - wz0 + 1);
        let local = |i: usize| ((i as i32 / w - wz0) * ww + (i as i32 % w - wx0)) as usize;
        let (looked, found, back) = WAY_SCRATCH.with(|s| {
            let s = &mut *s.borrow_mut();
            let n = (ww * wh) as usize;
            if s.mark.len() < n {
                s.mark.resize(n, 0);
                s.cost.resize(n, 0);
                s.prev.resize(n, 0);
            }
            s.run = s.run.wrapping_add(1);
            if s.run == 0 {
                s.mark.iter_mut().for_each(|x| *x = 0);
                s.run = 1;
            }
            let run = s.run;
            let mut open = std::collections::BinaryHeap::new();
            let lf = local(from);
            (s.mark[lf], s.cost[lf], s.prev[lf]) = (run, 0, u32::MAX);
            open.push(std::cmp::Reverse((far(from) as u32, from)));
            let (mut looked, mut found) = (0usize, false);
            while let Some(std::cmp::Reverse((est, i))) = open.pop() {
                if i == to {
                    found = true;
                    break;
                }
                let here = s.cost[local(i)];
                if est > here + far(i) as u32 {
                    continue; // an older, longer way to this cell
                }
                looked += 1;
                if looked > WAY_MAX {
                    break;
                }
                let (x, z) = (i as i32 % w, i as i32 / w);
                for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                    let (nx, nz) = (x + dx, z + dz);
                    if nx < wx0 || nz < wz0 || nx >= wx0 + ww || nz >= wz0 + wh {
                        continue;
                    }
                    let j = (nz * w + nx) as usize;
                    if !q.free[j] || (dx != 0 && dz != 0 && (!q.free[(z * w + nx) as usize] || !q.free[(nz * w + x) as usize])) {
                        continue;
                    }
                    let c = here + if dx != 0 && dz != 0 { 14 } else { 10 };
                    let lj = local(j);
                    if s.mark[lj] != run || c < s.cost[lj] {
                        (s.mark[lj], s.cost[lj], s.prev[lj]) = (run, c, i as u32);
                        open.push(std::cmp::Reverse((c + far(j) as u32, j)));
                    }
                }
            }
            // the way back from the end, cell by cell
            let mut back = Vec::new();
            if found {
                let mut i = to;
                back.push(i);
                while s.prev[local(i)] != u32::MAX {
                    i = s.prev[local(i)] as usize;
                    back.push(i);
                }
            }
            (looked, found, back)
        });
        WAY_LOOKED.with(|l| l.set(looked));
        if !found {
            return (vec![b], false); // no way round: straight, as before there were ways
        }
        let mut cells: Vec<[f32; 2]> = back.into_iter().map(|i| q.spot(i)).collect();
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

    /// A walker's way from a (x, y, z) to b on the surface at height `by` there (none: Places::spot_y's choice). In a
    /// place with floors the way leads over floors and stairs as over the terrain; elsewhere it is Places::way.
    pub fn way3(&self, ground: &Ground, a: [f32; 3], b: [f32; 2], by: Option<f32>) -> (Vec<[f32; 2]>, bool) {
        match self.zones.iter().find(|q| q.holds(a[0], a[2]) && q.holds(b[0], b[1])) {
            Some(q) if q.lay.is_some() => self.way_layers(ground, q, a, b, by),
            _ => self.way([a[0], a[2]], b),
        }
    }

    /// may a walker go straight from a to (bx, bz), staying on what carries it (never more than a step up or down
    /// at once, through nothing solid, not into deep water)? The height it arrives at.
    pub fn clear3(&self, ground: &Ground, a: [f32; 3], b: [f32; 2]) -> Option<f32> {
        let n = ((b[0] - a[0]).hypot(b[1] - a[2]) / 0.1).ceil().max(1.0) as usize;
        let mut y = a[1];
        for i in 1..=n {
            let t = i as f32 / n as f32;
            let (x, z) = (a[0] + (b[0] - a[0]) * t, a[2] + (b[1] - a[2]) * t);
            let h = self.stand(ground, x, z, y)?;
            // (up by less than the step one takes: who walks it treads a little beside these points, and a stair
            // come upon from its side must still be within its step there)
            if h - y > 0.3 || y - h > STEP || (h < ground.sea - DEEP && (h - ground.height(x, z)).abs() < 0.01) || self.inside_at(x, z, h) {
                return None;
            }
            y = h;
        }
        Some(y)
    }

    fn way_layers(&self, ground: &Ground, q: &Zone, a: [f32; 3], b: [f32; 2], by: Option<f32>) -> (Vec<[f32; 2]>, bool) {
        let Some(lay) = q.lay.as_ref() else { return (vec![b], false) };
        let k = lay.k;
        let (w, h) = (q.w as i32, (q.free.len() / q.w) as i32);
        let goal_y = by.unwrap_or_else(|| self.spot_y(ground, b[0], b[1], None));
        let into = self.inside_at(b[0], b[1], goal_y);
        if !into && !self.inside_at(a[0], a[2], a[1]) && self.clear3(ground, a, b).is_some_and(|y| (y - goal_y).abs() < STEP) {
            return (vec![b], false);
        }
        // the node (cell and layer) nearest to a point at a height
        let near = |x: f32, z: f32, y: f32| -> Option<usize> {
            let (cx, cz) = (((x - q.x0) / WAY_CELL).floor() as i32, ((z - q.z0) / WAY_CELL).floor() as i32);
            let mut best: Option<(f32, usize)> = None;
            for r in 0..24i32 {
                for dz in -r..=r {
                    for dx in -r..=r {
                        if dx.abs().max(dz.abs()) != r {
                            continue;
                        }
                        let (gx, gz) = (cx + dx, cz + dz);
                        if gx < 0 || gz < 0 || gx >= w || gz >= h {
                            continue;
                        }
                        let c = (gz * w + gx) as usize;
                        let [sx, sz] = q.spot(c);
                        for l in 0..k {
                            let i = c * k + l;
                            if lay.ok[i] && (lay.h[i] - y).abs() <= 1.0 {
                                let d = (sx - x).hypot(sz - z) + 3.0 * (lay.h[i] - y).abs();
                                if best.is_none_or(|(b, _)| d < b) {
                                    best = Some((d, i));
                                }
                            }
                        }
                    }
                }
                if let Some((d, i)) = best {
                    if d <= r as f32 * WAY_CELL {
                        return Some(i);
                    }
                }
            }
            best.map(|(_, i)| i)
        };
        let (Some(from), Some(to)) = (near(a[0], a[2], a[1]), near(b[0], b[1], goal_y)) else { return (vec![b], false) };
        // the layer of a neighbouring cell one comes to stand on from height y: as the standing rule has it, the
        // highest surface no more than a step above (so one steps up onto a dock from the ground beside it); none
        // if that is a drop of more than a step, or something solid stands there
        let onto = |c: usize, y: f32| -> Option<usize> {
            let i = (0..k).map(|l| c * k + l).filter(|&i| lay.h[i] <= y + STEP).max_by(|&i, &j| lay.h[i].total_cmp(&lay.h[j]))?;
            (lay.ok[i] && lay.h[i] >= y - STEP).then_some(i)
        };
        let (tx, tz) = ((to / k) as i32 % w, (to / k) as i32 / w);
        let far = |i: usize| {
            let c = (i / k) as i32;
            let (dx, dz) = (((c % w) - tx).abs() as f32, ((c / w) - tz).abs() as f32);
            (dx.max(dz) + 0.4142 * dx.min(dz)) * 10.0
        };
        let m = (WAY_ROUND / WAY_CELL) as i32;
        let (fx, fz) = ((from / k) as i32 % w, (from / k) as i32 / w);
        let (wx0, wz0) = ((fx.min(tx) - m).max(0), (fz.min(tz) - m).max(0));
        let (ww, wh) = ((fx.max(tx) + m).min(w - 1) - wx0 + 1, (fz.max(tz) + m).min(h - 1) - wz0 + 1);
        let local = |i: usize| {
            let c = (i / k) as i32;
            (((c / w - wz0) * ww + (c % w - wx0)) as usize) * k + i % k
        };
        let (looked, found, back) = WAY_SCRATCH.with(|s| {
            let s = &mut *s.borrow_mut();
            let n = (ww * wh) as usize * k;
            if s.mark.len() < n {
                s.mark.resize(n, 0);
                s.cost.resize(n, 0);
                s.prev.resize(n, 0);
            }
            s.run = s.run.wrapping_add(1);
            if s.run == 0 {
                s.mark.iter_mut().for_each(|x| *x = 0);
                s.run = 1;
            }
            let run = s.run;
            let mut open = std::collections::BinaryHeap::new();
            let lf = local(from);
            (s.mark[lf], s.cost[lf], s.prev[lf]) = (run, 0, u32::MAX);
            open.push(std::cmp::Reverse((far(from) as u32, from)));
            let (mut looked, mut found) = (0usize, false);
            while let Some(std::cmp::Reverse((est, i))) = open.pop() {
                if i == to {
                    found = true;
                    break;
                }
                let here = s.cost[local(i)];
                if est > here + far(i) as u32 {
                    continue;
                }
                looked += 1;
                if looked > WAY_MAX {
                    break;
                }
                let c = (i / k) as i32;
                let (x, z, y) = (c % w, c / w, lay.h[i]);
                for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                    let (nx, nz) = (x + dx, z + dz);
                    if nx < wx0 || nz < wz0 || nx >= wx0 + ww || nz >= wz0 + wh {
                        continue;
                    }
                    let Some(j) = onto((nz * w + nx) as usize, y) else { continue };
                    if dx != 0 && dz != 0 && (onto((z * w + nx) as usize, y).is_none() || onto((nz * w + x) as usize, y).is_none()) {
                        continue;
                    }
                    let cst = here + if dx != 0 && dz != 0 { 14 } else { 10 };
                    let lj = local(j);
                    if s.mark[lj] != run || cst < s.cost[lj] {
                        (s.mark[lj], s.cost[lj], s.prev[lj]) = (run, cst, i as u32);
                        open.push(std::cmp::Reverse((cst + far(j) as u32, j)));
                    }
                }
            }
            let mut back = Vec::new();
            if found {
                let mut i = to;
                back.push(i);
                while s.prev[local(i)] != u32::MAX {
                    i = s.prev[local(i)] as usize;
                    back.push(i);
                }
            }
            (looked, found, back)
        });
        WAY_LOOKED.with(|l| l.set(looked));
        if !found {
            return (vec![b], false);
        }
        // the cells of the way with their heights; only the corners are kept: from each point straight to the
        // farthest of the next cells it can walk to (on what carries it) and arrives at that cell's height
        let mut cells: Vec<[f32; 3]> = back.into_iter().rev().map(|i| { let [x, z] = q.spot(i / k); [x, lay.h[i], z] }).collect();
        if !into {
            cells.push([b[0], goal_y, b[1]]);
        }
        let mut out = Vec::new();
        let start_in = self.inside_at(a[0], a[2], a[1]);
        let mut at = if start_in { cells[0] } else { a };
        if start_in {
            out.push([at[0], at[2]]);
        }
        let mut i = 0;
        loop {
            let mut far = i;
            for j in (i..cells.len().min(i + 80)).rev() {
                if self.clear3(ground, at, [cells[j][0], cells[j][2]]).is_some_and(|y| (y - cells[j][1]).abs() < 0.3) {
                    far = j;
                    break;
                }
            }
            at = cells[far];
            out.push([at[0], at[2]]);
            if far == cells.len() - 1 {
                break;
            }
            i = far + 1;
        }
        if into {
            out.push(b);
        }
        (out, into)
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

    /// may a body whose feet are at `feet` walk in a straight line from a to b? (checked every 10 cm, so no wall
    /// is stepped through)
    pub fn path_free(&self, ax: f32, az: f32, bx: f32, bz: f32, feet: f32) -> bool {
        if self.solids.is_empty() && self.doors.is_empty() {
            return true;
        }
        let n = ((bx - ax).hypot(bz - az) / 0.1).ceil().max(1.0) as usize;
        // starting inside something (an older save, a teleport) must not lock the player in
        let start_blocked = self.blocked(ax, az, feet);
        (1..=n).all(|i| {
            let t = i as f32 / n as f32;
            let (x, z) = (ax + (bx - ax) * t, az + (bz - az) * t);
            start_blocked || !self.blocked(x, z, feet)
        })
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    const H: Heights = Heights { m: 1.7577, f: 1.6228 };

    /// (tests) a ship on dry land: a dock (2.4) from the land (2.0), a gangway up to the main deck (4.0), a hatch in
    /// it with a stair down to the deck below (1.5, under the terrain: a hole)
    pub const SHIP: &str = r#""docks": [{"id": "dock", "rect": [0, -1, 10, 1], "y": 2.4}],
        "holes": [[14, -4, 30, 4]],
        "floors": [{"id": "gangway", "rect": [10, -1, 14, 1], "y": [2.4, 4.0], "along": "x"},
                   {"id": "main_a", "rect": [14, -4, 20, 4], "y": 4.0}, {"id": "main_b", "rect": [24, -4, 30, 4], "y": 4.0},
                   {"id": "main_c", "rect": [20, -4, 24, -1], "y": 4.0}, {"id": "main_d", "rect": [20, 1, 24, 4], "y": 4.0},
                   {"id": "stair", "rect": [20, -1, 24, 0], "y": [4.0, 1.2], "along": "x"},
                   {"id": "lower", "rect": [14, -4, 30, 4], "y": 1.2}]"#;

    /// (tests) one walks a way as the villagers do: straight from point to point, standing on what carries it;
    /// every height it had on the way
    pub fn walked(p: &Places, ground: &Ground, from: [f32; 3], way: &[[f32; 2]]) -> Vec<[f32; 3]> {
        let (mut at, mut out) = (from, vec![from]);
        for to in way {
            loop {
                let (dx, dz) = (to[0] - at[0], to[1] - at[2]);
                let d = dx.hypot(dz);
                let s = d.min(0.07);
                let (x, z) = if d <= 0.07 { (to[0], to[1]) } else { (at[0] + dx / d * s, at[2] + dz / d * s) };
                at = [x, p.on(ground, x, z, at[1]), z];
                out.push(at);
                if d <= 0.07 {
                    break;
                }
            }
        }
        out
    }


    /// A town as large as Genesis (540 x 380 m): a wall of 80 turned solids on an ellipse, 400 plots, three halls.
    /// It loads fast, its way grid stays small (a byte a cell), and a way across it is found.
    #[test]
    fn a_town_of_the_size_of_genesis_loads_and_is_cheap() {
        let ground = Ground::flat(600.0, 2.0);
        let (mut solids, mut plots) = (Vec::new(), Vec::new());
        for i in 0..80 {
            // (a gap for a gate at the east and the west end)
            if i == 0 || i == 40 {
                continue;
            }
            let a = i as f32 / 80.0 * std::f32::consts::TAU;
            let (x, z) = (270.0 * a.cos(), 190.0 * a.sin());
            let turn = (-190.0 * a.cos()).atan2(-270.0 * a.sin()).to_degrees();   // (a box's own x lies along (cos, -sin) of its turn)
            solids.push(format!("[{x:.2}, {z:.2}, 10.5, 1.5, {turn:.1}, 9]"));
        }
        for i in 0..400 {
            // (every kind; the noble ones in their quarter, some told their coin)
            let (kind, more) = match i % 5 {
                0 => ("home", ""),
                1 => ("shop", r#", "quarter": "core""#),
                2 => ("workshop", r#", "quarter": "lower", "coin": "tLTC""#),
                3 => ("noble", r#", "quarter": "noble""#),
                _ => ("large", ""),
            };
            plots.push(format!(r#"{{"id": "G-{i:03}", "c": [{}, {}], "w": 10, "d": 14, "deg": 0, "kind": "{kind}"{more}, "street": "s1", "next": ["G-{:03}"]}}"#, (i % 20) * 12 - 120, (i / 20) * 16 - 160, (i + 1) % 400));
        }
        // a plot of no kind there is, and one of no coin there is: told of, left out
        plots.push(r#"{"id": "bad-1", "c": [0, 300], "w": 10, "d": 14, "deg": 0, "kind": "castle", "next": []}"#.to_string());
        plots.push(r#"{"id": "bad-2", "c": [20, 300], "w": 10, "d": 14, "deg": 0, "kind": "shop", "coin": "DOGE", "next": []}"#.to_string());
        for (x, w, d) in [(-30.0, 11.0, 7.0), (0.0, 9.0, 6.0), (30.0, 8.0, 4.0)] {
            solids.push(format!("[{x}, {}, {w}, 0.3, 0, 7]", -d));
            solids.push(format!("[{x}, {d}, {w}, 0.3, 0, 7]"));
        }
        let file = format!(
            r#"{{"id": "town", "solids": [{}], "plots": [{}], "wall": {{"h": 9, "thick": 3, "points": []}}, "streets": [{{"id": "s1", "pts": [[-260, 0], [260, 0]], "width": 12, "kind": "main"}}],
                "squares": [], "fountain": {{"at": [0, 0], "r": 6}}, "halls": [{{"id": "th", "kind": "townhall", "c": [-30, 0], "deg": 0}}],
                "npcs": [{{"id": "clerk", "name": "Clerk", "pos": [-30, 0], "plots": true}}, {{"id": "gm", "name": "Guild Master", "pos": [0, 0], "dailies": true}}]}}"#,
            solids.join(", "),
            plots.join(", ")
        );
        let t = std::time::Instant::now();
        let p = Places::of(&[&file], &ground, &H);
        let took = t.elapsed();
        let q = &p.zones[0];
        let bytes = q.free.len() + q.lay.as_ref().map_or(0, |l| l.h.len() * 4 + l.ok.len());
        println!("a town of 540 x 380 m: {} solids, {} plots, way grid {} x {} cells = {:.1} MB, loaded in {:?}", solids.len(), p.plots.len(), q.w, q.free.len() / q.w, bytes as f64 / 1e6, took);
        assert_eq!((p.plots.len(), p.npcs.len(), p.npcs[0].plots, p.npcs[1].dailies, p.errors.len()), (400, 2, true, true, 2), "{:?}", p.errors);
        assert!(p.errors[0].contains("bad-1") && p.errors[1].contains("bad-2"), "{:?}", p.errors);
        use std::collections::HashSet;
        let coins = |k: &str| p.plots.iter().filter(|q| q.kind == k).map(|q| q.coin.as_str()).collect::<HashSet<_>>();
        assert_eq!((coins("home"), coins("shop"), coins("workshop"), coins("noble"), coins("large")),
                   (HashSet::from(["tLTC"]), HashSet::from(["tLTC"]), HashSet::from(["tLTC"]), HashSet::from(["tBTC"]), HashSet::from(["tBTC"])));
        assert_eq!(p.plots.iter().filter(|q| q.quarter.as_deref() == Some("noble")).count(), 80);
        assert!(bytes < 40_000_000, "the way grid of a town: {bytes} bytes");
        assert!(took < std::time::Duration::from_secs(2), "a town loads in {took:?}");
        // through the west gate to the middle: a way, not a straight line through the wall
        let t = std::time::Instant::now();
        let (way, into) = p.way3(&ground, [-285.0, 2.0, 60.0], [-10.0, 20.0], None);
        println!("  a way of {} points from outside the wall to the middle in {:?}: {way:?}", way.len(), t.elapsed());
        assert!(!into && way.len() >= 2 && way.iter().any(|c| (c[0] + 270.0).abs() < 16.0 && c[1].abs() < 9.0), "it leads through the gate");
        assert_eq!(way.last(), Some(&[-10.0, 20.0]));
        // a solid's lookup: standing in the wall is not free, beside it is
        assert!(p.in_solid(270.0 * (0.3f32).cos(), 190.0 * (0.3f32).sin()).is_some() && p.in_solid(0.0, 30.0).is_none() && p.cell_free(0.0, 30.0));
    }
    #[test]
    fn a_way_leads_over_the_dock_up_the_gangway_and_down_the_stair_to_the_deck_below() {
        let ground = Ground::flat(100.0, 2.0);
        let p = Places::of(&[&format!("{{\"id\": \"ship\", {SHIP}}}")], &ground, &H);
        assert_eq!(p.floors.len(), 8, "a dock is a floor");
        // (a dock the bake wrote among the floors too is one floor, and no clash)
        let twice = Places::of(&[r#"{"id": "pier", "docks": [{"id": "pier", "rect": [0, 0, 4, 1], "y": 2.4}], "floors": [{"id": "pier", "rect": [0, 0, 4, 1], "y": 2.4}]}"#], &ground, &H);
        assert!(twice.errors.is_empty() && twice.floors.len() == 1 && twice.zones.len() == 1);
        // a spot's surface: the one named; with none the terrain, and where that is a hole the lowest floor
        assert_eq!((p.spot_y(&ground, 28.0, 3.0, Some(4.0)), p.spot_y(&ground, 28.0, 3.0, None), p.spot_y(&ground, 5.0, 0.0, None), p.spot_y(&ground, 5.0, 0.0, Some(2.5))), (4.0, 1.2, 2.0, 2.4));
        let from = [-5.0, 2.0, 0.0];
        let (way, into) = p.way3(&ground, from, [28.0, 3.0], Some(1.2));
        assert!(!into && way.len() > 2, "{way:?}");
        let went = walked(&p, &ground, from, &way);
        let ys: Vec<f32> = went.iter().map(|q| q[1]).collect();
        // never more than a step at once; over the dock, the main deck, and down: it ends on the deck below
        assert!(ys.windows(2).all(|w| (w[1] - w[0]).abs() <= 0.5), "it leapt");
        let stage = |y: f32| ys.iter().position(|h| (h - y).abs() < 0.01).unwrap_or_else(|| panic!("never at {y}: {way:?}"));
        assert!(stage(2.4) < stage(4.0) && stage(4.0) < ys.len() - 1);
        let end = went.last().unwrap();
        assert!((end[0] - 28.0).abs() < 0.01 && (end[2] - 3.0).abs() < 0.01 && (end[1] - 1.2).abs() < 0.01, "{end:?}");
        // it went down by the stair (x 20..24, z -1..0), not through the open half of the hatch
        assert!(went.iter().filter(|q| q[1] > 1.3 && q[1] < 3.9 && q[0] > 14.5).all(|q| q[0] >= 19.9 && q[0] <= 24.1 && q[2] >= -1.01 && q[2] <= 0.01));
        // and the way back up ends on the main deck
        let (back, _) = p.way3(&ground, *end, [16.0, 3.0], Some(4.0));
        let up = walked(&p, &ground, *end, &back);
        let leap = up.windows(2).find(|w| (w[1][1] - w[0][1]).abs() > 0.5).map(|w| [w[0], w[1]]);
        assert!((up.last().unwrap()[1] - 4.0).abs() < 0.01 && leap.is_none(), "{back:?} ends {:?}, leaps {leap:?}", up.last());
    }

    #[test]
    fn a_solid_at_one_height_stands_in_the_way_on_that_level_only() {
        let ground = Ground::flat(100.0, 2.0);
        // a loft over the land, a wall on the loft (from 5 to 7 m up) that leaves a gap at its far end
        let p = Places::of(&[r#"{"id": "loft", "floors": [{"id": "loft", "rect": [0, -3, 10, 3], "y": 5}], "solids": [[5, -0.5, 0.3, 2.5, 0, 2, [5, 7]]]}"#], &ground, &H);
        // below it one goes straight through under the wall
        let (low, _) = p.way3(&ground, [1.0, 2.0, 0.0], [9.0, 0.0], Some(2.0));
        assert_eq!(low, vec![[9.0, 0.0]]);
        // on the loft the way leads round the wall's end
        let (high, _) = p.way3(&ground, [1.0, 5.0, 0.0], [9.0, 0.0], Some(5.0));
        assert!(high.len() > 1 && high.iter().any(|q| q[1] > 2.2), "{high:?}");
        let went = walked(&p, &ground, [1.0, 5.0, 0.0], &high);
        assert!(went.iter().all(|q| (q[1] - 5.0).abs() < 0.01 && !p.inside_at(q[0], q[2], 5.0)));
    }

    #[test]
    fn nobody_walks_through_deep_water_where_a_dock_leads_over_it() {
        // land on both sides (1 m), water between (5 m deep in the middle; the sea at 0), a dock across at z 10..12
        let ground = Ground::valley(20.0, 1.0, -5.0);
        let p = Places::of(&[r#"{"id": "ford", "docks": [{"id": "bridge", "rect": [-19.5, 10, 19.5, 12], "y": 1.2}]}"#], &ground, &H);
        assert!(p.cell_free(-16.0, 5.0) && !p.cell_free(0.0, 5.0), "deep water is no way");
        let from = [-19.0, ground.height(-19.0, 0.0), 0.0];
        let (way, _) = p.way3(&ground, from, [19.0, 0.0], None);
        let went = walked(&p, &ground, from, &way);
        assert!(way.len() > 2 && went.iter().all(|q| q[1] >= -DEEP), "{way:?}");
        assert!(went.iter().any(|q| (q[1] - 1.2).abs() < 0.01 && q[0].abs() < 1.0), "over the dock");
    }

    #[test]
    fn a_way_costs_what_it_looks_at_however_large_the_place_is() {
        let ground = Ground::flat(100.0, 2.0);
        // the same errand (round a wall, thirty metres) in a place the size of the village and in one 540 by 380 m
        let wall = "[0, 0, 0.5, 8, 0, 3]";
        let small = format!(r#"{{"id": "village", "solids": [{wall}, [-40, -40, 1, 1, 0, 2], [40, 40, 1, 1, 0, 2]]}}"#);
        let large = format!(r#"{{"id": "town", "solids": [{wall}, [-270, -190, 1, 1, 0, 2], [270, 190, 1, 1, 0, 2]]}}"#);
        let mut out = Vec::new();
        for file in [&small, &large] {
            let p = Places::of(&[file.as_str()], &ground, &H);
            let cells = p.zones[0].free.len();
            let t = std::time::Instant::now();
            let mut corners = 0;
            for _ in 0..5 {
                corners = p.way([-15.0, 0.0], [15.0, 0.0]).0.len();
            }
            let per = t.elapsed().as_secs_f64() * 1000.0 / 5.0;
            assert!(corners >= 2, "round the wall");
            out.push((cells, WAY_LOOKED.with(|l| l.get()), per));
        }
        eprintln!("ways: village {} cells, looked at {}, {:.3} ms; town {} cells, looked at {}, {:.3} ms", out[0].0, out[0].1, out[0].2, out[1].0, out[1].1, out[1].2);
        assert!(out[1].0 > 10 * out[0].0, "the town's grid is many times the village's");
        assert_eq!(out[0].1, out[1].1, "the same errand looks at the same cells");
        assert!(out[1].2 < out[0].2 * 4.0 + 1.0, "{out:?}");
        // a spot walled in on all sides: the search gives up after WAY_MAX cells at most, and the way is straight
        let pen = r#"{"id": "pen", "solids": [[100, 96, 5, 0.5, 0, 3], [100, 104, 5, 0.5, 0, 3], [96, 100, 0.5, 5, 0, 3], [104, 100, 0.5, 5, 0, 3], [-270, -190, 1, 1, 0, 2], [270, 190, 1, 1, 0, 2]]}"#;
        let p = Places::of(&[pen], &ground, &H);
        let t = std::time::Instant::now();
        assert_eq!(p.way([-100.0, 0.0], [100.0, 100.0]).0, vec![[100.0, 100.0]]);
        let looked = WAY_LOOKED.with(|l| l.get());
        eprintln!("ways: no way in the town: looked at {looked} cells, {:.1} ms", t.elapsed().as_secs_f64() * 1000.0);
        assert!(looked <= WAY_MAX + 1 && looked > 1000);
    }

    #[test]
    fn two_places_load_side_by_side_and_no_id_may_be_there_twice() {
        let ground = Ground::flat(100.0, 2.0);
        let a = r#"{"id": "a", "solids": [[0, 0, 1, 1, 0, 2]], "seats": [{"id": "bench", "at": [3, 0]}], "npcs": [{"id": "ann", "name": "Ann", "pos": [4, 4]}]}"#;
        let b = r#"{"id": "b", "solids": [[60, 0, 1, 1, 0, 2], [60, 5, 1, 1, 0, 2, [9, 12]], {"box": [60, 9, 1, 1, 0, 2], "y": [0, 3]}],
                    "blocks": [{"box": [60, 13, 1, 1, 0], "y": [2, 4], "mat": "timber"}],
                    "seats": [{"id": "stool", "at": [63, 0], "y": 7.5}], "npcs": [{"id": "bob", "name": "Bob", "pos": [64, 4], "fuses": true}],
                    "floors": [{"id": "loft", "rect": [58, -2, 62, 2], "y": 9}], "foes": [{"id": "cap", "kind": "captain", "at": [70, 0], "y": 9}]}"#;
        let mut p = Places::empty();
        p.add(a.as_bytes(), &ground, &H).unwrap();
        p.add(b.as_bytes(), &ground, &H).unwrap();
        assert_eq!((p.zones.len(), p.npcs.len(), p.seats.len(), p.floors.len(), p.posts.len()), (2, 2, 2, 1, 1));
        assert_eq!((p.npcs[0].zone, p.npcs[1].zone, p.npcs[1].fuses, p.seats[1].y, p.posts[0].zone), (0, 1, true, Some(7.5), 1));
        // each place has its own solids and its own grid: a way inside one is found on it, between the two it is straight
        assert!(p.is_inside(0.0, 0.0) && p.is_inside(60.0, 0.0) && p.is_inside(60.0, 9.0) && p.is_inside(60.0, 13.0) && !p.is_inside(30.0, 0.0));
        assert!(!p.cell_free(0.0, 0.0) && !p.cell_free(60.0, 0.0) && p.cell_free(30.0, 0.0));
        assert!(p.same_grid([-3.0, 0.0], [3.0, 0.0]) && !p.same_grid([3.0, 0.0], [57.0, 0.0]));
        assert!(p.way([-3.0, 0.0], [3.0, 0.0]).0.len() > 1);
        assert_eq!(p.way([3.0, 0.0], [57.0, 0.0]).0, vec![[57.0, 0.0]]);
        // what is solid only high up is in nobody's way on the ground, and in the way of one up there
        assert!(!p.is_inside(60.0, 5.0) && p.path_free(57.0, 5.0, 60.0, 5.0, 2.0) && !p.path_free(57.0, 5.0, 60.0, 5.0, 9.0));
        // the middle of a place and how far it reaches
        assert!((p.zones[0].centre[0] - 1.5).abs() < 1.0 && p.zones[1].centre[0] > 55.0 && p.zones[1].radius > 5.0);
        // the same seat, villager or foe in a second place: the file is not taken, and the house would not start
        for clash in [r#"{"seats": [{"id": "bench", "at": [9, 9]}]}"#, r#"{"npcs": [{"id": "bob", "name": "Bob", "pos": [0, 0]}]}"#, r#"{"foes": [{"id": "cap", "kind": "x", "at": [0, 0]}]}"#] {
            let e = p.add(clash.as_bytes(), &ground, &H).unwrap_err();
            assert!(e.contains("twice"), "{e}");
        }
        assert_eq!((p.zones.len(), p.seats.len(), p.npcs.len()), (2, 2, 2));
        assert!(p.add(br#"{"solids": [[1, 2, 3]]}"#, &ground, &H).is_err());
    }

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
