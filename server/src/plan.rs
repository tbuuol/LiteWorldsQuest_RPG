//! What a place needs beyond what its author writes down, reckoned when the house starts (the user 2026-12-18:
//! nothing is baked any more, everything comes from code). A place file says where its houses, its well, its smithy
//! and its props stand and who lives there; from that this module makes
//!
//!   huts[i].layout   the furnishing of each house ([kind, x, z, turn_deg] in the house's own frame: x across, z from
//!                    the door (-z) to the back wall (+z))
//!   solids, doors, switches, spawn, benches
//!   seats, stores, clips, and everyone's day (where a place has a "life")
//!
//! and writes them into the place's JSON as the old bake did, so everything after it reads a place as before. The
//! client reckons its own part the same way (client/src/plan.js: both must agree to the centimetre; `lwq-house --plan
//! <file>` prints what this module makes of a file, tools/plancheck.sh holds the two against each other).
//! What an author writes of these lists himself (a solid, a seat) stays, what is reckoned comes after it.
//!
//! Beyond a village's parts a place may have (the sites of the wild; everything from the ground's heights):
//!   fire_benches [deg, ...]   a bench by the fire at that bearing from it (0 = +z, 90 = +x), three seats each
//!   shelters     [{pos, rot | to}]   an open shelter (four posts, a roof of thatch, a back wall of bark, a plank bed)
//!   blocks       [{box: [cx, cz, hx, hz, deg], up: [lo, hi] | y: [lo, hi], mat}]   boxes the client simply draws
//!   docks        [{id, rect, y}]   a pier: planks on piles, a floor to walk on
//!   foes         who stands there to be fought
//!   people       who lives there: [{.., pos, lookAt (where they work), bed: {hut, n} | {tent: i} | {shelter: i},
//!                noon: deg (the meal, standing by the fire at that bearing), sit: i (the evening on the i-th fire
//!                bench), hours: [up, noon, evening, bed]}]: becomes "npcs", each with its "day"
//!   ship, cave, plan: "genesis"   the pirates' ship, the spider cave, the town: plan_ship.rs, plan_cave.rs, plan_town.rs
//!
//! A spot of a "life" or a prop may stand in the frame of a house, the smithy ("forge"), the well or the fire:
//! {"of": "<hut id>" | "forge" | "well" | "fire", "at": [x, z]}: move the house and what belongs to it moves along.

use crate::ground::Ground;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::f64::consts::PI;

