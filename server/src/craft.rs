//! Crafting: the rules (content/core/rules/recipes.json), carried over from the old game (rpg.js: RECIPES, craft,
//! salvage). Ore to bars, logs to planks, parts, and the things made of them; each craft only at its own bench.
//!
//! A blueprint is a thing in the bag ('bp:<recipe>' with its rating {qr: 0 to 100}); the best one held is the one
//! used, and it gets a little better now and then by use. How well a thing is made: the maker's standing between the
//! recipe's level and the level it is mastered at gives three quarters, the blueprint's rating the last one (grade,
//! 0 to 1). It succeeds in 35 % (just enough skill, no rating) to 95 %; a failure costs half of what went in and
//! teaches less. A thing to wear gets a quality: 35 % up to 35 + 90 x grade %, the top of it rare. Now and then
//! (4 %) a blueprint turns up while working: from a pool round the recipe's own level, mostly of the same craft.
//! Taking a made thing apart gives half of what its recipe needs (at least one of each), never fails; a found thing
//! no recipe makes goes into what the salvage table says.

use crate::book::{Book, Entry, Rules};
use crate::fight::{self, Dice};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::Path;

pub const BP: &str = "bp:";

fn one() -> u32 {
    1
}

#[derive(Deserialize, Clone, Debug)]
pub struct Recipe {
    /// the thing it makes (items.json), and how many of it (a material; a thing to wear is always one)
    pub makes: String,
    #[serde(default = "one")]
    pub n: u32,
    pub station: String,
    pub prof: String,
    pub skill: String,
    #[serde(default)]
    pub level: f64,
    /// the level it is fully understood at (none: by its level, as the old table says)
    #[serde(default)]
    pub master: Option<f64>,
    #[serde(default)]
    pub needs: Vec<(String, u32)>,
    /// seconds the work takes
    #[serde(default)]
    pub time: f32,
    /// it is made only with its blueprint in the bag. (There is no recipe everybody knows: a `known` in the data
    /// means nothing any more; user, 2026-12-12.)
    #[serde(default)]
    pub blueprint: bool,
}

impl Recipe {
    pub fn needs_blueprint(&self) -> bool {
        self.blueprint
    }
}

#[derive(Deserialize, Clone, Debug)]
pub struct Station {
    #[serde(default)]
    pub name: String,
}

#[derive(Deserialize, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Quality {
    /// the level a recipe of a level is mastered at; a level not named: level + master_plus
    pub master: BTreeMap<String, f64>,
    pub master_plus: f64,
    /// grade = skill_share x standing + qr_share x rating / 100
    pub skill_share: f64,
    pub qr_share: f64,
    /// it succeeds if the roll < success_min + success_span x grade
    pub success_min: f64,
    pub success_span: f64,
    /// quality = min + span x grade x roll^power (per cent)
    pub min: f64,
    pub span: f64,
    pub power: f64,
    /// a failure: this much of each need is lost (at least one), and it teaches this much of a success
    pub fail_loss: f64,
    pub fail_learn: f64,
    /// a craft teaches learn_base + learn_per_level x level points of its skill, and these attribute points beside
    pub learn_base: f64,
    pub learn_per_level: f64,
    pub at: BTreeMap<String, BTreeMap<String, f64>>,
}

impl Default for Quality {
    fn default() -> Quality {
        let at: &[(&str, &[(&str, f64)])] = &[
            ("smithing", &[("str", 0.5), ("int", 0.3)]),
            ("woodworking", &[("dex", 0.3), ("str", 0.2)]),
            ("tailoring", &[("dex", 0.4), ("int", 0.2)]),
            ("jewelcrafting", &[("dex", 0.4), ("int", 0.3)]),
            ("runecraft", &[("int", 0.5), ("dex", 0.2)]),
        ];
        Quality {
            master: [("0", 5.0), ("1", 8.0), ("2", 10.0)].into_iter().map(|(k, v)| (k.to_string(), v)).collect(),
            master_plus: 6.0,
            skill_share: 0.75,
            qr_share: 0.25,
            success_min: 0.35,
            success_span: 0.6,
            min: 35.0,
            span: 90.0,
            power: 1.8,
            fail_loss: 0.5,
            fail_learn: 0.4,
            learn_base: 6.0,
            learn_per_level: 2.0,
            at: at.iter().map(|(k, v)| (k.to_string(), v.iter().map(|(a, g)| (a.to_string(), *g)).collect())).collect(),
        }
    }
}

#[derive(Deserialize, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Blueprints {
    /// that a blueprint turns up at all, from a successful craft
    pub drop: f64,
    /// how often it is of the craft's own profession
    pub own: f64,
    /// [levels from the recipe's own, weight]
    pub tiers: Vec<(f64, f64)>,
    /// a used blueprint's rating rises with this chance, by qr_step[0] + roll x (qr_step[1] - qr_step[0]), up to qr_max
    pub qr_chance: f64,
    pub qr_step: [f64; 2],
    pub qr_max: f64,
}

