//! The runes' rules (content/core/rules/runes.json; its "about" spells every key and formula out): every ability is
//! a thing, a rune of the bag with a rank (rk, 1 to 10) and its uses since it reached that rank (rx). A rune does
//! more and comes back sooner by its rank; it grows by use. What the abilities do is in world/spells.rs.

use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;

pub struct Heal {
    pub base: f64,
    pub per_level: f64,
    pub prof: String,
    pub per_int: f64,
    pub learn: Vec<(String, f64)>,
}

pub struct Rune {
    /// the ability's name
    pub name: String,
    /// the cooldown is per key
    pub key: String,
    /// strike | sweep | taunt | heal | buff
    pub kind: String,
    /// seconds at rank 1
    pub cd: f64,
    pub range: f32,
    pub mul: f64,
    pub most: usize,
    pub around: bool,
    /// seconds at rank 1 (0: none)
    pub stun: f64,
    /// (share of the damage dealt, ticks, seconds between)
    pub dot: Option<(f64, u32, f32)>,
    /// (multiplier at rank 1, seconds it lasts)
    pub buff: Option<(f64, f32)>,
    pub heal: Option<Heal>,
    /// the weapon's skill must be one of these (none: any)
    pub weapons: Option<Vec<String>>,
    pub shield: bool,
    /// (hit | dmg | a profession id, level)
    pub prof: Vec<(String, f64)>,
    pub cost: Vec<(String, u32)>,
    /// why the house cannot do it yet
    pub wait: Option<String>,
}

pub struct Runes {
    pub max: u32,
    need: Vec<u32>,
    need_base: f64,
    need_power: f64,
    per_effect: f64,
    per_cd: f64,
    /// does a rune grow by being used ("rank": {"byUse": true})? Not unless the rules say so: a rune grows only by
    /// fusing three alike at a rune scholar
    by_use: bool,
    /// the highest rank fusing reaches ("rank": {"fuseMax": n}; 5)
    pub fuse_max: u32,
    pub runes: HashMap<String, Rune>,
}

fn pairs(v: &Value) -> Vec<(String, f64)> {
    v.as_object().into_iter().flatten().filter_map(|(k, n)| Some((k.clone(), n.as_f64()?))).collect()
}

impl Runes {
    pub fn load(content: &Path) -> Option<Runes> {
        let f = content.join("core/rules/runes.json");
        match std::fs::read_to_string(&f).map_err(|e| e.to_string()).and_then(|s| Runes::of(&s)) {
            Ok(r) => {
                eprintln!("runes: {}", r.runes.len());
                Some(r)
            }
            Err(e) => {
                eprintln!("lwq-house: {}: {e}: no runes", f.display());
                None
            }
        }
    }

    pub fn of(s: &str) -> Result<Runes, String> {
        let v: Value = serde_json::from_str(s).map_err(|e| e.to_string())?;
        let table = v["runes"].as_object().ok_or("no runes table")?;
        let f = |x: &Value, d: f64| x.as_f64().unwrap_or(d);
        let mut runes = HashMap::new();
        for (id, r) in table {
            let kind = r["kind"].as_str().ok_or(format!("{id}: no kind"))?.to_string();
            if !["strike", "sweep", "taunt", "heal", "buff"].contains(&kind.as_str()) {
                return Err(format!("{id}: no such kind '{kind}'"));
            }
            let n = &r["needs"];
            let h = &r["heal"];
            runes.insert(
                id.clone(),
                Rune {
                    name: r["name"].as_str().unwrap_or(id).to_string(),
                    key: r["key"].as_str().unwrap_or(id).to_string(),
                    cd: f(&r["cd"], 0.0),
                    range: f(&r["range"], 0.0) as f32,
                    mul: f(&r["mul"], 1.0),
                    most: r["most"].as_u64().unwrap_or(1) as usize,
                    around: r["around"] == true,
                    stun: f(&r["stun"], 0.0),
                    dot: r["dot"].is_object().then(|| (f(&r["dot"]["share"], 0.0), r["dot"]["ticks"].as_u64().unwrap_or(0) as u32, f(&r["dot"]["every"], 1.0) as f32)),
                    buff: r["buff"].is_object().then(|| (f(&r["buff"]["mul"], 1.0), f(&r["buff"]["last"], 0.0) as f32)),
                    heal: h.is_object().then(|| Heal {
                        base: f(&h["base"], 0.0),
                        per_level: f(&h["perLevel"], 0.0),
                        prof: h["prof"].as_str().unwrap_or("").to_string(),
                        per_int: f(&h["perInt"], 0.0),
                        learn: pairs(&h["learn"]),
                    }),
                    weapons: n["weapons"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()),
                    shield: n["shield"] == true,
                    prof: pairs(&n["prof"]),
                    cost: n["cost"].as_array().into_iter().flatten().filter_map(|c| Some((c.get(0)?.as_str()?.to_string(), c.get(1)?.as_u64()? as u32))).collect(),
                    wait: r["wait"].as_str().map(String::from),
                    kind,
                },
            );
        }
        let k = &v["rank"];
        Ok(Runes {
            max: k["max"].as_u64().unwrap_or(10) as u32,
            need: k["need"].as_array().into_iter().flatten().filter_map(|x| x.as_u64().map(|n| n as u32)).collect(),
            need_base: f(&k["needBase"], 8.0),
            need_power: f(&k["needPower"], 1.6),
            per_effect: f(&k["perRankEffect"], 0.06),
            per_cd: f(&k["perRankCooldown"], 0.03),
            by_use: k["byUse"] == true,
            fuse_max: k["fuseMax"].as_u64().unwrap_or(5) as u32,
            runes,
        })
    }