pub(crate) type P2 = [f64; 2];
/// a piece of furniture: (kind, x, z, turn in degrees) in its house's frame
type Item = (&'static str, f64, f64, f64);
/// [cx, cz, half x, half z, turn in degrees, height]
pub(crate) type Solid = [f64; 6];

// ---- the sites of the wild
/// a bench by the fire: its middle this far from the fire's
const FIRE_BENCH: f64 = 3.1;
/// a seat on it: this far from the plank's middle towards the fire
const SEAT_IN: f64 = 0.28;
/// a block that stands on the ground starts this far under its lowest corner
const SINK: f64 = 0.06;
/// the ground under one thing's foot differs by no more than this (m)
const FLAT: f64 = 0.12;
/// a tent is hollow: its sides' solids stand this far from its ridge line; its opening at -z is this wide
const TENT_SIDE: f64 = 1.25;
const TENT_DOOR: f64 = 1.4;
/// a mine's mouth: 3.4 wide, 3 deep, open at its front (-z)
const MINE: P2 = [1.7, 1.5];
/// the room a foe takes where it stands; foes stand at least so far from each other
const FOE_BODY: f64 = 0.45;
const FOE_APART: f64 = 1.2;
/// so much stays free round a trunk or a rock; the room one who stands takes
const TRUNK_ROOM: f64 = 0.3;
const STAND: f64 = 0.32;

/// the pieces drawn for any place beyond a village's: what each takes on the ground (half x, half z: a thing's own -z
/// is its front) and its solid (half x, half z, height; none: the prop's "h")
fn more(k: &str) -> Option<(f64, f64, f64, f64, Option<f64>)> {
    Some(match k {
        "tent" => (1.6, 1.8, 1.5, 1.7, Some(2.0)),
        "banner" => (0.15, 0.15, 0.1, 0.1, Some(3.2)),
        "signpost" => (0.12, 0.12, 0.1, 0.1, Some(2.3)),
        "standing_stone" => (0.45, 0.3, 0.45, 0.3, None),
        "wagon" => (1.0, 2.1, 0.95, 2.0, Some(2.2)),
        "tower" => (2.0, 2.0, 2.0, 2.0, Some(9.0)),
        "boat" => (0.8, 2.3, 0.8, 2.3, Some(0.6)),
        "net_rack" => (1.2, 0.2, 1.2, 0.12, Some(1.7)),
        "crab_pot" => (0.35, 0.35, 0.33, 0.33, Some(0.45)),
        "windmill" => (3.0, 3.0, 3.0, 3.0, Some(11.0)),
        _ => return None,
    })
}

const WALL: f64 = 0.32;
const WALL_H: f64 = 2.7;
const DOOR: f64 = 1.3;
/// from a table's edge (a hearth's front) to the middle of the bench or stool before it
const SEAT_GAP: f64 = 0.70;
/// half the depth of a bench's solid
const BENCH_HALF: f64 = 0.11;
const DUMMY_R: f64 = 0.35;
const DUMMY_ROOM: f64 = 1.2;
const DUMMY_H: f64 = 1.7;
/// the anvil's middle in the smithy's frame (client/src/places.js: smithy)
const ANVIL: P2 = [0.6, -0.9];
const BODY: f64 = 0.32;

// what the clips say (the figures' own: how long sitting down and getting up take, how far before a seat one stands,
// where the hands let go of a bucket (to the figure's left, ahead) or of logs)
const SIT_S: f64 = 1.6;
const STAND_S: f64 = 1.3;
const SIT_AHEAD: f64 = 0.16;
const W_LIES: f64 = 0.56;
const OFF_BUCKET: P2 = [-0.31, 0.17];
const OFF_WOOD: P2 = [0.0, W_LIES];
const BED_LIFT: f64 = 0.68;
const SEAT_LIFT: f64 = -0.025;
const SEAT_EACH: f64 = 0.6;
const HIPS: f64 = 0.33;

/// three.js: rotation.y by deg turns (x, z) like this
pub fn rot(x: f64, z: f64, deg: f64) -> (f64, f64) {
    let (s, c) = deg.to_radians().sin_cos();
    (x * c + z * s, -x * s + z * c)
}

/// rounded to n places, halves away from zero (client/src/plan.js rounds the same way)
pub fn rn(v: f64, n: i32) -> f64 {
    let k = 10f64.powi(n);
    let r = (v.abs() * k + 0.5).floor() / k;
    if v < 0.0 { 0.0 - r } else { r }
}

/// rounded to n places as the decimal number nearest to v, an exact half to the even digit (client: pyr)
pub fn pyr(v: f64, n: i32) -> f64 {
    if !v.is_finite() {
        return v;
    }
    let (a, q) = (v.abs(), v.abs() * 2f64.powi(n + 1));
    let r = if q.fract() == 0.0 && q % 2.0 == 1.0 {
        // an exact half
        let j = (a * 10f64.powi(n)).floor();
        (if j % 2.0 == 0.0 { j } else { j + 1.0 }) / 10f64.powi(n)
    } else {
        format!("{:.*}", n.max(0) as usize, a).parse().unwrap_or(a)
    };
    if v < 0.0 { 0.0 - r } else { r }
}

/// the point d from c at the bearing deg (0 = +z, 90 = +x)
fn bearing(c: P2, deg: f64, d: f64) -> P2 {
    let a = deg.to_radians();
    [pyr(c[0] + a.sin() * d, 2), pyr(c[1] + a.cos() * d, 2)]
}

/// an open shelter as blocks: (box, up lo, up hi, mat, stands on the ground)
fn shelter_blocks(pos: P2, deg: f64) -> Vec<([f64; 5], f64, f64, &'static str, bool)> {
    let (w, d, h) = (1.5, 1.2, 2.1); // half width, half depth, the posts' height
    let mut out: Vec<(f64, f64, f64, f64, f64, f64, &'static str, bool)> = Vec::new();
    for sx in [-1.0, 1.0] {
        for sz in [-1.0, 1.0] {
            out.push((sx * (w - 0.1), sz * (d - 0.1), 0.09, 0.09, 0.0, h, "timber", true));
        }
    }
    out.push((0.0, 0.0, w + 0.25, d + 0.25, h, h + 0.2, "thatch", false)); // the roof
    out.push((0.0, d - 0.1, w - 0.22, 0.05, 0.0, 1.7, "bark", true)); // the back wall, between the back posts
    out.push((-0.45, d - 0.72, 0.95, 0.42, 0.0, 0.32, "planks", true)); // a plank bed along it
    out.into_iter()
        .map(|(lx, lz, hx, hz, lo, hi, mat, on)| {
            let b = boxed(pos, deg, lx, lz, hx, hz, 0.0);
            ([b[0], b[1], b[2], b[3], b[4]], lo, hi, mat, on)
        })
        .collect()
}

/// one block at heights from the ground: what is drawn, and its solid if it stands on the ground
fn block(g: &Ground, b5: [f64; 5], up: [f64; 2], mat: &str, on_ground: bool, base: f64) -> (Value, Option<Value>) {
    let mid = g.plan_height(b5[0], b5[1]);
    let (lo, hi) = if on_ground {
        let mut m = mid;
        for c in corners([b5[0], b5[1]], b5[2], b5[3], b5[4]) {
            m = m.min(g.plan_height(c[0], c[1]));
        }
        (m - SINK, mid + up[1])
    } else {
        (base + up[0], base + up[1])
    };
    let bx = b5.map(|v| pyr(v, 3));
    let y = [pyr(lo, 3), pyr(hi, 3)];
    (json!({"box": bx, "y": y, "mat": mat}), on_ground.then(|| json!([bx[0], bx[1], bx[2], bx[3], bx[4], pyr(y[1] - y[0], 3), y])))
}

/// the solids of the props a village does not have
fn more_solids(props: &[Value]) -> Vec<Solid> {
    let mut s = Vec::new();
    for q in props {
        let (Some(at), k, r) = (q.get("pos").and_then(p2), text(q, "kind"), num(q, "rot", 0.0)) else { continue };
        if k == "tent" {
            // hollow: its two cloth sides, its back, and the front beside the opening
            for (lx, lz, hx, hz) in [
                (-TENT_SIDE, 0.0, 0.35, 1.7),
                (TENT_SIDE, 0.0, 0.35, 1.7),
                (0.0, 1.66, 1.6, 0.06),
                (-(TENT_DOOR / 2.0 + 1.6) / 2.0, -1.66, (1.6 - TENT_DOOR / 2.0) / 2.0, 0.06),
                ((TENT_DOOR / 2.0 + 1.6) / 2.0, -1.66, (1.6 - TENT_DOOR / 2.0) / 2.0, 0.06),
            ] {
                s.push(boxed(at, r, lx, lz, hx, hz, 2.0));
            }
        } else if k == "boat" {
            // in the water: nobody walks there
        } else if k == "windmill" {
            s.extend(round_solid(at, 3.0, 11.0));
        } else if let Some((_, _, hx, hz, h)) = more(k) {
            s.push(boxed(at, r, 0.0, 0.0, hx, hz, h.unwrap_or_else(|| num(q, "h", 2.5))));
        } else if k == "mine_mouth" {
            // its two cheeks and its back; between them one stands in its mouth
            for (lx, lz, hx, hz) in [(-MINE[0] + 0.2, 0.0, 0.2, MINE[1]), (MINE[0] - 0.2, 0.0, 0.2, MINE[1]), (0.0, MINE[1] - 0.25, MINE[0], 0.25)] {
                s.push(boxed(at, r, lx, lz, hx, hz, 2.8));
            }
        }
    }
    s
}

pub(crate) fn p2(v: &Value) -> Option<P2> {
    Some([v.get(0)?.as_f64()?, v.get(1)?.as_f64()?])
}
pub(crate) fn num(v: &Value, k: &str, or: f64) -> f64 {
    v.get(k).and_then(Value::as_f64).unwrap_or(or)
}
pub(crate) fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}
fn truthy(v: &Value, k: &str) -> bool {
    match v.get(k) {
        Some(Value::Bool(b)) => *b,
        Some(Value::Null) | None => false,
        Some(Value::Number(n)) => n.as_f64() != Some(0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(a)) => !a.is_empty(),
        Some(Value::Object(_)) => true,
    }
}
pub(crate) fn dist(a: P2, b: P2) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
fn deg_mod(d: f64) -> f64 {
    d.rem_euclid(360.0)
}

/// a box at local (lx, lz) of a thing at (ox, oz) turned by deg
pub(crate) fn boxed(o: P2, deg: f64, lx: f64, lz: f64, hx: f64, hz: f64, h: f64) -> Solid {
    let (dx, dz) = rot(lx, lz, deg);
    [rn(o[0] + dx, 3), rn(o[1] + dz, 3), rn(hx, 3), rn(hz, 3), deg_mod(deg), h]
}
/// something round as two boxes, one turned by 45 degrees: eight corners
pub(crate) fn round_solid(at: P2, r: f64, h: f64) -> [Solid; 2] {
    [[at[0], at[1], r, r, 0.0, h], [at[0], at[1], r, r, 45.0, h]]
}

/// furniture: footprint half sizes (x, z) before its own turn, and whether one bumps into it
fn furn(k: &str) -> (f64, f64, bool) {
    match k {
        "bed" => (1.0, 0.5, true),
        "table" => (0.75, 0.42, true),
        "longtable" => (1.6, 0.5, true),
        "bench" => (0.9, 0.18, false),
        "longbench" => (1.6, 0.18, false),
        "stool" => (0.2, 0.2, false),
        "shelf" => (0.6, 0.2, true),
        "chest" => (0.45, 0.28, true),
        "barrel" => (0.34, 0.34, true),
        "crate" => (0.4, 0.4, true),
        "sacks" => (0.4, 0.3, false),
        "rug" => (1.0, 0.7, false),
        "hearth" => (0.75, 0.5, true),
        "firepit" => (1.6, 0.65, true),
        "throne" => (0.45, 0.4, true),
        "post" => (0.16, 0.16, true),
        "rack" => (0.6, 0.15, true),
        "cupboard" => (0.5, 0.25, true),
        "counter" => (1.0, 0.3, true),
        "pot" => (0.2, 0.2, false),
        "chandelier" => (0.1, 0.1, false),
        "candlestand" => (0.2, 0.2, false),
        "shields" => (0.6, 0.05, false),
        "herbs" => (0.6, 0.1, false),
        "firewood" => (0.5, 0.25, true),
        _ => (0.3, 0.3, false),
    }
}
/// what the furniture really takes (half sizes x, z as built by client/src/houses.js) and how tall it stands;
/// none: on the floor, up in the air, on a wall, on the hearth
fn real(k: &str) -> Option<(f64, f64, f64)> {
    Some(match k {
        "bed" => (1.04, 0.52, 1.05),
        "table" => (0.76, 0.43, 0.8),
        "longtable" => (1.61, 0.51, 0.8),
        "bench" => (0.8, 0.15, 0.48),
        "longbench" => (1.55, 0.15, 0.48),
        "stool" => (0.2, 0.2, 0.48),
        "shelf" => (0.62, 0.2, 1.95),
        "chest" => (0.47, 0.29, 0.6),
        "barrel" => (0.36, 0.36, 0.95),
        "crate" => (0.4, 0.4, 1.35),
        "sacks" => (0.5, 0.35, 0.45),
        "hearth" => (0.88, 0.5, 2.4),
        "firepit" => (1.72, 0.76, 0.3),
        "throne" => (0.62, 0.45, 2.45),
        "post" => (0.16, 0.16, 3.0),
        "rack" => (0.62, 0.13, 1.95),
        "counter" => (1.06, 0.33, 1.1),
        "firewood" => (0.45, 0.36, 0.45),
        "candlestand" => (0.25, 0.18, 1.45),
        _ => return None,
    })
}
/// outside: what a prop takes on the ground ([centre x, z in its frame], half x, z)
fn prop_ground(k: &str) -> Option<(P2, f64, f64)> {
    Some(match k {
        "barrel" => ([0.0, 0.0], 0.36, 0.36),
        "crate" => ([0.0, 0.0], 0.4, 0.4),
        "bench" => ([0.0, 0.0], 0.95, 0.22),
        "stump" => ([0.0, 0.0], 0.46, 0.46),
        "haystack" => ([0.0, 0.0], 1.15, 1.15),
        "logpile" => ([0.0, 0.0], 1.45, 0.9),
        "lamppost" => ([0.2, 0.0], 0.35, 0.12),
        "cart" => ([0.95, 0.0], 2.1, 0.9),
        "stall" => ([0.0, 0.0], 1.45, 0.95),
        "runestone" => ([0.0, 0.0], 0.7, 0.5),
        "mine_mouth" => ([0.0, 0.0], MINE[0], MINE[1]),
        _ => {
            let m = more(k)?;
            ([0.0, 0.0], m.0, m.1)
        }
    })
}
/// a prop nobody walks through: its box's half sizes
fn prop_solid(k: &str) -> Option<(f64, f64)> {
    Some(match k {
        "barrel" => (0.35, 0.35),
        "crate" => (0.45, 0.45),
        "cart" => (1.0, 0.7),
        "haystack" => (1.0, 1.0),
        "logpile" => (1.4, 0.6),
        "stall" => (1.3, 0.7),
        "runestone" => (0.45, 0.3),
        _ => return None,
    })
}

struct Hut {
    id: String,
    pos: P2,
    size: P2,
    rot: f64,
    hall: bool,
    inside: Vec<String>,
    chimney: bool,
    wall_h: f64,
    door_w: f64,
    windows: usize,
    porch: Option<P2>,
    door: Option<(String, String)>,
    spawn: bool,
    layout: Vec<Item>,
}

impl Hut {
    fn read(h: &Value) -> Option<Hut> {
        let size = p2(h.get("size")?)?;
        let porch = if truthy(h, "porch") { Some(h.get("porch").and_then(p2).unwrap_or([(size[0] - 1.0).min(6.0), 1.9])) } else { None };
        let mut out = Hut {
            id: text(h, "id").to_string(),
            pos: p2(h.get("pos")?)?,
            size,
            rot: num(h, "rot", 0.0),
            hall: text(h, "style") == "hall",
            inside: h.get("inside").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default(),
            chimney: truthy(h, "chimney"),
            wall_h: num(h, "wallH", WALL_H),
            door_w: num(h, "doorW", DOOR),
            windows: num(h, "windows", 1.0) as usize,
            porch,
            door: h.get("door").filter(|d| d.is_object()).map(|d| (text(d, "id").to_string(), d.get("label").and_then(Value::as_str).unwrap_or("Door").to_string())),
            spawn: truthy(h, "spawn"),
            layout: Vec::new(),
        };
        out.layout = out.furnish();
        Some(out)
    }

    /// the furnishing of the house in its own frame (door at -z), from its style and its "inside" list
    fn furnish(&self) -> Vec<Item> {
        let (hw, hd, m) = (self.size[0] / 2.0, self.size[1] / 2.0, 0.36); // m: off the inside of the walls
        let mut l: Vec<Item> = Vec::new();
        let mut add = |k: &'static str, x: f64, z: f64, r: f64| l.push((k, rn(x, 2), rn(z, 2), r));
        if self.hall {
            // the elder's hall: a long fire pit in the middle, tables and benches either side of it, the elder's seat
            // at the back with a rug before it, beds in the back corners, posts carrying the roof beams, shelves,
            // chests, a rack of weapons and shields on the walls, a ring of candles over the fire
            add("firepit", 0.0, 0.5, 0.0);
            add("chandelier", 0.0, 0.5, 0.0);
            for s in [-1.0, 1.0] {
                // (a bench stands SEAT_GAP off its table's edge: who sits down or gets up stands between the two)
                add("longtable", s * 4.4, -1.2, 0.0);
                add("longbench", s * 4.4, -1.71 - SEAT_GAP, 0.0);
                add("longbench", s * 4.4, -0.69 + SEAT_GAP, 0.0);
                add("post", s * 2.6, -2.2, 0.0);
                add("post", s * 2.6, 2.4, 0.0);
                add("bed", s * (hw - m - 1.0), hd - m - 0.55, 0.0);
                add("chest", s * (hw - m - 1.0), hd - m - 1.45, 180.0);
                add("shelf", s * (hw - m - 0.2), 0.9, -s * 90.0);
                add("barrel", s * (hw - m - 0.4), -hd + m + 0.45, 0.0);
                add("barrel", s * (hw - m - 1.15), -hd + m + 0.4, 0.0);
                add("shields", s * (hw - 0.3), -0.85, -s * 90.0); // between the two windows
            }
            add("throne", 0.0, hd - m - 0.5, 180.0);
            add("rug", 0.0, hd - m - 1.9, 0.0);
            add("rack", -2.0, hd - m - 0.15, 180.0);
            add("herbs", 2.0, hd - 0.4, 180.0);
            add("rug", 0.0, -hd + m + 1.2, 0.0);
            return l;
        }
        // the smaller houses, each laid out on its own (inside the walls 0.3 m thick, the doorway free, nothing tall
        // before a window in the side walls; fits() holds every layout to that). A hearth stands against the back
        // wall with its chimney through the roof; furniture faces +z in its own frame, so what stands at the back is
        // turned 180.
        let (iw, idp) = (hw - 0.3, hd - 0.3); // the inside: x within +-iw, z within +-idp
        let has = |k: &str| self.inside.iter().any(|x| x == k);
        match self.id.as_str() {
            "kitchen" => {
                add("hearth", hw - 1.2, hd - 0.82, 180.0);
                add("pot", hw - 1.2, hd - 1.10, 0.0); // at the hearth's front, where the cook reaches it
                add("firewood", hw - 2.48, idp - 0.45, 90.0);
                add("table", 0.0, 0.0, 0.0);
                add("stool", -0.76 - SEAT_GAP, -0.3, 0.0);
                add("stool", -0.76 - SEAT_GAP, 0.3, 0.0);
                add("stool", 0.45, 0.43 + SEAT_GAP, 0.0); // (none before the door, where the boy stops by the table or the cook at her wood)
                add("counter", iw - 0.33, -0.6, -90.0);
                add("barrel", iw - 0.37, -idp + 0.37, 0.0);
                add("shelf", -iw + 0.2, -idp + 0.62, 90.0);
                add("sacks", 1.7, -idp + 0.36, 0.0);
                // the cook's bed along the back wall, the boy's along the side wall
                add("bed", -iw + 1.04, idp - 0.53, 0.0);
                add("bed", -iw + 0.53, -0.15, 90.0);
                add("herbs", 0.0, hd - 0.4, 180.0);
            }
            "woodcutter" => {
                add("bed", -iw + 1.04, idp - 0.53, 0.0);
                add("candlestand", 0.31, idp - 0.3, 0.0);
                add("rack", iw - 0.13, idp - 0.62, -90.0);
                add("barrel", iw - 0.37, -idp + 0.42, 0.0);
                add("chest", -iw + 0.3, -0.1, 90.0);
            }
            "guest" => {
                add("bed", -iw + 1.04, idp - 0.53, 0.0);
                add("hearth", hw - 1.2, hd - 0.82, 180.0);
                add("firewood", iw - 0.37, 0.46, 90.0);
                add("chest", -iw + 1.04, idp - 1.4, 180.0);
                add("stool", hw - 1.5, hd - 0.82 - 0.5 - SEAT_GAP, 0.0); // the stool before the hearth
                add("rug", -0.3, 0.2, 0.0);
            }
            "guard" => {
                // the guardhouse: two beds for the two who rest, their weapons on the wall
                add("bed", -iw + 1.04, idp - 0.53, 0.0);
                add("bed", iw - 1.04, idp - 0.53, 0.0);
                add("rack", -iw + 0.13, -1.3, 90.0);
                add("chest", iw - 0.31, -0.5, 90.0);
                add("barrel", iw - 0.37, -idp + 0.42, 0.0);
            }
            "store" => {
                add("shelf", -1.3, idp - 0.2, 180.0);
                add("shelf", 0.0, idp - 0.2, 180.0);
                add("crate", iw - 0.42, idp - 0.42, 0.0);
                add("crate", -iw + 0.52, -idp + 0.62, 15.0);
                add("sacks", iw - 0.52, -0.3, 0.0);
                add("barrel", iw - 0.37, -idp + 0.42, 0.0);
                add("counter", 0.0, -0.2, 0.0);
            }
            _ => {
                // any other house: a bed, a table, a barrel, from its "inside" list
                if has("bed") {
                    add("bed", -iw + 1.04, idp - 0.53, 0.0);
                }
                if self.chimney {
                    add("hearth", hw - 1.2, hd - 0.82, 180.0);
                }
                if has("table") {
                    add("table", if has("bed") { 0.6 } else { 0.0 }, -0.2, 0.0);
                }
                if has("barrel") {
                    add("barrel", iw - 0.37, -idp + 0.42, 0.0);
                }
                if has("rug") {
                    add("rug", 0.0, 0.2, 0.0);
                }
            }
        }
        l
    }

    /// a point of the house's frame in the place's
    fn out(&self, lx: f64, lz: f64) -> P2 {
        let (x, z) = rot(lx, lz, self.rot);
        [self.pos[0] + x, self.pos[1] + z]
    }

    /// everything in the house has room: nothing in another, in a wall, in the doorway, tall before a window
    fn fits(&self) -> Vec<String> {
        let (hw, hd) = (self.size[0] / 2.0, self.size[1] / 2.0);
        let mut bad = Vec::new();
        let win_bottom = 0.12 + if self.hall { 1.9 } else { 1.55 } - 0.33;
        let d = self.size[1];
        let wins: Vec<f64> = if self.windows <= 1 { vec![0.0] } else { (0..self.windows).map(|i| -d / 2.0 + (i as f64 + 0.5) * d / self.windows as f64).collect() };
        let items: Vec<(&str, f64, f64, f64, [P2; 4])> =
            self.layout.iter().filter_map(|&(k, x, z, r)| real(k).map(|(a, b, t)| (k, x, z, t, corners([x, z], a, b, r)))).collect();
        let door = corners([0.0, -hd + 0.75], self.door_w / 2.0 + 0.15, 0.75, 0.0);
        for (i, (k, x, z, tall, c)) in items.iter().enumerate() {
            if c.iter().any(|q| q[0].abs() > hw - 0.3 + 0.02 || q[1].abs() > hd - 0.3 + 0.02) {
                bad.push(format!("{}: {k} at ({x}, {z}) in a wall", self.id));
            }
            if overlap(c, &door, 0.01) {
                bad.push(format!("{}: {k} at ({x}, {z}) in the doorway", self.id));
            }
            if *tall > win_bottom {
                for sx in [-1.0, 1.0] {
                    for wz in &wins {
                        if overlap(c, &corners([sx * (hw - 0.45), *wz], 0.45, 0.55, 0.0), 0.01) {
                            bad.push(format!("{}: {k} at ({x}, {z}) before a window", self.id));
                        }
                    }
                }
            }
            for (k2, x2, z2, _, c2) in &items[i + 1..] {
                if overlap(c, c2, 0.01) {
                    bad.push(format!("{}: {k} at ({x}, {z}) and {k2} at ({x2}, {z2}) in each other", self.id));
                }
            }
        }
        bad
    }
}

pub(crate) fn corners(at: P2, hx: f64, hz: f64, deg: f64) -> [P2; 4] {
    [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].map(|(sx, sz)| {
        let (a, b) = rot(sx * hx, sz * hz, deg);
        [at[0] + a, at[1] + b]
    })
}

/// two turned rectangles (their corners) overlap (more than slack)? separating axes
pub(crate) fn overlap(a: &[P2; 4], b: &[P2; 4], slack: f64) -> bool {
    for p in [a, b] {
        for i in 0..4 {
            let (p1, p2) = (p[i], p[(i + 1) % 4]);
            let (nx, nz) = (p2[1] - p1[1], p1[0] - p2[0]);
            let ln = nx.hypot(nz);
            let (nx, nz) = (nx / ln, nz / ln);
            let span = |q: &[P2; 4]| q.iter().fold((f64::MAX, f64::MIN), |(lo, hi), c| { let v = c[0] * nx + c[1] * nz; (lo.min(v), hi.max(v)) });
            let ((alo, ahi), (blo, bhi)) = (span(a), span(b));
            if ahi - slack <= blo || bhi - slack <= alo {
                return false;
            }
        }
    }
    true
}

/// the frames a spot may stand in: the houses, the smithy, the well, the fire
struct Frames {
    named: Vec<(String, P2, f64)>,
}

impl Frames {
    fn read(p: &Value, huts: &[Hut]) -> Frames {
        let mut named: Vec<(String, P2, f64)> = huts.iter().map(|h| (h.id.clone(), h.pos, h.rot)).collect();
        if let Some(at) = p.get("forge").and_then(|f| f.get("pos")).and_then(p2) {
            named.push(("forge".into(), at, num(&p["forge"], "rot", 0.0)));
        }
        if let Some(at) = p.get("well").and_then(|f| f.get("pos")).and_then(p2) {
            named.push(("well".into(), at, num(&p["well"], "rot", 30.0)));
        }
        if let Some(at) = p.get("fire").and_then(|f| f.get("pos")).and_then(p2) {
            named.push(("fire".into(), at, 0.0));
        }
        Frames { named }
    }
    fn of(&self, v: &Value) -> Option<(P2, f64)> {
        let id = v.get("of")?.as_str()?;
        self.named.iter().find(|f| f.0 == id).map(|f| (f.1, f.2))
    }
    /// a point written in v's frame ("of"; none: the place's own), in the place's
    fn point(&self, v: &Value, l: P2) -> P2 {
        match self.of(v) {
            None => l,
            Some((o, d)) => {
                let (x, z) = rot(l[0], l[1], d);
                [rn(o[0] + x, 2), rn(o[1] + z, 2)]
            }
        }
    }
    /// a yaw written in degrees in v's frame, as radians in the place's (-pi .. pi]
    fn yaw(&self, v: &Value, deg: f64) -> f64 {
        let mut d = (deg + self.of(v).map_or(0.0, |f| f.1)).rem_euclid(360.0);
        if d > 180.0 {
            d -= 360.0;
        }
        d.to_radians()
    }
}

/// somebody's place: where, looking where
#[derive(Clone)]
struct Spot {
    at: P2,
    face: P2,
    yaw: f64,
    act: String,
    lift: Option<f64>,
}

impl Spot {
    fn read(fr: &Frames, v: &Value) -> Option<Spot> {
        let at = fr.point(v, p2(v.get("at")?)?);
        let yaw = fr.yaw(v, num(v, "yaw", 0.0));
        let face = v.get("face").and_then(p2).map(|f| fr.point(v, f)).unwrap_or([rn(at[0] + 3.0 * yaw.sin(), 2), rn(at[1] + 3.0 * yaw.cos(), 2)]);
        Some(Spot { at, face, yaw, act: text(v, "do").to_string(), lift: v.get("lift").and_then(Value::as_f64) })
    }
    fn stage(&self) -> Value {
        let mut o = json!({"at": self.at, "face": self.face});
        if !self.act.is_empty() {
            o["do"] = json!(self.act);
        }
        if let Some(l) = self.lift {
            o["lift"] = json!(l);
        }
        o
    }
}

/// a stage of a day from the hour `from`
fn st(from: f64, mut o: Value) -> Value {
    o["from"] = json!(rn(from.rem_euclid(24.0), 3));
    o
}
fn hour(s: &Value) -> f64 {
    num(s, "from", 0.0)
}
fn by_hour(mut day: Vec<Value>) -> Vec<Value> {
    day.sort_by(|a, b| hour(a).partial_cmp(&hour(b)).unwrap_or(std::cmp::Ordering::Equal));
    day
}
/// the house's yaw of one who stands at `at` and looks to `face`
fn yaw_of(at: P2, face: P2) -> f64 {
    (face[0] - at[0]).atan2(face[1] - at[1])
}
/// where the thing is when one who stands at `at` and looks to `face` lets go of it
fn set_down(off: P2, at: P2, face: P2) -> P2 {
    let (fx, fz) = yaw_of(at, face).sin_cos();
    [rn(at[0] + fx * off[1] + fz * off[0], 2), rn(at[1] + fz * off[1] - fx * off[0], 2)]
}
/// where one stands, looking along yaw, whose hands then are at the thing
fn stand_for(off: P2, thing: P2, yaw: f64) -> P2 {
    let (fx, fz) = yaw.sin_cos();
    [rn(thing[0] - fx * off[1] - fz * off[0], 2), rn(thing[1] - fz * off[1] + fx * off[0], 2)]
}
/// a and b stand face to face from t and talk in turns, a first; gives when they are done
fn words(t: f64, da: &mut Vec<Value>, pa: P2, db: &mut Vec<Value>, pb: P2, turns: usize) -> f64 {
    let each = 0.02;
    for k in 0..turns {
        let h = t + k as f64 * each;
        da.push(st(h, if k % 2 == 0 { json!({"at": pa, "face": pb, "talk": true}) } else { json!({"at": pa, "face": pb}) }));
        db.push(st(h, if k % 2 == 1 { json!({"at": pb, "face": pa, "talk": true}) } else { json!({"at": pb, "face": pa}) }));
    }
    t + turns as f64 * each
}

struct Store {
    id: &'static str,
    wood: bool,
    at: P2,
    yaw: f64,
    start: i64,
    max: i64,
    grow: Vec<f64>,
    burn: Vec<f64>,
}

impl Store {
    fn json(&self) -> Value {
        json!({"id": self.id, "kind": if self.wood { "wood" } else { "bucket" }, "at": self.at, "yaw": rn(self.yaw, 4), "start": self.start, "max": self.max, "grow": self.grow, "burn": self.burn})
    }
}

/// what was reckoned for a place, kept for looking it over (check)
pub struct Plan {
    huts: Vec<Hut>,
    solids: Vec<Solid>,
    stores: Vec<Store>,
    seats: Vec<Value>,
    /// the seats inside houses (their ids)
    indoors: Vec<String>,
    /// (who, its day)
    days: Vec<(String, Vec<Value>)>,
    /// where the smith works
    smith: Vec<P2>,
    anvil: Option<P2>,
    /// what stands at heights of its own: [.., height, [from, to]] (after the solids in the place's list)
    ranged: Vec<Value>,
    /// what takes room on the ground beside houses and props: (whose, name, corners)
    marks: Vec<(String, String, [P2; 4])>,
    /// who lives at a site of the wild: (who, its day)
    folk: Vec<(String, Vec<Value>)>,
    /// what was amiss while reckoning
    pub wrong: Vec<String>,
}

/// what a place is held against when it is checked: the ground, and what grows and lies on it
pub struct Lay<'a> {
    pub ground: Option<&'a Ground>,
    pub flora: Option<&'a Flora>,
}

