//! Genesis, the town that those who live in it will build: its plan, reckoned here from the rules below (the place's
//! file says only "plan": "genesis" and who lives there). The client has the same in client/src/plan_town.js: both
//! must agree.
//!   core     x 554..1026, z -200..120, level at 7: the town's wall (3 m thick, 9 m high) with four gates in the
//!            middles of its sides, towers at the corners and every 60 m or less
//!   noble    north of it, raised to 11: its own wall on three sides, the ramp up from the north gate between two
//!            stone cheeks, the cathedral on its podium with the stair down to the avenue, estates and shops
//!   lower    east of it, let down to 4, between the wall and the river: the ramp down from the east gate, workshops
//!   harbour  south of it, falling to the quay: homes up the slope, shops on the quay, four piers
//!   outside  by the west gate: the stables, the lists with Sir Aldric's tent, the fields with the mill
//! Written into the place: wall, walls, quarters, streets, squares, fountain, plots (each with its number, its street,
//! its neighbours, its coin), halls, huts, props, blocks, floors, docks, anchored, and where its people stand.
//! Turns: a thing's own -z is its front; deg 0 looks north (-z), 90 west, 180 south, 270 east; a gate's dir looks out
//! of the town; a plot's front lies on its street.

use crate::plan::{boxed, pyr, rot, round_solid, text, Beside, Solid, P2};
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};
use std::f64::consts::PI;

/// the fountain
const CX: f64 = 790.0;
const CZ: f64 = -40.0;
/// the core's half sizes (from the fountain)
const A: f64 = 236.0;
const B: f64 = 160.0;
const WALL_H: f64 = 9.0;
const WALL_T: f64 = 3.0;
const TOWER_R: f64 = 4.5;
const TOWER_H: f64 = 14.0;
const TOWER_OUT: f64 = 2.0;
const TOWER_EVERY: f64 = 60.0;
const GATE_W: f64 = 6.0;
const GATE_H: f64 = 6.0;
/// the gate (city.js): two flanking towers of this radius; a block this deep with the passage through it
const GATE_FLANK: f64 = 3.6;
const GATE_DEEP: f64 = WALL_T + 2.2;
/// the quarters' walls: height over the higher side, thickness; their towers
const QW_H: f64 = 7.0;
const QW_T: f64 = 2.5;
const QT_R: f64 = 3.5;
const QT_OUT: f64 = 1.25;
/// between a plot's front and its street's edge
const FRONT_GAP: f64 = 0.5;
/// plots begin this far inside a quarter's wall line
const INSET: f64 = 10.0;
const RING_MID: f64 = 6.5;
const RING_W: f64 = 7.0;
const SQUARE_R: f64 = 30.0;
const GATE_SQ: f64 = 8.0;
const CATH_C: P2 = [790.0, -307.0];
const CATH_DEG: f64 = 180.0;
const CATH_PODIUM: [f64; 4] = [752.0, -335.0, 828.0, -280.0];
const CATH_TOP: f64 = 14.0;
const CATH_STAIR: [f64; 4] = [772.0, -280.0, 808.0, -264.0];
const CATH_FROM: f64 = 11.0;
const CATH_BODY: [f64; 4] = [767.7, -322.7, 812.3, -292.0];
const CATH_PORCH: [f64; 4] = [785.0, -292.0, 795.0, -290.5];
/// from 7 at z -203 up to 11 at z -240
const RAMP_N: [f64; 4] = [782.0, -240.0, 798.0, -203.0];
/// from 7 at x 1029 down to 4 at x 1060
const RAMP_E: [f64; 4] = [1029.0, -48.0, 1060.0, -32.0];
/// the lists outside the west gate; their gate on the north side
const TOURNEY: [f64; 4] = [524.0, 12.0, 544.0, 44.0];
const TOURNEY_GATE: [f64; 2] = [535.0, 541.0];
const FIELD: [f64; 4] = [528.0, -98.0, 544.0, -66.0];
const DEG: f64 = 180.0 / PI;

fn quarters() -> Vec<(&'static str, &'static str, Vec<P2>)> {
    vec![
        ("core", "Genesis", vec![[554.0, -200.0], [1026.0, -200.0], [1026.0, 120.0], [554.0, 120.0]]),
        ("noble", "Noble Quarter", vec![[554.0, -350.0], [1026.0, -350.0], [1026.0, -200.0], [554.0, -200.0]]),
        ("lower", "Lower Town", vec![[1026.0, -350.0], [1180.0, -350.0], [1212.0, -318.0], [1222.0, -50.0], [1196.0, 10.0], [1150.0, 50.0], [1026.0, 50.0]]),
        ("harbour", "Harbour", vec![[580.0, 120.0], [1000.0, 120.0], [1000.0, 198.0], [580.0, 198.0]]),
    ]
}
fn coin(q: &str) -> &'static str {
    if q == "noble" { "tBTC" } else { "tLTC" }
}
/// a plot's width along its street
fn width(kind: &str) -> f64 {
    match kind {
        "home" => 10.0,
        "shop" => 12.0,
        "workshop" => 14.0,
        _ => 20.0,
    }
}
/// a hall: width, depth, door, eaves
fn hall(kind: &str) -> (f64, f64, Option<f64>, f64) {
    match kind {
        "townhall" => (22.0, 14.0, Some(2.4), 7.0),
        "guild" => (18.0, 12.0, Some(2.0), 6.0),
        "stables" => (16.0, 8.0, None, 3.5),
        _ => (44.0, 30.0, None, 30.0),
    }
}
fn hall_wall(kind: &str) -> f64 {
    match kind {
        "townhall" => 0.6,
        "guild" => 0.5,
        _ => 0.3,
    }
}
/// the core's own numbers (from the fountain) into the world's
fn rc(x: f64, z: f64) -> P2 {
    [CX + x, CZ + z]
}
fn r2(v: f64) -> f64 {
    pyr(v, 2)
}
fn pt(q: P2) -> Value {
    json!([r2(q[0]), r2(q[1])])
}