impl Default for Blueprints {
    fn default() -> Blueprints {
        Blueprints { drop: 0.04, own: 0.75, tiers: vec![(-2.0, 10.0), (-1.0, 20.0), (0.0, 45.0), (1.0, 20.0), (2.0, 5.0)], qr_chance: 0.42, qr_step: [0.05, 0.2], qr_max: 100.0 }
    }
}

#[derive(Deserialize, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Salvage {
    /// of what the recipe needs, this much comes back (at least one of each)
    pub back: f64,
    /// found things no recipe makes: what they are taken apart into
    pub found: BTreeMap<String, Vec<(String, u32)>>,
    /// a rune, by its ability: what it is taken apart into (each essence + rank / 3), now and then its blueprint
    pub runes: BTreeMap<String, BTreeMap<String, u32>>,
    pub rune_blueprint: f64,
    /// what taking apart teaches: points of the craft's skill (a found thing: `skill`), at this effort
    pub learn: f64,
    pub effort: f64,
    pub skill: String,
    /// the bench a found thing is taken apart at, by its slot or model; 'else' for the rest
    pub at: BTreeMap<String, String>,
}

impl Default for Salvage {
    fn default() -> Salvage {
        let at = [("ring", "jewel"), ("amulet", "jewel"), ("trinket", "jewel"), ("shield", "bench"), ("main", "forge"), ("else", "loom")];
        Salvage {
            back: 0.5,
            found: BTreeMap::new(),
            runes: BTreeMap::new(),
            rune_blueprint: 0.08,
            learn: 2.0,
            effort: 0.5,
            skill: "smithing".into(),
            at: at.into_iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(),
        }
    }
}

#[derive(Deserialize)]
struct File {
    #[serde(default)]
    stations: BTreeMap<String, Station>,
    recipes: BTreeMap<String, Recipe>,
    #[serde(default)]
    quality: Quality,
    #[serde(default)]
    blueprint: Blueprints,
    #[serde(default)]
    salvage: Salvage,
}

pub struct Craft {
    pub stations: BTreeMap<String, Station>,
    pub recipes: BTreeMap<String, Recipe>,
    pub quality: Quality,
    pub blueprint: Blueprints,
    pub salvage: Salvage,
}

/// What a craft came to.
#[derive(Debug, Default)]
pub struct Made {
    pub ok: bool,
    /// the thing made, in the bag
    pub item: Option<Entry>,
    /// the material made, and how many
    pub mat: Option<(String, u32)>,
    pub q: Option<f64>,
    /// a blueprint that turned up while working
    pub bp: Option<Entry>,
    /// a failure: what was lost
    pub lost: Vec<(String, u32)>,
    /// the used blueprint's rating now
    pub qr: Option<f64>,
}

fn round(v: f64, places: i32) -> f64 {
    let k = 10f64.powi(places);
    (v * k).round() / k
}

impl Craft {
    /// The rules of the content, or none (said once): then nothing is crafted.
    pub fn load(content: &Path) -> Option<Craft> {
        let f = content.join("core/rules/recipes.json");
        match std::fs::read_to_string(&f).map_err(|e| e.to_string()).and_then(|s| Craft::of(&s)) {
            Ok(c) => {
                eprintln!("crafting: {} recipes, {} kinds of bench", c.recipes.len(), c.stations.len());
                Some(c)
            }
            Err(e) => {
                eprintln!("lwq-house: {}: {e}: no crafting", f.display());
                None
            }
        }
    }

    pub fn of(rules: &str) -> Result<Craft, String> {
        let f: File = serde_json::from_str(rules).map_err(|e| e.to_string())?;
        for (id, rc) in &f.recipes {
            if !(rc.time >= 0.0) || rc.n == 0 || rc.needs.iter().any(|(_, n)| *n == 0) {
                return Err(format!("{id}: time, n and needs must be sound"));
            }
        }
        Ok(Craft { stations: f.stations, recipes: f.recipes, quality: f.quality, blueprint: f.blueprint, salvage: f.salvage })
    }

    pub fn station_name(&self, id: &str) -> String {
        self.stations.get(id).map(|s| s.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| id.to_string())
    }

    pub fn master_of(&self, rc: &Recipe) -> f64 {
        rc.master.filter(|m| *m > 0.0).or_else(|| self.quality.master.get(&format!("{}", rc.level as i64)).copied()).unwrap_or(rc.level + self.quality.master_plus)
    }

    /// How well it can go, 0 to 1: the maker's standing between the recipe's level and its mastery, and the blueprint's rating.
    pub fn grade(&self, rc: &Recipe, lv: f64, qr: f64) -> f64 {
        let span = self.master_of(rc) - rc.level;
        let standing = if span > 0.0 { ((lv - rc.level) / span).clamp(0.0, 1.0) } else { 1.0 };
        self.quality.skill_share * standing + self.quality.qr_share * qr / 100.0
    }

