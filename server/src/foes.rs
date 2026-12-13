//! Who fights at the gate, as data (content/core/rules/foes.json): what a raider and a guard can do, and how raids
//! come. The numbers are the old game's (combat.js BASE and the place's defense block); the fight itself is
//! world/gate.rs.

use serde::Deserialize;
use serde_json::Value;
use std::path::Path;

fn one() -> f64 {
    1.0
}
fn one32() -> f32 {
    1.0
}
fn six() -> f32 {
    6.0
}
fn half() -> f32 {
    0.5
}
fn eight() -> f32 {
    8.0
}
fn twelve() -> f32 {
    12.0
}
fn eight_of() -> usize {
    8
}
fn night() -> [f32; 2] {
    [20.0, 6.0]
}
fn unarmed() -> String {
    "unarmed".into()
}

/// what one kind of fighter can do
#[derive(Deserialize, Clone)]
pub struct Kind {
    #[serde(default)]
    pub name: String,
    pub hp: f32,
    /// armour: taken off every blow a player lands on it
    #[serde(default)]
    pub def: i64,
    /// a blow's roll, lowest to highest
    pub dmg: [i64; 2],
    /// the share of its blows that land (1: every one, as in the old game)
    #[serde(default = "one")]
    pub hit: f64,
    /// the share of a player's landed blows it dodges
    #[serde(default)]
    pub evade: f64,
    /// metres a second
    pub speed: f32,
    /// seconds between its blows
    pub swing: f32,
    /// how far its blow reaches (metres)
    pub reach: f32,
    /// how hard it is: what a blow on it, or its blow, teaches goes by it
    #[serde(default)]
    pub level: f64,
    /// the kind of its weapon (which swing is shown)
    #[serde(default = "unarmed")]
    pub skill: String,
    /// what it holds while it fights ({main, off}, as a player's `hold`)
    #[serde(default)]
    pub hold: Value,
    /// what each one may hold instead: one of these by chance ({main, off}, and where the weapon's kind is not the
    /// kind's own its `skill`: which swing is shown); none: `hold`
    #[serde(default)]
    pub holds: Vec<Value>,
    /// what it may wear: one list of {piece, color} per variant, one of them by chance
    #[serde(default)]
    pub wear: Vec<Value>,
    /// what it leaves: [thing, chance]
    #[serde(default)]
    pub loot: Vec<(String, f64)>,
    /// (a guard) seconds it lies before it gets up again
    #[serde(default = "six")]
    pub rise: f32,
    /// (a guard) the share of its hit points it gets up with
    #[serde(default = "half", rename = "riseHp")]
    pub rise_hp: f32,
    /// (a guard) it goes for raiders within this of where it stood when the fight took it (metres)
    #[serde(default = "eight")]
    pub leash: f32,
    /// (a kind stationed at a place) one of the mighty: it leaves runes
    #[serde(default)]
    pub boss: bool,
    /// (a boss) the runes it may leave: [the rune's thing, chance], each rolled for itself; they come at rank 1
    #[serde(default)]
    pub runes: Vec<(String, f64)>,
    /// (a kind stationed at a place) it goes for a player this near (metres)
    #[serde(default = "twelve")]
    pub aggro: f32,
    /// (a kind stationed at a place) what the client draws it as, where it is no person of the kit
    #[serde(default)]
    pub model: Value,
}

/// how raids come: only between the hours hours[0] and hours[1] of the game's day (the night: 20 to 6); the first
/// `first` seconds after someone is near, then after a pause between every[0] and every[1] seconds, each of size[0]
/// to size[1] raiders. Who is there when the hours end fights on. (`night`: once a factor on the pause; not used.)
#[derive(Deserialize, Clone)]
pub struct Raid {
    pub first: f32,
    pub every: [f32; 2],
    #[serde(default = "one32")]
    #[allow(dead_code)]
    pub night: f32,
    pub size: [u32; 2],
    #[serde(default = "night")]
    pub hours: [f32; 2],
    /// the most raiders alive at once: a new wave only fills up to it
    #[serde(default = "eight_of")]
    pub max: usize,
}

#[derive(Deserialize, Clone)]
pub struct Foes {
    pub raider: Kind,
    pub guard: Kind,
    pub raid: Raid,
    /// the kinds stationed at places (a place file's "foes" name them): a raider's fields, and name, boss, runes
    #[serde(default)]
    pub kinds: std::collections::BTreeMap<String, Kind>,
}

