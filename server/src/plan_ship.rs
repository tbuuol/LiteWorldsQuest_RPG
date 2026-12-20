//! The pirates' ship: what the house needs of it, reckoned from the deck plan in the place's file ("ship": {at, len,
//! beam, plan, crew}; the client draws the hull and reckons the same: client/src/plan_ship.js). Written into the place:
//!
//!   floors  the decks as rectangles (split round the hatches, narrowing to bow and stern), the stairs as ramps, the
//!           pier and the gangway
//!   docks   the pier, from the land to a little past the gangway
//!   solids  with a height range each: the hull's sides at every deck along the walkable outline, the bulwarks and
//!           rails of the open decks, the cabin's bulkhead with its door, the forecastle's bulkhead, the masts through
//!           all decks, the rails round the hatches
//!   foes    the crew, each at the height of its deck
//!
//! The plan is in the ship's own frame: x across, z along (bow +z), heights above the waterline.

use crate::ground::Ground;
use crate::plan::{num, p2, pyr, text};
use serde_json::{json, Value};

/// a wall's thickness
const T: f64 = 0.3;
/// a bulwark's or rail's height
const RAIL: f64 = 1.1;
const DECKS: [&str; 5] = ["hold", "gun", "main", "quarter", "fore"];
const PIER_W: f64 = 2.4;
/// the sea bed under the hull's box: at least this far under the sea level
const DEEP: f64 = 5.0;
/// the room one of the crew takes; they stand at least so far from each other
const BODY: f64 = 0.45;
const APART: f64 = 1.2;

/// the deck over an enclosed one
fn above(name: &str) -> Option<f64> {
    match name {
        "hold" => Some(0.9),
        "gun" => Some(3.4),
        _ => None,
    }
}
fn nums(v: &Value) -> Vec<f64> {
    v.as_array().map(|a| a.iter().filter_map(Value::as_f64).collect()).unwrap_or_default()
}

struct Ship {
    cx: f64,
    cz: f64,
    sea: f64,
    floors: Vec<Value>,
    solids: Vec<Value>,
}
impl Ship {
    /// the ship's frame to the world
    fn w(&self, x: f64, z: f64) -> [f64; 2] {
        [pyr(self.cx + x, 2), pyr(self.cz + z, 2)]
    }
    fn y(&self, h: f64) -> f64 {
        pyr(self.sea + h, 2)
    }
    fn flat(&mut self, id: String, x0: f64, z0: f64, x1: f64, z1: f64, h: f64) {
        let ([a, b], [c, d]) = (self.w(x0, z0), self.w(x1, z1));
        self.floors.push(json!({"id": id, "rect": [a, b, c, d], "y": self.y(h)}));
    }
    #[allow(clippy::too_many_arguments)]
    fn ramp(&mut self, id: String, x0: f64, z0: f64, x1: f64, z1: f64, h0: f64, h1: f64, along: &str) {
        let ([a, b], [c, d]) = (self.w(x0, z0), self.w(x1, z1));
        self.floors.push(json!({"id": id, "rect": [a, b, c, d], "y": [self.y(h0), self.y(h1)], "along": along}));
    }
    fn wall(&mut self, x0: f64, z0: f64, x1: f64, z1: f64, lo: f64, hi: f64) {
        let ([a, b], [c, d]) = (self.w(x0, z0), self.w(x1, z1));
        let r2 = |v: f64| pyr(v, 2);
        self.solids.push(json!([r2((a + c) / 2.0), r2((b + d) / 2.0), r2((c - a).abs() / 2.0), r2((d - b).abs() / 2.0), 0, r2(hi - lo), [self.y(lo), self.y(hi)]]));
    }
}