    pub fn quality_roll(&self, grade: f64, dice: &mut dyn Dice) -> f64 {
        round(self.quality.min + self.quality.span * grade * dice.roll().powf(self.quality.power), 1)
    }

    /// The blueprint used for a recipe: the one named (it must be that recipe's), else the best one held.
    fn bp_of(&self, b: &Book, rid: &str, named: Option<u32>) -> Option<usize> {
        let id = format!("{BP}{rid}");
        if let Some(uid) = named {
            return b.bag.iter().position(|e| e.0 == uid && e.1 == id);
        }
        let mut best: Option<usize> = None;
        for (i, e) in b.bag.iter().enumerate() {
            if e.1 == id && best.is_none_or(|j| e.2["qr"].as_f64().unwrap_or(0.0) > b.bag[j].2["qr"].as_f64().unwrap_or(0.0)) {
                best = Some(i);
            }
        }
        best
    }

    /// May this be made now? The recipe, its blueprint where it needs one, the profession's level, the materials.
    pub fn check(&self, rules: &Rules, b: &Book, rid: &str, named: Option<u32>) -> Result<&Recipe, String> {
        let rc = self.recipes.get(rid).ok_or("there is no such recipe")?;
        let makes = rules.item(&rc.makes).ok_or("there is no such recipe")?;
        // runes are not made: only the mighty leave them
        if makes["rune"].is_string() || makes["rune"] == true {
            return Err("nobody can make a rune: they are taken from the mighty".into());
        }
        if named.is_some() && self.bp_of(b, rid, named).is_none() {
            return Err("that is not its blueprint".into());
        }
        if rc.needs_blueprint() && self.bp_of(b, rid, named).is_none() {
            return Err("you have no blueprint for it in your bag".into());
        }
        let lv = rules.profs(b).get(&rc.prof).copied().unwrap_or(0.0);
        if lv < rc.level {
            return Err(format!("it needs {} level {}", rules.prof_name(&rc.prof), rc.level));
        }
        for (m, n) in &rc.needs {
            if b.mat.get(m).copied().unwrap_or(0) < *n {
                let name = rules.item(m).and_then(|it| it["name"].as_str()).unwrap_or(m);
                return Err(format!("not enough {name}"));
            }
        }
        Ok(rc)
    }

    /// Make it (the old rule, roll for roll): the blueprint's rating may rise; it may fail (half of what went in is
    /// lost, less is learnt); else the materials are used up and the thing is in the bag or among the materials, the
    /// craft is learnt, and now and then a blueprint turns up.
    pub fn craft(&self, rules: &Rules, b: &mut Book, rid: &str, named: Option<u32>, dice: &mut dyn Dice) -> Result<Made, String> {
        let rc = self.check(rules, b, rid, named)?.clone();
        let item = rules.item(&rc.makes).cloned().unwrap_or(Value::Null);
        let lv = rules.profs(b).get(&rc.prof).copied().unwrap_or(0.0);
        let mut made = Made::default();
        // the blueprint: its rating as it was counts; in some of the uses it goes up a little
        let mut qr = 0.0;
        if let Some(i) = self.bp_of(b, rid, named) {
            qr = b.bag[i].2["qr"].as_f64().unwrap_or(0.0);
            let mut now = qr;
            if dice.roll() < self.blueprint.qr_chance {
                now = round(qr + self.blueprint.qr_step[0] + dice.roll() * (self.blueprint.qr_step[1] - self.blueprint.qr_step[0]), 2).min(self.blueprint.qr_max);
            }
            if !b.bag[i].2.is_object() {
                b.bag[i].2 = json!({});
            }
            b.bag[i].2["qr"] = json!(now);
            made.qr = Some(now);
        }
        let mut gains: Vec<(String, f64)> = self.quality.at.get(&rc.skill).map(|m| m.iter().map(|(k, g)| (k.clone(), *g)).collect()).unwrap_or_default();
        gains.push((rc.skill.clone(), self.quality.learn_base + self.quality.learn_per_level * rc.level));
        let gains: Vec<(&str, f64)> = gains.iter().map(|(k, g)| (k.as_str(), *g)).collect();
        let effort = fight::effort(rc.level, lv);
        let grade = self.grade(&rc, lv, qr);
        if dice.roll() >= self.quality.success_min + self.quality.success_span * grade {
            for (m, n) in &rc.needs {
                let lose = ((*n as f64 * self.quality.fail_loss).floor() as u32).max(1);
                take(b, m, lose);
                made.lost.push((m.clone(), lose));
            }
            rules.learn(b, &gains, effort * self.quality.fail_learn);
            return Ok(made);
        }
        for (m, n) in &rc.needs {
            take(b, m, *n);
        }
        made.ok = true;
        if item["material"] == true {
            *b.mat.entry(rc.makes.clone()).or_insert(0) += rc.n;
            made.mat = Some((rc.makes.clone(), rc.n));
        } else {
            let extra = if item["rune"].is_string() {
                // a rune: its rank from how well it went
                json!({"rk": 1 + (grade * 2.99).floor() as i64, "rx": 0})
            } else if item["slot"].is_string() {
                let q = self.quality_roll(grade, dice);
                made.q = Some(q);
                json!({"q": q})
            } else {
                Value::Null
            };
            let e = Entry(b.n, rc.makes.clone(), extra);
            b.n += 1;
            b.bag.push(e.clone());
            made.item = Some(e);
        }
        rules.learn(b, &gains, effort);
        if dice.roll() < self.blueprint.drop {
            if let Some(found) = self.drop_blueprint(rules, &rc, dice) {
                let e = Entry(b.n, format!("{BP}{found}"), json!({"qr": 0}));
                b.n += 1;
                b.bag.push(e.clone());
                made.bp = Some(e);
            }
        }
        Ok(made)
    }

