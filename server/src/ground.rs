//! The baked ground (content/<module>/world/ground.bin + ground.json): heights on a 2 m grid. The house walks on it;
//! nothing computes the ground any more.

use serde::Deserialize;
use std::path::Path;

#[derive(Deserialize)]
struct Meta {
    extent: [f32; 4],
    step: f32,
    nx: usize,
    nz: usize,
    base: f32,
    sea: f64,
}

#[allow(dead_code)]
pub struct Ground {
    pub x0: f32,
    pub z0: f32,
    pub x1: f32,
    pub z1: f32,
    step: f32,
    nx: usize,
    nz: usize,
    base: f32,
    pub sea: f32,
    /// the sea's level as the file says it (the place plans reckon with it: plan.rs)
    pub sea_plan: f64,
    h: Vec<u16>,
}

impl Ground {
    pub fn load(dir: &Path) -> Result<Ground, String> {
        let meta: Meta = serde_json::from_slice(&std::fs::read(dir.join("ground.json")).map_err(|e| format!("ground.json: {e}"))?)
            .map_err(|e| format!("ground.json: {e}"))?;
        let raw = std::fs::read(dir.join("ground.bin")).map_err(|e| format!("ground.bin: {e}"))?;
        if raw.len() != meta.nx * meta.nz * 2 {
            return Err(format!("ground.bin: {} bytes, expected {}", raw.len(), meta.nx * meta.nz * 2));
        }
        let h = raw.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        Ok(Ground {
            x0: meta.extent[0],
            z0: meta.extent[1],
            x1: meta.extent[2],
            z1: meta.extent[3],
            step: meta.step,
            nx: meta.nx,
            nz: meta.nz,
            base: meta.base,
            sea: meta.sea as f32,
            sea_plan: meta.sea,
            h,
        })
    }

    /// (tests) level ground at height `y` from (-size, -size) to (size, size)
    #[cfg(test)]
    pub fn flat(size: f32, y: f32) -> Ground {
        Ground { x0: -size, z0: -size, x1: size, z1: size, step: size, nx: 3, nz: 3, base: y, sea: 0.0, sea_plan: 0.0, h: vec![0; 9] }
    }

    /// (tests) land with water through its middle: `y` at x = -size and +size, `mid` along x = 0; the sea at 0
    #[cfg(test)]
    pub fn valley(size: f32, y: f32, mid: f32) -> Ground {
        let (e, m) = (((y - mid) * 100.0) as u16, 0u16);
        Ground { x0: -size, z0: -size, x1: size, z1: size, step: size, nx: 3, nz: 3, base: mid, sea: 0.0, sea_plan: 0.0, h: vec![e, m, e, e, m, e, e, m, e] }
    }

    /// The ground at (x, z) as the place plans reckon with it (plan.rs; the client: ground.js planHeight): straight
    /// between the four samples about the point, from the file's own centimetres.
    pub fn plan_height(&self, x: f64, z: f64) -> f64 {
        let (fx, fz) = ((x - self.x0 as f64) / self.step as f64, (z - self.z0 as f64) / self.step as f64);
        let (ix, iz) = ((fx.trunc().max(0.0) as usize).min(self.nx.saturating_sub(2)), (fz.trunc().max(0.0) as usize).min(self.nz.saturating_sub(2)));
        let (tx, tz) = (fx - ix as f64, fz - iz as f64);
        let v = |i: usize, j: usize| self.base as f64 + self.h[j.min(self.nz - 1) * self.nx + i.min(self.nx - 1)] as f64 / 100.0;
        (v(ix, iz) * (1.0 - tx) + v(ix + 1, iz) * tx) * (1.0 - tz) + (v(ix, iz + 1) * (1.0 - tx) + v(ix + 1, iz + 1) * tx) * tz
    }

    fn at(&self, ix: usize, iz: usize) -> f32 {
        self.base + self.h[iz.min(self.nz - 1) * self.nx + ix.min(self.nx - 1)] as f32 / 100.0
    }

    /// The ground at (x, z), between the samples as the client's mesh draws it (two triangles per cell).
    pub fn height(&self, x: f32, z: f32) -> f32 {
        let fx = ((x - self.x0) / self.step).clamp(0.0, (self.nx - 1) as f32);
        let fz = ((z - self.z0) / self.step).clamp(0.0, (self.nz - 1) as f32);
        let (ix, iz) = (fx.floor() as usize, fz.floor() as usize);
        let (tx, tz) = (fx - ix as f32, fz - iz as f32);
        let (a, b, c, d) = (self.at(ix, iz), self.at(ix + 1, iz), self.at(ix, iz + 1), self.at(ix + 1, iz + 1));
        // the diagonal from (0,0) to (1,1), as three.js' PlaneGeometry splits its quads
        if tx >= tz {
            a + (b - a) * tx + (d - b) * tz
        } else {
            a + (d - c) * tx + (c - a) * tz
        }
    }

    pub fn inside(&self, x: f32, z: f32) -> bool {
        x >= self.x0 && x <= self.x1 && z >= self.z0 && z <= self.z1
    }
}
