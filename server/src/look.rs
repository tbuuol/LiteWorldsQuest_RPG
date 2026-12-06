//! How players look: the look a player chose in the creator (client/src/creator.js), checked against the people kit's
//! catalogue (content/core/people/kit/kit.json) the same way the client checks it (client/src/kit.js, checkLook).
//! A look (format 3) names a base, an age and a skin tone (its number in the list), a hairstyle of that base, an eye
//! colour, a hair colour and brows of the lists. Looks of older formats are none (the player chooses anew). What is unknown is replaced by the kit's first
//! choice. The sliders (shape: the catalogue's body, face and origin keys; height) are kept within their ranges.

use serde_json::{json, Map, Value};
use std::path::Path;

pub struct Looks {
    cat: Value,
}

fn strs(v: &Value) -> Vec<&str> {
    v.as_array().into_iter().flatten().filter_map(|x| x.as_str()).collect()
}

impl Looks {
    pub fn load(content: &Path) -> Result<Looks, String> {
        let f = content.join("core/people/kit/kit.json");
        let s = std::fs::read_to_string(&f).map_err(|e| format!("{}: {e}", f.display()))?;
        let cat = serde_json::from_str(&s).map_err(|e| format!("{}: {e}", f.display()))?;
        Ok(Looks { cat })
    }

    /// The look made safe (format 3), or None if it is none (another format, no known base).
    pub fn check(&self, l: &Value) -> Option<Value> {
        let cat = &self.cat;
        if l["v"].as_i64() != Some(3) {
            return None;
        }
        let base = l["base"].as_str().filter(|b| strs(&cat["bases"]).contains(b))?;
        let ages = strs(&cat["ages"]);
        let age = l["age"].as_str().filter(|a| ages.contains(a)).or(ages.first().copied())?;
        let tones = cat["tones"].as_array().map(|t| t.len() as i64).unwrap_or(0);
        let tone = l["tone"].as_i64().filter(|t| *t >= 0 && *t < tones).unwrap_or(1);
        let eyes = l["eyes"].as_str().filter(|e| strs(&cat["eyes"]).contains(e)).unwrap_or("brown");
        let hair = l["hair"].as_str().filter(|h| strs(&cat["hair"][base]).contains(h));
        let hair_colours = strs(&cat["hairColors"]);
        let hair_colour = l["hairColor"].as_str().filter(|c| hair_colours.contains(c)).or(hair_colours.get(2).copied())?;
        let brows_all = strs(&cat["brows"]);
        let brows = l["brows"].as_str().filter(|b| brows_all.contains(b)).or(brows_all.first().copied())?;
        let mut out = Map::new();
        out.insert("v".into(), json!(3));
        out.insert("base".into(), json!(base));
        out.insert("age".into(), json!(age));
        out.insert("tone".into(), json!(tone));
        out.insert("eyes".into(), json!(eyes));
        out.insert("hair".into(), json!(hair));
        out.insert("hairColor".into(), json!(hair_colour));
        out.insert("brows".into(), json!(brows));
        out.insert("beard".into(), json!(l["beard"].as_str().filter(|x| strs(&cat["beards"][base]).contains(x))));
        // what it wears: the kit's pieces, each in one of the kit's dyes
        let dyes = strs(&cat["wearColors"]);
        let mut wear = Map::new();
        if !l["wear"].is_object() {
            // a look from before there were clothes says nothing of them: dressed as a new one is
            if let Some(d) = cat["wearDefault"].as_object() {
                wear = d.clone();
            }
        } else {
            // two pieces that share a place (wearPlaces) are not worn together: the first in the kit's list stays
            let mut taken: Vec<&str> = Vec::new();
            for k in strs(&cat["wear"]) {
                if let Some(c) = l["wear"][k].as_str().filter(|c| dyes.contains(c)) {
                    let places = if cat["wearPlaces"][k].is_array() { strs(&cat["wearPlaces"][k]) } else { vec![k] };
                    if places.iter().any(|p| taken.contains(p)) {
                        continue;
                    }
                    taken.extend(places);
                    wear.insert(k.to_string(), json!(c));
                }
            }
        }
        out.insert("wear".into(), Value::Object(wear));
        // the sliders: -1..1 (the origins 0..1), or the range the catalogue gives; two decimals; zero is left out
        let clamp = |v: &Value, lo: f64, hi: f64| (v.as_f64().unwrap_or(0.0).clamp(lo, hi) * 100.0).round() / 100.0;
        let mut shape = Map::new();
        let origin = strs(&cat["shape"]["origin"]);
        for group in ["body", "build", "face", "origin"] {
            for k in strs(&cat["shape"][group]) {
                let r = &cat["shape"]["range"][k];
                let (lo, hi) = match (r.get(0).and_then(|x| x.as_f64()), r.get(1).and_then(|x| x.as_f64())) {
                    (Some(lo), Some(hi)) => (lo, hi),
                    _ => (if origin.contains(&k) { 0.0 } else { -1.0 }, 1.0),
                };
                let v = clamp(&l["shape"][k], lo, hi);
                if v != 0.0 {
                    shape.insert(k.to_string(), json!(v));
                }
            }
        }
        out.insert("shape".into(), Value::Object(shape));
        out.insert("height".into(), json!(clamp(&l["height"], -1.0, 1.0)));
        Some(Value::Object(out))
    }
}
