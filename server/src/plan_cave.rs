//! The spider cave: what the house needs of it, reckoned from the plan in the place's file ("cave": {mouth {at, dir,
//! into}, rooms [{id, name, rect, y, h}], tunnels [{id, rect, y | [y0, y1], along, h}]}; the client draws the rock and
//! reckons the same: client/src/plan_cave.js). Written into the place:
//!
//!   cave.mouth.hole  the stretch of the way down that is open to the sky (until its roof is under the ground)
//!   cave.joins       where two parts meet
//!   floors  the rooms flat, the tunnels as ramps
//!   holes   the mouth's hole in the ground
//!   solids  with a height range each: the rock round every room and tunnel, open exactly where two of them join

use crate::ground::Ground;
use crate::plan::{num, p2, pyr, text};
use serde_json::{json, Value};

/// rock over every roof, at least
const ROOF: f64 = 3.0;
/// rock over the way down where the open hole ends
const COVER: f64 = 0.3;
/// a wall's thickness
const T: f64 = 0.6;
/// a ramp's walls are cut into stretches of this length (their height ranges follow the ramp)
const SEG: f64 = 2.0;

struct Part {
    id: String,
    rect: [f64; 4],
    y: [f64; 2],
    /// rising along x (else along z)
    along_x: bool,
    h: f64,
}
impl Part {
    fn height(&self, x: f64, z: f64) -> f64 {
        let ([x0, z0, x1, z1], [y0, y1]) = (self.rect, self.y);
        let t = if self.along_x { (x - x0) / (x1 - x0) } else { (z - z0) / (z1 - z0) };
        y0 + (y1 - y0) * t.clamp(0.0, 1.0)
    }
}