/// the trees' trunks, the rocks, the ferns and bushes of a module (content/<module>/flora)
pub struct Flora {
    /// (x, z, the trunk's radius)
    trees: Vec<(f64, f64, f64)>,
    /// (x, z, its reach, its kind)
    rocks: Vec<(f64, f64, f64, String)>,
    /// (x, z, its kind): ferns and bushes
    soft: Vec<(f64, f64, String)>,
}

impl Flora {
    pub fn load(dir: &std::path::Path) -> Option<Flora> {
        let fl: Value = serde_json::from_slice(&std::fs::read(dir.join("flora.json")).ok()?).ok()?;
        let kinds = |k: &str| -> Vec<String> { fl[k]["kinds"].as_array().map(|a| a.iter().map(|v| v.as_str().unwrap_or("").to_string()).collect()).unwrap_or_default() };
        let (tk, ck) = (kinds("trees"), kinds("clutter"));
        let mut out = Flora { trees: Vec::new(), rocks: Vec::new(), soft: Vec::new() };
        let i16le = |b: &[u8]| i16::from_le_bytes([b[0], b[1]]) as f64 / 10.0;
        for r in std::fs::read(dir.join(fl["trees"]["file"].as_str()?)).ok()?.chunks_exact(6) {
            let kind = tk.get(r[5] as usize).map(String::as_str).unwrap_or("");
            out.trees.push((i16le(&r[0..2]), i16le(&r[2..4]), fl["solid"]["tree"][kind].as_f64().unwrap_or(0.35) * r[4] as f64 / 50.0));
        }
        for r in std::fs::read(dir.join(fl["clutter"]["file"].as_str()?)).ok()?.chunks_exact(7) {
            let kind = ck.get(r[5] as usize).map(String::as_str).unwrap_or("");
            let (x, z, size, c) = (i16le(&r[0..2]), i16le(&r[2..4]), r[4] as f64 / 20.0, &fl["solid"]["clutter"][kind]);
            if kind == "fern" || kind == "bush" {
                out.soft.push((x, z, kind.to_string()));
            } else if c.is_object() && !(kind == "stone" && size < num(c, "min", 0.8)) {
                out.rocks.push((x, z, (num(c, "r", 0.0) + num(c, "len", 0.0)) * size, kind.to_string())); // (a capsule: its whole reach, to be safe)
            }
        }
        Some(out)
    }
}

/// what a larger plan built beside a place's houses and props (the town's wall, its halls' walls)
pub(crate) struct Beside {
    pub flat: Vec<Solid>,
    pub ranged: Vec<Value>,
    /// (name, [cx, cz, hx, hz, deg]): what takes room on the ground
    pub marks: Vec<(String, [f64; 5])>,
    pub wrong: Vec<String>,
}

/// Writes into the place what its author leaves to the house (see the head of this file). ground: the land's heights
/// (a village on level ground needs none). A place another tool has made ("baked_by") is left alone: none.
pub fn complete(p: &mut Value, ground: Option<&Ground>) -> Option<Plan> {
    if !p.is_object() || p.get("baked_by").is_some() {
        return None;
    }
    let mut wrong = Vec::new();
    if let Some(g) = ground {
        if p.get("ship").is_some_and(Value::is_object) {
            wrong.extend(crate::plan_ship::plan(p, g));
        }
        if p.get("cave").is_some_and(Value::is_object) {
            wrong.extend(crate::plan_cave::plan(p, g));
        }
    }
    let town = (text(p, "plan") == "genesis").then(|| crate::plan_town::plan(p));
    if let Some(t) = &town {
        wrong.extend(t.wrong.iter().cloned());
    }
    // -- a bench by the fire at each bearing
    let hearth = p.get("fire").and_then(|f| f.get("pos")).and_then(p2);
    let mut fire_benches: Vec<(P2, f64)> = Vec::new();
    let mut blocks: Vec<Value> = Vec::new();
    let mut ranged: Vec<Value> = town.as_ref().map(|t| t.ranged.clone()).unwrap_or_default();
    let mut grounds: Vec<P2> = Vec::new(); // the middle of everything that takes room on the ground
    let mut marks: Vec<(String, String, [P2; 4])> = Vec::new();
    let mut shelters: Vec<(P2, f64)> = Vec::new();
    {
        let o = p.as_object_mut().unwrap();
        if let (Some(list), Some(c)) = (o.remove("fire_benches"), hearth) {
            for d in list.as_array().into_iter().flatten().filter_map(Value::as_f64) {
                let at = bearing(c, d, FIRE_BENCH);
                if let Some(a) = o.entry("props").or_insert_with(|| json!([])).as_array_mut() {
                    a.push(json!({"kind": "bench", "pos": at, "rot": pyr(d.rem_euclid(180.0), 1)}));
                }
                fire_benches.push((at, d));
            }
        }
        // -- shelters and blocks: their heights from the ground, and what of them stands on it
        let mut block_solids: Vec<Value> = Vec::new();
        if let (Some(list), Some(g)) = (o.remove("shelters"), ground) {
            for (n, sh) in list.as_array().into_iter().flatten().enumerate() {
                let Some(at) = sh.get("pos").and_then(p2) else { continue };
                // (its open front, -z, looks to "to")
                let deg = match sh.get("to").and_then(p2) {
                    Some(to) => pyr((-(to[0] - at[0])).atan2(-(to[1] - at[1])).to_degrees(), 1),
                    None => num(sh, "rot", 0.0),
                };
                let (base, group) = (g.plan_height(at[0], at[1]), format!("shelter {}", n + 1));
                let mut roof = None;
                for (b5, lo, hi, mat, on) in shelter_blocks(at, deg) {
                    let (blk, sol) = block(g, b5, [lo, hi], mat, on, base);
                    if on {
                        grounds.push([b5[0], b5[1]]);
                        marks.push((group.clone(), format!("{group} at ({}, {})", at[0], at[1]), corners([b5[0], b5[1]], b5[2], b5[3], b5[4])));
                    } else {
                        roof = Some(b5);
                    }
                    blocks.push(blk);
                    block_solids.extend(sol);
                }
                if let Some(r) = roof {
                    grounds.push([r[0], r[1]]);
                    marks.push((group.clone(), format!("{group} at ({}, {}) (under its roof)", at[0], at[1]), corners([r[0], r[1]], r[2], r[3], r[4])));
                }
                shelters.push((at, deg));
            }
        }
        if let Some(list) = o.remove("blocks") {
            for (n, b) in list.as_array().into_iter().flatten().enumerate() {
                let bx: Vec<f64> = b["box"].as_array().map(|a| a.iter().filter_map(Value::as_f64).collect()).unwrap_or_default();
                if bx.len() < 5 {
                    blocks.push(b.clone());
                    continue;
                }
                let b5 = [bx[0], bx[1], bx[2], bx[3], bx[4]];
                match (b.get("up").and_then(p2), ground) {
                    (Some(up), Some(g)) => {
                        let (blk, sol) = block(g, b5, up, text(b, "mat"), true, 0.0);
                        blocks.push(blk);
                        block_solids.extend(sol);
                    }
                    _ => blocks.push(b.clone()),
                }
                grounds.push([b5[0], b5[1]]);
                marks.push((format!("block {}", n + 1), format!("block {}", n + 1), corners([b5[0], b5[1]], b5[2], b5[3], b5[4])));
            }
        }
        if !blocks.is_empty() {
            o.insert("blocks".into(), Value::Array(blocks));
        }
        ranged.extend(block_solids);
    }
    if let Some(t) = &town {
        for (n, b) in &t.marks {
            marks.push((format!("beside {n}"), n.clone(), corners([b[0], b[1]], b[2], b[3], b[4])));
        }
    }
    let huts: Vec<Hut> = p.get("huts").and_then(Value::as_array).map(|a| a.iter().filter_map(Hut::read).collect()).unwrap_or_default();
    let fr = Frames::read(p, &huts);

    // -- props that belong to a house stand in its frame
    if let Some(props) = p.get_mut("props").and_then(Value::as_array_mut) {
        for q in props.iter_mut() {
            let Some((_, d)) = fr.of(q) else { continue };
            let Some(l) = q.get("pos").and_then(p2) else { continue };
            let w = fr.point(q, l);
            let r = deg_mod(num(q, "rot", 0.0) + d);
            let o = q.as_object_mut().unwrap();
            o.insert("pos".into(), json!(w));
            o.insert("rot".into(), json!(r));
            o.remove("of");
        }
    }

    // -- the houses: walls with the door's gap, furniture, porch posts, door, candles, where one wakes
    let (mut s, mut doors, mut switches, mut spawn): (Vec<Solid>, Vec<Value>, Vec<Value>, Option<Value>) = (Vec::new(), Vec::new(), Vec::new(), None);
    for h in &huts {
        let (hw, hd, t) = (h.size[0] / 2.0, h.size[1] / 2.0, WALL / 2.0);
        let (x, r, wh) = (h.pos, h.rot, h.wall_h);
        s.push(boxed(x, r, 0.0, hd - t, hw, t, wh)); // back wall (+z local)
        s.push(boxed(x, r, -hw + t, 0.0, t, hd, wh)); // left
        s.push(boxed(x, r, hw - t, 0.0, t, hd, wh)); // right
        let side = (hw - h.door_w / 2.0) / 2.0; // front (-z local) with the door gap
        s.push(boxed(x, r, -hw + side, -hd + t, side, t, wh));
        s.push(boxed(x, r, hw - side, -hd + t, side, t, wh));
        for (i, &(k, lx, lz, _)) in h.layout.iter().enumerate() {
            // candles one can light and put out
            if matches!(k, "table" | "longtable" | "candlestand" | "chandelier") {
                let (dx, dz) = rot(lx, lz, r);
                switches.push(json!({"id": format!("{}_{k}_{i}", h.id), "at": [rn(x[0] + dx, 3), rn(x[1] + dz, 3)]}));
            }
        }
        for &(k, lx, lz, fr_) in &h.layout {
            let (fx, fz, solid) = furn(k);
            if solid {
                let mut b = boxed(x, r, lx, lz, fx, fz, 1.0);
                b[4] = deg_mod(r + fr_);
                s.push(b);
            }
        }
        if let Some([pw, pd]) = h.porch {
            // the porch: posts at its front corners
            for sg in [-1.0, 1.0] {
                s.push(boxed(x, r, sg * (pw / 2.0 - 0.15), -hd - pd + 0.15, 0.16, 0.16, 2.6));
            }
        }
        if let Some((id, label)) = &h.door {
            let (dx, dz) = rot(0.0, -hd, r);
            doors.push(json!({"id": id, "label": label, "at": [rn(x[0] + dx, 3), rn(x[1] + dz, 3)], "solid": boxed(x, r, 0.0, -hd + 0.12, h.door_w / 2.0, 0.1, wh)}));
        }
        if h.spawn {
            // inside, two metres in from the door, facing in
            let (sx, sz) = rot(0.0, -hd + 2.2, r);
            spawn = Some(json!([rn(x[0] + sx, 3), rn(x[1] + sz, 3), rn((r + 180.0).to_radians().rem_euclid(2.0 * PI), 4)]));
        }
    }
    // -- the palisade: four sides, each broken by its gates
    if let Some(f) = p.get("fence").filter(|f| f.is_object()) {
        if let Some(rect) = f.get("rect").and_then(Value::as_array).filter(|a| a.len() >= 4) {
            let v = |i: usize| rect[i].as_f64().unwrap_or(0.0);
            let (x0, z0, x1, z1, t) = (v(0), v(1), v(2), v(3), 0.25);
            let gates: Vec<(String, P2)> = match f.get("gates").and_then(Value::as_array).filter(|a| !a.is_empty()) {
                Some(a) => a.iter().filter_map(|g| Some((text(g, "side").to_string(), p2(g.get("at")?)?))).collect(),
                None => vec![("s".into(), f.get("gate").and_then(p2).unwrap_or([0.0, 0.0]))],
            };
            for (side, c, a0, a1, along_x) in [("n", z0, x0, x1, true), ("s", z1, x0, x1, true), ("w", x0, z0, z1, false), ("e", x1, z0, z1, false)] {
                let mut cuts: Vec<P2> = gates.iter().filter(|g| g.0 == side).map(|g| g.1).collect();
                cuts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
                cuts.push([a1, a1]);
                let mut a = a0;
                for [g0, g1] in cuts {
                    if g0 - a > 0.01 {
                        let (m, hh) = ((a + g0) / 2.0, (g0 - a) / 2.0);
                        s.push(if along_x { [m, c, hh, t, 0.0, 3.2] } else { [c, m, t, hh, 0.0, 3.2] });
                    }
                    a = g1;
                }
            }
        }
    }
    if let Some(at) = p.get("well").and_then(|w| w.get("pos")).and_then(p2) {
        s.push([at[0], at[1], 0.95, 0.95, 0.0, 1.0]);
    }
    let forge = p.get("forge").and_then(|f| Some((p2(f.get("pos")?)?, num(f, "rot", 0.0))));
    if let Some((at, r)) = forge {
        // the smithy (client places.js smithy): hearth and back wall, the anvil on its stump, the quench tub
        s.push(boxed(at, r, 0.0, 0.75, 1.0, 0.6, 2.4));
        s.push(boxed(at, r, 0.6, -0.9, 0.3, 0.3, 0.9));
        s.push(boxed(at, r, -1.1, -0.6, 0.34, 0.34, 0.6));
    }
    for q in p.get("props").and_then(Value::as_array).map(|a| a.as_slice()).unwrap_or(&[]) {
        let (Some(at), k, r) = (q.get("pos").and_then(p2), text(q, "kind"), num(q, "rot", 0.0)) else { continue };
        if let Some((hx, hz)) = prop_solid(k) {
            s.push(boxed(at, r, 0.0, 0.0, hx, hz, 1.2));
        } else if k == "bench" {
            // its plank's length; of its depth (0.38) only the middle, so that one who gets up off it (who then stands
            // SIT_AHEAD before the seat, 0.44 m from the plank's middle) stands free of it with a player's 0.32 m
            s.push(boxed(at, r, 0.0, 0.0, 0.95, BENCH_HALF, 0.51));
        } else if k == "stump" {
            s.extend(round_solid(at, 0.3, 0.58)); // its trunk (the roots' flare at the ground is wider)
        }
    }
    if let Some(at) = p.get("fire").and_then(|w| w.get("pos")).and_then(p2) {
        s.extend(round_solid(at, 0.9, 0.3)); // the ring of stones (client/src/places.js: campfire())
    }
    for t in p.get("shire").and_then(|x| x.get("towers")).and_then(Value::as_array).map(|a| a.as_slice()).unwrap_or(&[]) {
        // a gate tower (client/src/shire.js): its stone foot
        if let Some(at) = t.get("at").and_then(p2) {
            let hw = num(t, "size", 2.6) / 2.0 + 0.05;
            s.push([at[0], at[1], hw, hw, 0.0, 6.0]);
        }
    }
    for d in p.get("dummies").and_then(Value::as_array).map(|a| a.as_slice()).unwrap_or(&[]) {
        // a practice dummy: one walks round it, not through
        if let Some(at) = d.get("at").and_then(p2) {
            s.extend(round_solid(at, DUMMY_R, DUMMY_H));
        }
    }
    s.extend(more_solids(p.get("props").and_then(Value::as_array).map(|a| a.as_slice()).unwrap_or(&[])));
    if let Some(t) = &town {
        s.extend(t.flat.iter().copied());
    }
    // -- the work benches: the smith's forge is his anvil, which stands there already
    let anvil = forge.map(|(at, r)| {
        let (dx, dz) = rot(ANVIL[0], ANVIL[1], r);
        [rn(at[0] + dx, 3), rn(at[1] + dz, 3)]
    });

    let mut plan = Plan { huts, solids: s, stores: Vec::new(), seats: Vec::new(), indoors: Vec::new(), days: Vec::new(), smith: Vec::new(), anvil, ranged, marks, folk: Vec::new(), wrong: Vec::new() };
    let life = p.get("life").cloned().filter(Value::is_object);
    if let Some(life) = &life {
        live(p, life, &fr, &mut plan, &mut wrong);
    }
    // -- the seats on the benches by the fire, three to a bench, looking to the fire
    let sid = text(p, "id").to_string();
    let mut fire_seats: Vec<Value> = Vec::new();
    for (n, (at, deg)) in fire_benches.iter().enumerate() {
        let a = deg.to_radians();
        let (fx, fz) = (-a.sin(), -a.cos()); // towards the fire
        for (tag, off) in [("a", -0.6), ("b", 0.0), ("c", 0.6)] {
            fire_seats.push(json!({"id": format!("{sid}_bench{}{tag}", n + 1), "at": [pyr(at[0] + fx * SEAT_IN + fz * off, 2), pyr(at[1] + fz * SEAT_IN - fx * off, 2)],
                "yaw": pyr(fx.atan2(fz), 4), "lift": SEAT_LIFT, "open": true}));
        }
    }
    // -- who lives there: each sleeps in its bed, works at its place, eats standing by the fire, sits by it in the evening
    let people = p.get("people").and_then(Value::as_array).cloned();
    let mut npcs: Vec<Value> = Vec::new();
    if let Some(people) = &people {
        let tents: Vec<(P2, f64)> = p.get("props").and_then(Value::as_array).map(|a| a.iter().filter(|q| text(q, "kind") == "tent").filter_map(|q| Some((p2(q.get("pos")?)?, num(q, "rot", 0.0)))).collect()).unwrap_or_default();
        let mut used: Vec<String> = Vec::new();
        for v in people {
            let id = text(v, "id").to_string();
            let b = &v["bed"];
            let key = b.to_string();
            if used.contains(&key) {
                wrong.push(format!("{id}: the bed {key} is somebody else's"));
            }
            used.push(key);
            let lie = if let Some(h) = b.get("hut").and_then(Value::as_str) {
                bed(&plan.huts, h, num(b, "n", 0.0) as usize)
            } else if let Some(&(at, r)) = b.get("tent").and_then(Value::as_u64).and_then(|i| tents.get(i as usize)) {
                let (at, (fx, fz)) = ([pyr(at[0], 2), pyr(at[1], 2)], rot(0.0, 1.0, r));
                Some(json!({"at": at, "face": [pyr(at[0] + fx * 5.0, 2), pyr(at[1] + fz * 5.0, 2)], "do": "sleep", "lift": 0.1}))
            } else if let Some(&(at, r)) = b.get("shelter").and_then(Value::as_u64).and_then(|i| shelters.get(i as usize)) {
                let ((dx, dz), (fx, fz)) = (rot(-0.45, 0.48, r), rot(1.0, 0.0, r));
                let at = [pyr(at[0] + dx, 2), pyr(at[1] + dz, 2)];
                Some(json!({"at": at, "face": [pyr(at[0] + fx * 5.0, 2), pyr(at[1] + fz * 5.0, 2)], "do": "sleep", "lift": 0.34}))
            } else {
                None
            };
            let Some(lie) = lie else {
                wrong.push(format!("{id}: no bed {b}"));
                continue;
            };
            let work = json!({"at": v["pos"], "face": v["lookAt"], "do": v.get("do").and_then(Value::as_str).unwrap_or("stand")});
            let hrs: Vec<f64> = v.get("hours").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_f64).collect()).filter(|a: &Vec<f64>| a.len() >= 4).unwrap_or_else(|| vec![6.0, 12.5, 18.8, 21.3]);
            let mut day = vec![st(0.0, lie.clone()), st(hrs[0], work.clone())];
            if let (Some(deg), Some(c)) = (v.get("noon").and_then(Value::as_f64), hearth) {
                day.push(st(hrs[1], json!({"at": bearing(c, deg, 2.1), "face": c, "do": "stand"})));
                day.push(st(hrs[1] + 0.7, work.clone()));
            }
            if let (Some(seat), Some(c)) = (v.get("sit").and_then(Value::as_u64).and_then(|i| fire_seats.get(i as usize * 3 + 1)), hearth) {
                day.push(st(hrs[2], json!({"at": seat["at"], "face": c, "do": "sit", "lift": SEAT_LIFT})));
            }
            day.push(st(hrs[3], lie));
            let mut n = v.clone();
            if let Some(o) = n.as_object_mut() {
                for k in ["bed", "hours", "noon", "sit", "do"] {
                    o.remove(k);
                }
                o.insert("day".into(), Value::Array(day.clone()));
            }
            npcs.push(n);
            plan.folk.push((id, day));
        }
    }
    // -- the place's level: the ground at the palisade's middle, at the fire, or at the middle of all that stands there
    let level = ground.filter(|_| p.get("level").is_none()).and_then(|g| {
        let c = if let Some(r) = p.get("fence").and_then(|f| f.get("rect")).and_then(Value::as_array).filter(|a| a.len() >= 4) {
            let v = |i: usize| r[i].as_f64().unwrap_or(0.0);
            Some([(v(0) + v(2)) / 2.0, (v(1) + v(3)) / 2.0])
        } else if hearth.is_some() {
            hearth
        } else {
            let mut m = grounds.clone();
            m.extend(plan.huts.iter().map(|h| h.pos));
            for q in p.get("props").and_then(Value::as_array).map(|a| a.as_slice()).unwrap_or(&[]) {
                let (Some(at), Some((c, _, _))) = (q.get("pos").and_then(p2), prop_ground(text(q, "kind"))) else { continue };
                let (dx, dz) = rot(c[0], c[1], num(q, "rot", 0.0));
                m.push([at[0] + dx, at[1] + dz]);
            }
            if let Some(t) = &town {
                m.extend(t.marks.iter().map(|(_, b)| [b[0], b[1]]));
            }
            m.extend(p.get("well").and_then(|w| w.get("pos")).and_then(p2));
            let (mut sx, mut sz) = (0.0, 0.0);
            for q in &m {
                sx += q[0];
                sz += q[1];
            }
            (!m.is_empty()).then(|| [sx / m.len() as f64, sz / m.len() as f64])
        };
        c.map(|c| pyr(g.plan_height(c[0], c[1]), 2))
    });
    let o = p.as_object_mut().unwrap();
    for (h, v) in plan.huts.iter().zip(o.get_mut("huts").and_then(Value::as_array_mut).map(|a| a.iter_mut()).into_iter().flatten()) {
        v["layout"] = Value::Array(h.layout.iter().map(|&(k, x, z, r)| json!([k, x, z, r])).collect());
    }
    // -- a pier is a floor to walk on
    let docks: Vec<Value> = o.get("docks").and_then(Value::as_array).cloned().unwrap_or_default();
    for d in &docks {
        let fl = o.entry("floors").or_insert_with(|| json!([]));
        if let Some(a) = fl.as_array_mut() {
            if !a.iter().any(|f| f["id"] == d["id"]) {
                a.push(json!({"id": d["id"], "rect": d["rect"], "y": d["y"]}));
            }
        }
    }
    if let Some(l) = level {
        o.insert("level".into(), json!(l));
    }
    o.remove("people");
    // (what the author wrote of these himself stays, what is reckoned comes after it)
    let mut more = |key: &str, new: Vec<Value>| {
        let mut all = o.get(key).and_then(Value::as_array).cloned().unwrap_or_default();
        all.extend(new);
        o.insert(key.into(), Value::Array(all));
    };
    more("solids", plan.solids.iter().map(|s| json!(s)).chain(plan.ranged.iter().cloned()).collect());
    more("doors", doors);
    more("switches", switches);
    if let Some(a) = plan.anvil {
        more("benches", vec![json!({"id": "forge1", "kind": "forge", "at": a})]);
    }
    let clips = !fire_seats.is_empty() || life.is_some();
    if !fire_seats.is_empty() {
        more("seats", fire_seats);
    }
    if people.is_some() {
        more("npcs", npcs);
    }
    if life.is_some() {
        more("seats", plan.seats.clone());
        more("stores", plan.stores.iter().map(Store::json).collect());
    }
    if clips {
        o.insert("clips".into(), json!({"sit_down": SIT_S, "stand_up": STAND_S, "sit_ahead": SIT_AHEAD}));
    }
    if let Some(v) = spawn {
        o.insert("spawn".into(), v);
    }
    plan.wrong = wrong;
    Some(plan)
}