    /// a rune's rank and uses, as its bag entry says (without them: rank 1, no uses)
    pub fn rank(&self, extra: &Value) -> (u32, u32) {
        ((extra["rk"].as_u64().unwrap_or(1) as u32).clamp(1, self.max), extra["rx"].as_u64().unwrap_or(0) as u32)
    }

    /// how much more a rune of this rank does
    pub fn up(&self, rk: u32) -> f64 {
        1.0 + self.per_effect * (rk.max(1) - 1) as f64
    }

    /// its cooldown at this rank, in seconds (to a tenth)
    pub fn cd(&self, r: &Rune, rk: u32) -> f64 {
        (r.cd * (1.0 - self.per_cd * (rk.max(1) - 1) as f64) * 10.0).round() / 10.0
    }

    /// the uses that take a rune of this rank to the next
    pub fn need(&self, rk: u32) -> u32 {
        self.need.get(rk as usize - 1).copied().unwrap_or_else(|| (self.need_base * (rk as f64).powf(self.need_power)).round() as u32)
    }

    /// One more use: the entry's {rk, rx} anew, and the new rank if it grew.
    pub fn used(&self, extra: &mut Value) -> Option<u32> {
        let (rk, rx) = self.rank(extra);
        if !extra.is_object() {
            *extra = serde_json::json!({});
        }
        if rk >= self.max || !self.by_use {
            (extra["rk"], extra["rx"]) = (rk.into(), rx.into());
            return None;
        }
        let grew = rx + 1 >= self.need(rk);
        (extra["rk"], extra["rx"]) = if grew { ((rk + 1).into(), 0.into()) } else { (rk.into(), (rx + 1).into()) };
        grew.then_some(rk + 1)
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use serde_json::json;

    pub const RUNES: &str = r#"{"bar": 6, "rank": {"byUse": true, "max": 10, "need": [2, 24, 46], "needBase": 8, "needPower": 1.6, "perRankEffect": 0.06, "perRankCooldown": 0.03},
        "runes": {
        "rune_heavy": {"name": "Heavy Blow", "key": "heavy", "kind": "strike", "target": "foe", "cd": 6, "range": 2.6, "mul": 1.7, "needs": {"weapons": null, "shield": false, "prof": {}, "cost": []}},
        "rune_cleave": {"name": "Cleave", "key": "cleave", "kind": "sweep", "target": "none", "cd": 9, "range": 2.8, "mul": 0.8, "most": 4, "around": false, "needs": {"weapons": ["sword", "axe"], "shield": false, "prof": {"dmg": 1}, "cost": []}},
        "rune_bash": {"name": "Shield Bash", "key": "bash", "kind": "strike", "target": "foe", "cd": 10, "range": 2.4, "mul": 0.6, "stun": 2, "needs": {"weapons": null, "shield": true, "prof": {}, "cost": []}},
        "rune_taunt": {"name": "Taunt", "key": "taunt", "kind": "taunt", "target": "none", "cd": 12, "range": 8, "last": 6, "needs": {"weapons": null, "shield": true, "prof": {}, "cost": []}},
        "rune_salve": {"name": "Herbal Salve", "key": "salve", "kind": "heal", "target": "friend", "cd": 8, "range": 7, "heal": {"base": 20, "perLevel": 4, "prof": "herbalist", "perInt": 1.5, "learn": {"herbalism": 0.6, "int": 0.2}}, "needs": {"weapons": null, "shield": false, "prof": {"herbalist": 0.5}, "cost": [["wild_herb", 1]]}},
        "rune_venom": {"name": "Venom Strike", "key": "venom", "kind": "strike", "target": "foe", "cd": 10, "range": 2.6, "mul": 1.0, "dot": {"share": 0.35, "ticks": 4, "every": 1.0}, "needs": {"weapons": null, "shield": false, "prof": {}, "cost": []}},
        "rune_battlecry": {"name": "Battle Cry", "key": "battlecry", "kind": "buff", "target": "self", "cd": 30, "range": null, "buff": {"mul": 1.3, "last": 8}, "needs": {"weapons": null, "shield": false, "prof": {}, "cost": []}}}}"#;