    /// Which blueprint turns up: what is being made decides, not the maker. A pool round the recipe's own level (the
    /// higher above it the rarer), mostly of the craft's own profession, now and then of another.
    pub fn drop_blueprint(&self, rules: &Rules, rc: &Recipe, dice: &mut dyn Dice) -> Option<String> {
        let mut profs: Vec<&str> = self.recipes.values().map(|r| r.prof.as_str()).collect();
        profs.sort();
        profs.dedup();
        let others: Vec<&str> = profs.into_iter().filter(|p| *p != rc.prof).collect();
        let prof = if dice.roll() < self.blueprint.own || others.is_empty() { rc.prof.as_str() } else { others[((dice.roll() * others.len() as f64) as usize).min(others.len() - 1)] };
        let pool: Vec<(&String, &Recipe)> = self.recipes.iter().filter(|(_, r)| r.prof == prof && rules.item(&r.makes).is_some()).collect();
        if pool.is_empty() {
            return None;
        }
        let tiers: Vec<(f64, f64)> = self.blueprint.tiers.iter().map(|(d, w)| (rc.level + d, *w)).filter(|(lv, _)| pool.iter().any(|(_, r)| r.level == *lv)).collect();
        let pick = if !tiers.is_empty() {
            let mut x = dice.roll() * tiers.iter().map(|t| t.1).sum::<f64>();
            let mut pick = tiers[tiers.len() - 1].0;
            for (lv, w) in &tiers {
                x -= w;
                if x <= 0.0 {
                    pick = *lv;
                    break;
                }
            }
            pick
        } else {
            // nothing of that profession near this level: its nearest level below, if any
            pool.iter().map(|(_, r)| r.level).filter(|lv| *lv <= rc.level).fold(None, |m: Option<f64>, lv| Some(m.map_or(lv, |m| m.max(lv))))?
        };
        let at: Vec<&String> = pool.iter().filter(|(_, r)| r.level == pick).map(|(k, _)| *k).collect();
        if at.is_empty() {
            return None;
        }
        Some(at[((dice.roll() * at.len() as f64) as usize).min(at.len() - 1)].clone())
    }

    /// The recipe a thing was made by (the first that makes it).
    fn recipe_of(&self, item: &str) -> Option<&Recipe> {
        self.recipes.get(item).filter(|r| r.makes == item).or_else(|| self.recipes.values().find(|r| r.makes == item))
    }

    /// The bench a thing of the bag is taken apart at: a rune at the rune table, a made thing at its recipe's, a
    /// found thing by what it is (rings, amulets and charms the jeweler's, shields the carpenter's, weapons the
    /// forge, the rest the loom).
    pub fn salvage_at(&self, rules: &Rules, b: &Book, uid: u32) -> Option<String> {
        let e = b.bag.iter().find(|e| e.0 == uid)?;
        let it = rules.item(&e.1)?;
        let at = |k: &str| self.salvage.at.get(k).cloned();
        if it["rune"].is_string() {
            return Some("rune".into());
        }
        if let Some(rc) = self.recipe_of(&e.1) {
            return Some(rc.station.clone());
        }
        let (slot, model) = (it["slot"].as_str().unwrap_or(""), it["model"].as_str().unwrap_or(""));
        if matches!(slot, "ring" | "amulet" | "trinket") {
            at(slot)
        } else if model == "shield" {
            at("shield")
        } else if slot == "main" {
            at("main")
        } else {
            at("else")
        }
    }

