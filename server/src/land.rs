//! What grows and lies on the land (content/core/flora: flora.json names the files): the trees (trees.bin), the
//! stones, boulders, ferns, bushes, fallen logs and rock faces (clutter.bin) and the tufts of flowers (plants.bin,
//! which may be missing: then there are no flowers). A thing's number is its record's place in its file; the client
//! reads the same files, so both mean the same thing by a number.
//!
//! What is solid (flora.json `solid`): a tree is a circle of its kind's radius times its scale; a boulder or a rock
//! face a circle of r times its size; a fallen log a capsule along its turn; a stone a circle if it is big enough.
//! Ferns, bushes, flowers and small stones are not solid. A felled tree is not solid until it stands again.
//! The solid things lie in a grid of 8 m cells, each in every cell it could be touched from.

use serde::Deserialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

/// the grid's cell (metres), and how far beyond its own reach a thing is entered into cells: the widest body asked for
const CELL: f32 = 8.0;
const RIM: f32 = 1.0;

#[derive(Clone, Copy)]
pub struct Tree {
    pub x: f32,
    pub z: f32,
    pub scale: f32,
    pub kind: u8,
}

#[derive(Clone, Copy)]
pub struct Clutter {
    pub x: f32,
    pub z: f32,
    pub size: f32,
    pub kind: u8,
    pub turn: u8,
}

#[derive(Clone, Copy)]
pub struct Plant {
    pub x: f32,
    pub z: f32,
    pub kind: u8,
}

/// something solid: a capsule from a to b of radius r (a circle: a = b)
#[derive(Clone, Copy)]
struct Shape {
    ax: f32,
    az: f32,
    bx: f32,
    bz: f32,
    r: f32,
    /// the tree it is (u32::MAX: no tree)
    tree: u32,
}

impl Shape {
    /// how far (x, z) is from its middle line
    fn far(&self, x: f32, z: f32) -> f32 {
        let (dx, dz) = (self.bx - self.ax, self.bz - self.az);
        let l2 = dx * dx + dz * dz;
        let t = if l2 > 0.0 { (((x - self.ax) * dx + (z - self.az) * dz) / l2).clamp(0.0, 1.0) } else { 0.0 };
        (x - self.ax - dx * t).hypot(z - self.az - dz * t)
    }
}

#[derive(Deserialize)]
struct Bin {
    file: String,
    kinds: Vec<String>,
}

#[derive(Deserialize, Default)]
struct Round {
    #[serde(default)]
    r: Option<f32>,
    #[serde(default)]
    len: Option<f32>,
    #[serde(default)]
    min: Option<f32>,
}

#[derive(Deserialize, Default)]
struct SolidMeta {
    #[serde(default)]
    tree: BTreeMap<String, f32>,
    #[serde(default)]
    clutter: BTreeMap<String, Round>,
}

#[derive(Deserialize)]
struct Meta {
    trees: Bin,
    clutter: Bin,
    #[serde(default)]
    plants: Option<Bin>,
    #[serde(default)]
    solid: SolidMeta,
}

pub struct Land {
    pub trees: Vec<Tree>,
    pub tree_kinds: Vec<String>,
    pub clutter: Vec<Clutter>,
    pub clutter_kinds: Vec<String>,
    pub plants: Vec<Plant>,
    pub plant_kinds: Vec<String>,
    shapes: Vec<Shape>,
    /// each tree's radius
    tree_r: Vec<f32>,
    /// the shape of a clutter thing that is solid
    clutter_shape: HashMap<u32, u32>,
    grid: HashMap<(i32, i32), Vec<u32>>,
    felled: HashSet<u32>,
    /// what is not there (mask): trees, clutter, plants
    out: [HashSet<u32>; 3],
}

fn cell(v: f32) -> i32 {
    (v / CELL).floor() as i32
}

