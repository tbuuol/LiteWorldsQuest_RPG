//! The player's book: what a player can do and owns. The house keeps it and decides everything about it; the client
//! shows it and asks (wear, unwear). The rules are data (content/core/rules: skills.json, items.json), carried over
//! from the old game (rpg.js): no classes, no levels; skills rise by doing; professions are weighted sums of skills
//! and attributes; an attribute is 10 + 1 per 25 points; 19 places to wear things.
//!
//! Clothes are things like any other (user, 2026-12-12): the kit's pieces (kit.json: wear) are items one puts on and
//! takes off, each bag entry with its own dye. What a figure is seen wearing follows what is worn, not the creator;
//! what the creator chose is what a new player starts in.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;

use crate::fight::{Dice, Rolls};

/// the places of the ability bar
pub const BAR: usize = 6;

pub struct Rules {
    items: Map<String, Value>,
    /// [place, kind, name]: 'ring1' takes a 'ring'
    slots: Vec<(String, String)>,
    attrs: Vec<String>,
    profs: Map<String, Value>,
    weapon: Value,
    fists: Value,
    /// the kit's places of each piece of clothing (two pieces that share one are not worn together) and undyed colours
    wear_places: Value,
    wear_undyed: Value,
    /// how doing teaches (skills.json: learn)
    pub learn: Learn,
    /// the dice of learning: their own, so what is learnt never shifts a fight's rolls
    luck: Mutex<Box<dyn Dice + Send>>,
}

/// The newest starter kit: a book that has an older one is given what it lacks of it, once (Rules::starter_kit).
/// 2 (2026-12-20): the torch.
pub const KIT: u32 = 2;

/// How doing teaches (user, 2026-12-12): not every deed gives something. With the chance `chance` x the effort
/// (at most 1) it does; then each skill and attribute of the deed gets a roll between `min` and `max`, times `mult`
/// (1; raised for testing or a skill event), times its weight in the deed (the heaviest: 1), and less the more of it
/// there is already.
#[derive(Deserialize, Clone, Debug)]
#[serde(default)]
pub struct Learn {
    pub chance: f64,
    pub min: f64,
    pub max: f64,
    pub mult: f64,
}

impl Default for Learn {
    fn default() -> Learn {
        Learn { chance: 0.3, min: 0.002, max: 0.1, mult: 1.0 }
    }
}