type Side = ((P2, P2), P2);
fn edges(poly: &[P2]) -> Vec<(P2, P2)> {
    (0..poly.len()).map(|i| (poly[i], poly[(i + 1) % poly.len()])).collect()
}
fn far(a: P2, b: P2) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
fn area(poly: &[P2]) -> f64 {
    let mut s = 0.0;
    for (p, q) in edges(poly) {
        s += p[0] * q[1] - q[0] * p[1];
    }
    s / 2.0
}
/// each side of a convex polygon with its unit normal into the polygon
fn normals(poly: &[P2]) -> Vec<Side> {
    let s = if area(poly) > 0.0 { 1.0 } else { -1.0 };
    edges(poly)
        .into_iter()
        .map(|(p, q)| {
            let (dx, dz) = (q[0] - p[0], q[1] - p[1]);
            let ln = dx.hypot(dz);
            ((p, q), [-dz / ln * s, dx / ln * s])
        })
        .collect()
}
/// how far inside the polygon's line the point lies (negative: outside)
fn depth(n: &[Side], x: f64, z: f64) -> f64 {
    let mut m = f64::INFINITY;
    for ((p, _), nn) in n {
        m = m.min((x - p[0]) * nn[0] + (z - p[1]) * nn[1]);
    }
    m
}
/// the polygon's line moved m inwards (outwards if negative): its corners
fn offset(poly: &[P2], m: f64) -> Vec<P2> {
    let (s, n) = (normals(poly), poly.len());
    (0..n)
        .map(|i| {
            let (((p0, q0), n0), ((p1, q1), n1)) = (s[(i + n - 1) % n], s[i]);
            let (a0, d0) = ([p0[0] + n0[0] * m, p0[1] + n0[1] * m], [q0[0] - p0[0], q0[1] - p0[1]]);
            let (a1, d1) = ([p1[0] + n1[0] * m, p1[1] + n1[1] * m], [q1[0] - p1[0], q1[1] - p1[1]]);
            let den = d0[0] * d1[1] - d0[1] * d1[0];
            let t = ((a1[0] - a0[0]) * d1[1] - (a1[1] - a0[1]) * d1[0]) / den;
            [a0[0] + d0[0] * t, a0[1] + d0[1] * t]
        })
        .collect()
}
/// a stretch as a turned rectangle [cx, cz, hx, hz, deg]
fn seg_rect(a: P2, b: P2, w: f64) -> [f64; 5] {
    [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0, far(a, b) / 2.0, w / 2.0, -((b[1] - a[1]).atan2(b[0] - a[0]) * DEG)]
}
fn sol(r: [f64; 5], h: f64) -> Solid {
    [pyr(r[0], 3), pyr(r[1], 3), pyr(r[2], 3), pyr(r[3], 3), pyr(r[4].rem_euclid(360.0), 3), pyr(h, 3)]
}
fn rsol(r: [f64; 5], h: f64, y: [f64; 2]) -> Value {
    let s = sol(r, h);
    json!([s[0], s[1], s[2], s[3], s[4], s[5], [pyr(y[0], 3), pyr(y[1], 3)]])
}
fn bx(x0: f64, z0: f64, x1: f64, z1: f64) -> [f64; 5] {
    [(x0 + x1) / 2.0, (z0 + z1) / 2.0, (x1 - x0) / 2.0, (z1 - z0) / 2.0, 0.0]
}

/// a hall's walls as solids, its door's gap in the front (-z); the stables' front is open; the cathedral's are planned
/// on their own
fn hall_walls(kind: &str, c: P2, deg: f64) -> Vec<Solid> {
    if kind == "cathedral" {
        return Vec::new();
    }
    let ((w, d, door, eaves), t) = (hall(kind), hall_wall(kind) / 2.0);
    let mut s = Vec::new();
    let mut add = |lx: f64, lz: f64, hx: f64, hz: f64| s.push(boxed(c, deg, lx, lz, hx, hz, eaves));
    add(0.0, d / 2.0 - t, w / 2.0, t);
    add(-(w / 2.0 - t), 0.0, t, d / 2.0);
    add(w / 2.0 - t, 0.0, t, d / 2.0);
    if let Some(door) = door {
        let half = (w / 2.0 - door / 2.0) / 2.0;
        add(-(door / 2.0 + half), -(d / 2.0 - t), half, t);
        add(door / 2.0 + half, -(d / 2.0 - t), half, t);
    }
    s
}
/// a rail fence's solids: four thin lines, 1.1 m high, the gate's gap in its side
fn rail(rect: [f64; 4], gate: Option<[f64; 2]>, side: &str) -> Vec<Solid> {
    let [x0, z0, x1, z1] = rect;
    let mut s = Vec::new();
    let mut line = |a: P2, b: P2, gap: Option<[P2; 2]>| {
        let parts = match gap {
            Some(g) => vec![(a, g[0]), (g[1], b)],
            None => vec![(a, b)],
        };
        for (p, q) in parts {
            let horiz = p[1] == q[1];
            s.push([(p[0] + q[0]) / 2.0, (p[1] + q[1]) / 2.0, if horiz { (q[0] - p[0]).abs() / 2.0 } else { 0.06 }, if horiz { 0.06 } else { (q[1] - p[1]).abs() / 2.0 }, 0.0, 1.1]);
        }
    };
    let g = |s: &str| gate.filter(|_| side == s);
    line([x0, z0], [x1, z0], g("n").map(|g| [[g[0], z0], [g[1], z0]]));
    line([x0, z1], [x1, z1], g("s").map(|g| [[g[0], z1], [g[1], z1]]));
    line([x0, z0], [x0, z1], g("w").map(|g| [[x0, g[0]], [x0, g[1]]]));
    line([x1, z0], [x1, z1], g("e").map(|g| [[x1, g[0]], [x1, g[1]]]));
    s
}