impl Land {
    /// The land of the content, or none (said once): then nothing stands in anyone's way and nothing grows.
    pub fn load(content: &Path) -> Option<Land> {
        let dir = content.join("core/flora");
        let r = (|| {
            let meta = std::fs::read_to_string(dir.join("flora.json")).map_err(|e| format!("flora.json: {e}"))?;
            let m: Meta = serde_json::from_str(&meta).map_err(|e| format!("flora.json: {e}"))?;
            let trees = std::fs::read(dir.join(&m.trees.file)).map_err(|e| format!("{}: {e}", m.trees.file))?;
            let clutter = std::fs::read(dir.join(&m.clutter.file)).map_err(|e| format!("{}: {e}", m.clutter.file))?;
            let plants = m.plants.as_ref().and_then(|p| std::fs::read(dir.join(&p.file)).ok());
            Land::of(&meta, &trees, &clutter, plants.as_deref())
        })();
        match r {
            Ok(l) => {
                eprintln!("land: {} trees, {} things lying about, {} tufts of flowers; {} solid in {} cells", l.trees.len(), l.clutter.len(), l.plants.len(), l.shapes.len(), l.grid.len());
                Some(l)
            }
            Err(e) => {
                eprintln!("lwq-house: {e}: the land is bare");
                None
            }
        }
    }

    pub fn of(meta: &str, trees: &[u8], clutter: &[u8], plants: Option<&[u8]>) -> Result<Land, String> {
        let m: Meta = serde_json::from_str(meta).map_err(|e| format!("flora.json: {e}"))?;
        if trees.len() % 6 != 0 || clutter.len() % 7 != 0 || plants.is_some_and(|p| p.len() % 7 != 0) {
            return Err("flora: a file's length is no whole number of records".into());
        }
        let xz = |c: &[u8]| (i16::from_le_bytes([c[0], c[1]]) as f32 / 10.0, i16::from_le_bytes([c[2], c[3]]) as f32 / 10.0);
        let mut l = Land {
            trees: trees.chunks_exact(6).map(|c| { let (x, z) = xz(c); Tree { x, z, scale: c[4] as f32 / 50.0, kind: c[5] } }).collect(),
            tree_kinds: m.trees.kinds,
            clutter: clutter.chunks_exact(7).map(|c| { let (x, z) = xz(c); Clutter { x, z, size: c[4] as f32 / 20.0, kind: c[5], turn: c[6] } }).collect(),
            clutter_kinds: m.clutter.kinds,
            plants: plants.unwrap_or(&[]).chunks_exact(7).map(|c| { let (x, z) = xz(c); Plant { x, z, kind: c[5] } }).collect(),
            plant_kinds: m.plants.map(|p| p.kinds).unwrap_or_default(),
            shapes: Vec::new(),
            tree_r: Vec::new(),
            clutter_shape: HashMap::new(),
            grid: HashMap::new(),
            felled: HashSet::new(),
            out: Default::default(),
        };
        let s = &m.solid;
        for (i, t) in l.trees.iter().enumerate() {
            let r = l.tree_kinds.get(t.kind as usize).and_then(|k| s.tree.get(k)).copied().unwrap_or(0.35) * t.scale;
            l.tree_r.push(r);
            if r > 0.0 {
                l.shapes.push(Shape { ax: t.x, az: t.z, bx: t.x, bz: t.z, r, tree: i as u32 });
            }
        }
        let of = |k: &str| s.clutter.get(k);
        for (i, c) in l.clutter.iter().enumerate() {
            let kind = l.clutter_kinds.get(c.kind as usize).map(String::as_str).unwrap_or("");
            // with a `len` a capsule along its turn, as the client lays it (client/src/clutter.js: cos, -sin); else a circle
            let (r0, len0, min0) = match kind {
                "boulder" => (0.5, None, 0.0),
                "cliff" => (0.6, None, 0.0),
                "log" => (0.3, Some(1.0), 0.0),
                "stone" => (0.5, None, 0.8),
                _ => (0.0, None, 0.0),
            };
            let known = matches!(kind, "boulder" | "cliff" | "log" | "stone");
            let shape = (known || of(kind).is_some()).then(|| {
                let o = of(kind);
                let r = o.and_then(|x| x.r).unwrap_or(r0) * c.size;
                let len = match o { Some(x) => x.len, None => len0 };
                let min = o.and_then(|x| x.min).unwrap_or(min0);
                let (ex, ez) = match len {
                    Some(len) => {
                        let a = c.turn as f32 / 256.0 * std::f32::consts::TAU;
                        (a.cos() * len * c.size, -a.sin() * len * c.size)
                    }
                    None => (0.0, 0.0),
                };
                (c.size >= min).then_some(Shape { ax: c.x - ex, az: c.z - ez, bx: c.x + ex, bz: c.z + ez, r, tree: u32::MAX })
            }).flatten();
            if let Some(sh) = shape.filter(|sh| sh.r > 0.0) {
                l.clutter_shape.insert(i as u32, l.shapes.len() as u32);
                l.shapes.push(sh);
            }
        }
        l.cells();
        Ok(l)
    }

