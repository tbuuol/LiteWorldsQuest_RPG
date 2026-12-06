//! How fast a body walks: taller ones take longer steps. The body's height is its base's (content/core/people/kit/
//! {m,f}.json, "height") scaled by the look's height slider as the client scales the figure (client/src/kit.js);
//! pace = sqrt(height / 1.75 m), kept within PACE_MIN..PACE_MAX. Every walking and running speed is times the pace,
//! for players (the client's player.js does the same) and for villagers.

use serde_json::Value;
use std::path::Path;

/// the height the speeds were made for (metres)
const NORM: f32 = 1.75;
/// how much the height slider (-1..1) scales the figure
const SLIDER: f32 = 0.08;
const PACE_MIN: f32 = 0.88;
const PACE_MAX: f32 = 1.08;

/// the bases' heights (metres)
#[derive(Clone, Copy)]
pub struct Heights {
    pub m: f32,
    pub f: f32,
}

fn base_height(content: &Path, base: &str) -> Option<f32> {
    let s = std::fs::read(content.join(format!("core/people/kit/{base}.json"))).ok()?;
    let v: Value = serde_json::from_slice(&s).ok()?;
    v["height"].as_f64().map(|h| h as f32).filter(|h| *h > 0.5 && *h < 3.0)
}

impl Heights {
    /// A base whose file says no height counts as NORM tall (pace 1 in the middle of the slider).
    pub fn load(content: &Path) -> Heights {
        let one = |base: &str| {
            base_height(content, base).unwrap_or_else(|| {
                eprintln!("pace: no height in core/people/kit/{base}.json, taking {NORM} m");
                NORM
            })
        };
        Heights { m: one("m"), f: one("f") }
    }

    /// the pace of a body of base "m" or "f" with the height slider at `slider` (-1..1)
    pub fn pace(&self, base: &str, slider: f32) -> f32 {
        let h = if base == "f" { self.f } else { self.m } * (1.0 + SLIDER * slider.clamp(-1.0, 1.0));
        (h / NORM).sqrt().clamp(PACE_MIN, PACE_MAX)
    }

    /// the pace of a player with this (checked) look; one who has not chosen a look walks at pace 1
    pub fn of_look(&self, look: Option<&Value>) -> f32 {
        let Some(l) = look else { return 1.0 };
        let Some(base) = l["base"].as_str() else { return 1.0 };
        self.pace(base, l["height"].as_f64().unwrap_or(0.0) as f32)
    }

    /// the pace of a villager as its place describes its body (gender 0..1, from 0.5 on a man; height 0..1), the
    /// way the client makes its look of it (kit.js, lookForNpc)
    pub fn of_body(&self, gender: Option<f32>, height: Option<f32>) -> f32 {
        let base = if gender.unwrap_or(1.0) < 0.5 { "f" } else { "m" };
        self.pace(base, ((height.unwrap_or(0.5) - 0.5) * 2.0).clamp(-1.0, 1.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const H: Heights = Heights { m: 1.7577, f: 1.6228 };

    #[test]
    fn pace_follows_height() {
        assert!((H.pace("m", 0.0) - (1.7577f32 / 1.75).sqrt()).abs() < 1e-6);
        assert!((H.pace("f", 0.0) - (1.6228f32 / 1.75).sqrt()).abs() < 1e-6);
        assert!((H.pace("m", 1.0) - (1.7577f32 * 1.08 / 1.75).sqrt()).abs() < 1e-6);
        assert!(H.pace("f", -1.0) < H.pace("f", 0.0) && H.pace("f", 0.0) < H.pace("m", 0.0));
        // the slider beyond its ends counts as its end
        assert_eq!(H.pace("m", 5.0), H.pace("m", 1.0));
    }

    #[test]
    fn pace_is_bounded() {
        let odd = Heights { m: 2.6, f: 0.9 };
        assert_eq!(odd.pace("m", 1.0), 1.08);
        assert_eq!(odd.pace("f", -1.0), 0.88);
    }

    #[test]
    fn looks_and_bodies() {
        assert_eq!(H.of_look(None), 1.0);
        let l = json!({"v": 3, "base": "f", "height": -0.5});
        assert!((H.of_look(Some(&l)) - H.pace("f", -0.5)).abs() < 1e-6);
        // a villager: gender >= 0.5 is a man, height 0..1 becomes -1..1
        assert!((H.of_body(Some(1.0), Some(0.65)) - H.pace("m", 0.3)).abs() < 1e-6);
        assert!((H.of_body(Some(0.0), Some(0.4)) - H.pace("f", -0.2)).abs() < 1e-6);
        assert!((H.of_body(None, None) - H.pace("m", 0.0)).abs() < 1e-6);
    }

    #[test]
    fn heights_from_the_kit() {
        let dir = std::env::temp_dir().join(format!("lwq-pace-{}", std::process::id()));
        let kit = dir.join("core/people/kit");
        std::fs::create_dir_all(&kit).unwrap();
        std::fs::write(kit.join("m.json"), r#"{"base": "m", "height": 1.8}"#).unwrap();
        let h = Heights::load(&dir);
        assert_eq!(h.m, 1.8);
        assert_eq!(h.f, 1.75); // no file: the norm
        std::fs::remove_dir_all(&dir).ok();
    }
}