    #[test]
    fn a_rune_grows_by_use_and_does_more_and_sooner_by_its_rank() {
        let r = Runes::of(RUNES).unwrap();
        let heavy = &r.runes["rune_heavy"];
        assert_eq!((r.up(1), r.cd(heavy, 1)), (1.0, 6.0));
        assert!((r.up(3) - 1.12).abs() < 1e-9);
        assert_eq!((r.cd(heavy, 3), r.cd(heavy, 10)), (5.6, 4.4));
        // the uses to the next rank: the list, beyond it the formula
        assert_eq!((r.need(1), r.need(3), r.need(4), r.need(9)), (2, 46, 74, 269));
        // an entry without rank is rank 1; the second use makes it rank 2, and its uses begin anew
        let mut e = Value::Null;
        assert_eq!(r.rank(&e), (1, 0));
        assert_eq!(r.used(&mut e), None);
        assert_eq!(e, json!({"rk": 1, "rx": 1}));
        assert_eq!(r.used(&mut e), Some(2));
        assert_eq!(e, json!({"rk": 2, "rx": 0}));
        // the highest rank grows no more
        let mut top = json!({"rk": 10, "rx": 0});
        assert_eq!(r.used(&mut top), None);
        assert_eq!(top, json!({"rk": 10, "rx": 0}));
        assert!(Runes::of(r#"{"runes": {"x": {"kind": "dance"}}}"#).is_err());
        // where the rules do not say so a rune does not grow by use (only by fusing, up to rank 5)
        let plain = Runes::of(&RUNES.replace(r#""byUse": true, "#, "")).unwrap();
        let mut e = json!({"rk": 1, "rx": 1});
        assert_eq!((plain.used(&mut e), plain.fuse_max), (None, 5));
        assert_eq!(e, json!({"rk": 1, "rx": 1}));
    }

    #[test]
    fn the_shipped_runes_load() {
        let Ok(content) = std::env::var("LWQ_CONTENT") else { return };
        let s = std::fs::read_to_string(std::path::Path::new(&content).join("core/rules/runes.json")).unwrap();
        let r = Runes::of(&s).unwrap();
        let items: Value = serde_json::from_str(&std::fs::read_to_string(std::path::Path::new(&content).join("core/rules/items.json")).unwrap()).unwrap();
        assert_eq!(r.runes.len(), 10);
        for (id, rune) in &r.runes {
            assert!(items[id]["rune"].is_string(), "{id} is a rune of the items");
            assert!(rune.wait.is_none() && rune.cd > 0.0, "{id}");
            for (m, _) in &rune.cost {
                assert!(items[m]["material"] == true, "{id}: {m}");
            }
        }
        // (ranks come by fusing three alike, up to the fifth; none grows by use)
        assert_eq!((r.max, r.fuse_max, r.by_use), (5, 5, false));
        assert_eq!(r.runes["rune_whirlwind"].most, 6);
    }
}