    /// the grid anew, from the shapes
    fn cells(&mut self) {
        self.grid.clear();
        for (i, sh) in self.shapes.iter().enumerate() {
            let m = sh.r + RIM;
            for cx in cell(sh.ax.min(sh.bx) - m)..=cell(sh.ax.max(sh.bx) + m) {
                for cz in cell(sh.az.min(sh.bz) - m)..=cell(sh.az.max(sh.bz) + m) {
                    self.grid.entry((cx, cz)).or_default().push(i as u32);
                }
            }
        }
        self.grid.values_mut().for_each(Vec::shrink_to_fit);
    }

    /// What lies where `inside` says (in a house, in something of a place) is not there: the client does not draw
    /// it. It is no solid and cannot be gathered. How many things that were.
    pub fn mask(&mut self, inside: impl Fn(f32, f32) -> bool) -> usize {
        let mut n = 0;
        for (i, t) in self.trees.iter().enumerate() {
            if inside(t.x, t.z) && self.out[0].insert(i as u32) {
                n += 1;
            }
        }
        for (i, c) in self.clutter.iter().enumerate() {
            if inside(c.x, c.z) && self.out[1].insert(i as u32) {
                n += 1;
            }
        }
        for (i, p) in self.plants.iter().enumerate() {
            if inside(p.x, p.z) && self.out[2].insert(i as u32) {
                n += 1;
            }
        }
        if n > 0 {
            // (their shapes stay in the list, of no size: the numbers of the others hold)
            let by_shape: HashMap<u32, u32> = self.clutter_shape.iter().map(|(c, s)| (*s, *c)).collect();
            for (i, sh) in self.shapes.iter_mut().enumerate() {
                let gone = if sh.tree != u32::MAX { self.out[0].contains(&sh.tree) } else { by_shape.get(&(i as u32)).is_some_and(|c| self.out[1].contains(c)) };
                if gone {
                    sh.r = -10.0;
                }
            }
            self.cells();
        }
        n
    }

    /// Does a body of radius `pad` at (x, z) touch something solid? (`pad` below 0: the things count that much
    /// thinner; at most 1 m.)
    pub fn hit(&self, x: f32, z: f32, pad: f32) -> bool {
        let Some(list) = self.grid.get(&(cell(x), cell(z))) else { return false };
        list.iter().any(|&i| {
            let s = &self.shapes[i as usize];
            s.far(x, z) < s.r + pad && !(s.tree != u32::MAX && self.felled.contains(&s.tree))
        })
    }

    /// May a body go straight from a to b? (checked every 10 cm; one who stands in something may always go)
    pub fn path_free(&self, ax: f32, az: f32, bx: f32, bz: f32, pad: f32) -> bool {
        if self.hit(ax, az, pad) {
            return true;
        }
        let n = ((bx - ax).hypot(bz - az) / 0.1).ceil().max(1.0) as usize;
        (1..=n).all(|i| {
            let t = i as f32 / n as f32;
            !self.hit(ax + (bx - ax) * t, az + (bz - az) * t, pad)
        })
    }

    pub fn fell(&mut self, tree: u32) {
        self.felled.insert(tree);
    }

    pub fn raise(&mut self, tree: u32) {
        self.felled.remove(&tree);
    }

    pub fn tree_kind(&self, i: u32) -> Option<&str> {
        self.trees.get(i as usize).filter(|_| !self.out[0].contains(&i)).and_then(|t| self.tree_kinds.get(t.kind as usize)).map(String::as_str)
    }