    /// Take a thing of the bag apart: what comes back, into the materials (and now and then a rune's blueprint,
    /// into the bag: the second of the pair). Never a failure; nothing worn, no blueprint.
    pub fn salvage(&self, rules: &Rules, b: &mut Book, uid: u32, dice: &mut dyn Dice) -> Result<(Vec<(String, u32)>, Option<Entry>), String> {
        let i = b.bag.iter().position(|e| e.0 == uid).ok_or("it is not in your bag")?;
        if b.eq.values().any(|u| *u == uid) {
            return Err("take it off first".into());
        }
        let id = b.bag[i].1.clone();
        let rc = self.recipe_of(&id);
        let rune = rules.item(&id).and_then(|it| it["rune"].as_str()).map(|k| k.to_string());
        let rank = b.bag[i].2["rk"].as_u64().unwrap_or(1) as u32;
        let parts: Vec<(String, u32)> = if let Some(k) = &rune {
            let t = self.salvage.runes.get(k).ok_or("nobody knows how it was made")?;
            t.iter().map(|(m, n)| (m.clone(), if m.starts_with("essence") { n + rank / 3 } else { *n })).collect()
        } else if let Some(rc) = rc {
            rc.needs.iter().map(|(m, n)| (m.clone(), ((*n as f64 * self.salvage.back).floor() as u32).max(1))).collect()
        } else {
            self.salvage.found.get(&id).ok_or("nobody knows how it was made")?.clone()
        };
        let skill = if rune.is_some() { "runecraft".to_string() } else { rc.map(|r| r.skill.clone()).unwrap_or_else(|| self.salvage.skill.clone()) };
        b.bag.remove(i);
        let mut got = Vec::new();
        for (m, n) in parts {
            // (only what the rules know as a material comes back)
            if rules.material(&m) == Some(true) {
                *b.mat.entry(m.clone()).or_insert(0) += n;
                got.push((m, n));
            }
        }
        // a rune's pattern, now and then
        let mut bp = None;
        if rune.is_some() && self.recipes.contains_key(&id) && dice.roll() < self.salvage.rune_blueprint {
            let e = Entry(b.n, format!("{BP}{id}"), json!({"qr": 0}));
            b.n += 1;
            b.bag.push(e.clone());
            bp = Some(e);
        }
        rules.learn(b, &[(skill.as_str(), self.salvage.learn)], self.salvage.effort);
        Ok((got, bp))
    }
}

