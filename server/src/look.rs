//! How players look: the look a player chose in the creator (client/src/creator.js), checked against the folk kit's
//! catalogue (content/core/people/folk/folk.json) the same way the client checks it (client/src/standard.js,
//! checkStandard). A look (format 2) names a base, a set and a colour for every slot (torso, arms, legs, feet), the
//! extras worn where they fit (hood, pauldrons, bracers, belt), a hairstyle of that base, a beard where the base has
//! one, a hair colour of the list. Old looks (format 1: one outfit, its colours, hood/pauldrons) are read as they
//! looked. What is unknown is dropped.

use serde_json::{json, Map, Value};
use std::path::Path;

pub struct Looks {
    cat: Value,
}

const SLOTS: [&str; 4] = ["torso", "arms", "legs", "feet"];

fn strs(v: &Value) -> Vec<&str> {
    v.as_array().into_iter().flatten().filter_map(|x| x.as_str()).collect()
}

impl Looks {
    /// the extras (slots one need not fill): hood, pauldrons, bracers, belt, apron, cloak, hat, ... as the catalogue has them
    fn extras(&self) -> Vec<String> {
        self.cat["slots"].as_object().into_iter().flatten().filter(|(_, v)| !v["need"].as_bool().unwrap_or(false)).map(|(k, _)| k.clone()).collect()
    }

    pub fn load(content: &Path) -> Result<Looks, String> {
        let f = content.join("core/people/folk/folk.json");
        let s = std::fs::read_to_string(&f).map_err(|e| format!("{}: {e}", f.display()))?;
        let cat = serde_json::from_str(&s).map_err(|e| format!("{}: {e}", f.display()))?;
        Ok(Looks { cat })
    }

    /// an old look (one outfit for everything) as the kit's, the way it looked: a ranger wore all its extras
    fn from_v1(&self, l: &Value) -> Option<Value> {
        let set = l["outfit"].as_str()?;
        self.cat["sets"].get(set)?;
        let c = l["colours"].as_i64().unwrap_or(1);
        let mut out = Map::new();
        out.insert("v".into(), json!(2));
        out.insert("base".into(), l["base"].clone());
        for s in SLOTS {
            out.insert(s.into(), json!([set, c]));
        }
        for x in self.extras() {
            let fits = strs(&self.cat["slots"][&x]["sets"]).contains(&set);
            out.insert(x, if fits { json!([set, c]) } else { Value::Null });
        }
        for k in ["hair", "beard", "hairColor"] {
            out.insert(k.into(), l[k].clone());
        }
        Some(Value::Object(out))
    }

    /// a piece [set, colour] of one of these sets, its colour one the set has (else the set's first)
    fn piece(&self, p: &Value, sets: &[&str]) -> Option<Value> {
        let set = p.get(0)?.as_str().filter(|s| sets.contains(s))?;
        let cs: Vec<i64> = self.cat["sets"][set]["colours"].as_array()?.iter().filter_map(|c| c.as_i64()).collect();
        let c = p.get(1).and_then(|c| c.as_i64()).filter(|c| cs.contains(c)).unwrap_or(*cs.first()?);
        Some(json!([set, c]))
    }

    /// The look made safe (format 2), or None if it is none (no known base, a slot without a piece).
    pub fn check(&self, l: &Value) -> Option<Value> {
        let cat = &self.cat;
        let base = l["base"].as_str().filter(|b| strs(&cat["bases"]).contains(b))?;
        let v1;
        let l = if l["v"].as_i64() == Some(2) {
            l
        } else {
            v1 = self.from_v1(l)?;
            &v1
        };
        let mut out = Map::new();
        out.insert("v".into(), json!(2));
        out.insert("base".into(), json!(base));
        for s in SLOTS {
            let p = self.piece(&l[s], &strs(&cat["slots"][s]["sets"]))?;
            out.insert(s.into(), p);
        }
        let extras = self.extras();
        for x in &extras {
            let slot = &cat["slots"][x];
            let p = self.piece(&l[x], &strs(&slot["sets"])).filter(|_| {
                slot["with"].as_object().into_iter().flatten().all(|(s, set)| out.get(s).and_then(|p| p.get(0)) == Some(set))
            });
            out.insert(x.clone(), p.unwrap_or(Value::Null));
        }
        // what one extra rules out (a hat: no hood)
        for x in &extras {
            if out.get(x).is_some_and(|v| !v.is_null()) {
                for e in strs(&cat["slots"][x]["excludes"]) {
                    out.insert(e.to_string(), Value::Null);
                }
            }
        }
        let hair = l["hair"].as_str().filter(|h| strs(&cat["hair"][base]).contains(h));
        let hair_colours = strs(&cat["hairColors"]);
        let hair_colour = l["hairColor"].as_str().filter(|c| hair_colours.contains(c)).or(hair_colours.get(2).copied())?;
        out.insert("hair".into(), json!(hair));
        out.insert("beard".into(), json!(l["beard"].as_bool().unwrap_or(false) && strs(&cat["beard"]).contains(&base)));
        out.insert("hairColor".into(), json!(hair_colour));
        Some(Value::Object(out))
    }
}