    pub fn clutter_kind(&self, i: u32) -> Option<&str> {
        self.clutter.get(i as usize).filter(|_| !self.out[1].contains(&i)).and_then(|c| self.clutter_kinds.get(c.kind as usize)).map(String::as_str)
    }

    pub fn plant_kind(&self, i: u32) -> Option<&str> {
        self.plants.get(i as usize).filter(|_| !self.out[2].contains(&i)).and_then(|p| self.plant_kinds.get(p.kind as usize)).map(String::as_str)
    }

    /// how far (x, z) is from a tree's bark (0: in it)
    pub fn to_tree(&self, i: u32, x: f32, z: f32) -> Option<f32> {
        let t = self.trees.get(i as usize)?;
        let r = self.tree_r.get(i as usize).copied().unwrap_or(0.0);
        Some(((x - t.x).hypot(z - t.z) - r).max(0.0))
    }

    /// how far (x, z) is from a thing lying about (from its surface, if it is solid)
    pub fn to_clutter(&self, i: u32, x: f32, z: f32) -> Option<f32> {
        let c = self.clutter.get(i as usize)?;
        Some(match self.clutter_shape.get(&i) {
            Some(&s) => {
                let s = &self.shapes[s as usize];
                (s.far(x, z) - s.r).max(0.0)
            }
            None => (x - c.x).hypot(z - c.z),
        })
    }

    /// bytes the land holds, roughly
    #[cfg(test)]
    pub fn bytes(&self) -> usize {
        self.trees.len() * 20 + self.clutter.len() * 16 + self.plants.len() * 12 + self.shapes.len() * 24 + self.clutter_shape.len() * 16
            + self.grid.values().map(|v| v.len() * 4 + 48).sum::<usize>()
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub const META: &str = r#"{"trees": {"file": "trees.bin", "kinds": ["oak", "pine"]},
        "clutter": {"file": "clutter.bin", "kinds": ["stone", "boulder", "fern", "bush", "log", "cliff"]},
        "plants": {"file": "plants.bin", "kinds": ["daisy", "poppy"]},
        "solid": {"tree": {"oak": 0.4, "pine": 0.3}, "clutter": {"boulder": {"r": 0.5}, "cliff": {"r": 0.6}, "log": {"r": 0.3, "len": 1.0}, "stone": {"r": 0.5, "min": 0.8}}}}"#;

    pub fn rec(x: f32, z: f32, a: u8, b: u8, turn: Option<u8>) -> Vec<u8> {
        let mut v = Vec::new();
        v.extend(((x * 10.0).round() as i16).to_le_bytes());
        v.extend(((z * 10.0).round() as i16).to_le_bytes());
        v.extend([a, b]);
        v.extend(turn);
        v
    }

    /// a small land: `trees` (x, z, scale, kind), `clutter` (x, z, size, kind, turn/256), `plants` (x, z, kind)
    pub fn land(trees: &[(f32, f32, f32, u8)], clutter: &[(f32, f32, f32, u8, u8)], plants: &[(f32, f32, u8)]) -> Land {
        let t: Vec<u8> = trees.iter().flat_map(|t| rec(t.0, t.1, (t.2 * 50.0) as u8, t.3, None)).collect();
        let c: Vec<u8> = clutter.iter().flat_map(|c| rec(c.0, c.1, (c.2 * 20.0) as u8, c.3, Some(c.4))).collect();
        let p: Vec<u8> = plants.iter().flat_map(|p| rec(p.0, p.1, 100, p.2, Some(0))).collect();
        Land::of(META, &t, &c, Some(&p)).unwrap()
    }