/// the n-th bed of a house: its middle and a point beyond its foot (one lies facing from head to foot)
fn bed(huts: &[Hut], hut: &str, n: usize) -> Option<Value> {
    let h = huts.iter().find(|h| h.id == hut)?;
    let &(_, x, z, r) = h.layout.iter().filter(|l| l.0 == "bed").nth(n)?;
    let (px, pz) = rot(x, z, h.rot);
    let (ux, uz) = rot(1.0, 0.0, r);
    let (fx, fz) = rot(ux, uz, h.rot);
    let at = [rn(h.pos[0] + px, 2), rn(h.pos[1] + pz, 2)];
    Some(json!({"at": at, "face": [rn(at[0] + fx * 5.0, 2), rn(at[1] + fz * 5.0, 2)], "do": "sleep", "lift": BED_LIFT}))
}

/// The life of the village (Blockshire's: its "life" names who works where): everyone's day, the seats, the stores.
///
/// The villagers: each sleeps in its bed, works at its place, sits by the fire in the evening. The meals: the boy
/// comes to the cook, she hands him the basket, he carries it to the gates and back; the guards eat when he has been
/// there. Water: the cook takes the bucket from beside the barrel, sets it down at the well, turns the crank, carries
/// it home; on the way she stops at the smith's for a few words. Wood: the woodcutter takes an armful up beside his
/// block, carries it where it is wanted, lets it down (the kitchen's pile and the smithy's burn down by one a day and
/// get his one armful, so does the fire's; every pile ends its day as it began it). The watch: four posts, six
/// guards, four watches of six hours; the two not named rest in the guardhouse.
fn live(p: &mut Value, life: &Value, fr: &Frames, plan: &mut Plan, wrong: &mut Vec<String>) {
    let huts = &plan.huts;
    let spot = |v: &Value, name: &str, wrong: &mut Vec<String>| -> Option<Spot> {
        let s = Spot::read(fr, v);
        if s.is_none() {
            wrong.push(format!("life: no {name}"));
        }
        s
    };
    let work = |who: &str, wrong: &mut Vec<String>| spot(&life["work"][who], &format!("work of {who}"), wrong);
    let (Some(w_bram), Some(w_tobin), Some(w_odo), Some(cook), Some(scholar)) = (work("bram", wrong), work("tobin", wrong), work("odo", wrong), work("mara", wrong), work("osric", wrong)) else { return };
    let (Some(by_cook), Some(bucket), Some(at_well), Some(by_smithy)) =
        (spot(&life["by_cook"], "by_cook", wrong), spot(&life["bucket"], "bucket", wrong), spot(&life["well"], "well", wrong), spot(&life["by_smithy"], "by_smithy", wrong))
    else {
        return;
    };
    let pile_at = |k: &str, wrong: &mut Vec<String>| spot(&life["piles"][k], &format!("pile {k}"), wrong);
    let (Some(p_block), Some(p_kitchen), Some(p_smithy), Some(p_fire)) = (pile_at("block", wrong), pile_at("kitchen", wrong), pile_at("smithy", wrong), pile_at("fire", wrong)) else { return };
    let fire = p.get("fire").and_then(|f| f.get("pos")).and_then(p2).unwrap_or([0.0, 0.0]);
    let ring: Vec<P2> = life["ring"].as_array().map(|a| a.iter().filter_map(p2).collect()).unwrap_or_default();
    let seat_of = |who: &str| p2(&life["seats"][who]).map(|l| [fire[0] + l[0], fire[1] + l[1]]);
    let names = ["bram", "tobin", "odo", "mara", "pip"];
    if names.iter().any(|n| seat_of(n).is_none()) {
        wrong.push("life: seats needs bram, tobin, odo, mara, pip".into());
        return;
    }
    let bed_ = |hut: &str, n: usize, wrong: &mut Vec<String>| {
        bed(huts, hut, n).unwrap_or_else(|| {
            wrong.push(format!("no bed {n} in {hut}"));
            json!({"at": [0, 0], "do": "sleep"})
        })
    };
    let bedtime = |who: &str| match who {
        "bram" => 21.5,
        "tobin" => 20.5,
        "odo" => 20.8,
        "mara" => 21.2,
        _ => 20.6,
    };
    let bram = vec![st(0.0, bed_("elder", 0, wrong)), st(6.5, w_bram.stage()), st(21.5, bed_("elder", 0, wrong))];
    let mut tobin = vec![st(0.0, bed_("woodcutter", 0, wrong)), st(6.0, w_tobin.stage()), st(20.5, bed_("woodcutter", 0, wrong))];
    let mut odo = vec![st(0.0, bed_("guest", 0, wrong)), st(6.2, w_odo.stage()), st(20.8, bed_("guest", 0, wrong))];
    let mut mara = vec![st(0.0, bed_("kitchen", 0, wrong)), st(5.8, cook.stage())];
    let mut pip = vec![st(0.0, bed_("kitchen", 1, wrong)), st(6.3, json!({"round": ring, "speed": 3.0}))];

    // -- the watch's posts, the meals
    const MEALS: [f64; 2] = [12.35, 18.35];
    let post = |k: &str| -> (P2, P2, P2) {
        let v = &life["posts"][k];
        (p2(&v["at"]).unwrap_or([0.0, 0.0]), p2(&v["face"]).unwrap_or([0.0, 0.0]), p2(&v["wait"]).unwrap_or([0.0, 0.0]))
    };
    if ["SL", "SR", "N", "E"].iter().any(|k| p2(&life["posts"][*k]["at"]).is_none()) {
        wrong.push("life: posts needs SL, SR, N, E".into());
        return;
    }
    // where the boy stands, whom he faces, when he sets out
    let serve: Vec<(P2, P2, f64)> = life["serve"]
        .as_array()
        .map(|a| a.iter().filter_map(|v| Some((p2(v.get("at")?)?, v.get("face").and_then(p2).or_else(|| v.get("post").and_then(Value::as_str).map(|k| post(k).0))?, num(v, "after", 0.1)))).collect())
        .unwrap_or_default();
    for m in MEALS {
        mara.push(st(m + 0.03, json!({"at": cook.at, "face": by_cook.at, "do": "give"})));
        mara.push(st(m + 0.10, cook.stage()));
        pip.push(st(m, json!({"at": by_cook.at, "face": cook.at, "speed": 3.0})));
        for (at, face, t) in &serve {
            pip.push(st(m + t, json!({"at": at, "face": face, "do": "give", "carry": true, "speed": 1.8})));
        }
        pip.push(st(m + 0.40, json!({"at": by_cook.at, "face": cook.at, "carry": true, "speed": 1.8})));
        pip.push(st(m + 0.47, json!({"round": ring, "speed": 3.0})));
    }
    mara.push(st(21.2, bed_("kitchen", 0, wrong)));
    pip.push(st(20.6, bed_("kitchen", 1, wrong)));

    // -- water. The bucket's place at home: on the kitchen floor; she stands before it, looking along its yaw
    let by_barrel = stand_for(OFF_BUCKET, bucket.at, bucket.yaw);
    let barrel_face = [by_barrel[0] + 3.0 * bucket.yaw.sin(), by_barrel[1] + 3.0 * bucket.yaw.cos()];
    let barrel_face = [rn(barrel_face[0], 2), rn(barrel_face[1], 2)];
    let mut stores = vec![
        Store { id: "barrel", wood: false, at: bucket.at, yaw: yaw_of(by_barrel, barrel_face), start: 1, max: 1, grow: vec![], burn: vec![] },
        Store { id: "well", wood: false, at: set_down(OFF_BUCKET, at_well.at, at_well.face), yaw: yaw_of(at_well.at, at_well.face), start: 0, max: 1, grow: vec![], burn: vec![] },
        Store { id: "odo", wood: false, at: set_down(OFF_BUCKET, by_smithy.at, w_odo.at), yaw: yaw_of(by_smithy.at, w_odo.at), start: 0, max: 1, grow: vec![], burn: vec![] },
    ];
    for t in [8.0, 15.0] {
        mara.push(st(t, json!({"at": by_barrel, "face": barrel_face, "do": "lift_bucket", "store": "barrel"})));
        mara.push(st(t + 0.012, json!({"at": at_well.at, "face": at_well.face, "do": "put", "carry": "bucket", "speed": 1.2, "store": "well"})));
        mara.push(st(t + 0.042, json!({"at": at_well.at, "face": at_well.face, "do": "draw"})));
        mara.push(st(t + 0.105, json!({"at": at_well.at, "face": at_well.face, "do": "lift_bucket", "store": "well"})));
        mara.push(st(t + 0.113, json!({"at": by_smithy.at, "face": w_odo.at, "do": "put", "carry": "bucket", "speed": 1.2, "store": "odo"})));
        odo.push(st(t + 0.126, json!({"at": w_odo.at, "face": by_smithy.at})));
        let end = words(t + 0.130, &mut mara, by_smithy.at, &mut odo, w_odo.at, 3);
        odo.push(st(end, w_odo.stage()));
        mara.push(st(end, json!({"at": by_smithy.at, "face": w_odo.at, "do": "lift_bucket", "store": "odo"})));
        mara.push(st(end + 0.010, json!({"at": by_barrel, "face": barrel_face, "do": "put", "carry": "bucket", "speed": 1.2, "store": "barrel"})));
        mara.push(st(end + 0.040, cook.stage()));
    }

    // -- wood: a pile of logs and where one stands at it (W_LIES before its middle, looking along its yaw)
    let mut pile = |id: &'static str, at: P2, yaw: f64, start: i64, max: i64, grow: &[f64], burn: &[f64]| -> (P2, P2) {
        let by = stand_for(OFF_WOOD, at, yaw);
        stores.push(Store { id, wood: true, at, yaw, start, max, grow: grow.to_vec(), burn: burn.to_vec() });
        (by, [rn(by[0] + 3.0 * yaw.sin(), 2), rn(by[1] + 3.0 * yaw.cos(), 2)])
    };
    let by_block = pile("block", p_block.at, p_block.yaw, 2, 3, &[9.0, 14.0, 17.0], &[]);
    let by_rack = pile("kitchen", p_kitchen.at, p_kitchen.yaw, 2, 3, &[], &[12.0]);
    let by_tub = pile("smithy", p_smithy.at, p_smithy.yaw, 2, 3, &[], &[11.0]);
    {
        let mut bring = |t: f64, by: (P2, P2), into: &str, day: &mut Vec<Value>, theirs: &Spot| {
            tobin.push(st(t, json!({"at": by_block.0, "face": by_block.1, "do": "lift", "store": "block"})));
            tobin.push(st(t + 0.008, json!({"at": by.0, "face": by.1, "do": "put", "carry": "wood", "speed": 1.2, "store": into})));
            day.push(st(t + 0.046, json!({"at": theirs.at, "face": by.0})));
            let end = words(t + 0.050, &mut tobin, by.0, day, theirs.at, 4);
            tobin.push(st(end, w_tobin.stage()));
            day.push(st(end, theirs.stage()));
        };
        bring(10.5, by_rack, "kitchen", &mut mara, &cook);
        bring(16.0, by_tub, "smithy", &mut odo, &w_odo);
    }

    // -- the evening: everyone on a bench by the fire (the woodcutter brings the logs for it first); they talk in
    // turns, now and then nobody does; each goes to bed at its hour
    let by_fire = pile("fire", p_fire.at, (fire[0] - p_fire.at[0]).atan2(fire[1] - p_fire.at[1]), 2, 4, &[], &[21.0]).0;
    const EVENING: f64 = 19.0;
    const SLOT: f64 = 0.04;
    const TURNS: [&str; 17] = ["bram", "mara", "", "tobin", "odo", "mara", "pip", "", "bram", "tobin", "", "odo", "pip", "mara", "bram", "", "tobin"];
    let seat = |who: &str, talk: bool| {
        let mut o = json!({"at": seat_of(who).unwrap(), "face": fire, "do": "sit", "lift": SEAT_LIFT});
        if talk {
            o["talk"] = json!(true);
        }
        o
    };
    tobin.push(st(18.67, json!({"at": by_block.0, "face": by_block.1, "do": "lift", "store": "block"})));
    tobin.push(st(18.678, json!({"at": by_fire, "face": fire, "do": "put", "carry": "wood", "speed": 1.2, "store": "fire"})));
    tobin.push(st(18.72, seat("tobin", false)));
    let mut days: Vec<(String, Vec<Value>)> = Vec::new();
    for (who, mut day) in [("bram", bram), ("tobin", tobin), ("odo", odo), ("mara", mara), ("pip", pip)] {
        if who != "tobin" {
            day.push(st(EVENING, seat(who, false)));
        }
        let mut said = false;
        for k in 0..((bedtime(who) - EVENING - 0.05) / SLOT) as usize {
            let t = EVENING + 0.05 + k as f64 * SLOT;
            let turn = TURNS[k % TURNS.len()];
            // (one gone to bed: another has the word)
            let says = turn == who || (!turn.is_empty() && t >= bedtime(turn) && TURNS[(k + 3) % TURNS.len()] == who);
            if says != said {
                day.push(st(t, seat(who, says)));
                said = says;
            }
        }
        days.push((who.to_string(), by_hour(day)));
    }

    // -- the watch: who is where in each of the four watches (from 0, 6, 12, 18 o'clock); the two not named rest
    const WATCH: [[(&str, &str); 4]; 4] = [
        [("SL", "g3"), ("SR", "g4"), ("N", "g5"), ("E", "g6")],
        [("SL", "g1"), ("SR", "g2"), ("N", "g5"), ("E", "g6")],
        [("SL", "g3"), ("SR", "g2"), ("N", "g4"), ("E", "g6")],
        [("SL", "g1"), ("SR", "g2"), ("N", "g4"), ("E", "g5")],
    ];
    // the rested set out so long before the hour; a relieved one needs so long to the next post
    const EARLY: f64 = 0.12;
    const STEP: f64 = 0.10;
    let eats = |post: &str| match post {
        "SL" | "SR" => 0.13,
        "E" => 0.23,
        _ => 0.33,
    }; // hours after the meal's begin; they eat for 0.22
    let on = |k: &str| json!({"at": post(k).0, "face": post(k).1, "do": "guard"});
    let wait = |k: &str| json!({"at": post(k).2, "face": post(k).1, "do": "guard"});
    let mut ids: Vec<String> = p.get("guards").and_then(Value::as_array).map(|a| a.iter().map(|g| text(g, "id").to_string()).collect()).unwrap_or_default();
    ids.sort();
    for g in ["g1", "g2", "g3", "g4", "g5", "g6"] {
        if !ids.iter().any(|i| i == g) {
            wrong.push(format!("life: the watch needs the guard {g}"));
        }
    }
    let mut watch: HashMap<String, Vec<Value>> = ids.iter().map(|g| (g.clone(), Vec::new())).collect();
    for w in 0..4 {
        let x = w as f64 * 6.0;
        let (old, new) = (&WATCH[(w + 3) % 4], &WATCH[w]);
        let was = |g: &str| old.iter().find(|e| e.1 == g).map(|e| e.0);
        let now = |g: &str| new.iter().find(|e| e.1 == g).map(|e| e.0);
        let at_post = |t: &[(&'static str, &'static str); 4], k: &str| t.iter().find(|e| e.0 == k).map(|e| e.1).unwrap_or("");
        // when g leaves the post it had: when its relief steps in
        fn leaves(g: &str, x: f64, old: &[(&'static str, &'static str); 4], new: &[(&'static str, &'static str); 4], depth: usize) -> f64 {
            let post = old.iter().find(|e| e.1 == g).map(|e| e.0).unwrap_or("");
            let r = new.iter().find(|e| e.0 == post).map(|e| e.1).unwrap_or("");
            if r == g || depth > 6 || !old.iter().any(|e| e.1 == r) {
                x
            } else {
                leaves(r, x, old, new, depth + 1) + STEP
            }
        }
        let mut beds = 0;
        for g in &ids {
            let (a, b) = (was(g), now(g));
            if a == b {
                continue;
            }
            let day = watch.get_mut(g).unwrap();
            match (a, b) {
                (None, Some(b)) => {
                    // rested: out before the hour, in when the old one goes
                    let before = at_post(old, b);
                    day.push(st(x - EARLY, wait(b)));
                    day.push(st(if before != g { leaves(before, x, old, new, 0) } else { x }, on(b)));
                }
                (Some(_), Some(b)) => {
                    // from post to post
                    day.push(st(leaves(g, x, old, new, 0), wait(b)));
                    day.push(st(leaves(at_post(old, b), x, old, new, 0), on(b)));
                }
                _ => {
                    // to bed
                    day.push(st(leaves(g, x, old, new, 0), bed_("guard", beds, wrong)));
                    beds += 1;
                }
            }
        }
        for m in MEALS {
            if x <= m && m < x + 6.0 {
                for (k, g) in new {
                    if let Some(day) = watch.get_mut(*g) {
                        day.push(st(m + eats(k), json!({"at": post(k).0, "face": post(k).1, "do": "eat"})));
                        day.push(st(m + eats(k) + 0.22, on(k)));
                    }
                }
            }
        }
    }
    // -- Brother Anselm: raiders come by night, so he keeps watch then: from 20 to 6 he stands inside the main gate
    // behind the two guards there and heals them; by day he sleeps in the second bed of the elder's hall. The rune
    // scholar stands in the hall by day and sleeps in that bed by night (the bed is one man's at a time).
    let priest_post = json!({"at": p2(&life["priest"]["at"]).unwrap_or([0.0, 0.0]), "face": p2(&life["priest"]["face"]).unwrap_or([0.0, 1.0]), "do": "stand"});
    let priest_day = vec![st(0.0, priest_post.clone()), st(6.0, bed_("elder", 1, wrong)), st(19.6, priest_post.clone())];
    let osric_day = vec![st(0.0, bed_("elder", 1, wrong)), st(5.7, scholar.stage()), st(21.0, bed_("elder", 1, wrong))];

    // -- written into the place
    for n in p.get_mut("npcs").and_then(Value::as_array_mut).map(|a| a.iter_mut()).into_iter().flatten() {
        let id = text(n, "id").to_string();
        if let Some((_, day)) = days.iter().find(|d| d.0 == id) {
            n["day"] = Value::Array(day.clone());
        }
        let own = match id.as_str() {
            "bram" => Some(&w_bram),
            "tobin" => Some(&w_tobin),
            "odo" => Some(&w_odo),
            "mara" => Some(&cook),
            "osric" => Some(&scholar),
            _ => None,
        };
        if let Some(s) = own {
            n["pos"] = json!(s.at);
            n["lookAt"] = json!(s.face);
        }
        if id == "osric" {
            n["day"] = Value::Array(osric_day.clone());
            n["fuses"] = json!(true);
        }
    }
    for g in p.get_mut("guards").and_then(Value::as_array_mut).map(|a| a.iter_mut()).into_iter().flatten() {
        let id = text(g, "id").to_string();
        let day = by_hour(watch.remove(&id).unwrap_or_default());
        // (where midnight finds it)
        if let Some(last) = day.last() {
            g["pos"] = last["at"].clone();
            g["face"] = last["face"].clone();
        } else {
            g["pos"] = json!(post("SL").2);
        }
        days.push((id, day.clone()));
        g["day"] = Value::Array(day);
    }
    if let Some(pr) = p.get_mut("priest").filter(|v| v.is_object()) {
        pr["day"] = Value::Array(priest_day.clone());
        pr["pos"] = priest_post["at"].clone();
        pr["face"] = priest_post["face"].clone();
        if pr.get("role").is_none() {
            pr["role"] = json!("priest");
        }
        days.push((text(pr, "id").to_string(), priest_day));
    }
    days.push(("osric".into(), osric_day));

    // -- the seats. Every place on the benches round the fire, three to a bench (0.6 m each), the villagers' own in
    // the middle; the elder's seat in his hall is his alone. A seat's place is the sitting figure's (its hips are
    // 0.33 m behind it), its yaw the way the sitter looks.
    let mut seats: Vec<Value> = Vec::new();
    let mut n = 0;
    for b in p.get("props").and_then(Value::as_array).map(|a| a.as_slice()).unwrap_or(&[]) {
        if text(b, "kind") != "bench" {
            continue;
        }
        n += 1;
        let Some(at) = b.get("pos").and_then(p2) else { continue };
        let mid = names.iter().map(|w| seat_of(w).unwrap()).min_by(|a, c| dist(*a, at).partial_cmp(&dist(*c, at)).unwrap()).unwrap();
        if dist(mid, at) >= 0.4 {
            wrong.push(format!("bench {n}: nobody's evening seat is on it"));
        }
        // the sitter looks square off the bench, to the fire's side of it (the plank lies along its own x)
        let t = num(b, "rot", 0.0).to_radians();
        let (mut nx, mut nz) = (t.sin(), t.cos());
        if nx * (fire[0] - at[0]) + nz * (fire[1] - at[1]) < 0.0 {
            (nx, nz) = (-nx, -nz);
        }
        let yaw = nx.atan2(nz);
        let off = (yaw - yaw_of(mid, fire)).rem_euclid(2.0 * PI);
        if off.min(2.0 * PI - off) >= 0.1 {
            wrong.push(format!("bench {n} does not lie across the way to the fire"));
        }
        let (ax, az) = (yaw.cos(), -yaw.sin()); // along the bench: to the sitter's left
        for (k, c) in [(-1.0, 'a'), (0.0, 'b'), (1.0, 'c')] {
            let s = if k == 0.0 { mid } else { [rn(mid[0] + ax * k * SEAT_EACH, 2), rn(mid[1] + az * k * SEAT_EACH, 2)] };
            seats.push(json!({"id": format!("bench{n}{c}"), "at": s, "yaw": rn(yaw, 4), "lift": SEAT_LIFT, "open": true}));
        }
    }
    seats.push(json!({"id": "throne", "at": w_bram.at, "yaw": rn(yaw_of(w_bram.at, w_bram.face), 4), "lift": w_bram.lift.unwrap_or(0.0), "open": false}));
    // In the houses: every stool and five places on each long bench, facing the table or hearth it stands by. The
    // sitter's hips are on the seat, its own place HIPS before it (as on the benches by the fire).
    let mut indoors = Vec::new();
    for h in huts {
        let marks: Vec<&Item> = h.layout.iter().filter(|l| matches!(l.0, "table" | "longtable" | "hearth")).collect();
        let mut n = 0;
        for &(k, x, z, _) in &h.layout {
            if !matches!(k, "stool" | "longbench") || marks.is_empty() {
                continue;
            }
            n += 1;
            let mk = marks.iter().fold(None::<&&Item>, |best, m| match best {
                Some(b) if (b.1 - x).hypot(b.2 - z) <= (m.1 - x).hypot(m.2 - z) => Some(b),
                _ => Some(m),
            });
            let mk = mk.unwrap();
            let (dx, dz) = (mk.1 - x, mk.2 - z);
            let (dx, dz) = if dx.abs() > dz.abs() { (1f64.copysign(dx), 0.0) } else { (0.0, 1f64.copysign(dz)) };
            let (wx, wz) = rot(dx, dz, h.rot);
            let yaw = wx.atan2(wz);
            let long = k == "longbench";
            for j in if long { -2..=2 } else { 0..=0 } {
                let (px, pz) = rot(x + j as f64 * SEAT_EACH + dx * HIPS, z + dz * HIPS, h.rot);
                let id = format!("{}_{}{n}{}", h.id, if long { "bench" } else { "stool" }, if long { ["a", "b", "c", "d", "e"][(j + 2) as usize] } else { "" });
                seats.push(json!({"id": id, "at": [rn(h.pos[0] + px, 2), rn(h.pos[1] + pz, 2)], "yaw": rn(yaw, 4), "lift": rn(0.12 + SEAT_LIFT, 3), "open": true}));
                indoors.push(id);
            }
        }
    }
    plan.smith = vec![w_odo.at];
    plan.stores = stores;
    plan.seats = seats;
    plan.indoors = indoors;
    plan.days = days;
    let _ = (by_fire, by_rack, by_tub);
}