/// a quarter's wall: an open line (no gates), towers a little outside; its solids go to flat
fn qwall(id: &str, pts: &[P2], inside: P2, corners_at: &[usize], more: &[P2], flat: &mut Vec<Solid>) -> Value {
    let (mut s, mut t, mut nrm): (Vec<Solid>, Vec<P2>, Vec<P2>) = (Vec::new(), Vec::new(), Vec::new());
    for i in 0..pts.len() - 1 {
        let (a, b) = (pts[i], pts[i + 1]);
        let ln = far(a, b);
        let u = [(b[0] - a[0]) / ln, (b[1] - a[1]) / ln];
        let mut n = [-u[1], u[0]];
        if (inside[0] - a[0]) * n[0] + (inside[1] - a[1]) * n[1] < 0.0 {
            n = [-n[0], -n[1]]; // into the quarter
        }
        nrm.push(n);
        s.push(sol(seg_rect(a, b, QW_T), QW_H + 4.0));
        let k = ((ln / TOWER_EVERY).ceil() as i64).max(1);
        for j in 1..k {
            t.push([a[0] + u[0] * ln * j as f64 / k as f64 - n[0] * QT_OUT, a[1] + u[1] * ln * j as f64 / k as f64 - n[1] * QT_OUT]);
        }
    }
    for &i in corners_at {
        let (mut nx, mut nz) = (0.0, 0.0);
        for j in [i as i64 - 1, i as i64] {
            if j >= 0 && (j as usize) < nrm.len() {
                nx += nrm[j as usize][0];
                nz += nrm[j as usize][1];
            }
        }
        let ln = nx.hypot(nz);
        t.push([pts[i][0] - nx / ln * QT_OUT, pts[i][1] - nz / ln * QT_OUT]);
    }
    for m in more {
        t.push([m[0] - nrm[0][0] * QT_OUT, m[1] - nrm[0][1] * QT_OUT]);
    }
    for q in &t {
        s.extend(round_solid([pyr(q[0], 3), pyr(q[1], 3)], QT_R, QW_H + 4.0));
    }
    flat.extend(s);
    json!({"id": id, "points": pts.iter().map(|&q| pt(q)).collect::<Vec<_>>(), "h": QW_H, "thick": QW_T,
        "towers": t.iter().map(|&q| json!({"at": pt(q), "r": QT_R, "h": QW_H + 4.0})).collect::<Vec<_>>()})
}

struct Plot {
    c: P2,
    w: f64,
    d: f64,
    deg: f64,
    kind: &'static str,
    street: String,
    bx: [f64; 4],
    quarter: &'static str,
    id: String,
    next: Vec<String>,
}
/// front: 'n', 's', 'e', 'w': the side its street lies on
#[allow(clippy::too_many_arguments)]
fn put(plots: &mut Vec<Plot>, mut x0: f64, mut x1: f64, mut z0: f64, mut z1: f64, kind: &'static str, street: &str, front: char, quarter: &'static str) {
    let deg = match front {
        'n' => 0.0,
        's' => 180.0,
        'w' => 90.0,
        _ => 270.0,
    };
    match front {
        'n' => z0 += FRONT_GAP,
        's' => z1 -= FRONT_GAP,
        'w' => x0 += FRONT_GAP,
        _ => x1 -= FRONT_GAP,
    }
    let (w, d) = if front == 'n' || front == 's' { (x1 - x0, z1 - z0) } else { (z1 - z0, x1 - x0) };
    plots.push(Plot { c: [(x0 + x1) / 2.0, (z0 + z1) / 2.0], w, d, deg, kind, street: street.to_string(), bx: [x0, z0, x1, z1], quarter, id: String::new(), next: Vec::new() });
}
fn fit(a: f64, b: f64, wn: f64) -> Vec<[f64; 2]> {
    let ln = b - a;
    let mut n = pyr(ln / wn, 0).max(1.0);
    if ln / n > wn * 1.2 {
        n += 1.0;
    }
    if ln / n < wn * 0.8 {
        n -= 1.0;
    }
    (0..n as i64).map(|i| [a + ln * i as f64 / n, a + ln * (i + 1) as f64 / n]).collect()
}
/// plots side by side along x from xa to xb in z0..z1, cut where the quarter's inset ends
#[allow(clippy::too_many_arguments)]
fn row(plots: &mut Vec<Plot>, nrm: &[Side], q: &'static str, xa: f64, xb: f64, z0: f64, z1: f64, kind: &'static str, street: &str, front: char) {
    let ok = |x: f64| depth(nrm, x, z0) >= INSET - 1e-6 && depth(nrm, x, z1) >= INSET - 1e-6;
    let (mut a, mut b) = (None, 0.0);
    for x in (xa * 10.0).ceil() as i64..=(xb * 10.0).floor() as i64 {
        let v = x as f64 / 10.0;
        if ok(v) {
            if a.is_none() {
                a = Some(v);
            }
            b = v;
        }
    }
    let Some(a) = a else { return };
    for [x0, x1] in fit(a, b, width(kind)) {
        put(plots, x0, x1, z0, z1, kind, street, front, q);
    }
}