    #[test]
    fn the_files_are_read_and_what_is_solid_stands_in_the_way() {
        // an oak of scale 2 (0.8 m), a boulder of size 2 (1 m), a fern, a small and a big stone, a log of size 2 along x
        let mut l = land(&[(10.0, 0.0, 2.0, 0), (-50.0, -50.0, 1.0, 1)], &[(0.0, 10.0, 2.0, 1, 0), (5.0, 5.0, 1.0, 2, 0), (20.0, 0.0, 0.5, 0, 0), (30.0, 0.0, 1.0, 0, 0), (0.0, -20.0, 2.0, 4, 0)], &[(3.0, 3.0, 1)]);
        assert_eq!((l.trees.len(), l.clutter.len(), l.plants.len(), l.shapes.len()), (2, 5, 1, 5));
        assert_eq!((l.tree_kind(1), l.clutter_kind(0), l.plant_kind(0), l.tree_kind(2)), (Some("pine"), Some("boulder"), Some("poppy"), None));
        assert!(l.hit(10.7, 0.0, 0.0) && !l.hit(10.9, 0.0, 0.0) && l.hit(10.9, 0.0, 0.3) && !l.hit(10.7, 0.0, -0.15));
        assert!(l.hit(0.0, 10.9, 0.0) && !l.hit(5.0, 5.0, 0.3) && !l.hit(20.0, 0.0, 0.3) && l.hit(30.0, 0.0, 0.0));
        // the log: 2 m to each side along x, 0.6 m thick
        assert!(l.hit(1.9, -20.5, 0.0) && l.hit(-2.5, -20.0, 0.0) && !l.hit(0.0, -20.7, 0.0) && !l.hit(2.7, -20.0, 0.0));
        // no way through the trunk; out of it, always; round it, yes
        assert!(!l.path_free(8.0, 0.0, 12.0, 0.0, 0.0) && l.path_free(10.0, 0.0, 12.0, 0.0, 0.0) && l.path_free(8.0, 1.0, 12.0, 1.0, 0.0));
        assert!((l.to_tree(0, 12.0, 0.0).unwrap() - 1.2).abs() < 1e-4 && (l.to_clutter(0, 0.0, 13.0).unwrap() - 2.0).abs() < 1e-4 && l.to_clutter(0, 0.0, 10.5) == Some(0.0));
        assert!(l.to_tree(9, 0.0, 0.0).is_none() && (l.to_clutter(1, 5.0, 5.0).is_some()));
        // felled, it is in nobody's way; standing again, it is
        l.fell(0);
        assert!(l.path_free(8.0, 0.0, 12.0, 0.0, 0.0));
        l.raise(0);
        assert!(!l.path_free(8.0, 0.0, 12.0, 0.0, 0.0));
        // a rock face with a `len` is a capsule too; what lies in a house is not there
        let meta = META.replace(r#""cliff": {"r": 0.6}"#, r#""cliff": {"r": 0.5, "len": 1.0}"#);
        let mut c = Land::of(&meta, &rec(40.0, 0.0, 50, 0, None), &rec(0.0, 0.0, 40, 5, Some(0)), Some(&rec(41.0, 0.0, 100, 0, Some(0)))).unwrap();
        assert!(c.hit(2.9, 0.0, 0.0) && !c.hit(0.0, 1.1, 0.0) && c.hit(40.0, 0.2, 0.0));
        assert_eq!(c.mask(|x, _| x > 30.0), 2);
        assert!(!c.hit(40.0, 0.2, 0.0) && c.hit(2.9, 0.0, 0.0) && c.tree_kind(0).is_none() && c.plant_kind(0).is_none() && c.clutter_kind(0) == Some("cliff"));
        // the flowers' file may be missing; a broken file is said
        assert_eq!(Land::of(META, &[], &[], None).unwrap().plants.len(), 0);
        assert!(Land::of(META, &[0; 5], &[], None).is_err());
    }

    /// the content's own files, where the test is told of them (LWQ_CONTENT)
    #[test]
    fn the_shipped_land_loads() {
        let Ok(content) = std::env::var("LWQ_CONTENT") else { return };
        let content = std::path::PathBuf::from(content);
        if !content.join("core/flora/flora.json").exists() {
            return;
        }
        let t = std::time::Instant::now();
        let l = Land::load(&content).expect("the land");
        assert!(l.trees.len() > 1000 && l.clutter.len() > 1000);
        println!("land: {} trees, {} clutter, {} plants, {} solids, about {} kB, read in {:?}", l.trees.len(), l.clutter.len(), l.plants.len(), l.shapes.len(), l.bytes() / 1024, t.elapsed());
    }
}