// ------------------------------------------------------------------------------------------------ looking it over

impl Plan {
    fn inside(&self, at: P2, r: f64) -> bool {
        self.solids.iter().any(|&[cx, cz, hx, hz, a, _]| {
            let (s, c) = a.to_radians().sin_cos();
            let (lx, lz) = ((at[0] - cx) * c - (at[1] - cz) * s, (at[0] - cx) * s + (at[1] - cz) * c);
            (lx.abs() - hx).max(0.0).hypot((lz.abs() - hz).max(0.0)) < r
        })
    }

    /// What does not fit on the land, in words: nothing floats or sinks (the ground under a thing's foot differs by no
    /// more than FLAT) or stands in the water; a pier's foot is on land; no tree's trunk and no rock stands in a
    /// thing, in the palisade's line or in a gate, no fern or bush under a shelter or block; every foe stands free
    /// inside the palisade, apart from the next; nobody who lives there stands in a thing, a tree or a rock, and
    /// between the spots of their day there is a way with no trunk or rock on it.
    fn check_site(&self, p: &Value, lay: &Lay, things: &[(String, String, [P2; 4])]) -> Vec<String> {
        let mut bad = Vec::new();
        let near = |c: &[P2; 4], x: f64, z: f64, r: f64| {
            if r <= 0.0 { overlap(c, &corners([x, z], 0.01, 0.01, 0.0), 0.01) } else { overlap(c, &corners([x, z], r, r, 0.0), 0.01) || overlap(c, &corners([x, z], r, r, 45.0), 0.01) }
        };
        let is_hut = |w: &str| self.huts.iter().any(|h| h.id == w);
        // (what the ground is asked about: props, the fire, the well, shelters, blocks, what a plan built beside;
        // a village's houses, porches, smithy and dummies stand on ground made level for them)
        // (a block starts under its lowest corner, whatever the ground does)
        let grounded = |w: &str, n: &str| !is_hut(w) && w != "smithy" && w != "dummy" && !n.ends_with(" porch") && !w.starts_with("block ");
        let roofed = |n: &str| n.ends_with("(under its roof)");
        let fence: Option<[f64; 4]> = p.get("fence").and_then(|f| f.get("rect")).and_then(Value::as_array).filter(|a| a.len() >= 4).map(|a| [0, 1, 2, 3].map(|i| a[i].as_f64().unwrap_or(0.0)));
        let inside = |x: f64, z: f64| fence.is_none_or(|f| f[0] < x && x < f[2] && f[1] < z && z < f[3]);
        let all: Vec<Solid> = self.solids.iter().copied().chain(self.ranged.iter().filter_map(|v| Some([v.get(0)?.as_f64()?, v.get(1)?.as_f64()?, v.get(2)?.as_f64()?, v.get(3)?.as_f64()?, v.get(4)?.as_f64()?, v.get(5)?.as_f64()?]))).collect();
        let hits = |x: f64, z: f64, r: f64| {
            all.iter().find(|s| {
                let (lx, lz) = rot(x - s[0], z - s[1], -s[4]);
                (lx.abs() - s[2]).max(0.0).hypot((lz.abs() - s[3]).max(0.0)) < r
            })
        };
        if let Some(g) = lay.ground {
            let sea = g.sea_plan;
            for (w, n, c) in things {
                if !grounded(w, n) {
                    continue;
                }
                let hs = c.map(|q| g.plan_height(q[0], q[1]));
                let (lo, hi) = (hs.iter().cloned().fold(f64::MAX, f64::min), hs.iter().cloned().fold(f64::MIN, f64::max));
                if w == "boat" {
                    if hi > sea - 0.6 {
                        bad.push(format!("{n}: the water under it is only {:.2} m deep", sea - hi));
                    }
                } else if hi - lo > FLAT && !roofed(n) {
                    bad.push(format!("{n}: the ground under it differs by {:.2} m (it would float or sink)", hi - lo));
                } else if lo < sea + 0.1 && !roofed(n) {
                    bad.push(format!("{n}: it stands in the water ({lo:.2})"));
                }
            }
            // a pier: planks on piles; its foot on land, nothing in it
            for d in p.get("docks").and_then(Value::as_array).map(|a| a.as_slice()).unwrap_or(&[]) {
                let (Some(r), Some(y), id) = (d.get("rect").and_then(Value::as_array).filter(|a| a.len() >= 4), d.get("y").and_then(Value::as_f64), text(d, "id")) else { continue };
                let v = |i: usize| r[i].as_f64().unwrap_or(0.0);
                let dc = corners([(v(0) + v(2)) / 2.0, (v(1) + v(3)) / 2.0], (v(2) - v(0)) / 2.0, (v(3) - v(1)) / 2.0, 0.0);
                let hi = dc.iter().map(|q| g.plan_height(q[0], q[1])).fold(f64::MIN, f64::max);
                if hi < y - 0.45 {
                    bad.push(format!("dock {id}: no end of it is on land (ground {hi:.2}, planks {y})"));
                }
                if hi > y + 0.2 {
                    bad.push(format!("dock {id}: the ground ({hi:.2}) comes through its planks ({y})"));
                }
                if y < sea + 0.4 {
                    bad.push(format!("dock {id}: in the water"));
                }
                for (_, n, c) in things {
                    if overlap(c, &dc, 0.01) {
                        bad.push(format!("{n} in the dock {id}"));
                    }
                }
            }
        }
        // -- what grows and lies there (a village's own ground is cleared for it: the land leaves out what lies in its things)
        let wild = p.get("life").is_none();
        let empty = Flora { trees: Vec::new(), rocks: Vec::new(), soft: Vec::new() };
        let fl = lay.flora.filter(|_| wild).unwrap_or(&empty);
        // (the place itself: what stands there and its palisade, and 4 m round it)
        let mut pts: Vec<P2> = things.iter().flat_map(|t| t.2).collect();
        if let Some(f) = fence {
            pts.extend([[f[0], f[1]], [f[2], f[3]]]);
        }
        let (lo_x, hi_x) = (pts.iter().map(|q| q[0]).fold(f64::MAX, f64::min) - 4.0, pts.iter().map(|q| q[0]).fold(f64::MIN, f64::max) + 4.0);
        let (lo_z, hi_z) = (pts.iter().map(|q| q[1]).fold(f64::MAX, f64::min) - 4.0, pts.iter().map(|q| q[1]).fold(f64::MIN, f64::max) + 4.0);
        let here = |x: f64, z: f64| lo_x < x && x < hi_x && lo_z < z && z < hi_z;
        // (x, z, r, what): every trunk and rock (for those who stand and walk), and those of the place itself
        let every: Vec<(f64, f64, f64, &str)> = fl.trees.iter().map(|t| (t.0, t.1, t.2, "tree")).chain(fl.rocks.iter().map(|t| (t.0, t.1, t.2, t.3.as_str()))).collect();
        let hard: Vec<(f64, f64, f64, &str)> = every.iter().copied().filter(|t| here(t.0, t.1)).collect();
        let line: Vec<[P2; 4]> = fence.map(|f| {
            let t = 0.45;
            vec![corners([(f[0] + f[2]) / 2.0, f[1]], (f[2] - f[0]) / 2.0, t, 0.0), corners([(f[0] + f[2]) / 2.0, f[3]], (f[2] - f[0]) / 2.0, t, 0.0),
                 corners([f[0], (f[1] + f[3]) / 2.0], t, (f[3] - f[1]) / 2.0, 0.0), corners([f[2], (f[1] + f[3]) / 2.0], t, (f[3] - f[1]) / 2.0, 0.0)]
        }).unwrap_or_default();
        for &(x, z, r, kind) in &hard {
            let what = if kind == "tree" { "a tree" } else { "a rock" };
            for (_, n, c) in things {
                if near(c, x, z, r + TRUNK_ROOM) {
                    bad.push(format!("{n}: {what} ({kind}) stands in it at ({x}, {z})"));
                }
            }
            if line.iter().any(|c| near(c, x, z, r + TRUNK_ROOM)) {
                bad.push(format!("the palisade: {what} ({kind}) stands in its line at ({x}, {z})"));
            }
        }
        for (x, z, kind) in fl.soft.iter().filter(|t| here(t.0, t.1)) {
            for (w, n, c) in things {
                if (w.starts_with("shelter ") || w.starts_with("block ")) && near(c, *x, *z, 0.3) {
                    bad.push(format!("{n}: a {kind} grows under it at ({x}, {z}) (the client clears none there)"));
                }
            }
        }
        // -- who stands there to be fought (on a deck or a cave's floor: the plan of that place sees to it)
        let foes: Vec<&Value> = p.get("foes").and_then(Value::as_array).into_iter().flatten().filter(|f| f.get("y").is_none()).collect();
        for (i, fo) in foes.iter().enumerate() {
            let (Some(at), id) = (fo.get("at").and_then(p2), text(fo, "id")) else { continue };
            if foes[..i].iter().any(|g| text(g, "id") == id) {
                bad.push(format!("foe {id}: twice"));
            }
            if !inside(at[0], at[1]) {
                bad.push(format!("foe {id}: outside the palisade"));
            }
            for s in &all {
                let (lx, lz) = rot(at[0] - s[0], at[1] - s[1], -s[4]);
                if lx.abs() < s[2] + FOE_BODY && lz.abs() < s[3] + FOE_BODY {
                    bad.push(format!("foe {id} at ({}, {}): in the solid at ({}, {})", at[0], at[1], s[0], s[1]));
                }
            }
            for (_, n, c) in things {
                if roofed(n) && near(c, at[0], at[1], 0.0) {
                    bad.push(format!("foe {id} at ({}, {}): under a roof (its head)", at[0], at[1]));
                }
            }
            for &(x, z, r, kind) in &every {
                if (at[0] - x).hypot(at[1] - z) < r + FOE_BODY {
                    bad.push(format!("foe {id}: in a {kind}"));
                }
            }
            for g in &foes[i + 1..] {
                if let Some(o) = g.get("at").and_then(p2) {
                    if dist(at, o) < FOE_APART {
                        bad.push(format!("foes {id} and {}: {:.2} m apart", text(g, "id"), dist(at, o)));
                    }
                }
            }
            for k in ["leash", "back"] {
                if num(fo, k, 0.0) <= 0.0 {
                    bad.push(format!("foe {id}: no {k}"));
                }
            }
        }
        // -- who lives there: every spot of the day free, a way between them
        if !self.folk.is_empty() {
            let ways = Ways::new(&all);
            for (who, day) in &self.folk {
                let mut spots: Vec<P2> = Vec::new();
                for q in day {
                    let (Some(at), what) = (q.get("at").and_then(p2), text(q, "do")) else { continue };
                    spots.push(at);
                    if what == "sleep" {
                        continue;
                    }
                    let mut s = at;
                    if what == "sit" {
                        // who gets up stands a little before the seat (clips.sit_ahead)
                        if let Some(f) = q.get("face").and_then(p2) {
                            let d = dist(at, f).max(1e-9);
                            s = [at[0] + (f[0] - at[0]) / d * SIT_AHEAD, at[1] + (f[1] - at[1]) / d * SIT_AHEAD];
                        }
                    }
                    if let Some(b) = hits(s[0], s[1], STAND) {
                        bad.push(format!("{who}: at ({}, {}) ({what}) in the solid at ({}, {})", at[0], at[1], b[0], b[1]));
                    }
                    for &(x, z, r, kind) in &every {
                        if (s[0] - x).hypot(s[1] - z) < r + STAND + 0.3 {
                            bad.push(format!("{who}: at ({}, {}) in a {kind}", at[0], at[1]));
                        }
                    }
                }
                for ab in spots.windows(2) {
                    let (a, b) = (ab[0], ab[1]);
                    if a == b {
                        continue;
                    }
                    let w = ways.way(a, b);
                    if w.len() < 2 {
                        bad.push(format!("{who}: no way from ({}, {}) to ({}, {})", a[0], a[1], b[0], b[1]));
                        continue;
                    }
                    // (only those near the way)
                    let (wx0, wx1) = (w.iter().map(|q| q[0]).fold(f64::MAX, f64::min), w.iter().map(|q| q[0]).fold(f64::MIN, f64::max));
                    let (wz0, wz1) = (w.iter().map(|q| q[1]).fold(f64::MAX, f64::min), w.iter().map(|q| q[1]).fold(f64::MIN, f64::max));
                    'trunks: for &(x, z, r, kind) in every.iter().filter(|t| t.0 > wx0 - 3.0 && t.0 < wx1 + 3.0 && t.1 > wz0 - 3.0 && t.1 < wz1 + 3.0) {
                        for seg in w.windows(2) {
                            let n = (dist(seg[0], seg[1]) / 0.25).ceil().max(1.0) as usize;
                            for i in 0..=n {
                                let t = i as f64 / n as f64;
                                if (seg[0][0] + (seg[1][0] - seg[0][0]) * t - x).hypot(seg[0][1] + (seg[1][1] - seg[0][1]) * t - z) < r + WAY_BODY {
                                    bad.push(format!("{who}: a {kind} at ({x}, {z}) on the way from ({}, {}) to ({}, {})", a[0], a[1], b[0], b[1]));
                                    continue 'trunks;
                                }
                            }
                        }
                    }
                }
            }
        }
        bad.sort();
        bad.dedup();
        bad
    }

    /// What does not fit, in words (none: all is well). The rules: nothing in a house stands in anything else, in a
    /// wall, in the doorway or tall before a window; nothing outside stands in anything else, in a house's eaves or
    /// in the palisade; the forge can be reached; nobody stands in something solid; every seat has room before it;
    /// every store ends its day as it began it and lies clear of everything.
    pub fn check(&self, p: &Value, lay: &Lay) -> Vec<String> {
        let mut bad = self.wrong.clone();
        for h in &self.huts {
            bad.extend(h.fits());
        }
        // -- outside
        let mut things: Vec<(String, String, [P2; 4])> = Vec::new(); // (whose, name, corners)
        for h in &self.huts {
            things.push((h.id.clone(), h.id.clone(), corners(h.pos, h.size[0] / 2.0 + 0.6, h.size[1] / 2.0 + 0.6, h.rot)));
            if let Some([pw, pd]) = h.porch {
                things.push((h.id.clone(), format!("{} porch", h.id), corners(h.out(0.0, -h.size[1] / 2.0 - pd / 2.0 - 0.2), pw / 2.0 + 0.3, pd / 2.0 + 0.2, h.rot)));
            }
        }
        if let Some(at) = p.get("well").and_then(|w| w.get("pos")).and_then(p2) {
            things.push(("well".into(), "well".into(), corners(at, 1.35, 1.35, 0.0)));
        }
        if let Some((at, r)) = p.get("forge").and_then(|f| Some((p2(f.get("pos")?)?, num(f, "rot", 0.0)))) {
            let (dx, dz) = rot(0.0, -0.25, r);
            things.push(("smithy".into(), "smithy".into(), corners([at[0] + dx, at[1] + dz], 2.45, 2.15, r)));
        }
        let fire = p.get("fire").and_then(|w| w.get("pos")).and_then(p2);
        if let Some(at) = fire {
            things.push(("fire".into(), "fire".into(), corners(at, 1.0, 1.0, 0.0)));
        }
        let props: &[Value] = p.get("props").and_then(Value::as_array).map(|a| a.as_slice()).unwrap_or(&[]);
        for (i, q) in props.iter().enumerate() {
            let (Some(at), k, r) = (q.get("pos").and_then(p2), text(q, "kind"), num(q, "rot", 0.0)) else { continue };
            if let Some((c, hx, hz)) = prop_ground(k) {
                let (dx, dz) = rot(c[0], c[1], r);
                things.push((k.to_string(), format!("{k} {i} at ({}, {})", at[0], at[1]), corners([at[0] + dx, at[1] + dz], hx, hz, r)));
            }
        }
        let dummies: Vec<(String, P2)> = p.get("dummies").and_then(Value::as_array).map(|a| a.iter().filter_map(|d| Some((text(d, "id").to_string(), p2(d.get("at")?)?))).collect()).unwrap_or_default();
        for (id, at) in &dummies {
            // room to swing at it all round
            things.push(("dummy".into(), format!("dummy {id} at ({}, {})", at[0], at[1]), corners(*at, DUMMY_R + DUMMY_ROOM, DUMMY_R + DUMMY_ROOM, 0.0)));
        }
        things.extend(self.marks.iter().cloned());
        bad.extend(self.check_site(p, lay, &things));
        for (i, (wa, a, ca)) in things.iter().enumerate() {
            for (wb, b, cb) in &things[i + 1..] {
                // (a house and its own porch; the benches round the fire; the parts of one shelter)
                if wa == wb && (self.huts.iter().any(|h| &h.id == wa) || wa == "bench" || wa.starts_with("shelter ")) {
                    continue;
                }
                // (blocks are built against each other: a wall's stretches, a stair's cheeks)
                if wa.starts_with("block ") && wb.starts_with("block ") {
                    continue;
                }
                if overlap(ca, cb, 0.01) {
                    bad.push(format!("outside: {a} and {b} in each other"));
                }
            }
        }
        if let Some(rect) = p.get("fence").and_then(|f| f.get("rect")).and_then(Value::as_array).filter(|a| a.len() >= 4) {
            let v = |i: usize| rect[i].as_f64().unwrap_or(0.0);
            for (_, a, c) in &things {
                if c.iter().any(|q| q[0] < v(0) + 0.5 || q[0] > v(2) - 0.5 || q[1] < v(1) + 0.5 || q[1] > v(3) - 0.5) {
                    bad.push(format!("outside: {a} in the palisade"));
                }
            }
        }
        // -- the forge: a free spot to stand within reach of the anvil, not where the smith himself stands
        if let Some(a) = self.anvil {
            let free = |q: P2| {
                !self.solids.iter().any(|&[sx, sz, hx, hz, deg, _]| {
                    let (lx, lz) = rot(q[0] - sx, q[1] - sz, -deg);
                    lx.abs() < hx + BODY && lz.abs() < hz + BODY
                }) && self.smith.iter().all(|m| dist(q, *m) >= 2.0 * BODY + 0.25)
            };
            let any = [1.0, 1.3, 1.6, 1.9].iter().any(|d| (0..24).any(|i| { let t = (i as f64 * 15.0).to_radians(); free([a[0] + d * t.sin(), a[1] + d * t.cos()]) }));
            if !any {
                bad.push(format!("bench forge1 at ({}, {}): no free spot to stand within reach of it", a[0], a[1]));
            }
        }
        if self.days.is_empty() {
            return bad;
        }
        // -- nobody may stand in something solid (a place inside one is reached in one step: beds and seats only)
        for (who, day) in &self.days {
            for s in day {
                // (where one sets something down or takes it up; where the rune scholar stands)
                let r = if s.get("store").is_some() { 0.3 } else if who == "osric" && text(s, "do") == "stand" { 0.4 } else { continue };
                if let Some(at) = s.get("at").and_then(p2) {
                    if self.inside(at, r) {
                        bad.push(format!("{who} at {}: {:?} is inside something solid", hour(s), at));
                    }
                }
            }
        }
        // -- the seats
        let seat = |s: &Value| (text(s, "id").to_string(), p2(&s["at"]).unwrap_or([0.0, 0.0]), num(s, "yaw", 0.0), s["open"] == json!(true));
        let ahead = |at: P2, yaw: f64| [at[0] + yaw.sin() * SIT_AHEAD, at[1] + yaw.cos() * SIT_AHEAD];
        let seats: Vec<(String, P2, f64, bool)> = self.seats.iter().map(seat).collect();
        for (i, (id, at, yaw, open)) in seats.iter().enumerate() {
            if seats[i + 1..].iter().any(|o| dist(*at, o.1) < SEAT_EACH - 0.01) {
                bad.push(format!("seat {id}: too near the next seat"));
            }
            let indoors = self.indoors.contains(id);
            // who gets up stands before the seat: free of everything solid, with a player's 0.32 m about him
            // (indoors one stands between seat and table: room for the body)
            if *open && self.inside(ahead(*at, *yaw), if indoors { 0.2 } else { 0.32 }) {
                bad.push(format!("seat {id}: no room to stand before it"));
            }
            if indoors && self.inside(*at, 0.05) {
                bad.push(format!("seat {id}: in something solid"));
            }
        }
        // -- the stores: never too few or too many, over three days
        let mut events: Vec<(f64, u8, &str, i64)> = Vec::new();
        for s in &self.stores {
            events.extend(s.grow.iter().map(|h| (*h, 0, s.id, 1)));
            events.extend(s.burn.iter().map(|h| (*h, 0, s.id, -1)));
        }
        for (who, day) in &self.days {
            for s in day {
                let act = text(s, "do");
                let Some(st_) = s.get("store").and_then(Value::as_str).and_then(|i| self.stores.iter().find(|x| x.id == i)) else {
                    if matches!(act, "put" | "lift" | "lift_bucket") {
                        bad.push(format!("{who} at {}: {act} names no store", hour(s)));
                    }
                    continue;
                };
                let put = act == "put";
                let sec = match (put, st_.wood) {
                    (true, true) => 1.5,
                    (true, false) => 1.25,
                    (false, true) => 1.4,
                    (false, false) => 1.2,
                };
                events.push((hour(s) + sec / 900.0, 1, st_.id, if put { 1 } else { -1 }));
                // its hands are where the store is
                let (Some(at), Some(face)) = (s.get("at").and_then(p2), s.get("face").and_then(p2)) else { continue };
                let hands = set_down(if st_.wood { OFF_WOOD } else { OFF_BUCKET }, at, face);
                if dist(hands, st_.at) >= 0.03 {
                    bad.push(format!("{who} at {}: its hands are at {hands:?}, the store {} at {:?}", hour(s), st_.id, st_.at));
                }
            }
        }
        // (a change at the very hour a put or lift begins could fall either way round in the house)
        for (h, k, i, _) in &events {
            if *k == 0 && events.iter().any(|(h2, k2, i2, _)| *k2 == 1 && i2 == i && (h - h2).abs() <= 0.05) {
                bad.push(format!("store {i}: grows or burns at {h}, when somebody is at it"));
            }
        }
        events.sort_by(|a, b| (a.0, a.1, a.2).partial_cmp(&(b.0, b.1, b.2)).unwrap_or(std::cmp::Ordering::Equal));
        let mut count: HashMap<&str, i64> = self.stores.iter().map(|s| (s.id, s.start)).collect();
        // (the course of each store over the days: (hour, count) after each change)
        let mut course: HashMap<&str, Vec<(f64, i64)>> = self.stores.iter().map(|s| (s.id, vec![(0.0, s.start)])).collect();
        for day in 0..3 {
            for (h, _, i, by) in &events {
                let c = count.get_mut(i).unwrap();
                *c += by;
                let max = self.stores.iter().find(|s| s.id == *i).map_or(0, |s| s.max);
                if *c < 0 || *c > max {
                    bad.push(format!("store {i}: {c} at {h} o'clock of day {} (0..{max})", day + 1));
                }
                course.get_mut(i).unwrap().push((day as f64 * 24.0 + h, *c));
            }
            if self.stores.iter().any(|s| count[s.id] != s.start) {
                bad.push("the stores do not end the day as they began it".into());
            }
        }
        // is anything in the store between the hours t0 and t1 (of the second day)?
        let there = |i: &str, t0: f64, t1: f64| {
            let c = &course[i];
            (0..c.len()).any(|k| c[k].1 > 0 && c[k].0 < t1 + 24.0 && c.get(k + 1).map_or(72.0, |n| n.0) > t0 + 24.0)
        };
        // -- the ways everybody goes (as the house finds them), and how near they pass the stores and the dummies
        let ways = Ways::new(&self.solids);
        let seat_at = |at: P2| seats.iter().find(|s| s.1 == at).map(|s| ahead(s.1, s.2));
        // where a stage is done, and from where one leaves it
        let ends = |s: &Value| -> (Vec<P2>, Vec<P2>) {
            if let Some(r) = s.get("round").and_then(Value::as_array).filter(|a| !a.is_empty()) {
                let r: Vec<P2> = r.iter().filter_map(p2).collect();
                let mut goes = r.clone();
                goes.push(r[0]);
                return (goes, r);
            }
            let at = s.get("at").and_then(p2).unwrap_or([0.0, 0.0]);
            let a = if text(s, "do") == "sit" { seat_at(at).unwrap_or(at) } else { at };
            (vec![a], vec![a])
        };
        // (who, the stage's number, its line from each point the stage before may be left from)
        struct Walk<'a> {
            who: &'a str,
            s: &'a Value,
            was: &'a Value,
            next: &'a Value,
            goes: Vec<P2>,
            lines: Vec<Vec<P2>>,
        }
        let mut walks: Vec<Walk> = Vec::new();
        for (who, day) in &self.days {
            for (n, s) in day.iter().enumerate() {
                let (was, next) = (&day[(n + day.len() - 1) % day.len()], &day[(n + 1) % day.len()]);
                let (goes, _) = ends(s);
                let lines = ends(was).1.iter().map(|a| {
                    let mut line = ways.way(*a, goes[0]);
                    for q in &goes[1..] {
                        let more = ways.way(*line.last().unwrap(), *q);
                        line.extend_from_slice(&more[1..]);
                    }
                    line
                }).collect();
                walks.push(Walk { who, s, was, next, goes, lines });
            }
        }
        let seg_dist = |q: P2, a: P2, b: P2| {
            let (vx, vz) = (b[0] - a[0], b[1] - a[1]);
            let l2 = vx * vx + vz * vz;
            let t = if l2 == 0.0 { 0.0 } else { (((q[0] - a[0]) * vx + (q[1] - a[1]) * vz) / l2).clamp(0.0, 1.0) };
            (q[0] - a[0] - vx * t).hypot(q[1] - a[1] - vz * t)
        };
        // from the point q to a box of half sizes hx (across), hz (along) that looks along yaw
        let rect_dist = |q: P2, at: P2, hx: f64, hz: f64, yaw: f64| {
            let (dx, dz, (fx, fz)) = (q[0] - at[0], q[1] - at[1], yaw.sin_cos());
            ((dx * fz - dz * fx).abs() - hx).max(0.0).hypot(((dx * fx + dz * fz).abs() - hz).max(0.0))
        };
        // what stands on the ground, solid or not: (name, of which house, corners)
        let mut marks: Vec<(String, Option<&str>, [P2; 4])> = Vec::new();
        for h in &self.huts {
            for &(k, x, z, r) in &h.layout {
                if let Some((a, b, _)) = real(k) {
                    marks.push((format!("{} {k}", h.id), None, corners(h.out(x, z), a, b, r + h.rot)));
                }
            }
        }
        for q in props {
            let (Some(at), k, r) = (q.get("pos").and_then(p2), text(q, "kind"), num(q, "rot", 0.0)) else { continue };
            if let Some((c, hx, hz)) = prop_ground(k) {
                let (dx, dz) = rot(c[0], c[1], r);
                marks.push((k.to_string(), None, corners([at[0] + dx, at[1] + dz], hx, hz, r)));
            }
        }
        if let Some((at, r)) = p.get("forge").and_then(|f| Some((p2(f.get("pos")?)?, num(f, "rot", 0.0)))) {
            // the posts of the smithy's roof (client/src/places.js: smithy())
            for (x, z) in [(-2.0, -1.65), (2.0, -1.65), (-2.0, 1.2), (2.0, 1.2)] {
                let (dx, dz) = rot(x, z, r);
                marks.push(("smithy post".into(), None, corners([at[0] + dx, at[1] + dz], 0.085, 0.085, r)));
            }
        }
        for &[cx, cz, hx, hz, a, _] in &self.solids {
            marks.push((format!("solid at {cx}, {cz}"), None, corners([cx, cz], hx, hz, a)));
        }
        for h in &self.huts {
            // outside a house: the stones under its walls, the logs' ends at its corners (client/src/houses.js)
            marks.push((format!("{} (outside)", h.id), Some(h.id.as_str()), corners(h.pos, h.size[0] / 2.0 + 0.36, h.size[1] / 2.0 + 0.36, h.rot)));
        }
        const ROOM: f64 = 0.1; // so much stays free round a store
        const CLEAR: f64 = 0.5; // so far from where anybody stands, sits or goes
        for st_ in &self.stores {
            let (i, at) = (st_.id, st_.at);
            // (what a thing takes on the ground; what is drawn of it: half sizes across and along the way it looks)
            let (r, (hx, hz)) = if st_.wood { (0.32, (0.28, 0.17)) } else { (0.17, (0.14, 0.14)) };
            if self.inside(at, r) {
                bad.push(format!("store {i}: {at:?} is inside something solid"));
            }
            let own = corners(at, hx + ROOM, hz + ROOM, st_.yaw.to_degrees());
            let dot = corners(at, 0.01, 0.01, 0.0);
            let within: Vec<&str> = self.huts.iter().filter(|h| overlap(&dot, &corners(h.pos, h.size[0] / 2.0, h.size[1] / 2.0, h.rot), 0.01)).map(|h| h.id.as_str()).collect();
            let skip = |name: &str, of: Option<&str>| name == "stump" || name == "bench" || of.is_some_and(|h| within.contains(&h));
            for (name, of, c) in &marks {
                if !skip(name, *of) && overlap(&own, c, 0.0) {
                    bad.push(format!("store {i}: {at:?} is at the {name}"));
                }
            }
            for q in props {
                if text(q, "kind") == "stump" {
                    if let Some(sp) = q.get("pos").and_then(p2) {
                        if rect_dist(sp, at, hx, hz, st_.yaw) < 0.46 + ROOM {
                            bad.push(format!("store {i}: {at:?} is at the stump at {sp:?}"));
                        }
                    }
                }
            }
            if let Some(f) = fire {
                if rect_dist(f, at, hx, hz, st_.yaw) < 1.0 + ROOM {
                    bad.push(format!("store {i}: {at:?} is in the fire"));
                }
            }
            // one who squats at a pile (its feet and knees 0.3 m to either side, its hips 0.45 m behind) touches nothing either
            if st_.wood {
                let by = stand_for(OFF_WOOD, at, st_.yaw);
                let mid = [by[0] - 0.1 * st_.yaw.sin(), by[1] - 0.1 * st_.yaw.cos()];
                let body = corners(mid, 0.32, 0.36, st_.yaw.to_degrees());
                for (name, of, c) in &marks {
                    if !skip(name, *of) && overlap(&body, c, 0.0) {
                        bad.push(format!("store {i}: who stands at it ({by:?}) is at the {name}"));
                    }
                }
                for q in props {
                    if text(q, "kind") == "stump" && q.get("pos").and_then(p2).is_some_and(|sp| rect_dist(sp, mid, 0.32, 0.36, st_.yaw) < 0.46) {
                        bad.push(format!("store {i}: who stands at it ({by:?}) is at a stump"));
                    }
                }
            }
            for o in &self.stores {
                let ro = if o.wood { 0.32 } else { 0.17 };
                if i < o.id && dist(at, o.at) < r + ro + 0.1 {
                    bad.push(format!("stores {i} and {} lie in each other", o.id));
                }
            }
            for (id, sa, yaw, _) in &seats {
                if dist(at, *sa).min(dist(at, ahead(*sa, *yaw))) < CLEAR {
                    bad.push(format!("store {i}: {at:?} is at the seat {id}"));
                }
            }
            // where one stands who uses it (and may stay: a few words, the crank)
            let stances: Vec<P2> = self.days.iter().flat_map(|d| d.1.iter()).filter(|s| s.get("store").and_then(Value::as_str) == Some(i)).filter_map(|s| s.get("at").and_then(p2)).collect();
            let at_it = |s: &Value| s.get("at").and_then(p2).is_some_and(|a| stances.contains(&a));
            for w in &walks {
                let (own_, left) = (at_it(w.s), at_it(w.was)); // at this very store; coming away from it
                if !own_ {
                    for q in &w.goes {
                        // where anybody stands, whatever the hour
                        if dist(at, *q) < CLEAR {
                            bad.push(format!("store {i}: {at:?} is {:.2} m from where {} is at {}", dist(at, *q), w.who, hour(w.s)));
                        }
                    }
                }
                for line in &w.lines {
                    let length: f64 = line.windows(2).map(|s| dist(s[0], s[1])).sum();
                    let until = if w.s.get("round").is_some() { (hour(w.next) - hour(w.s)).rem_euclid(24.0) } else { length / (num(w.s, "speed", 1.4) * 0.85) / 900.0 + 0.01 };
                    if !there(i, hour(w.s), hour(w.s) + until) {
                        continue;
                    }
                    let near = line.windows(2).map(|s| seg_dist(at, s[0], s[1])).fold(f64::MAX, f64::min);
                    // one who comes to the pile or leaves it stands at it, but does not go through what stays of it
                    let need = if own_ || left { if st_.wood { 0.35 } else { 0.0 } } else { CLEAR };
                    if near < need {
                        bad.push(format!("store {i}: the way of {} at {} o'clock passes {near:.2} m from {at:?}", w.who, hour(w.s)));
                    }
                }
            }
        }
        // -- the practice dummies: nobody stands, sits or goes within DUMMY_ROOM of one
        for (id, at) in &dummies {
            let need = DUMMY_R + DUMMY_ROOM;
            for (sid, sa, yaw, _) in &seats {
                if dist(*at, *sa).min(dist(*at, ahead(*sa, *yaw))) < need {
                    bad.push(format!("dummy {id}: {at:?} is at the seat {sid}"));
                }
            }
            for s in &self.stores {
                if dist(*at, s.at) < need {
                    bad.push(format!("dummy {id}: {at:?} is at the store {}", s.id));
                }
            }
            for w in &walks {
                for line in &w.lines {
                    let near = line.windows(2).map(|s| seg_dist(*at, s[0], s[1])).fold(dist(*at, line[0]), f64::min);
                    if near < need {
                        bad.push(format!("dummy {id}: the way of {} at {} o'clock passes {near:.2} m from {at:?}", w.who, hour(w.s)));
                    }
                }
            }
        }
        bad.sort();
        bad.dedup();
        bad
    }
}