/// writes the ship's floors, pier, solids and crew into the place; gives what does not fit
pub fn plan(p: &mut Value, g: &Ground) -> Vec<String> {
    let mut bad = Vec::new();
    let sh = p["ship"].clone();
    let pl = &sh["plan"];
    let Some(at) = p2(&sh["at"]) else { return vec!["the ship: no place (ship.at)".into()] };
    let (cabin, gx, gz, gy) = (nums(&pl["cabin"]["z"]), nums(&pl["gangway"]["x"]), nums(&pl["gangway"]["z"]), nums(&pl["gangway"]["y"]));
    if cabin.len() < 2 || gx.len() < 2 || gz.len() < 2 || gy.len() < 2 {
        return vec!["the ship: its plan names no cabin or gangway".into()];
    }
    let (door, gang_w, px0, pier_up) = (num(&pl["cabin"], "door", 1.1), gz[1] - gz[0], gx[1], gy[1]);
    let px1 = px0 + PIER_W;
    let mut s = Ship { cx: at[0], cz: at[1], sea: g.sea_plan, floors: Vec::new(), solids: Vec::new() };
    let r2 = |v: f64| pyr(v, 2);
    let hatch_of = |name: &str| Some(nums(&pl["hatches"][name])).filter(|h| h.len() >= 4);

    // ---- the decks: their floors (round the hatches) and their walls along the outline
    for name in DECKS {
        let dk = &pl["decks"][name];
        if !dk.is_object() {
            continue;
        }
        let h = num(dk, "y", 0.0);
        let segs: Vec<[f64; 3]> = dk["outline"].as_array().map(|a| a.iter().map(nums).filter(|v| v.len() >= 3).map(|v| [v[0], v[1], v[2]]).collect()).unwrap_or_default();
        if segs.is_empty() {
            continue;
        }
        let hatch = hatch_of(name);
        let mut n = 0;
        for &[z0, z1, hw] in &segs {
            let mut cuts = vec![z0, z1];
            if let Some(ht) = &hatch {
                for z in [ht[1], ht[3]] {
                    if z0 < z && z < z1 {
                        cuts.push(z);
                    }
                }
            }
            cuts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            for i in 0..cuts.len() - 1 {
                let (a, b) = (cuts[i], cuts[i + 1]);
                n += 1;
                match &hatch {
                    // beside the hatch: a strip on either side
                    Some(ht) if a >= ht[1] && b <= ht[3] => {
                        s.flat(format!("ship_{name}_{n}w"), -hw, a, ht[0], b, h);
                        s.flat(format!("ship_{name}_{n}e"), ht[2], a, hw, b, h);
                    }
                    _ => s.flat(format!("ship_{name}_{n}"), -hw, a, hw, b, h),
                }
            }
        }
        // the walls: what one cannot walk through at this deck's height
        let top = |z1: f64| above(name).unwrap_or(if name == "main" && z1 <= cabin[1] { 6.0 } else { h + RAIL });
        for (i, &[z0, z1, hw]) in segs.iter().enumerate() {
            for side in [-1.0, 1.0] {
                let mut parts = vec![[z0, z1, top(z1)]];
                if name == "main" && z1 > cabin[1] {
                    // the open main deck: the bulwark, higher beside the stairs, open at the gangway
                    parts = if z0 < cabin[1] { vec![[z0, cabin[1], 6.0], [cabin[1], -8.2, 7.1], [-8.2, -gang_w / 2.0 - 0.1, h + RAIL]] } else { Vec::new() };
                    if side < 0.0 {
                        parts.push([-gang_w / 2.0 - 0.1, 11.0, h + RAIL]);
                        parts.push([11.0, z1, 6.3]);
                    } else {
                        parts.push([gang_w / 2.0 + 0.1, z1, h + RAIL]);
                    }
                }
                for [a, b, hi] in parts {
                    s.wall(side * hw, a, side * (hw + T), b, h, hi);
                }
            }
            if i + 1 < segs.len() {
                // where the outline steps in or out
                let [_, nz1, nhw] = segs[i + 1];
                if nhw != hw {
                    // (the step's wall stands on the narrower stretch's side)
                    let (lo, hi, zz) = (hw.min(nhw), hw.max(nhw), if nhw < hw { z1 } else { z1 - T });
                    for side in [-1.0, 1.0] {
                        let (a, b) = (side * lo, side * (hi + T));
                        s.wall(a.min(b), zz, a.max(b), zz + T, h, if name != "main" { top(z1).max(top(nz1)) } else { 6.0 });
                    }
                }
            }
        }
        let ([z0, _, hw0], [_, z1, hw1]) = (segs[0], segs[segs.len() - 1]);
        match name {
            // its after edge: a rail, open where the stair comes up
            "fore" => s.wall(-3.2, z0, hw0, z0 + 0.1, h, h + RAIL),
            // its stern rail; a rail between the two stairs
            "quarter" => {
                s.wall(-hw0 - T, z0 - T, hw0 + T, z0, h, h + RAIL);
                s.wall(-3.2, z1 - 0.2, 3.2, z1 - 0.1, h, h + RAIL);
            }
            // the stern (the cabin's windows) and the forecastle's bulkhead
            "main" => {
                s.wall(-hw0 - T, z0 - T, hw0 + T, z0, h, 6.0);
                s.wall(-3.2, z1, hw1 + T, z1 + T, h, 5.2); // the bulkhead under the back's edge
                s.wall(-hw1 - T, z1, -3.2, z1 + T, h, 4.6); // under the stair's head: lower, so that who comes up it passes over
            }
            _ => {
                s.wall(-hw0 - T, z0 - T, hw0 + T, z0, h, top(z0));
                s.wall(-hw1 - T, z1, hw1 + T, z1 + T, h, top(z1));
            }
        }
    }
    // ---- the stairs
    for st in pl["stairs"].as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
        let v: Vec<f64> = st.as_array().map(|a| a.iter().skip(1).filter_map(Value::as_f64).collect()).unwrap_or_default();
        if v.len() >= 6 {
            s.ramp(format!("ship_stair_{}", st[0].as_str().unwrap_or("")), v[0], v[1], v[2], v[3], v[4], v[5], "z");
        }
    }
    // ---- the cabin's bulkhead with its door
    let chw = 4.6;
    s.wall(-chw, cabin[1] - T, -door / 2.0, cabin[1], 3.4, 5.9);
    s.wall(door / 2.0, cabin[1] - T, chw, cabin[1], 3.4, 5.9);
    // ---- the rails round the hatches (open where the stair's head is)
    for name in ["main", "gun"] {
        let Some(ht) = hatch_of(name) else { continue };
        let (x0, z0, x1, z1, h) = (ht[0], ht[1], ht[2], ht[3], num(&pl["decks"][name], "y", 0.0));
        s.wall(x1, z0, x1 + 0.1, z1, h, h + RAIL);
        s.wall(x0 - 0.1, z0, x0, z1, h, h + RAIL);
        s.wall(x0 - 0.1, z0 - 0.1, x1 + 0.1, z0, h, h + RAIL); // the low end
        s.wall(0.1, z1, x1 + 0.1, z1 + 0.1, h, h + RAIL); // the head's end, beside the stair
    }
    // ---- the masts, through all decks
    for m in pl["masts"].as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
        if let Some([z, r]) = p2(m) {
            s.wall(-r, z - r, r, z + r, -2.0, 32.0);
        }
    }
    // ---- the pier (from the land to a little past the gangway) and the gangway
    let (cx, cz, sea) = (s.cx, s.cz, s.sea);
    let pier_y = sea + pier_up;
    let mut z = cz;
    while g.plan_height(cx + px0, z).min(g.plan_height(cx + (px0 + px1) / 2.0, z)).min(g.plan_height(cx + px1, z)) < pier_y - 0.3 && z >= cz - 150.0 {
        z -= 0.25;
    }
    if z < cz - 150.0 {
        bad.push("the ship: no land for the pier within 150 m".to_string());
    }
    let foot = z - 1.0;
    let pier = json!({"id": "ps_pier", "rect": [r2(cx + px0), r2(foot), r2(cx + px1), r2(cz + 3.0)], "y": r2(pier_y)});
    s.floors.push(pier.clone());
    s.ramp("ship_gangway".into(), gx[0], -gang_w / 2.0, px0, gang_w / 2.0, gy[0], pier_up, "x");
    // ---- the crew
    let mut foes: Vec<Value> = Vec::new();
    let crew: Vec<Value> = sh["crew"].as_array().cloned().unwrap_or_default();
    for (i, c) in crew.iter().enumerate() {
        let (Some(a), dk, id) = (p2(&c["at"]), &pl["decks"][text(c, "deck")], text(c, "id")) else { continue };
        if !dk.is_object() {
            bad.push(format!("foe {id}: no deck {}", text(c, "deck")));
            continue;
        }
        let ([wx, wz], y) = (s.w(a[0], a[1]), s.y(num(dk, "y", 0.0)));
        for b in &s.solids {
            let (lo, hi) = (b[6][0].as_f64().unwrap_or(0.0), b[6][1].as_f64().unwrap_or(0.0));
            let v = |k: usize| b[k].as_f64().unwrap_or(0.0);
            if lo < y + 1.8 && hi > y && (wx - v(0)).abs() < v(2) + BODY && (wz - v(1)).abs() < v(3) + BODY {
                bad.push(format!("foe {id}: in the solid at ({}, {})", v(0), v(1)));
            }
        }
        for o in &crew[i + 1..] {
            if let Some(b) = p2(&o["at"]) {
                if text(o, "deck") == text(c, "deck") && (a[0] - b[0]).hypot(a[1] - b[1]) < APART {
                    bad.push(format!("foes {id} and {} too near", text(o, "id")));
                }
            }
        }
        let kind = text(c, "kind");
        foes.push(json!({"id": id, "kind": kind, "at": [wx, wz], "y": y, "deck": true, "leash": 25, "back": if kind == "pirate_captain" { 1800 } else { 600 }}));
    }
    // ---- where it lies: the sea bed under the whole hull at least DEEP under the sea
    let (len, beam) = (num(&sh, "len", 48.0), num(&sh, "beam", 11.0));
    let mut bed = f64::MIN;
    for x in -(beam as i64)..=beam as i64 {
        for dz in -(len as i64) / 2..=(len as i64) / 2 {
            bed = bed.max(g.plan_height(cx + x as f64 / 2.0, cz + dz as f64));
        }
    }
    if bed > sea - DEEP {
        bad.push(format!("the ship: the sea bed under its hull comes up to {bed:.2} (the sea {sea}, {DEEP} m wanted)"));
    }

    let o = p.as_object_mut().unwrap();
    if let Some(ship) = o.get_mut("ship").and_then(Value::as_object_mut) {
        ship.remove("crew");
        ship.insert("sea".into(), json!(sea));
    }
    o.insert("docks".into(), json!([pier]));
    let mut add = |key: &str, new: Vec<Value>| {
        let mut all = o.get(key).and_then(Value::as_array).cloned().unwrap_or_default();
        all.extend(new);
        o.insert(key.into(), Value::Array(all));
    };
    add("floors", s.floors);
    add("foes", foes);
    add("solids", s.solids);
    o.insert("level".into(), json!(r2(sea)));
    bad
}