/// the town's plan written into p; gives what stands there beside its houses and props
pub(crate) fn plan(p: &mut Value) -> Beside {
    let (mut flat, mut ranged): (Vec<Solid>, Vec<Value>) = (Vec::new(), Vec::new());
    let qs = quarters();
    let poly = |id: &str| qs.iter().find(|q| q.0 == id).map(|q| q.2.clone()).unwrap_or_default();
    // ---- the core's wall: towers, gates, solids (east side southwards, then west, north, east)
    let wall: Vec<P2> = vec![[CX + A, CZ - B], [CX + A, CZ + B], [CX - A, CZ + B], [CX - A, CZ - B]];
    let gates = [("gate_e", rc(A, 0.0), 270.0), ("gate_w", rc(-A, 0.0), 90.0), ("gate_n", rc(0.0, -B), 0.0), ("gate_s", rc(0.0, B), 180.0)];
    let core = poly("core");
    let mut towers = offset(&wall, -TOWER_OUT);
    for ((pp, q), n) in normals(&wall) {
        let ln = far(pp, q);
        let u = [(q[0] - pp[0]) / ln, (q[1] - pp[1]) / ln];
        let at = |t: f64| [pp[0] + u[0] * t - n[0] * TOWER_OUT, pp[1] + u[1] * t - n[1] * TOWER_OUT];
        let m = ln / 2.0 - GATE_W / 2.0 - GATE_FLANK;
        let k = (m / TOWER_EVERY).ceil() as i64;
        for i in 1..k {
            towers.push(at(m * i as f64 / k as f64));
        }
        for i in 1..k {
            towers.push(at(ln - m * i as f64 / k as f64));
        }
        for (t0, t1) in [(0.0, m), (ln - m, ln)] {
            flat.push(sol(seg_rect([pp[0] + u[0] * t0, pp[1] + u[1] * t0], [pp[0] + u[0] * t1, pp[1] + u[1] * t1], WALL_T), WALL_H));
        }
        let mid = [pp[0] + u[0] * ln / 2.0, pp[1] + u[1] * ln / 2.0];
        let on = |t: f64| [mid[0] + u[0] * t, mid[1] + u[1] * t];
        // the gate: its two flanking towers, the block's two cheeks, the block over the passage
        for s in [-1.0, 1.0] {
            let c = on(s * (GATE_W / 2.0 + GATE_FLANK));
            flat.extend(round_solid([pyr(c[0], 3), pyr(c[1], 3)], GATE_FLANK, TOWER_H));
            flat.push(sol(seg_rect(on(s * GATE_W / 2.0), on(s * (GATE_W / 2.0 + GATE_FLANK)), GATE_DEEP), WALL_H));
        }
        ranged.push(rsol(seg_rect(on(-GATE_W / 2.0), on(GATE_W / 2.0), GATE_DEEP), WALL_H - GATE_H, [7.0 + GATE_H, 7.0 + WALL_H]));
    }
    for t in &towers {
        flat.extend(round_solid([pyr(t[0], 3), pyr(t[1], 3)], TOWER_R, TOWER_H));
    }

    // ---- the quarters' walls
    let lowp = poly("lower");
    let walls = vec![
        qwall("noble_wall", &[[554.0, -200.0], [554.0, -350.0], [1026.0, -350.0], [1026.0, -200.0]], [790.0, -275.0], &[1, 2], &[], &mut flat),
        qwall("lower_wall", &lowp, [1120.0, -150.0], &[1, 2, 3, 4, 5], &[], &mut flat),
        // (its last tower on the quay, not in the sea)
        qwall("harbour_wall_w", &[[580.0, 120.0], [580.0, 201.0]], [790.0, 160.0], &[], &[[580.0, 194.0]], &mut flat),
        qwall("harbour_wall_e", &[[1000.0, 120.0], [1000.0, 201.0]], [790.0, 160.0], &[], &[[1000.0, 194.0]], &mut flat),
    ];

    // ---- the ramps' cheeks, the cathedral's podium, rails and the stair's cheeks: blocks (drawn) and solids
    let mut blocks: Vec<Value> = Vec::new();
    let mut add_block = |ranged: &mut Vec<Value>, x0: f64, z0: f64, x1: f64, z1: f64, y0: f64, y1: f64| {
        let b = bx(x0, z0, x1, z1);
        blocks.push(json!({"box": b.map(|v| pyr(v, 3)), "y": [pyr(y0, 3), pyr(y1, 3)], "mat": "stone"}));
        ranged.push(rsol(b, y1 - y0, [y0, y1]));
    };
    let ramp_n = |z: f64| 7.0 + 4.0 * (-203.0 - z) / 37.0; // the north ramp's height
    for x0 in [RAMP_N[0] - 4.0, RAMP_N[2] + 2.0] {
        add_block(&mut ranged, x0, -240.0, x0 + 2.0, -204.0, ramp_n(-204.0) - 0.4, 12.1); // its cheeks on the noble ground beside it
    }
    let ramp_e = |x: f64| 7.0 - 3.0 * (x - 1029.0) / 31.0; // the east ramp's height
    for z0 in [RAMP_E[1] - 4.0, RAMP_E[3] + 2.0] {
        for i in 0..6 {
            let x = 1030.0 + 5.0 * i as f64;
            add_block(&mut ranged, x, z0, x + 5.0, z0 + 2.0, 3.7, ramp_e(x) + 1.1); // its cheeks, stepped down with it
        }
    }
    // the podium's parapet: 0.5 thick, a metre high, inside its edge
    let ([px0, pz0, px1, pz1], top, [sx0, sz0, sx1, sz1], rt) = (CATH_PODIUM, CATH_TOP, CATH_STAIR, 0.5);
    add_block(&mut ranged, px0, pz0, px1, pz0 + rt, top, top + 1.0);
    add_block(&mut ranged, px0, pz0 + rt, px0 + rt, pz1, top, top + 1.0);
    add_block(&mut ranged, px1 - rt, pz0 + rt, px1, pz1, top, top + 1.0);
    add_block(&mut ranged, px0 + rt, pz1 - rt, sx0 - 1.0, pz1, top, top + 1.0);
    add_block(&mut ranged, sx1 + 1.0, pz1 - rt, px1 - rt, pz1, top, top + 1.0);
    let stair_y = |z: f64| CATH_FROM + (top - CATH_FROM) * (sz1 - z) / (sz1 - sz0); // the stair's height
    for x0 in [sx0 - 1.0, sx1] {
        let mut z = sz0.trunc();
        while z < sz1.trunc() {
            add_block(&mut ranged, x0, z, x0 + 1.0, z + 4.0, CATH_FROM - 0.3, stair_y(z) + 1.0); // the stair's cheeks, stepped with it
            z += 4.0;
        }
    }
    ranged.push(rsol(bx(px0, pz0, px1, pz1), top - CATH_FROM + 0.5, [CATH_FROM - 0.5, top]));
    ranged.push(rsol(bx(CATH_BODY[0], CATH_BODY[1], CATH_BODY[2], CATH_BODY[3]), 36.0, [top - 0.1, top + 36.0]));
    ranged.push(rsol(bx(CATH_PORCH[0], CATH_PORCH[1], CATH_PORCH[2], CATH_PORCH[3]), 7.0, [top - 0.1, top + 7.0]));
    let floors = vec![json!({"id": "podium", "rect": CATH_PODIUM, "y": top}), json!({"id": "cathedral_stair", "rect": CATH_STAIR, "y": [top, CATH_FROM], "along": "z"})];

    // ---- streets and squares: (id, points, width, kind)
    let mut streets: Vec<(String, Vec<P2>, f64, &str)> = Vec::new();
    let ring = offset(&core, RING_MID);
    streets.push(("main_street".into(), vec![rc(-A - 14.0, 0.0), rc(A + 14.0, 0.0)], 12.0, "main"));
    streets.push(("avenue".into(), vec![[CX, -264.0], [CX, 191.0]], 12.0, "main"));
    streets.push(("ring".into(), ring.iter().copied().chain([ring[0]]).collect(), RING_W, "street"));
    for (i, z) in [48.5, 83.5, 118.5].into_iter().enumerate() {
        for (tag, s) in [("n", -1.0), ("s", 1.0)] {
            streets.push((format!("street_{tag}{}", i + 1), vec![rc(-(A - RING_MID), s * z), rc(A - RING_MID, s * z)], 7.0, "street"));
        }
    }
    for (tag, s) in [("w", -1.0), ("e", 1.0)] {
        streets.push((format!("cross_{tag}1"), vec![rc(s * 49.5, -(B - RING_MID)), rc(s * 49.5, B - RING_MID)], 7.0, "street"));
        streets.push((format!("lane_{tag}2"), vec![rc(s * 139.5, -(B - RING_MID)), rc(s * 139.5, B - RING_MID)], 4.0, "lane"));
    }
    // (id = kind but for none; c, deg)
    let halls: [(&str, P2, f64); 4] = [("townhall", rc(-19.0, -37.0), 180.0), ("guild", rc(17.0, -37.0), 180.0), ("stables", rc(-254.0, 20.0), 0.0), ("cathedral", CATH_C, CATH_DEG)];
    for (id, c, _) in &halls[..2] {
        let (fz, x) = (c[1] + hall(id).1 / 2.0, c[0]);
        streets.push((format!("lane_{id}"), vec![[x, fz], [x, CZ - (SQUARE_R * SQUARE_R - (x - CX) * (x - CX)).sqrt() + 1.5]], 4.0, "lane"));
    }
    // the noble quarter: its way across before the cathedral, a way behind, a ring along its walls (not along the core's)
    streets.push(("noble_way".into(), vec![[560.5, -252.0], [1019.5, -252.0]], 10.0, "main"));
    streets.push(("noble_way_w".into(), vec![[560.5, -297.0], [750.0, -297.0]], 8.0, "street"));
    streets.push(("noble_way_e".into(), vec![[830.0, -297.0], [1019.5, -297.0]], 8.0, "street"));
    streets.push(("noble_ring".into(), vec![[560.5, -216.0], [560.5, -343.5], [1019.5, -343.5], [1019.5, -216.0]], RING_W, "street"));
    // the lower town: its way from the east gate's ramp, one street north-south, streets across, a ring along its walls
    let lring = offset(&lowp, RING_MID);
    let reach = |z: f64| {
        let mut m = f64::NEG_INFINITY;
        for (a, b) in edges(&lring) {
            if a[1] != b[1] && a[1].min(b[1]) <= z && z <= a[1].max(b[1]) {
                m = m.max(a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]));
            }
        }
        m
    };
    const LZ: [f64; 6] = [-305.5, -261.5, -217.5, -173.5, -129.5, -85.5];
    streets.push(("lower_way".into(), vec![[1029.0, -40.0], [reach(-40.0), -40.0]], 10.0, "main"));
    streets.push(("lower_cross".into(), vec![[1120.0, -343.5], [1120.0, 43.5]], 8.0, "street"));
    streets.push(("lower_ring".into(), [[1040.0, -343.5]].into_iter().chain(lring[1..6].iter().copied()).chain([[1040.0, 43.5]]).collect(), RING_W, "street"));
    for (i, z) in LZ.into_iter().chain([5.5]).enumerate() {
        streets.push((format!("lower_street_{}", i + 1), vec![[1036.0, z], [reach(z), z]], 8.0, "street"));
    }
    // the harbour: a lane across its slope, the quay
    streets.push(("harbour_lane".into(), vec![[584.0, 150.0], [996.0, 150.0]], 7.0, "street"));
    streets.push(("quay".into(), vec![[584.0, 191.0], [996.0, 191.0]], 10.0, "main"));
    let mut squares: Vec<(String, P2, f64)> = vec![("fountain_square".into(), [CX, CZ], SQUARE_R)];
    for (id, g, _) in &gates {
        squares.push((format!("square_{id}"), rc((A - INSET) * ((g[0] - CX) / A), (B - INSET) * ((g[1] - CZ) / B)), GATE_SQ));
    }

    // ---- plots
    let mut plots: Vec<Plot> = Vec::new();
    // the core, quarter by quarter of it (sx, sz the signs), in its own numbers
    let (seg2, seg3) = ([53.0, 137.5], [141.5, A - INSET]);
    for sx in [-1.0, 1.0] {
        for sz in [-1.0, 1.0] {
            let t = if sz < 0.0 { "n" } else { "s" };
            let crow = |plots: &mut Vec<Plot>, xa: f64, xb: f64, za: f64, zb: f64, front_low: bool, kind: &'static str, street: &str| {
                let (x0, x1) = if sx > 0.0 { (xa, xb) } else { (-xb, -xa) };
                let (z0, z1) = if sz > 0.0 { (za, zb) } else { (-zb, -za) };
                let front = if (sz > 0.0) == front_low { 'n' } else { 's' };
                for [a, b] in fit(x0, x1, width(kind)) {
                    put(plots, CX + a, CX + b, CZ + z0, CZ + z1, kind, street, front, "core");
                }
            };
            // shops along the main street
            for [xa, xb] in [seg2, [seg3[0], A - INSET - GATE_SQ]] {
                crow(&mut plots, xa, xb, 6.0, 25.5, true, "shop", "main_street");
            }
            for [xa, xb] in [seg2, seg3] {
                crow(&mut plots, xa, xb, 25.5, 45.0, false, "home", &format!("street_{t}1"));
            }
            // shops along the avenue
            for [za, zb] in [[52.0, 80.0], [87.0, 115.0], [122.0, 142.0]] {
                let (x0, x1) = if sx > 0.0 { (6.0, 25.0) } else { (-25.0, -6.0) };
                let (z0, z1) = if sz > 0.0 { (za, zb) } else { (-zb, -za) };
                // (plots one after another along z)
                for [a, b] in fit(CZ + z0, CZ + z1, width("shop")) {
                    put(&mut plots, CX + x0, CX + x1, a, b, "shop", "avenue", if sx > 0.0 { 'w' } else { 'e' }, "core");
                }
            }
            for [xa, xb] in [[25.0, 46.0], seg2, seg3] {
                crow(&mut plots, xa, xb, 52.0, 66.0, true, "home", &format!("street_{t}1"));
                crow(&mut plots, xa, xb, 66.0, 80.0, false, "home", &format!("street_{t}2"));
                crow(&mut plots, xa, xb, 87.0, 101.0, true, "home", &format!("street_{t}2"));
                crow(&mut plots, xa, xb, 101.0, 115.0, false, "home", &format!("street_{t}3"));
                crow(&mut plots, xa, xb, 122.0, 136.0, true, "home", &format!("street_{t}3"));
            }
            // along the ring: a few workshops by the wall
            for (xa, xb, kind) in [(25.0, 46.0, "home"), (seg2[0], seg2[1], "home"), (seg3[0], 184.0, "home"), (184.0, seg3[1], "workshop")] {
                crow(&mut plots, xa, xb, 136.0, 150.0, false, kind, "ring");
            }
        }
        // the middle block's south half: a shop on the main street, two homes behind it
        let (x0, x1) = if sx > 0.0 { (32.0, 46.0) } else { (-46.0, -32.0) };
        put(&mut plots, CX + x0, CX + x1, CZ + 6.0, CZ + 22.0, "shop", "main_street", 'n', "core");
        for [xa, xb] in [[26.0, 36.0], [36.0, 46.0]] {
            let (a, b) = if sx > 0.0 { (xa, xb) } else { (-xb, -xa) };
            put(&mut plots, CX + a, CX + b, CZ + 23.0, CZ + 45.0, "home", "street_s1", 's', "core");
        }
    }
    // the noble quarter: estates; shops near the axis
    let nn = normals(&poly("noble"));
    // south of the noble way, beside the ramp
    for ([xa, xb], hi) in [([564.0, 777.5], true), ([802.5, 1016.0], false)] {
        let cut = if hi { xb - 48.0 } else { xa + 48.0 };
        for (a, b, kind) in if hi { [(xa, cut, "noble"), (cut, xb, "shop")] } else { [(xa, cut, "shop"), (cut, xb, "noble")] } {
            row(&mut plots, &nn, "noble", a, b, -247.0, -217.0, kind, "noble_way", 'n');
        }
    }
    // north of it, beside the cathedral's podium
    for ([xa, xb], hi) in [([564.0, 750.0], true), ([830.0, 1016.0], false)] {
        let cut = if hi { xb - 36.0 } else { xa + 36.0 };
        for (a, b, kind) in if hi { [(xa, cut, "noble"), (cut, xb, "shop")] } else { [(xa, cut, "shop"), (cut, xb, "noble")] } {
            row(&mut plots, &nn, "noble", a, b, -287.0, -257.0, kind, "noble_way", 's');
        }
        row(&mut plots, &nn, "noble", xa, xb, -331.0, -301.0, "noble", if xa < 790.0 { "noble_way_w" } else { "noble_way_e" }, 's');
    }
    // the lower town: workshops between its streets, two deep (from the way northwards)
    let ln = normals(&lowp);
    let mut zs: Vec<(f64, f64, String)> = vec![(-40.0, 10.0, "lower_way".into())];
    for (i, z) in LZ.iter().rev().enumerate() {
        zs.push((*z, 8.0, format!("lower_street_{}", 6 - i)));
    }
    zs.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    const COLS: [[f64; 2]; 2] = [[1036.0, 1116.0], [1124.0, 1230.0]];
    for i in 0..zs.len() - 1 {
        // za south of zb
        let ((za, wa, sa), (zb, wb, sb)) = (&zs[i], &zs[i + 1]);
        let (s_edge, n_edge) = (za - wa / 2.0, zb + wb / 2.0);
        let m = (s_edge + n_edge) / 2.0;
        for [xa, xb] in COLS {
            row(&mut plots, &ln, "lower", if sa == "lower_way" && xa < 1100.0 { 1062.0 } else { xa }, xb, m, s_edge, "workshop", sa, 's');
            row(&mut plots, &ln, "lower", xa, xb, n_edge, m, "workshop", sb, 'n');
        }
    }
    {
        let last = &zs[zs.len() - 1];
        let n_edge = last.0 - last.1 / 2.0;
        for [xa, xb] in COLS {
            row(&mut plots, &ln, "lower", xa, xb, n_edge - 18.0, n_edge, "workshop", &last.2, 's');
        }
        // south of the way
        let (s_edge, n_e) = (-35.0, 1.5);
        let m = (s_edge + n_e) / 2.0;
        for [xa, xb] in COLS {
            row(&mut plots, &ln, "lower", if xa < 1100.0 { 1062.0 } else { xa }, xb, s_edge, m, "workshop", "lower_way", 'n');
            row(&mut plots, &ln, "lower", xa, xb, m, n_e, "workshop", "lower_street_7", 's');
        }
        for [xa, xb] in COLS {
            row(&mut plots, &ln, "lower", xa, xb, 9.5, 27.5, "workshop", "lower_street_7", 'n');
        }
    }
    // the harbour: homes up the slope, shops on the quay
    let hn = normals(&poly("harbour"));
    for [xa, xb] in [[590.0, 784.0], [796.0, 990.0]] {
        row(&mut plots, &hn, "harbour", xa, xb, 130.0, 146.5, "home", "harbour_lane", 's');
        row(&mut plots, &hn, "harbour", xa, xb, 153.5, 169.75, "home", "harbour_lane", 'n');
        row(&mut plots, &hn, "harbour", xa, xb, 169.75, 186.0, "shop", "quay", 's');
    }
    // numbered from the north-west, row by row
    plots.sort_by(|a, b| {
        (pyr(a.c[1], 1), pyr(a.c[0], 1)).partial_cmp(&(pyr(b.c[1], 1), pyr(b.c[0], 1))).unwrap_or(std::cmp::Ordering::Equal)
    });
    let digits = plots.len().to_string().len().max(3);
    for (i, q) in plots.iter_mut().enumerate() {
        q.id = format!("G-{:0digits$}", i + 1);
    }
    let sides = |q: &Plot| -> [[i64; 4]; 4] {
        let [x0, z0, x1, z1] = q.bx;
        [[x0, z0, x1, z0], [x1, z0, x1, z1], [x0, z1, x1, z1], [x0, z0, x0, z1]].map(|s| s.map(|v| (pyr(v, 2) * 100.0).round() as i64))
    };
    let mut by: HashMap<[i64; 4], Vec<usize>> = HashMap::new();
    for (i, q) in plots.iter().enumerate() {
        for s in sides(q) {
            by.entry(s).or_default().push(i);
        }
    }
    for i in 0..plots.len() {
        let mut set = BTreeSet::new();
        for s in sides(&plots[i]) {
            for &o in &by[&s] {
                if o != i {
                    set.insert(plots[o].id.clone());
                }
            }
        }
        plots[i].next = set.into_iter().collect();
    }

    // ---- what stands there beside houses and props: the halls' walls, the fountain's rim, the rail fences
    for (id, c, deg) in &halls {
        flat.extend(hall_walls(id, *c, *deg));
    }
    flat.extend(round_solid([CX, CZ], 5.6, 1.2));
    flat.extend(rail(TOURNEY, Some(TOURNEY_GATE), "n"));
    flat.extend(rail(FIELD, None, "s"));
    let mut marks: Vec<(String, [f64; 5])> = halls.iter().map(|(id, c, deg)| (id.to_string(), [c[0], c[1], hall(id).0 / 2.0 + 0.6, hall(id).1 / 2.0 + 0.6, *deg])).collect();
    marks.push(("the fountain".into(), [CX, CZ, 6.0, 6.0, 0.0]));
    {
        // the guild's chimney stack outside its own +x gable: 2 m kept free
        let (_, c, deg) = halls[1];
        let (dx, dz) = rot(hall("guild").0 / 2.0 + 1.65, 0.0, deg);
        marks.push(("the guild's chimney".into(), [c[0] + dx, c[1] + dz, 1.0, 1.6, deg]));
    }
    // ---- props
    let mut props: Vec<Value> = Vec::new();
    // where the clerk stands behind the counter, in the hall's own frame (halls.js)
    let stand = |k: &str, sx: f64, sz: f64| {
        let (_, c, deg) = halls.iter().find(|h| h.0 == k).copied().unwrap_or(halls[0]);
        let (dx, dz) = rot(sx, sz, deg);
        [pyr(c[0] + dx, 2), pyr(c[1] + dz, 2)]
    };
    // benches round the fountain, their backs to the square's rim
    for a in 0..8 {
        let ang = (22.5 + 45.0 * a as f64) * (PI / 180.0);
        let at = rc(10.0 * ang.cos(), 10.0 * ang.sin());
        props.push(json!({"kind": "bench", "pos": pt(at), "rot": pyr((-(ang * DEG + 90.0)).rem_euclid(360.0), 1)}));
    }
    let mut lamps: Vec<P2> = Vec::new();
    const SIGNS: [f64; 2] = [-1.0, 1.0];
    for sx in SIGNS {
        for sz in SIGNS {
            lamps.push(rc(sx * 22.3, sz * 22.3));
        }
    }
    for sx in SIGNS {
        for (i, x) in [62.0, 106.0, 150.0, 194.0].into_iter().enumerate() {
            lamps.push(rc(sx * x, (if i % 2 == 1 { 5.3 } else { -5.3 }) * sx));
        }
    }
    for sz in SIGNS {
        for (i, z) in [64.0, 100.0, 136.0].into_iter().enumerate() {
            lamps.push(rc((if i % 2 == 1 { 5.3 } else { -5.3 }) * sz, sz * z));
        }
    }
    for sx in SIGNS {
        for sz in SIGNS {
            lamps.push(rc(sx * (A - 13.0), sz * 5.3));
        }
    }
    for sx in SIGNS {
        for sz in SIGNS {
            lamps.push(rc(sx * 5.3, sz * (B - 13.0)));
        }
    }
    // the noble quarter
    for (i, x) in [610.0, 690.0, 890.0, 970.0].into_iter().enumerate() {
        lamps.push([x, -252.0 + if i % 2 == 1 { 4.3 } else { -4.3 }]);
    }
    lamps.extend([[768.0, -260.0], [812.0, -260.0]]);
    lamps.extend([[1075.0, -44.3], [1105.0, -35.7], [1135.0, -44.3], [1185.0, -35.7]]); // the lower town's way
    for x in [620.0, 700.0, 880.0, 960.0] {
        lamps.push([x, 194.5]); // the quay
    }
    for l in &lamps {
        props.push(json!({"kind": "lamppost", "pos": pt(*l), "rot": 0}));
    }
    // outside the west gate: the stables (the road from Blockshire), the fields with the mill north of them
    props.extend([
        json!({"kind": "tent", "pos": [522, -26.5], "rot": 270, "color": "#5a3a22"}),
        json!({"kind": "barrel", "pos": [546.2, -15.6]}),
        json!({"kind": "haystack", "pos": [522, -32.5]}),
        json!({"kind": "windmill", "pos": [536, -106], "rot": 150}),
        json!({"kind": "haystack", "pos": [532, -92]}),
        json!({"kind": "haystack", "pos": [540, -86]}),
        json!({"kind": "haystack", "pos": [532, -78]}),
        json!({"kind": "haystack", "pos": [540, -72]}),
        json!({"kind": "cart", "pos": [530, -58], "rot": 0}),
    ]);
    // the lists outside the west gate, south of the road (Sir Aldric's tent: its opening looks at his day spot through
    // the lists' gate)
    let ([tx0, tz0, tx1, tz1], tm) = (TOURNEY, (TOURNEY_GATE[0] + TOURNEY_GATE[1]) / 2.0);
    let zm = (tz0 + tz1) / 2.0;
    props.extend([
        json!({"kind": "tent", "pos": [tm, tz0 - 8.0], "rot": 180, "color": "#2f4f7a"}),
        json!({"kind": "banner", "pos": [tx0 - 1.0, tz0 - 1.0], "rot": 0, "color": "#2f4f7a"}),
        json!({"kind": "banner", "pos": [tx1 + 1.0, tz0 - 1.0], "rot": 0, "color": "#7a2a2a"}),
        json!({"kind": "banner", "pos": [tx0 - 1.0, tz1 + 1.0], "rot": 180, "color": "#7a2a2a"}),
        json!({"kind": "banner", "pos": [tx1 + 1.0, tz1 + 1.0], "rot": 180, "color": "#2f4f7a"}),
        json!({"kind": "bench", "pos": [tx0 - 3.0, zm - 8.0], "rot": 90}),
        json!({"kind": "bench", "pos": [tx0 - 3.0, zm], "rot": 90}),
        json!({"kind": "bench", "pos": [tx0 - 3.0, zm + 8.0], "rot": 90}),
        json!({"kind": "stump", "pos": [(tx0 + tx1) / 2.0, zm - 6.0]}),
        json!({"kind": "stump", "pos": [(tx0 + tx1) / 2.0, zm + 6.0]}),
    ]);
    // the harbour: fishers' boats by the piers
    props.extend([json!({"kind": "boat", "pos": [652, 232], "rot": 0}), json!({"kind": "boat", "pos": [872, 246], "rot": 350}), json!({"kind": "boat", "pos": [928, 224], "rot": 8})]);
    // the rail fences round the lists and the hay field (halls.js draws them)
    props.push(json!({"kind": "rail_fence", "rect": TOURNEY, "gate": TOURNEY_GATE, "side": "n"}));
    props.push(json!({"kind": "rail_fence", "rect": FIELD}));
    blocks.push(json!({"box": [790, 197, 200, 1, 0], "y": [-2.8, 2.02], "mat": "stone"})); // the quay's stone edge

    // ---- who lives there: where they stand by day
    let (reg, gm) = (stand("townhall", 6.2, 4.6), stand("guild", 4.2, 4.7));
    let spots: [(&str, P2, P2); 4] = [
        ("registrar", reg, [reg[0], -60.0]),
        ("guildmaster", gm, [gm[0], -60.0]),
        ("stablemaster", [536.0, -26.5], [536.0, -40.0]),
        ("aldric", [tm, tz0 + 6.0], [tm, tz0 + 14.0]),
    ];
    for v in p.get_mut("people").and_then(Value::as_array_mut).into_iter().flatten() {
        if let Some((_, at, to)) = spots.iter().find(|s| s.0 == text(v, "id")) {
            v["pos"] = json!(at);
            v["lookAt"] = json!(to);
        }
    }

    // ---- written into the place
    let Some(o) = p.as_object_mut() else { return Beside { flat, ranged, marks, wrong: Vec::new() } };
    o.insert("wall".into(), json!({"h": WALL_H, "thick": WALL_T,
        "sense": "the points run east side southwards, then west along the south, north along the west, east along the north",
        "points": wall.iter().map(|&q| pt(q)).collect::<Vec<_>>(),
        "towers": towers.iter().map(|&q| json!({"at": pt(q), "r": TOWER_R, "h": TOWER_H})).collect::<Vec<_>>(),
        "gates": gates.iter().map(|(id, g, dir)| json!({"id": id, "at": pt(*g), "dir": dir, "width": GATE_W, "h": GATE_H})).collect::<Vec<_>>()}));
    o.insert("walls".into(), Value::Array(walls));
    o.insert("quarters".into(), qs.iter().map(|(id, name, poly)| json!({"id": id, "name": name, "poly": poly})).collect());
    o.insert("streets".into(), streets.iter().map(|(id, pts, w, kind)| json!({"id": id, "pts": pts.iter().map(|&q| pt(q)).collect::<Vec<_>>(), "width": w, "kind": kind})).collect());
    o.insert("squares".into(), squares.iter().map(|(id, at, r)| json!({"id": id, "at": pt(*at), "r": r})).collect());
    o.insert("fountain".into(), json!({"at": [CX, CZ], "r": 6}));
    o.insert("plots".into(), plots.iter().map(|q| json!({"id": q.id, "c": pt(q.c), "w": r2(q.w), "d": r2(q.d), "deg": q.deg, "kind": q.kind, "street": q.street,
        "next": q.next, "quarter": q.quarter, "coin": coin(q.quarter)})).collect());
    o.insert("halls".into(), halls.iter().map(|(id, c, deg)| {
        let mut h = json!({"id": id, "kind": id, "c": pt(*c), "deg": deg});
        if *id == "cathedral" {
            h["podium"] = json!({"rect": CATH_PODIUM, "top": CATH_TOP});
            h["stair"] = json!({"rect": CATH_STAIR, "from": CATH_FROM, "to": CATH_TOP});
        }
        h
    }).collect());
    // lodgings (two small houses in the middle block)
    let huts: Vec<Value> = [("lodging_registrar", rc(-39.0, -15.0), 270.0, true), ("lodging_guild", rc(39.0, -15.0), 90.0, false)].into_iter().map(|(id, c, r, reg)| {
        let colour = if reg { "#2f4f7a" } else { "#7a2a2a" };
        json!({"id": id, "pos": pt(c), "size": [5, 4], "rot": r, "lit": true, "trim": colour, "inside": ["bed", "shelf"], "blanket": colour,
            "door": {"id": format!("door_{id}"), "label": if reg { "The registrar's lodging" } else { "The guild master's lodging" }, "opens": "hand"}})
    }).collect();
    let mut add = |key: &str, new: Vec<Value>| {
        let mut all = o.get(key).and_then(Value::as_array).cloned().unwrap_or_default();
        all.extend(new);
        o.insert(key.into(), Value::Array(all));
    };
    add("huts", huts);
    add("props", props);
    add("blocks", blocks);
    add("floors", floors);
    o.insert("docks".into(), [640.0, 720.0, 860.0, 940.0].into_iter().enumerate().map(|(i, x): (usize, f64)| json!({"id": format!("pier_{}", i + 1), "rect": [x - 1.5, 198.0, x + 1.5, 262.0], "y": 2.0})).collect());
    o.insert("anchored".into(), json!([{"at": [680, 292], "deg": 90, "len": 22}, {"at": [900, 292], "deg": 270, "len": 22}]));
    Beside { flat, ranged, marks, wrong: Vec::new() }
}