/// the ways the villagers go, as the house finds them (places.rs: grid(), cell_near(), clear(), way()), for looking
/// a plan over before any place is built of it
struct Ways {
    boxes: Vec<[f64; 6]>,
    near: HashMap<(i64, i64), Vec<usize>>,
    x0: f64,
    z0: f64,
    w: usize,
    h: usize,
    free: Vec<bool>,
}

const WAY_CELL: f64 = 0.25;
const WAY_RIM: f64 = 12.0;
const WAY_BODY: f64 = 0.3;

impl Ways {
    fn new(solids: &[Solid]) -> Ways {
        let boxes: Vec<[f64; 6]> = solids.iter().map(|s| { let (sn, c) = s[4].to_radians().sin_cos(); [s[0], s[1], s[2], s[3], c, sn] }).collect();
        let mut near: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
        let (mut ax, mut az, mut bx, mut bz) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for (i, b) in boxes.iter().enumerate() {
            let rr = b[2].hypot(b[3]);
            let r = rr + WAY_BODY;
            for gx in (b[0] - r).floor() as i64..=(b[0] + r).floor() as i64 {
                for gz in (b[1] - r).floor() as i64..=(b[1] + r).floor() as i64 {
                    near.entry((gx, gz)).or_default().push(i);
                }
            }
            (ax, az, bx, bz) = (ax.min(b[0] - rr), az.min(b[1] - rr), bx.max(b[0] + rr), bz.max(b[1] + rr));
        }
        let mut out = Ways { boxes, near, x0: 0.0, z0: 0.0, w: 0, h: 0, free: Vec::new() };
        if out.boxes.is_empty() {
            return out;
        }
        (out.x0, out.z0) = (ax - WAY_RIM, az - WAY_RIM);
        out.w = ((bx - out.x0 + WAY_RIM) / WAY_CELL).ceil() as usize;
        out.h = ((bz - out.z0 + WAY_RIM) / WAY_CELL).ceil() as usize;
        out.free = (0..out.w * out.h).map(|i| { let s = out.spot(i); !out.blocked_r(s, WAY_BODY) }).collect();
        out
    }
    fn spot(&self, i: usize) -> P2 {
        [self.x0 + ((i % self.w) as f64 + 0.5) * WAY_CELL, self.z0 + ((i / self.w) as f64 + 0.5) * WAY_CELL]
    }
    fn blocked_r(&self, q: P2, r: f64) -> bool {
        self.near.get(&(q[0].floor() as i64, q[1].floor() as i64)).is_some_and(|l| {
            l.iter().any(|&i| {
                let [cx, cz, hx, hz, c, s] = self.boxes[i];
                let (lx, lz) = ((q[0] - cx) * c - (q[1] - cz) * s, (q[0] - cx) * s + (q[1] - cz) * c);
                (lx.abs() - hx).max(0.0).hypot((lz.abs() - hz).max(0.0)) < r
            })
        })
    }
    fn blocked(&self, q: P2) -> bool {
        self.blocked_r(q, WAY_BODY - 0.02)
    }
    fn cell_near(&self, q: P2) -> Option<usize> {
        let (cx, cz) = (((q[0] - self.x0) / WAY_CELL).floor() as i64, ((q[1] - self.z0) / WAY_CELL).floor() as i64);
        let mut best: Option<(f64, usize)> = None;
        for r in 0..24i64 {
            for dz in -r..=r {
                for dx in -r..=r {
                    let (gx, gz) = (cx + dx, cz + dz);
                    if dx.abs().max(dz.abs()) != r || gx < 0 || gz < 0 || gx >= self.w as i64 || gz >= self.h as i64 {
                        continue;
                    }
                    let i = gz as usize * self.w + gx as usize;
                    if !self.free[i] {
                        continue;
                    }
                    let dd = dist(self.spot(i), q);
                    if best.is_none_or(|b| dd < b.0) {
                        best = Some((dd, i));
                    }
                }
            }
            if best.is_some_and(|b| b.0 <= r as f64 * WAY_CELL) {
                break;
            }
        }
        best.map(|b| b.1)
    }
    fn clear(&self, a: P2, b: P2) -> bool {
        let n = ((dist(a, b) / 0.1).ceil() as usize).max(1);
        !(0..=n).any(|i| { let t = i as f64 / n as f64; self.blocked([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) })
    }
    /// the corners of a villager's way from a to b, a first
    fn way(&self, a: P2, b: P2) -> Vec<P2> {
        if self.free.is_empty() {
            return vec![a, b];
        }
        let (Some(from), Some(to)) = (self.cell_near(a), self.cell_near(b)) else { return vec![a, b] };
        if !self.blocked(a) && !self.blocked(b) && self.clear(a, b) {
            return vec![a, b];
        }
        let (w, h) = (self.w as i64, self.h as i64);
        let far = |i: usize| {
            let (dx, dz) = (((i as i64 % w) - (to as i64 % w)).abs() as f64, ((i as i64 / w) - (to as i64 / w)).abs() as f64);
            ((dx.max(dz) + 0.4142 * dx.min(dz)) * 10.0) as i64
        };
        let mut cost: HashMap<usize, i64> = HashMap::from([(from, 0)]);
        let mut prev: HashMap<usize, usize> = HashMap::new();
        let mut heap = std::collections::BinaryHeap::from([std::cmp::Reverse((far(from), from))]);
        while let Some(std::cmp::Reverse((_, i))) = heap.pop() {
            if i == to {
                break;
            }
            let (x, z) = (i as i64 % w, i as i64 / w);
            for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                let (nx, nz) = (x + dx, z + dz);
                if nx < 0 || nz < 0 || nx >= w || nz >= h {
                    continue;
                }
                let j = (nz * w + nx) as usize;
                if !self.free[j] || (dx != 0 && dz != 0 && (!self.free[(z * w + nx) as usize] || !self.free[(nz * w + x) as usize])) {
                    continue;
                }
                let c = cost[&i] + if dx != 0 && dz != 0 { 14 } else { 10 };
                if c < *cost.get(&j).unwrap_or(&i64::MAX) {
                    cost.insert(j, c);
                    prev.insert(j, i);
                    heap.push(std::cmp::Reverse((c + far(j), j)));
                }
            }
        }
        if !cost.contains_key(&to) {
            return vec![a, b];
        }
        let mut cells = vec![self.spot(to)];
        let mut i = to;
        while let Some(&q) = prev.get(&i) {
            i = q;
            cells.push(self.spot(i));
        }
        cells.reverse();
        if !self.blocked(b) {
            cells.push(b);
        }
        let mut out = vec![a];
        let mut at = if self.blocked(a) { cells[0] } else { a };
        if self.blocked(a) {
            out.push(at);
        }
        let mut k = 0;
        loop {
            let f = (k..cells.len()).rev().find(|&j| self.clear(at, cells[j])).unwrap_or(k);
            at = cells[f];
            out.push(at);
            if f == cells.len() - 1 {
                break;
            }
            k = f + 1;
        }
        if self.blocked(b) {
            out.push(b);
        }
        out
    }
}