fn take(b: &mut Book, m: &str, n: u32) {
    let left = b.mat.get(m).copied().unwrap_or(0).saturating_sub(n);
    if left == 0 {
        b.mat.remove(m);
    } else {
        b.mat.insert(m.to_string(), left);
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::fight::Fixed;

    pub const RULES: &str = r#"{
        "stations": {"forge": {"name": "a forge"}, "bench": {"name": "a carpenter's bench"}},
        "recipes": {
            "copper_bar": {"name": "Copper Bar", "makes": "copper_bar", "n": 1, "station": "forge", "prof": "smith", "skill": "smithing", "level": 0, "master": null, "needs": [["copper_ore", 2]], "time": 2, "blueprint": false, "kind": "refine"},
            "oak_plank": {"name": "Oak Plank", "makes": "oak_plank", "n": 2, "station": "bench", "prof": "carpenter", "skill": "woodworking", "level": 0, "needs": [["oak_log", 1]], "time": 2, "blueprint": false, "kind": "refine"},
            "copper_sword": {"name": "Copper Sword", "makes": "copper_sword", "n": 1, "station": "forge", "prof": "smith", "skill": "smithing", "level": 0, "needs": [["copper_bar", 4], ["oak_plank", 1]], "time": 3, "blueprint": true, "kind": "item"},
            "iron_helm": {"name": "Iron Helm", "makes": "iron_helm", "station": "forge", "prof": "smith", "skill": "smithing", "level": 1, "needs": [["copper_bar", 3]], "time": 3, "blueprint": true, "kind": "item"},
            "oak_charm": {"name": "Oak Charm", "makes": "oak_charm", "station": "bench", "prof": "carpenter", "skill": "woodworking", "level": 0, "needs": [["oak_plank", 1]], "time": 3, "blueprint": true, "known": true, "kind": "item"},
            "rune_heavy": {"name": "Rune", "makes": "rune_heavy", "station": "rune", "prof": "runer", "skill": "runecraft", "level": 3, "needs": [["glyph_strike", 1]], "time": 3, "blueprint": true, "kind": "item"}
        },
        "salvage": {"found": {"training_sword": [["oak_log", 1]]}, "runes": {"heavy": {"glyph_strike": 1, "essence_might": 2}}},
        "about": "extra keys are ignored"
    }"#;

    /// rules with a smith and a carpenter, and the things the recipes above speak of
    pub fn rules() -> Rules {
        let skills = json!({
            "slots": [["head", "head", "Head"], ["main", "main", "Main hand"], ["off", "off", "Off hand"]],
            "attrs": {"str": "Strength", "sta": "Stamina", "dex": "Agility", "int": "Intelligence"},
            "profs": {"smith": {"name": "Smith", "w": {"smithing": 1.0}}, "carpenter": {"name": "Carpenter", "w": {"woodworking": 1.0}},
                      "sword_hit": {"name": "Swordsman (hit)", "w": {"sword": 0.45}}, "sword_dmg": {"name": "Swordsman (damage)", "w": {"sword": 0.4}},
                      "unarmed_hit": {"name": "Brawler (hit)", "w": {"unarmed": 0.5}}, "unarmed_dmg": {"name": "Brawler (damage)", "w": {"unarmed": 0.5}},
                      "defender": {"name": "Defender", "w": {"toughness": 0.5}}, "evader": {"name": "Evader", "w": {"evade": 0.6}}},
            "weapon": {"sword": ["sword_hit", "sword_dmg"], "unarmed": ["unarmed_hit", "unarmed_dmg"]},
            "fists": {"name": "Fists", "skill": "unarmed", "model": "fists", "dmg": [2, 4]},
        });
        let items = json!({
            "training_sword": {"name": "Training Sword", "slot": "main", "skill": "sword", "model": "sword", "dmg": [4, 8], "starter": true},
            "copper_sword": {"name": "Copper Sword", "slot": "main", "skill": "sword", "model": "sword", "dmg": [6, 10]},
            "iron_helm": {"name": "Iron Helm", "slot": "head", "def": 4},
            "copper_ore": {"name": "Copper Ore", "material": true}, "copper_bar": {"name": "Copper Bar", "material": true},
            "oak_log": {"name": "Oak Log", "material": true}, "oak_plank": {"name": "Oak Plank", "material": true},
            "scrap_iron": {"name": "Scrap Iron", "material": true},
            "oak_charm": {"name": "Oak Charm", "slot": "off", "def": 1},
            "rune_heavy": {"name": "Rune of the Heavy Blow", "rune": "heavy"},
            "glyph_strike": {"name": "Glyph", "material": true}, "essence_might": {"name": "Essence", "material": true},
        });
        let r = Rules::of(&skills, &items, &json!({})).unwrap();
        // (the dice of learning here: nothing is learnt, unless a test sets them)
        r.set_luck(vec![0.99]);
        r
    }

    fn book(r: &Rules, mats: &[(&str, u32)]) -> Book {
        let mut b = r.fresh();
        for (m, n) in mats {
            b.mat.insert(m.to_string(), *n);
        }
        b
    }

    #[test]
    fn ore_becomes_a_bar_and_what_is_missing_refuses() {
        let (c, r) = (Craft::of(RULES).unwrap(), rules());
        let mut b = book(&r, &[("copper_ore", 3)]);
        r.set_luck(vec![0.0]);
        // no blueprint needed, none held: one roll for success (0.2 < 0.35), one for the blueprint drop (no)
        let m = c.craft(&r, &mut b, "copper_bar", None, &mut Fixed(vec![0.2, 0.9], 0)).unwrap();
        assert!(m.ok && m.mat == Some(("copper_bar".into(), 1)) && m.item.is_none() && m.q.is_none() && m.qr.is_none());
        assert_eq!((b.mat.get("copper_ore"), b.mat.get("copper_bar")), (Some(&1), Some(&1)));
        // it taught (here: the least there is, 0.002): smithing weighs 6 + level x 2, strength 0.5 and intelligence 0.3 beside it
        let near = |a: f64, b: f64| (a - b).abs() < 1e-6;
        assert!(near(b.sk["smithing"], 0.002) && near(b.at["str"], 0.002 * 0.5 / 6.0) && near(b.at["int"], 0.0001), "{:?} {:?}", b.sk, b.at);
        r.set_luck(vec![0.99]);
        assert_eq!(c.craft(&r, &mut b, "copper_bar", None, &mut Fixed(vec![0.2], 0)).unwrap_err(), "not enough Copper Ore");
        assert_eq!(c.craft(&r, &mut b, "moon_blade", None, &mut Fixed(vec![0.2], 0)).unwrap_err(), "there is no such recipe");
        assert_eq!(c.check(&r, &b, "copper_sword", None).unwrap_err(), "you have no blueprint for it in your bag");
        // a logs' two planks
        b.mat.insert("oak_log".into(), 1);
        let m = c.craft(&r, &mut b, "oak_plank", None, &mut Fixed(vec![0.2, 0.9], 0)).unwrap();
        assert_eq!((m.mat, b.mat.get("oak_plank"), b.mat.get("oak_log")), (Some(("oak_plank".into(), 2)), Some(&2), None));
    }

    #[test]
    fn a_failure_costs_half_and_teaches_less() {
        let (c, r) = (Craft::of(RULES).unwrap(), rules());
        let mut b = book(&r, &[("copper_bar", 5), ("oak_plank", 1)]);
        b.bag.push(Entry(9, "bp:copper_sword".into(), json!({"qr": 0})));
        // the rating does not rise (0.9), the craft fails (0.5 >= 0.35 at grade 0); a failure teaches less often
        // (0.4 of the chance: by 0.12, not by 0.13)
        r.set_luck(vec![0.13]);
        let m = c.craft(&r, &mut b, "copper_sword", None, &mut Fixed(vec![0.9, 0.5], 0)).unwrap();
        assert!(!m.ok && b.sk.is_empty());
        b.mat.insert("copper_bar".into(), 5);
        b.mat.insert("oak_plank".into(), 1);
        r.set_luck(vec![0.11, 0.0]);
        let m = c.craft(&r, &mut b, "copper_sword", None, &mut Fixed(vec![0.9, 0.5], 0)).unwrap();
        assert!(!m.ok && m.item.is_none() && m.qr == Some(0.0));
        assert_eq!(m.lost, vec![("copper_bar".to_string(), 2), ("oak_plank".to_string(), 1)]);
        assert_eq!((b.mat.get("copper_bar"), b.mat.get("oak_plank")), (Some(&3), None));
        assert!((b.sk["smithing"] - 0.002).abs() < 1e-6);
        assert_eq!(b.bag.len(), 2);
    }

    #[test]
    fn quality_follows_the_standing_and_the_blueprint() {
        let (c, r) = (Craft::of(RULES).unwrap(), rules());
        let rc = &c.recipes["copper_sword"];
        // mastery by the level (0: 5, 1: 8), the grade between
        assert_eq!((c.master_of(rc), c.master_of(&c.recipes["iron_helm"])), (5.0, 8.0));
        assert!((c.grade(rc, 2.5, 40.0) - (0.75 * 0.5 + 0.25 * 0.4)).abs() < 1e-12 && c.grade(rc, 9.0, 100.0) == 1.0 && c.grade(rc, 0.0, 0.0) == 0.0);
        assert_eq!((c.quality_roll(1.0, &mut Fixed(vec![1.0], 0)), c.quality_roll(0.0, &mut Fixed(vec![0.9], 0)), c.quality_roll(0.5, &mut Fixed(vec![0.5], 0))), (125.0, 35.0, 47.9));
        // a smith of level 2.5 with a blueprint of rating 40: the rating rises (0.1 < 0.42) by 0.05 + 0.5 x 0.15,
        // it succeeds (0.6 < 0.35 + 0.6 x 0.475), the quality is rolled (0.5), no blueprint turns up (0.9)
        let mut b = book(&r, &[("copper_bar", 4), ("oak_plank", 1)]);
        b.sk.insert("smithing".into(), 250.0);
        b.bag.push(Entry(9, "bp:copper_sword".into(), json!({"qr": 10})));
        b.bag.push(Entry(10, "bp:copper_sword".into(), json!({"qr": 40})));
        let m = c.craft(&r, &mut b, "copper_sword", None, &mut Fixed(vec![0.1, 0.5, 0.6, 0.5, 0.9], 0)).unwrap();
        let q = round(35.0 + 90.0 * 0.475 * 0.5f64.powf(1.8), 1);
        assert!(m.ok && m.q == Some(q) && m.qr == Some(40.13) && m.bp.is_none());
        assert_eq!(m.item, Some(Entry(2, "copper_sword".into(), json!({"q": q}))));
        assert_eq!((b.bag[2].2["qr"].as_f64(), b.bag[1].2["qr"].as_f64(), b.mat.is_empty()), (Some(40.13), Some(10.0), true));
        // the named blueprint is the one used; one of another recipe is refused
        b.mat.insert("copper_bar".into(), 4);
        b.mat.insert("oak_plank".into(), 1);
        assert_eq!(c.check(&r, &b, "copper_sword", Some(1)).unwrap_err(), "that is not its blueprint");
        let m = c.craft(&r, &mut b, "copper_sword", Some(9), &mut Fixed(vec![0.9, 0.1, 0.5, 0.9], 0)).unwrap();
        assert_eq!(m.qr, Some(10.0));
        // the thing does what its kind does, scaled: a sword of 6 to 10 at 50 % is 3 to 5 (times the damage profession's 0.85)
        let uid = m.item.unwrap().0;
        b.bag.iter_mut().find(|e| e.0 == uid).unwrap().2 = json!({"q": 50.0});
        r.equip(&mut b, uid).unwrap();
        let s = r.stats(&b);
        let mul = 0.85 + (0.05 * r.profs(&b)["sword_dmg"]).min(0.4);
        assert_eq!((s["dmg"][0].as_i64(), s["dmg"][1].as_i64()), (Some((3.0 * mul).round() as i64), Some((5.0 * mul).round() as i64)));
        b.bag.push(Entry(50, "iron_helm".into(), json!({"q": 120.0})));
        r.equip(&mut b, 50).unwrap();
        assert_eq!(r.stats(&b)["def"], 5);
    }

    #[test]
    fn a_blueprint_turns_up_now_and_then_and_is_needed_where_the_recipe_says() {
        let (c, r) = (Craft::of(RULES).unwrap(), rules());
        let mut b = book(&r, &[("copper_ore", 2)]);
        // success (0.2), the drop (0.03 < 0.04), of the own profession (0.5 < 0.75), the tier (levels 0 and 1 are
        // there: weights 45 and 20; 0.9 x 65 = 58.5 -> level 1), the one of that level (iron_helm)
        let m = c.craft(&r, &mut b, "copper_bar", None, &mut Fixed(vec![0.2, 0.03, 0.5, 0.9, 0.0], 0)).unwrap();
        assert_eq!(m.bp, Some(Entry(2, "bp:iron_helm".into(), json!({"qr": 0}))));
        assert_eq!(b.bag.last().unwrap().1, "bp:iron_helm");
        // it lets one make the helm, at the level it needs
        b.mat.insert("copper_bar".into(), 3);
        assert_eq!(c.check(&r, &b, "iron_helm", None).unwrap_err(), "it needs Smith level 1");
        b.sk.insert("smithing".into(), 100.0);
        assert!(c.check(&r, &b, "iron_helm", None).is_ok());
        // a blueprint is no thing to wear
        assert!(r.equip(&mut b, 2).is_err());
        // nothing is known to everybody: what once was (`known` in the data) needs its blueprint like any other
        b.mat.insert("oak_plank".into(), 2);
        assert!(c.recipes["oak_charm"].needs_blueprint());
        assert_eq!(c.craft(&r, &mut b, "oak_charm", None, &mut Fixed(vec![0.2, 1.0, 0.9], 0)).unwrap_err(), "you have no blueprint for it in your bag");
        assert_eq!(b.mat["oak_plank"], 2);
        b.bag.push(Entry(70, "bp:oak_charm".into(), json!({"qr": 100})));
        b.sk.remove("woodworking");
        let m = c.craft(&r, &mut b, "oak_charm", None, &mut Fixed(vec![0.9, 0.2, 1.0, 0.9], 0)).unwrap();
        assert_eq!((m.qr, m.q), (Some(100.0), Some(35.0 + 90.0 * 0.25)));
    }

    #[test]
    #[ignore]
    fn the_shipped_rules_load() {
        let Ok(content) = std::env::var("LWQ_CONTENT") else { return };
        let content = std::path::PathBuf::from(content);
        let (c, r) = (Craft::load(&content).expect("recipes.json"), Rules::load(&content).unwrap());
        assert!(c.recipes.len() > 20 && !c.salvage.found.is_empty());
        for (id, rc) in &c.recipes {
            assert!(c.stations.contains_key(&rc.station), "{id}: station");
            assert!(r.item(&rc.makes).is_some(), "{id}: makes");
            assert!(rc.needs.iter().all(|(m, _)| r.material(m) == Some(true)), "{id}: needs");
            assert!(!r.prof_name(&rc.prof).is_empty());
        }
        // what is made with a blueprint needs it: nothing is known to everybody
        assert!(c.recipes.values().any(|rc| rc.needs_blueprint()));
    }

    #[test]
    fn taking_apart_gives_half_back_and_found_things_what_the_table_says() {
        let (c, r) = (Craft::of(RULES).unwrap(), rules());
        let mut b = book(&r, &[]);
        b.bag.push(Entry(5, "copper_sword".into(), json!({"q": 80.0})));
        b.bag.push(Entry(6, "bp:copper_sword".into(), json!({"qr": 3})));
        assert_eq!((c.salvage_at(&r, &b, 5).as_deref(), c.salvage_at(&r, &b, 1).as_deref()), (Some("forge"), Some("forge")));
        r.equip(&mut b, 5).unwrap();
        assert_eq!(c.salvage(&r, &mut b, 5, &mut Fixed(vec![0.9], 0)).unwrap_err(), "take it off first");
        r.unequip(&mut b, "main").unwrap();
        // half of 4 bars and of 1 plank, at least one of each
        assert_eq!(c.salvage(&r, &mut b, 5, &mut Fixed(vec![0.9], 0)).unwrap().0, vec![("copper_bar".to_string(), 2), ("oak_plank".to_string(), 1)]);
        assert_eq!((b.mat["copper_bar"], b.mat["oak_plank"], b.sk.get("smithing")), (2, 1, None));
        // the starter sword no recipe makes: the table's oak log
        assert_eq!(c.salvage(&r, &mut b, 1, &mut Fixed(vec![0.9], 0)).unwrap().0, vec![("oak_log".to_string(), 1)]);
        // no rune is made, whatever a recipe says: they are taken from the mighty
        assert_eq!(c.check(&r, &b, "rune_heavy", None).err().as_deref(), Some("nobody can make a rune: they are taken from the mighty"));
        // a rune of rank 4 at the rune table: its glyph, its essence and one more for the rank, and (0.05 < 0.08) its blueprint
        b.bag.push(Entry(30, "rune_heavy".into(), json!({"rk": 4, "rx": 0})));
        assert_eq!(c.salvage_at(&r, &b, 30).as_deref(), Some("rune"));
        let (got, bp) = c.salvage(&r, &mut b, 30, &mut Fixed(vec![0.05], 0)).unwrap();
        assert_eq!(got, vec![("essence_might".to_string(), 3), ("glyph_strike".to_string(), 1)]);
        assert_eq!(bp.map(|e| e.1), Some("bp:rune_heavy".to_string()));
        // a blueprint is not taken apart; what is gone is gone
        assert_eq!(c.salvage(&r, &mut b, 6, &mut Fixed(vec![0.9], 0)).unwrap_err(), "nobody knows how it was made");
        assert_eq!(c.salvage(&r, &mut b, 5, &mut Fixed(vec![0.9], 0)).unwrap_err(), "it is not in your bag");
    }
}