/// One thing in the bag: its number (unique in this book), what it is, and what is its own (c: its dye).
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq)]
pub struct Entry(pub u32, pub String, #[serde(default)] pub Value);

#[derive(Clone, Serialize, Deserialize, Default, Debug)]
pub struct Book {
    pub v: u32,
    /// skill points
    #[serde(default)]
    pub sk: BTreeMap<String, f64>,
    /// attribute points (25 make one)
    #[serde(default)]
    pub at: BTreeMap<String, f64>,
    #[serde(default)]
    pub bag: Vec<Entry>,
    /// materials: counted, not worn
    #[serde(default)]
    pub mat: BTreeMap<String, u32>,
    /// what is worn: place -> the bag entry's number
    #[serde(default)]
    pub eq: BTreeMap<String, u32>,
    /// the next entry's number
    #[serde(default)]
    pub n: u32,
    /// the clothes of the creator were made things (once)
    #[serde(default)]
    pub dressed: bool,
    /// the codex: kind of creature -> [killed, rewards taken] (world/wild.rs)
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub cx: BTreeMap<String, [u32; 2]>,
    /// the quests: quest -> how it stands (quests.rs)
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub q: BTreeMap<String, crate::quests::Standing>,
    /// the guild's daily orders: the day they are of, and how each taken one stands (quests.rs)
    #[serde(default, skip_serializing_if = "crate::quests::DailyBook::is_empty")]
    pub dq: crate::quests::DailyBook,
    /// the ability bar: its places, each a rune of the bag (its entry's number) or none (world/spells.rs)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bar: Vec<Option<u32>>,
    /// the starter kit it was given (0: one from before there were kits)
    #[serde(default)]
    pub kit: u32,
}

fn read(f: &Path) -> Result<Value, String> {
    let s = std::fs::read_to_string(f).map_err(|e| format!("{}: {e}", f.display()))?;
    serde_json::from_str(&s).map_err(|e| format!("{}: {e}", f.display()))
}

fn strs(v: &Value) -> Vec<&str> {
    v.as_array().into_iter().flatten().filter_map(|x| x.as_str()).collect()
}

impl Rules {
    pub fn load(content: &Path) -> Result<Rules, String> {
        let skills = read(&content.join("core/rules/skills.json"))?;
        let items = read(&content.join("core/rules/items.json"))?;
        let kit = read(&content.join("core/people/kit/kit.json"))?;
        Rules::of(&skills, &items, &kit)
    }

    pub fn of(skills: &Value, items: &Value, kit: &Value) -> Result<Rules, String> {
        let slots: Vec<(String, String)> = skills["slots"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|s| Some((s.get(0)?.as_str()?.to_string(), s.get(1)?.as_str()?.to_string())))
            .collect();
        let r = Rules {
            items: items.as_object().cloned().ok_or("rules: items.json is no table")?,
            slots,
            attrs: skills["attrs"].as_object().map(|a| a.keys().cloned().collect()).unwrap_or_default(),
            profs: skills["profs"].as_object().cloned().unwrap_or_default(),
            weapon: skills["weapon"].clone(),
            fists: skills["fists"].clone(),
            wear_places: kit["wearPlaces"].clone(),
            wear_undyed: kit["wearUndyed"].clone(),
            learn: match skills.get("learn") {
                Some(l) => serde_json::from_value(l.clone()).map_err(|e| format!("rules: skills.json: learn: {e}"))?,
                None => Learn::default(),
            },
            luck: Mutex::new(Box::new(Rolls::new())),
        };
        if !(r.learn.chance >= 0.0 && r.learn.min >= 0.0 && r.learn.min <= r.learn.max && r.learn.mult >= 0.0) {
            return Err("rules: skills.json: learn: chance, min <= max and mult must not be less than 0".into());
        }
        // every thing to wear names a kind some place takes (a hand's thing: 'main' or 'off')
        for (id, it) in &r.items {
            if let Some(kind) = it["slot"].as_str() {
                if !r.slots.iter().any(|s| s.1 == kind) {
                    return Err(format!("rules: {id}: no place takes '{kind}'"));
                }
            }
        }
        Ok(r)
    }

    /// A new player's book: the starter things in the bag (a weapon waits there: fists first).
    pub fn fresh(&self) -> Book {
        let mut b = Book { v: 1, n: 1, kit: KIT, ..Book::default() };
        for (id, it) in &self.items {
            if it["starter"] == true {
                let uid = b.n;
                b.n += 1;
                b.bag.push(Entry(uid, id.clone(), Value::Null));
                if let Some(kind) = it["slot"].as_str().filter(|k| *k != "main") {
                    if let Some(s) = self.slots.iter().find(|s| s.1 == kind) {
                        b.eq.insert(s.0.clone(), uid);
                    }
                }
            }
        }
        b
    }

    /// A book with an older starter kit is given what it lacks of the newest: every starter thing it has none of,
    /// into the bag; a thing that is not for the main hand is put on too where its place is free (as a new book has
    /// it: the torch in the off hand). Whether anything was given.
    pub fn starter_kit(&self, b: &mut Book) -> bool {
        if b.kit >= KIT {
            return false;
        }
        b.kit = KIT;
        b.n = b.n.max(1);
        let mut any = false;
        for (id, it) in &self.items {
            if it["starter"] == true && !b.bag.iter().any(|e| e.1 == *id) {
                let uid = b.n;
                b.bag.push(Entry(uid, id.clone(), Value::Null));
                b.n += 1;
                any = true;
                if let Some(kind) = it["slot"].as_str().filter(|k| *k != "main") {
                    if let Some(s) = self.slots.iter().find(|s| s.1 == kind && !b.eq.contains_key(&s.0)) {
                        b.eq.insert(s.0.clone(), uid);
                    }
                }
            }
        }
        any
    }

    /// Whether a hand holds this tool: a thing whose `tool` (or else whose model) it is.
    pub fn has_tool(&self, b: &Book, tool: &str) -> bool {
        ["main", "off"].iter().any(|h| b.eq.get(*h).and_then(|u| self.entry(b, *u)).is_some_and(|(_, it)| it["tool"] == tool || it["model"] == tool))
    }

    /// Whether the off hand holds a shield.
    pub fn shield(&self, b: &Book) -> bool {
        b.eq.get("off").and_then(|u| self.entry(b, *u)).is_some_and(|(_, it)| it["model"] == "shield")
    }

    /// (tests) the dice of learning
    #[cfg(test)]
    pub fn set_luck(&self, rolls: Vec<f64>) {
        *self.luck.lock().unwrap() = Box::new(crate::fight::Fixed(rolls, 0));
    }

    /// Once: the clothes a look names (the creator's choice, or what an earlier player wore) become things, worn.
    pub fn dress(&self, b: &mut Book, wear: &Value) {
        if b.dressed {
            return;
        }
        b.dressed = true;
        let Some(wear) = wear.as_object() else { return };
        for (piece, colour) in wear {
            let id = format!("cloth_{piece}");
            let Some(kind) = self.items.get(&id).and_then(|it| it["slot"].as_str()) else { continue };
            let Some(place) = self.slots.iter().find(|s| s.1 == kind).map(|s| s.0.clone()) else { continue };
            let uid = b.n;
            b.n += 1;
            b.bag.push(Entry(uid, id, json!({"c": colour})));
            b.eq.entry(place).or_insert(uid);
        }
    }

    fn entry<'a>(&'a self, b: &'a Book, uid: u32) -> Option<(&'a Entry, &'a Value)> {
        let e = b.bag.iter().find(|e| e.0 == uid)?;
        Some((e, self.items.get(&e.1)?))
    }

    fn points(&self, b: &Book, k: &str) -> f64 {
        *(if self.attrs.iter().any(|a| a == k) { b.at.get(k) } else { b.sk.get(k) }).unwrap_or(&0.0)
    }

    /// The professions' levels: each a weighted sum of skill and attribute points, a hundredth of it.
    pub fn profs(&self, b: &Book) -> BTreeMap<String, f64> {
        self.profs
            .iter()
            .map(|(k, p)| {
                let s: f64 = p["w"].as_object().into_iter().flatten().map(|(x, w)| w.as_f64().unwrap_or(0.0) * self.points(b, x)).sum();
                (k.clone(), s / 100.0)
            })
            .collect()
    }

    /// The attributes as they stand: 10, one more per 25 points, and what the worn things add.
    pub fn attrs(&self, b: &Book) -> BTreeMap<String, i64> {
        let mut at: BTreeMap<String, i64> = self.attrs.iter().map(|k| (k.clone(), 10 + (self.points(b, k) / 25.0).floor() as i64)).collect();
        for uid in b.eq.values() {
            if let Some((_, it)) = self.entry(b, *uid) {
                for (k, v) in it["at"].as_object().into_iter().flatten() {
                    if let Some(a) = at.get_mut(k) {
                        *a += v.as_i64().unwrap_or(0);
                    }
                }
            }
        }
        at
    }

    /// What the book makes of its owner in a fight (the old game's numbers, unchanged).
    pub fn stats(&self, b: &Book) -> Value {
        self.stats_hand(b, "main")
    }

    /// The same for a blow of one hand: 'main', 'off', or what holds nothing ('fist'): what that hand holds strikes,
    /// a hand without a weapon with the fist.
    pub fn stats_hand(&self, b: &Book, hand: &str) -> Value {
        let at = self.attrs(b);
        let a = |k: &str| *at.get(k).unwrap_or(&10) as f64;
        let p = self.profs(b);
        let pr = |k: &str| *p.get(k).unwrap_or(&0.0);
        // a made thing does what its kind does, scaled by its quality (the entry's q, per cent; at least 1)
        let scaled = |v: f64, e: &Entry| match e.2["q"].as_f64() {
            Some(q) => (v * q / 100.0).round().max(1.0),
            None => v,
        };
        let def: i64 = b
            .eq
            .values()
            .filter_map(|u| self.entry(b, *u))
            .map(|(e, it)| it["def"].as_f64().filter(|d| *d != 0.0).map(|d| scaled(d, e) as i64).unwrap_or(0))
            .sum();
        let main = b.eq.get(hand).and_then(|u| self.entry(b, *u)).filter(|(_, it)| it["dmg"].is_array());
        let w = main.map(|(_, it)| it).unwrap_or(&self.fists);
        let base = |i: usize| {
            let v = w["dmg"][i].as_f64().unwrap_or(1.0);
            main.map(|(e, _)| scaled(v, e)).unwrap_or(v)
        };
        let skill = w["skill"].as_str().filter(|s| self.weapon[*s].is_array()).unwrap_or("unarmed");
        let (hit_prof, dmg_prof) = (self.weapon[skill][0].as_str().unwrap_or(""), self.weapon[skill][1].as_str().unwrap_or(""));
        let mul = 0.85 + (0.05 * pr(dmg_prof)).min(0.4);
        let dmg = |i: usize| ((base(i) * mul).round() as i64).max(1);
        let sk = |k: &str| *b.sk.get(k).unwrap_or(&0.0);
        json!({
            "hp": 90 + (a("sta") as i64 - 10) * 5 + (sk("toughness") / 20.0).floor() as i64 + (sk("anatomy") / 40.0).floor() as i64,
            "def": def + pr("defender").floor() as i64,
            "dmg": [dmg(0), dmg(1)],
            "bonus": ((a("str") - 10.0) / 3.0).floor() as i64,
            "hit": (0.68 + 0.03 * pr(hit_prof) + (a("dex") - 10.0) * 0.005).clamp(0.5, 0.95),
            "evade": (0.03 + 0.012 * pr("evader") + (a("dex") - 10.0) * 0.004).clamp(0.0, 0.35),
            "skill": skill, "weapon": w["name"], "hitProf": hit_prof, "dmgProf": dmg_prof, "attrs": at, "prof": p,
        })
    }

    /// Learning by doing (Learn): by chance, the likelier the harder the deed is for the doer (the effort, at most 1).
    /// Then each of the deed's skills and attributes gets its roll, by its weight among them, worth less the more of
    /// it there is (800 points: half). Whether anything was learnt.
    pub fn learn(&self, b: &mut Book, gains: &[(&str, f64)], effort: f64) -> bool {
        let c = &self.learn;
        let top = gains.iter().map(|g| g.1).fold(0.0, f64::max);
        let mut dice = self.luck.lock().unwrap_or_else(|e| e.into_inner());
        if !(top > 0.0) || dice.roll() >= c.chance * effort.min(1.0) {
            return false;
        }
        for (k, g) in gains {
            let shelf = if self.attrs.iter().any(|a| a == k) { &mut b.at } else { &mut b.sk };
            let have = shelf.get(*k).copied().unwrap_or(0.0);
            let got = (c.min + dice.roll() * (c.max - c.min)) * c.mult * (g / top).max(0.0);
            shelf.insert(k.to_string(), ((have + got / (1.0 + have / 800.0)) * 1e6).round() / 1e6);
        }
        true
    }

    /// A thing of the rules by its name (items.json), a profession's name.
    pub fn item(&self, id: &str) -> Option<&Value> {
        self.items.get(id)
    }
    pub fn prof_name(&self, k: &str) -> String {
        self.profs.get(k).and_then(|p| p["name"].as_str()).unwrap_or(k).to_string()
    }

    /// Points given outright (a codex reward): added as they are.
    pub fn add_points(&self, b: &mut Book, k: &str, pts: f64) {
        let shelf = if self.attrs.iter().any(|a| a == k) { &mut b.at } else { &mut b.sk };
        let have = shelf.get(k).copied().unwrap_or(0.0);
        shelf.insert(k.to_string(), ((have + pts) * 1000.0).round() / 1000.0);
    }

    /// The most hit points the book's owner has.
    /// is this a material (counted, not worn)? None: no such thing
    pub fn material(&self, id: &str) -> Option<bool> {
        self.items.get(id).map(|it| it["material"] == true)
    }

    pub fn max_hp(&self, b: &Book) -> i64 {
        self.stats(b)["hp"].as_i64().unwrap_or(90)
    }

    /// What a thing needs that its owner has not (profession levels, attribute values); empty: it may be worn.
    pub fn unmet(&self, b: &Book, it: &Value) -> Vec<String> {
        let (p, at) = (self.profs(b), self.attrs(b));
        let mut out = Vec::new();
        for (k, need) in it["req"].as_object().into_iter().flatten() {
            let need = need.as_f64().unwrap_or(0.0);
            let have = if self.profs.contains_key(k) { *p.get(k).unwrap_or(&0.0) } else { *at.get(k).unwrap_or(&0) as f64 };
            if have < need {
                let name = self.profs.get(k).and_then(|x| x["name"].as_str()).map(|n| format!("{n} level")).unwrap_or(k.clone());
                out.push(format!("{name} {need}"));
            }
        }
        out
    }

    fn places_of(&self, it: &Value) -> Vec<&str> {
        it["wear"].as_str().map(|piece| strs(&self.wear_places[piece])).unwrap_or_default()
    }

    /// Put a thing of the bag on. A weapon fits either hand, a ring any ring's place: the first free one, else the
    /// first. A piece of clothing that cannot be worn with another one worn (the kit's places: tunic over shirt,
    /// skirt over robe) takes that one off. The place it went to, or why not.
    pub fn equip(&self, b: &mut Book, uid: u32) -> Result<String, String> {
        let (_, it) = self.entry(b, uid).ok_or("that is not in the bag")?;
        let kind = it["slot"].as_str().ok_or("that is not something to wear")?;
        let unmet = self.unmet(b, it);
        if !unmet.is_empty() {
            return Err(format!("needs {}", unmet.join(", ")));
        }
        let fits: Vec<String> = if kind == "main" {
            vec!["main".into(), "off".into()]
        } else {
            self.slots.iter().filter(|s| s.1 == kind).map(|s| s.0.clone()).collect()
        };
        let places: Vec<String> = self.places_of(it).iter().map(|s| s.to_string()).collect();
        b.eq.retain(|_, u| *u != uid);
        let place = fits.iter().find(|s| !b.eq.contains_key(*s)).or(fits.first()).cloned().ok_or("no place for it")?;
        let clash: Vec<String> = b
            .eq
            .iter()
            .filter(|(s, u)| **s != place && self.entry(b, **u).is_some_and(|(_, o)| self.places_of(o).iter().any(|x| places.iter().any(|y| y == x))))
            .map(|(s, _)| s.clone())
            .collect();
        for s in clash {
            b.eq.remove(&s);
        }
        b.eq.insert(place.clone(), uid);
        Ok(place)
    }

    /// Take off what is worn at a place (it stays in the bag).
    pub fn unequip(&self, b: &mut Book, place: &str) -> Result<(), String> {
        b.eq.remove(place).map(|_| ()).ok_or("nothing there".into())
    }

    /// What the figure is seen wearing: the kit's pieces of the worn things, each in its dye.
    pub fn wear(&self, b: &Book) -> Map<String, Value> {
        let mut out = Map::new();
        for uid in b.eq.values() {
            let Some((e, it)) = self.entry(b, *uid) else { continue };
            let Some(piece) = it["wear"].as_str() else { continue };
            let colour = [&e.2["c"], &it["color"], &self.wear_undyed[piece]].into_iter().find(|c| c.is_string()).cloned();
            if let Some(c) = colour {
                out.insert(piece.to_string(), c);
            }
        }
        out
    }

    /// What is seen in the hands: {main, off}, each {model, look} or null.
    pub fn hold(&self, b: &Book) -> Value {
        let hand = |place: &str| match b.eq.get(place).and_then(|u| self.entry(b, *u)) {
            Some((_, it)) if it["model"].is_string() => json!({"model": it["model"], "look": it["look"]}),
            _ => Value::Null,
        };
        json!({"main": hand("main"), "off": hand("off")})
    }

    /// The book as its owner is told it.
    pub fn view(&self, b: &Book) -> Value {
        // (the bar always with its six places; a rune that left the bag is not on it)
        let bar: Vec<Option<u32>> = (0..BAR).map(|i| b.bar.get(i).copied().flatten().filter(|u| b.bag.iter().any(|e| e.0 == *u))).collect();
        json!({"sk": b.sk, "at": b.at, "bag": b.bag, "mat": b.mat, "eq": b.eq, "cx": b.cx, "q": b.q, "dq": b.dq, "bar": bar, "stats": self.stats(b)})
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub fn rules() -> Rules {
        let skills = json!({
            "slots": [["head", "head", "Head"], ["chest", "chest", "Chest"], ["legs", "legs", "Legs"], ["feet", "feet", "Boots"], ["main", "main", "Main hand"],
                      ["off", "off", "Off hand"], ["ring1", "ring", "Ring"], ["ring2", "ring", "Ring"]],
            "attrs": {"str": "Strength", "sta": "Stamina", "dex": "Agility", "int": "Intelligence"},
            "profs": {"sword_hit": {"name": "Swordsman (hit)", "w": {"sword": 0.45, "melee": 0.25, "dex": 0.2, "evade": 0.1}},
                      "sword_dmg": {"name": "Swordsman (damage)", "w": {"sword": 0.4, "anatomy": 0.35, "str": 0.25}},
                      "unarmed_hit": {"name": "Brawler (hit)", "w": {"unarmed": 0.5}}, "unarmed_dmg": {"name": "Brawler (damage)", "w": {"unarmed": 0.5}},
                      "defender": {"name": "Defender", "w": {"toughness": 0.5}}, "evader": {"name": "Evader", "w": {"evade": 0.6}},
                      "herbalist": {"name": "Herbalist", "w": {"herbalism": 1.0}}},
            "weapon": {"sword": ["sword_hit", "sword_dmg"], "unarmed": ["unarmed_hit", "unarmed_dmg"]},
            "fists": {"name": "Fists", "skill": "unarmed", "model": "fists", "dmg": [2, 4]},
        });
        let items = json!({
            "training_sword": {"name": "Training Sword", "slot": "main", "skill": "sword", "model": "sword", "dmg": [4, 8], "starter": true, "look": "#b8bfc8"},
            "rusty_sword": {"name": "Rusty Sword", "slot": "main", "skill": "sword", "model": "sword", "dmg": [6, 11], "req": {"sword_hit": 1}},
            "oak_shield": {"name": "Oak Shield", "slot": "off", "model": "shield", "def": 4},
            "old_hatchet": {"name": "Old Hatchet", "slot": "main", "skill": "sword", "model": "axe", "tool": "axe", "dmg": [1, 2]},
            "bone_pick": {"name": "Bone Pick", "slot": "main", "model": "pick"},
            "wild_herb": {"name": "Wild Herb", "material": true},
            "rune_heavy": {"name": "Rune of the Heavy Blow", "rune": "heavy"}, "rune_cleave": {"name": "Rune of Cleaving", "rune": "cleave"},
            "rune_bash": {"name": "Rune of the Shield Bash", "rune": "bash"}, "rune_venom": {"name": "Rune of Venom", "rune": "venom"},
            "rune_battlecry": {"name": "Rune of the Battle Cry", "rune": "battlecry"}, "rune_salve": {"name": "Rune of the Salve", "rune": "salve"},
            "rune_taunt": {"name": "Rune of Taunting", "rune": "taunt"},
            "copper_ring": {"name": "Copper Ring", "slot": "ring", "at": {"str": 1}},
            "scrap_iron": {"name": "Scrap Iron", "material": true},
            "leather_boots": {"name": "Leather Boots", "slot": "feet", "def": 2, "wear": "boots", "color": "#6a4a30"},
            "cloth_shirt": {"name": "Shirt", "slot": "chest", "wear": "shirt", "dyed": true},
            "cloth_tunic": {"name": "Tunic", "slot": "chest", "wear": "tunic", "dyed": true},
            "cloth_robe": {"name": "Robe", "slot": "chest", "wear": "robe", "dyed": true},
            "cloth_pants": {"name": "Trousers", "slot": "legs", "wear": "pants", "dyed": true},
            "cloth_skirt": {"name": "Skirt", "slot": "legs", "wear": "skirt", "dyed": true},
            "cloth_boots": {"name": "Boots", "slot": "feet", "wear": "boots", "dyed": true},
        });
        let kit = json!({
            "wearPlaces": {"shirt": ["torso"], "tunic": ["torso", "over"], "robe": ["torso", "over"], "pants": ["legs"], "skirt": ["legs", "over"], "boots": ["feet"]},
            "wearUndyed": {"boots": "#6a4a30", "robe": "#4a3020", "skirt": "#5a7a3a", "shirt": "#b8a888", "tunic": "#6f747a", "pants": "#7a5a3c"},
        });
        let r = Rules::of(&skills, &items, &kit).unwrap();
        // (the dice of learning in tests: every deed teaches, the least there is)
        r.set_luck(vec![0.0]);
        r
    }

    fn give(b: &mut Book, id: &str) -> u32 {
        b.n += 1;
        b.bag.push(Entry(b.n - 1, id.into(), Value::Null));
        b.n - 1
    }

    #[test]
    fn a_new_book_has_the_sword_in_the_bag_and_fists_in_hand() {
        let r = rules();
        let b = r.fresh();
        assert_eq!(b.bag, vec![Entry(1, "training_sword".into(), Value::Null)]);
        assert!(b.eq.is_empty());
        let s = r.stats(&b);
        assert_eq!((s["hp"].as_i64(), s["weapon"].as_str(), s["dmg"][0].as_i64(), s["dmg"][1].as_i64()), (Some(90), Some("Fists"), Some(2), Some(3)));
        assert!((s["hit"].as_f64().unwrap() - 0.68).abs() < 1e-9 && (s["evade"].as_f64().unwrap() - 0.03).abs() < 1e-9);
    }

    #[test]
    fn an_old_book_is_given_the_starter_kit_once() {
        let r = rules();
        // one from before there were kits, its sword long gone: the starter things it lacks, in the bag, not worn
        let mut b: Book = serde_json::from_value(json!({"v": 1, "n": 7, "bag": [[3, "copper_ring", null]], "eq": {"ring1": 3}})).unwrap();
        assert_eq!(b.kit, 0);
        assert!(r.starter_kit(&mut b));
        assert_eq!((b.bag.len(), &b.bag[1], b.n, b.kit, b.eq.len()), (2, &Entry(7, "training_sword".into(), Value::Null), 8, KIT, 1));
        // once: thrown away after that, it stays away; a new book has it all from the start
        b.bag.pop();
        assert!(!r.starter_kit(&mut b) && b.bag.len() == 1);
        let mut new = r.fresh();
        assert!(new.kit == KIT && !r.starter_kit(&mut new) && new.bag.len() == 1);
        // one that still has its starter things gets none twice
        let mut old = r.fresh();
        old.kit = 0;
        assert!(!r.starter_kit(&mut old) && old.bag.len() == 1 && old.kit == KIT);
    }

    #[test]
    fn a_starter_thing_for_the_off_hand_is_put_on_where_the_hand_is_free() {
        // (as the torch: given to an old book it is held at once; a hand that holds something keeps it, the torch waits in the bag)
        let mut r = rules();
        r.items.get_mut("oak_shield").unwrap()["starter"] = json!(true);
        let mut free: Book = serde_json::from_value(json!({"v": 1, "n": 3, "bag": [], "eq": {}})).unwrap();
        assert!(r.starter_kit(&mut free));
        let shield = free.bag.iter().find(|e| e.1 == "oak_shield").unwrap().0;
        assert_eq!(free.eq.get("off"), Some(&shield));
        assert!(!free.eq.contains_key("main"));
        let mut full: Book = serde_json::from_value(json!({"v": 1, "n": 3, "bag": [[2, "rusty_sword", null]], "eq": {"off": 2}})).unwrap();
        assert!(r.starter_kit(&mut full));
        assert_eq!(full.eq.get("off"), Some(&2));
        // a new book holds it from the start
        assert!(r.fresh().eq.contains_key("off"));
    }

    #[test]
    fn the_creators_clothes_become_things_once() {
        let r = rules();
        let mut b = r.fresh();
        r.dress(&mut b, &json!({"tunic": "#8a2a22", "pants": "#7a5a3c", "boots": "#6a4a30"}));
        assert_eq!(b.bag.len(), 4);
        assert_eq!(Value::Object(r.wear(&b)), json!({"tunic": "#8a2a22", "pants": "#7a5a3c", "boots": "#6a4a30"}));
        // a second look changes nothing: the clothes are things now
        r.dress(&mut b, &json!({"robe": "#4a3020"}));
        assert_eq!(b.bag.len(), 4);
        // taken off, it is not seen, and still in the bag
        r.unequip(&mut b, "chest").unwrap();
        assert_eq!(Value::Object(r.wear(&b)), json!({"pants": "#7a5a3c", "boots": "#6a4a30"}));
        assert_eq!(b.bag.len(), 4);
        assert!(r.unequip(&mut b, "chest").is_err());
    }

    #[test]
    fn trousers_stay_on_under_a_robe_but_a_skirt_does_not() {
        let r = rules();
        let mut b = r.fresh();
        r.dress(&mut b, &json!({"tunic": "#8a2a22", "pants": "#7a5a3c"}));
        let robe = give(&mut b, "cloth_robe");
        assert_eq!(r.equip(&mut b, robe).unwrap(), "chest");
        let w = r.wear(&b);
        assert!(w.contains_key("robe") && w.contains_key("pants") && !w.contains_key("tunic"));
        // a skirt goes over, as the robe does: the robe comes off (the kit cannot show both)
        let skirt = give(&mut b, "cloth_skirt");
        assert_eq!(r.equip(&mut b, skirt).unwrap(), "legs");
        let w = r.wear(&b);
        assert!(w.contains_key("skirt") && !w.contains_key("robe") && !w.contains_key("pants"));
        // an item's own colour, where the entry has none
        let boots = give(&mut b, "leather_boots");
        r.equip(&mut b, boots).unwrap();
        assert_eq!(r.wear(&b)["boots"], "#6a4a30");
    }

    #[test]
    fn hands_rings_and_what_a_thing_needs() {
        let r = rules();
        let mut b = r.fresh();
        assert_eq!(r.equip(&mut b, 1).unwrap(), "main");
        assert_eq!(r.hold(&b), json!({"main": {"model": "sword", "look": "#b8bfc8"}, "off": null}));
        let s = r.stats(&b);
        assert_eq!((s["weapon"].as_str(), s["dmg"][0].as_i64(), s["dmg"][1].as_i64()), (Some("Training Sword"), Some(3), Some(7)));
        // a second weapon goes to the other hand; a shield takes that hand then
        let rusty = give(&mut b, "rusty_sword");
        assert!(r.equip(&mut b, rusty).unwrap_err().contains("Swordsman (hit) level 1"));
        b.sk.insert("sword".into(), 250.0);
        assert_eq!(r.equip(&mut b, rusty).unwrap(), "off");
        let shield = give(&mut b, "oak_shield");
        assert_eq!(r.equip(&mut b, shield).unwrap(), "off");
        assert_eq!(r.stats(&b)["def"], 4);
        // two rings: two places; a third takes the first; each adds its attribute
        let (r1, r2, r3) = (give(&mut b, "copper_ring"), give(&mut b, "copper_ring"), give(&mut b, "copper_ring"));
        assert_eq!((r.equip(&mut b, r1).unwrap(), r.equip(&mut b, r2).unwrap(), r.equip(&mut b, r3).unwrap()), ("ring1".into(), "ring2".into(), "ring1".into()));
        assert_eq!(r.attrs(&b)["str"], 12);
        // what is no thing to wear, and what is not there
        let iron = give(&mut b, "scrap_iron");
        assert!(r.equip(&mut b, iron).is_err() && r.equip(&mut b, 999).is_err());
        // a tool in either hand counts; a shield in the other hand is known
        assert!(!r.has_tool(&b, "axe") && r.shield(&b));
        let (hatchet, pick) = (give(&mut b, "old_hatchet"), give(&mut b, "bone_pick"));
        r.equip(&mut b, hatchet).unwrap();
        assert!(r.has_tool(&b, "axe") && !r.has_tool(&b, "pick") && b.eq["main"] == hatchet);
        b.eq.insert("off".into(), pick);
        assert!(r.has_tool(&b, "pick") && !r.shield(&b));
        // each hand strikes with what it holds; what is no weapon, and a shield's blow, is a fist's
        b.eq.insert("off".into(), rusty);
        assert_eq!((r.stats_hand(&b, "off")["weapon"].as_str(), r.stats_hand(&b, "main")["weapon"].as_str(), r.stats_hand(&b, "fist")["weapon"].as_str()), (Some("Rusty Sword"), Some("Old Hatchet"), Some("Fists")));
        b.eq.insert("off".into(), shield);
        assert_eq!(r.stats_hand(&b, "off")["weapon"], "Fists");
        // a book is kept and read back as it was
        let back: Book = serde_json::from_str(&serde_json::to_string(&b).unwrap()).unwrap();
        assert_eq!((back.bag, back.eq), (b.bag.clone(), b.eq.clone()));
    }
}