/// `lwq-house --plan <place file>`: what this module makes of the file, as JSON on stdout; what does not fit on stderr
pub fn print(path: &str) -> i32 {
    let v = std::fs::read(path).map_err(|e| e.to_string()).and_then(|b| serde_json::from_slice::<Value>(&b).map_err(|e| e.to_string()));
    let mut v = match v {
        Ok(v) => v,
        Err(e) => {
            eprintln!("{path}: {e}");
            return 2;
        }
    };
    // (the land the place lies on: the module's world and flora beside its places)
    let module = std::path::Path::new(path).parent().and_then(|d| d.parent()).map(|d| d.to_path_buf()).unwrap_or_default();
    let ground = Ground::load(&module.join("world")).ok();
    let flora = Flora::load(&module.join("flora"));
    let bad = complete(&mut v, ground.as_ref()).map(|pl| pl.check(&v, &Lay { ground: ground.as_ref(), flora: flora.as_ref() })).unwrap_or_default();
    println!("{}", serde_json::to_string(&v).unwrap_or_default());
    for b in &bad {
        eprintln!("{b}");
    }
    eprintln!("{} that does not fit", bad.len());
    if bad.is_empty() { 0 } else { 1 }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// every place as it is written (content/core/places), on the land as it is: everything has room, stands on its
    /// ground and out of the water, no trunk or rock in it, everyone's day can be gone
    #[test]
    fn every_place_fits_on_the_land() {
        let core = std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/../content/core"));
        let ground = Ground::load(&core.join("world")).expect("the ground");
        let flora = Flora::load(&core.join("flora")).expect("the flora");
        let (mut places, mut plots, mut people, mut days) = (0, 0, 0, 0);
        for f in std::fs::read_dir(core.join("places")).expect("the places").flatten() {
            if f.path().extension().and_then(|e| e.to_str()) != Some("json") || f.file_name() == "index.json" {
                continue;
            }
            let mut v: Value = serde_json::from_slice(&std::fs::read(f.path()).unwrap()).expect("json");
            let plan = complete(&mut v, Some(&ground)).unwrap_or_else(|| panic!("{}: not reckoned", f.path().display()));
            assert_eq!(plan.check(&v, &Lay { ground: Some(&ground), flora: Some(&flora) }), Vec::<String>::new(), "{}", f.path().display());
            assert!(v.get("baked_by").is_none() && v["level"].is_number(), "{}", f.path().display());
            places += 1;
            plots += v["plots"].as_array().map_or(0, Vec::len);
            people += v["npcs"].as_array().map_or(0, Vec::len);
            days += v["npcs"].as_array().into_iter().flatten().filter(|n| n["day"].as_array().is_some_and(|d| d.len() >= 3)).count();
        }
        assert_eq!((places, plots), (17, 928));
        assert!(people > 0 && days == people, "{days} of {people} people have a day");
    }

    /// a camp in the wild: benches by the fire with their seats, a shelter from the ground up, who lives there with
    /// a day; and what does not fit is said
    #[test]
    fn a_camp_is_reckoned_from_the_ground() {
        let ground = Ground::flat(100.0, 5.0);
        let camp = json!({"id": "camp", "fire": {"pos": [0, 0]}, "fire_benches": [0, 90], "props": [{"kind": "tent", "pos": [8, -6], "rot": 0}],
            "shelters": [{"pos": [-8, 0], "to": [0, 0]}],
            "people": [{"id": "anna", "pos": [3, -3], "lookAt": [0, 0], "bed": {"tent": 0}, "noon": 225, "sit": 1}],
            "foes": [{"id": "f1", "kind": "raider", "at": [0, -9], "leash": 20, "back": 300}]});
        let mut v = camp.clone();
        let plan = complete(&mut v, Some(&ground)).unwrap();
        assert_eq!(plan.check(&v, &Lay { ground: Some(&ground), flora: None }), Vec::<String>::new());
        assert_eq!(v["level"], json!(5.0));
        assert_eq!(v["seats"].as_array().map(Vec::len), Some(6));
        assert_eq!(v["seats"][4]["id"], "camp_bench2b");
        assert_eq!(v["blocks"].as_array().map(Vec::len), Some(7));
        // (the shelter's open front looks to the fire in the east: turned by -90)
        assert_eq!(v["blocks"][4]["y"], json!([7.1, 7.3]));
        assert_eq!(v["solids"].as_array().unwrap().iter().filter(|s| s.as_array().is_some_and(|s| s.len() == 7)).count(), 6);
        let day = v["npcs"][0]["day"].as_array().unwrap();
        assert_eq!(day.iter().map(|q| q["do"].as_str().unwrap()).collect::<Vec<_>>(), ["sleep", "stand", "stand", "stand", "sit", "sleep"]);
        assert_eq!(day[4]["at"], v["seats"][4]["at"]);
        assert!(v.get("people").is_none() && v.get("fire_benches").is_none() && v.get("shelters").is_none());
        // a foe in the tent's cloth, the camp in the water
        let mut w = camp.clone();
        w["foes"][0]["at"] = json!([9.25, -6]);
        let plan = complete(&mut w, Some(&ground)).unwrap();
        let bad = plan.check(&w, &Lay { ground: Some(&ground), flora: None });
        assert!(bad.iter().any(|b| b.starts_with("foe f1") && b.contains("in the solid")), "{bad:?}");
        let (mut w, wet) = (camp.clone(), Ground::flat(100.0, -1.0));
        let plan = complete(&mut w, Some(&wet)).unwrap();
        assert!(plan.check(&w, &Lay { ground: Some(&wet), flora: None }).iter().any(|b| b.contains("stands in the water")));
    }

    #[test]
    fn rounding_as_the_client_does() {
        assert_eq!((pyr(0.125, 2), pyr(0.375, 2), pyr(2.5, 0), pyr(3.5, 0), pyr(-2.5, 0)), (0.12, 0.38, 2.0, 4.0, -2.0));
        assert_eq!((pyr(74.1, 1), pyr(-0.0449, 2), pyr(1.005, 2), pyr(12.3456, 3)), (74.1, -0.04, 1.0, 12.346));
    }

    /// Blockshire as it is written (content/core/places): everything in it has room, everyone's day can be gone
    #[test]
    fn blockshire_fits_and_everyone_has_a_day() {
        let file = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../content/core/places/blockshire.json")).expect("the place file");
        let mut v: Value = serde_json::from_slice(&file).expect("json");
        let plan = complete(&mut v, None).expect("a place of its own");
        assert_eq!(plan.check(&v, &Lay { ground: None, flora: None }), Vec::<String>::new());
        assert_eq!(v["doors"].as_array().map(Vec::len), Some(6));
        assert_eq!(v["stores"].as_array().map(Vec::len), Some(7));
        for who in v["npcs"].as_array().unwrap().iter().chain(v["guards"].as_array().unwrap()).chain([&v["priest"]]) {
            let day = who["day"].as_array().unwrap_or_else(|| panic!("{} has no day", who["id"]));
            assert!(day.len() >= 3 && who["pos"].is_array(), "{}", who["id"]);
        }
        // a house that moves takes what belongs to it along: the cook stands at her hearth wherever the kitchen is
        let mut w: Value = serde_json::from_slice(&file).unwrap();
        for h in w["huts"].as_array_mut().unwrap() {
            if h["id"] == "kitchen" {
                h["pos"] = json!([h["pos"][0].as_f64().unwrap() + 1.0, h["pos"][1].as_f64().unwrap() - 0.5]);
            }
        }
        complete(&mut w, None).unwrap();
        let at = |p: &Value| p2(&p["npcs"].as_array().unwrap().iter().find(|n| n["id"] == "mara").unwrap()["pos"]).unwrap();
        assert!((at(&w)[0] - at(&v)[0] - 1.0).abs() < 1e-9 && (at(&w)[1] - at(&v)[1] + 0.5).abs() < 1e-9);
    }

    /// a place the old bake still owns is left alone; an author's own solids stay
    #[test]
    fn baked_places_are_left_alone_and_own_lists_stay() {
        let mut v = json!({"id": "site", "baked_by": "site.py", "huts": [{"id": "h", "pos": [0, 0], "size": [5, 4.5]}]});
        assert!(complete(&mut v, None).is_none() && v.get("solids").is_none());
        let mut v = json!({"id": "loft", "solids": [[5, -0.5, 0.3, 2.5, 0, 2]], "well": {"pos": [0, 0]}});
        complete(&mut v, None).unwrap();
        assert_eq!(v["solids"], json!([[5, -0.5, 0.3, 2.5, 0, 2], [0.0, 0.0, 0.95, 0.95, 0.0, 1.0]]));
    }
}