impl Raid {
    /// whether raids come at this hour (hours[0] after hours[1]: over midnight)
    pub fn at(&self, hour: f32) -> bool {
        let [a, b] = self.hours;
        if a <= b {
            hour >= a && hour < b
        } else {
            hour >= a || hour < b
        }
    }
}

impl Foes {
    /// The rules, or none (the house runs without raids then, and says so once).
    pub fn load(content: &Path) -> Option<Foes> {
        let f = content.join("core/rules/foes.json");
        let r = std::fs::read_to_string(&f).map_err(|e| e.to_string()).and_then(|s| Foes::of(&s));
        match r {
            Ok(x) => Some(x),
            Err(e) => {
                eprintln!("lwq-house: {}: {e}: no raids", f.display());
                None
            }
        }
    }

    pub fn of(s: &str) -> Result<Foes, String> {
        let f: Foes = serde_json::from_str(s).map_err(|e| e.to_string())?;
        for (what, k) in [("raider", &f.raider), ("guard", &f.guard)].into_iter().chain(f.kinds.iter().map(|(id, k)| (id.as_str(), k))) {
            if !(k.hp > 0.0 && k.speed > 0.0 && k.swing > 0.0 && k.reach > 0.0 && k.dmg[0] <= k.dmg[1]) {
                return Err(format!("{what}: hp, speed, swing and reach must be more than 0, dmg lowest first"));
            }
        }
        if !(f.raid.every[0] > 0.0 && f.raid.every[0] <= f.raid.every[1] && f.raid.size[0] <= f.raid.size[1] && f.raid.night > 0.0) {
            return Err("raid: every and size lowest first, pauses more than 0".into());
        }
        Ok(f)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_that_make_no_sense_are_none() {
        assert!(Foes::of("{}").is_err());
        let ok = r#"{"raider": {"hp": 34, "dmg": [5, 7], "speed": 2.3, "swing": 1.45, "reach": 1.4},
                     "guard": {"hp": 140, "dmg": [15, 18], "speed": 3.2, "swing": 1, "reach": 1.7},
                     "raid": {"first": 5, "every": [5, 9], "size": [1, 3]}}"#;
        let f = Foes::of(ok).unwrap();
        // what a file leaves out: every blow lands, nothing is dodged, a guard rises after 6 s with half, goes 8 m
        // from its post, at most 8 raiders at once, raids from 20 to 6, every raider with the kind's own weapon
        assert_eq!((f.raider.hit, f.raider.evade, f.guard.rise, f.guard.rise_hp, f.guard.leash, f.raid.max, f.raid.hours), (1.0, 0.0, 6.0, 0.5, 8.0, 8, [20.0, 6.0]));
        assert!(f.raider.holds.is_empty());
        assert!(f.raid.at(20.0) && f.raid.at(23.9) && f.raid.at(0.0) && f.raid.at(5.99) && !f.raid.at(6.0) && !f.raid.at(12.0) && !f.raid.at(19.99));
        let day = Foes::of(&ok.replace("\"size\": [1, 3]", "\"size\": [1, 3], \"hours\": [8, 18]")).unwrap();
        assert!(day.raid.at(8.0) && !day.raid.at(18.0) && !day.raid.at(2.0));
        assert!(Foes::of(&ok.replace("[5, 9]", "[9, 5]")).is_err());
        assert!(Foes::of(&ok.replace("\"hp\": 34", "\"hp\": 0")).is_err());
    }

    /// the rules the game ships (LWQ_CONTENT): they load, and what raiders leave are things the game knows
    #[test]
    #[ignore]
    fn the_real_rules() {
        let Ok(content) = std::env::var("LWQ_CONTENT") else { return };
        let content = std::path::PathBuf::from(content);
        let f = Foes::load(&content).expect("content/core/rules/foes.json");
        let rules = crate::book::Rules::load(&content).unwrap();
        for (id, chance) in &f.raider.loot {
            assert!(rules.material(id).is_some() && (0.0..=1.0).contains(chance), "{id}");
        }
        assert!((f.raider.hold["main"]["model"].is_string() || !f.raider.holds.is_empty()) && f.guard.hold["main"]["model"].is_string());
        assert!(f.raider.holds.iter().all(|h| h.is_object()));
    }
}
