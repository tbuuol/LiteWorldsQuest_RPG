//! The lands of the world by name, and where one who fell wakes (content/core/world/zones.json):
//! {"zones": [{"id", "name", "rect": [x0, z0, x1, z1]}], "else": "Greenwood", "revives": [{"at": [x, z], "text"}]}.
//! One is in the first zone of the list whose rect holds one (the old game's order), else in the land of the `else`
//! name. Who falls wakes at the revive whose `near` (else its `at`) is nearest to where it fell: at its `at`, turned
//! `yaw`, and is told its `text`; a revive without text is the village's own waking place (the hall, as ever).
//! No file: no names, and everyone wakes in the hall.

use serde::Deserialize;
use std::path::Path;

#[derive(Deserialize, Clone)]
pub struct Zone {
    #[serde(default)]
    pub id: String,
    pub name: String,
    pub rect: [f32; 4],
    /// it is a land only for one whose feet are between these heights (a cave under the mountains); such lands are
    /// looked at before the others
    #[serde(default)]
    pub y: Option<[f32; 2]>,
}

#[derive(Deserialize, Clone)]
pub struct Revive {
    pub at: [f32; 2],
    /// what it is near to (none: where one wakes)
    #[serde(default)]
    pub near: Option<[f32; 2]>,
    #[serde(default)]
    pub yaw: f32,
    #[serde(default)]
    pub text: String,
    /// the height of what one wakes on there (a floor of a place; none: the terrain)
    #[serde(default)]
    pub y: Option<f32>,
}

#[derive(Deserialize, Default)]
pub struct Lands {
    #[serde(default)]
    pub zones: Vec<Zone>,
    #[serde(default, rename = "else")]
    pub other: String,
    #[serde(default)]
    pub revives: Vec<Revive>,
}

impl Lands {
    pub fn load(content: &Path) -> Option<Lands> {
        let f = content.join("core/world/zones.json");
        if !f.exists() {
            return None;
        }
        match std::fs::read_to_string(&f).map_err(|e| e.to_string()).and_then(|s| Lands::of(&s)) {
            Ok(l) => {
                eprintln!("zones: {} lands, {} places to wake", l.zones.len(), l.revives.len());
                Some(l)
            }
            Err(e) => {
                eprintln!("lwq-house: {}: {e}: no zones", f.display());
                None
            }
        }
    }

    pub fn of(s: &str) -> Result<Lands, String> {
        let mut l: Lands = serde_json::from_str(s).map_err(|e| e.to_string())?;
        for z in &mut l.zones {
            let [a, b, c, d] = z.rect;
            z.rect = [a.min(c), b.min(d), a.max(c), b.max(d)];
            z.y = z.y.map(|[lo, hi]| [lo.min(hi), lo.max(hi)]);
        }
        Ok(l)
    }

    /// the land one is in at (x, z) with the feet at y: its id (none: the land between) and its name. A land that
    /// names heights goes before the others, and is none for one above or below them.
    pub fn at(&self, x: f32, y: f32, z: f32) -> (Option<&str>, &str) {
        let holds = |q: &&Zone| x >= q.rect[0] && x <= q.rect[2] && z >= q.rect[1] && z <= q.rect[3];
        let high = self.zones.iter().filter(|q| q.y.is_some_and(|[lo, hi]| y >= lo && y <= hi)).find(holds);
        match high.or_else(|| self.zones.iter().filter(|q| q.y.is_none()).find(holds)) {
            Some(q) => (Some(q.id.as_str()), q.name.as_str()),
            None => (None, self.other.as_str()),
        }
    }

    /// where one who fell at (x, z) wakes: the revive nearest by its `near`
    pub fn revive(&self, x: f32, z: f32) -> Option<&Revive> {
        let far = |r: &Revive| {
            let n = r.near.unwrap_or(r.at);
            (n[0] - x).hypot(n[1] - z)
        };
        self.revives.iter().min_by(|a, b| far(a).total_cmp(&far(b)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_first_land_that_holds_one_names_the_spot() {
        let l = Lands::of(r#"{"zones": [{"id": "cove", "name": "Mermaid Cove", "rect": [60, 60, 40, 40]}, {"id": "beach", "name": "Beach", "rect": [0, 0, 100, 100]}],
            "else": "Greenwood", "revives": [{"at": [5, 5], "near": [90, 90], "yaw": 1.5, "text": "The fishers pull you out."}, {"at": [0, 16]}]}"#)
        .unwrap();
        assert_eq!(l.at(10.0, 2.0, 10.0), (Some("beach"), "Beach"));
        assert_eq!(l.at(50.0, 2.0, 50.0), (Some("cove"), "Mermaid Cove"));
        assert_eq!(l.at(-1.0, 2.0, 10.0), (None, "Greenwood"));
        // a land of its own heights (a cave) goes before the others, though it comes last; above it the land above
        let l2 = Lands::of(r#"{"zones": [{"id": "hills", "name": "Hills", "rect": [0, 0, 100, 100]}, {"id": "cave", "name": "Spider Cave", "rect": [10, 10, 40, 40], "y": [-2, -12]}],
            "else": "Greenwood", "revives": [{"at": [20, 20], "y": -8, "text": "You wake in the dark."}]}"#)
        .unwrap();
        assert_eq!((l2.at(20.0, -8.0, 20.0), l2.at(20.0, 30.0, 20.0), l2.at(50.0, -8.0, 50.0)), ((Some("cave"), "Spider Cave"), (Some("hills"), "Hills"), (Some("hills"), "Hills")));
        assert_eq!(l2.revives[0].y, Some(-8.0));
        assert_eq!((l.revives.len(), l.revives[0].text.as_str()), (2, "The fishers pull you out."));
        // the nearest by `near` (not by where one wakes); one without text is the village's own
        assert_eq!((l.revive(80.0, 80.0).unwrap().at, l.revive(4.0, 6.0).unwrap().at), ([5.0, 5.0], [0.0, 16.0]));
        assert!(l.revive(4.0, 6.0).unwrap().text.is_empty());
        assert!(Lands::of("{}").unwrap().zones.is_empty() && Lands::of("[").is_err());
    }
}