/// writes the cave's hole, joins, floors and solids into the place; gives what does not fit
pub fn plan(p: &mut Value, g: &Ground) -> Vec<String> {
    let mut bad = Vec::new();
    let cave = p["cave"].clone();
    let Some(mouth) = p2(&cave["mouth"]["at"]) else { return vec!["the cave: no mouth (cave.mouth.at)".into()] };
    let r2 = |v: f64| pyr(v, 2);
    let rect = |v: &Value| -> Option<[f64; 4]> { let a = v.as_array()?; Some([a.first()?.as_f64()?, a.get(1)?.as_f64()?, a.get(2)?.as_f64()?, a.get(3)?.as_f64()?]) };
    let mut parts: Vec<Part> = Vec::new();
    for r in cave["rooms"].as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
        if let Some(rc) = rect(&r["rect"]) {
            let y = num(r, "y", 0.0);
            parts.push(Part { id: text(r, "id").to_string(), rect: rc, y: [y, y], along_x: true, h: num(r, "h", 3.0) });
        }
    }
    for t in cave["tunnels"].as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
        if let Some(rc) = rect(&t["rect"]) {
            let y = p2(&t["y"]).unwrap_or_else(|| [num(t, "y", 0.0), num(t, "y", 0.0)]);
            parts.push(Part { id: text(t, "id").to_string(), rect: rc, y, along_x: text(t, "along") == "x", h: num(t, "h", 3.0) });
        }
    }
    // ---- the hole: the way down is open to the sky until its roof is under the ground by COVER
    let mut hole: Option<[f64; 4]> = None;
    if let Some(down) = parts.iter().find(|q| q.id == "down") {
        let [dx0, dz0, dx1, dz1] = down.rect;
        let mut z = dz0;
        while z < dz1 && [dx0, (dx0 + dx1) / 2.0, dx1].iter().map(|&x| down.height(x, z) + down.h - g.plan_height(x, z)).fold(f64::MIN, f64::max) > -COVER {
            z += 0.1;
        }
        hole = Some([dx0, dz0, dx1, r2(z)]);
    }
    // ---- roofs under the ground, floors over the sea, no part over another
    for q in &parts {
        let [x0, z0, x1, z1] = q.rect;
        let (nx, nz) = (((x1 - x0) / 0.5) as usize + 1, ((z1 - z0) / 0.5) as usize + 1);
        let mut least = 99.0f64;
        for i in 0..=nx {
            for j in 0..=nz {
                let (x, z) = (x1.min(x0 + i as f64 * 0.5), z1.min(z0 + j as f64 * 0.5));
                if q.id == "down" && hole.is_some_and(|h| z < h[3]) {
                    continue;
                }
                least = least.min(g.plan_height(x, z) - (q.height(x, z) + q.h));
            }
        }
        let need = if q.id == "down" { COVER } else { ROOF };
        if least < need - 1e-6 {
            bad.push(format!("the cave, {}: its roof is only {least:.2} m under the ground (at least {need})", q.id));
        }
        if q.y[0].min(q.y[1]) < g.sea_plan + 1.0 {
            bad.push(format!("the cave, {}: its floor at {} is not a metre over the sea", q.id, q.y[0].min(q.y[1])));
        }
    }
    for (i, a) in parts.iter().enumerate() {
        for b in &parts[i + 1..] {
            if a.rect[2].min(b.rect[2]) - a.rect[0].max(b.rect[0]) > 1e-6 && a.rect[3].min(b.rect[3]) - a.rect[1].max(b.rect[1]) > 1e-6 {
                bad.push(format!("the cave: {} and {} lie over each other", a.id, b.id));
            }
        }
    }
    // ---- the walls: along every edge of every part, but where another part joins it
    let mut solids: Vec<Value> = Vec::new();
    let mut joins: Vec<Value> = Vec::new();
    for q in &parts {
        let [x0, z0, x1, z1] = q.rect;
        for side in ["w", "e", "n", "s"] {
            let we = side == "w" || side == "e";
            let fixed = match side { "w" => x0, "e" => x1, "n" => z0, _ => z1 };
            let (a0, a1) = if we { (z0, z1) } else { (x0, x1) };
            let mut gaps: Vec<[f64; 2]> = Vec::new();
            for o in &parts {
                if std::ptr::eq(o, q) {
                    continue;
                }
                let [qx0, qz0, qx1, qz1] = o.rect;
                // o's edge that would meet this one
                let other = match side { "w" => qx1, "e" => qx0, "n" => qz1, _ => qz0 };
                let (b0, b1) = if we { (qz0, qz1) } else { (qx0, qx1) };
                if (other - fixed).abs() < 1e-6 && a1.min(b1) - a0.max(b0) > 0.5 {
                    gaps.push([a0.max(b0), a1.min(b1)]);
                    if q.id < o.id {
                        joins.push(json!({"a": q.id, "b": o.id, "side": side, "from": r2(a0.max(b0)), "to": r2(a1.min(b1))}));
                    }
                }
            }
            if q.id == "down" && side == "n" {
                continue; // the mouth itself
            }
            gaps.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            let (mut cuts, mut at) = (Vec::new(), a0);
            for [g0, g1] in gaps {
                if g0 > at {
                    cuts.push([at, g0]);
                }
                at = at.max(g1);
            }
            if at < a1 {
                cuts.push([at, a1]);
            }
            for [c0, c1] in cuts {
                let n = if q.y[0] != q.y[1] && (we == !q.along_x) { (((c1 - c0) / SEG).ceil() as usize).max(1) } else { 1 };
                for k in 0..n {
                    let (s0, s1) = (c0 + (c1 - c0) * k as f64 / n as f64, c0 + (c1 - c0) * (k + 1) as f64 / n as f64);
                    let (pts, bx) = if we {
                        ([[fixed, s0], [fixed, s1]], if side == "w" { [fixed - T, s0, fixed, s1] } else { [fixed, s0, fixed + T, s1] })
                    } else {
                        ([[s0, fixed], [s1, fixed]], if side == "n" { [s0, fixed - T, s1, fixed] } else { [s0, fixed, s1, fixed + T] })
                    };
                    let ys = pts.map(|q2| q.height(q2[0], q2[1]));
                    let mut top = ys[0].max(ys[1]) + q.h;
                    if q.id == "down" {
                        // beside the open way down the rock ends at the ground
                        top = top.min(g.plan_height(pts[0][0], pts[0][1]).min(g.plan_height(pts[1][0], pts[1][1])));
                    }
                    let (lo, hi) = (ys[0].min(ys[1]) - 0.2, top);
                    if bx[2] - bx[0] < 0.02 || bx[3] - bx[1] < 0.02 || hi - lo < 0.05 {
                        continue;
                    }
                    solids.push(json!([r2((bx[0] + bx[2]) / 2.0), r2((bx[1] + bx[3]) / 2.0), r2((bx[2] - bx[0]) / 2.0), r2((bx[3] - bx[1]) / 2.0), 0, r2(hi - lo), [r2(lo), r2(hi)]]));
                }
            }
        }
    }
    let floors: Vec<Value> = parts.iter().map(|q| {
        if q.y[0] == q.y[1] { json!({"id": format!("cave_{}", q.id), "rect": q.rect, "y": r2(q.y[0])}) }
        else { json!({"id": format!("cave_{}", q.id), "rect": q.rect, "y": [r2(q.y[0]), r2(q.y[1])], "along": if q.along_x { "x" } else { "z" }}) }
    }).collect();

    let o = p.as_object_mut().unwrap();
    if let Some(c) = o.get_mut("cave").and_then(Value::as_object_mut) {
        if let (Some(h), Some(m)) = (hole, c.get_mut("mouth").and_then(Value::as_object_mut)) {
            m.insert("hole".into(), json!(h));
        }
        c.insert("joins".into(), Value::Array(joins));
    }
    let mut add = |key: &str, new: Vec<Value>| {
        let mut all = o.get(key).and_then(Value::as_array).cloned().unwrap_or_default();
        all.extend(new);
        o.insert(key.into(), Value::Array(all));
    };
    add("floors", floors);
    if let Some(h) = hole {
        add("holes", vec![json!(h)]);
    }
    add("solids", solids);
    o.insert("level".into(), json!(r2(g.plan_height(mouth[0], mouth[1]))));
    bad
}
