//! Gathering, as data (content/core/rules/gather.json: the kinds of thing one gathers from; content/core/world/
//! veins.json: the ore veins and quarry stones the house knows one by one). The rule is the old game's (rpg.js
//! GATHER and gather): each yield comes by its own chance, better with the gathering profession (`more` a level),
//! and with that same chance-of-more a second one; the work teaches its skill (1 point) and what the kind names
//! besides (`at`), by the effort of the kind's level against one's own. What happens in the world is world/harvest.rs.
//!
//! What grows and lies on the land (land.rs) is gathered thing by thing: `trees`, `plants` (the flowers' kinds, and
//! `fern`) and `rocks` (boulder, cliff, stone) say for each kind of thing what it gives (`item`), how much of the
//! profession's skill it wants (`min`), after how many seconds it is there again (`back`) and, a tree, how many
//! blows fell it (`hits`). How the work goes (tool, time, reach, what it teaches) the kinds `tree`, `herb` and
//! `stone` say for all of them. A vein's kind may want skill too (`min`).

use crate::fight::Dice;
use serde::Deserialize;
use std::collections::BTreeMap;
use std::path::Path;

fn once() -> u32 {
    1
}

/// one kind of thing to gather from
#[derive(Deserialize, Clone, Debug)]
pub struct Kind {
    #[serde(default)]
    #[allow(dead_code)]
    pub name: String,
    /// the profession whose level betters the yield, and the skill the work teaches
    pub prof: String,
    pub skill: String,
    /// what the gatherer is seen doing: chop, mine, pick
    #[serde(rename = "do")]
    pub verb: String,
    /// seconds the work takes
    pub time: f32,
    /// the tool that must be in a hand: axe, pick, sickle (a thing's `tool`, else its model; none: bare hands do)
    #[serde(default)]
    pub tool: Option<String>,
    /// how hard it is: the level the effort of learning is measured against
    #[serde(default)]
    pub level: f64,
    /// [thing, chance, more a level of the profession]
    pub yields: Vec<(String, f64, f64)>,
    /// seconds a spot gives nothing after it was gathered from
    pub spent: f32,
    /// what the work teaches besides its skill (the old game's attribute gains)
    #[serde(default)]
    pub at: BTreeMap<String, f64>,
    /// how near one must stand (metres); none: the house's own measure (3 m, a vein 3.5 m)
    #[serde(default)]
    pub reach: Option<f32>,
    /// how often a spot gives before it is spent
    #[serde(default = "once")]
    pub charges: u32,
    /// points of its skill one must have to gather from it at all
    #[serde(default)]
    pub min: f64,
}

/// one kind of thing on the land: a kind of tree, of plant, of rock
#[derive(Deserialize, Clone, Debug)]
pub struct Thing {
    /// what it gives (by the chance and the `more` of the work's kind, unless `yields` says otherwise)
    pub item: String,
    #[serde(default)]
    pub min: f64,
    /// seconds until it is there (a rock: gives) again; none: the work's kind's `spent`
    #[serde(default)]
    pub back: Option<f32>,
    /// a tree: the blows that fell it
    #[serde(default = "once")]
    pub hits: u32,
    #[serde(default)]
    pub yields: Option<Vec<(String, f64, f64)>>,
}

impl Thing {
    /// what one take gives: its own list, else its item by the first yield's rule of the kind of work
    pub fn yields(&self, k: &Kind) -> Vec<(String, f64, f64)> {
        match &self.yields {
            Some(y) => y.clone(),
            None => {
                let (p, more) = k.yields.first().map(|y| (y.1, y.2)).unwrap_or((1.0, 0.0));
                vec![(self.item.clone(), p, more)]
            }
        }
    }
}

/// a vein in the rock (or a quarry's stone): the house knows where each is
#[derive(Deserialize, Clone, Debug)]
pub struct Vein {
    pub id: String,
    pub kind: String,
    pub at: [f32; 2],
}

#[derive(Deserialize)]
struct File {
    kinds: BTreeMap<String, Kind>,
    #[serde(default)]
    trees: BTreeMap<String, Thing>,
    #[serde(default)]
    plants: BTreeMap<String, Thing>,
    #[serde(default)]
    rocks: BTreeMap<String, Thing>,
}

pub struct Gather {
    pub kinds: BTreeMap<String, Kind>,
    pub veins: Vec<Vein>,
    pub trees: BTreeMap<String, Thing>,
    pub plants: BTreeMap<String, Thing>,
    pub rocks: BTreeMap<String, Thing>,
}

impl Gather {
    /// The rules of the content, or none (said once): then nothing is gathered. Veins are their own file; none: no veins.
    pub fn load(content: &Path) -> Option<Gather> {
        let f = content.join("core/rules/gather.json");
        let veins = std::fs::read_to_string(content.join("core/world/veins.json")).ok();
        let r = std::fs::read_to_string(&f).map_err(|e| e.to_string()).and_then(|s| Gather::of(&s, veins.as_deref()));
        match r {
            Ok(g) => {
                eprintln!("gathering: {} kinds, {} veins; {} kinds of tree, {} of plant, {} of rock", g.kinds.len(), g.veins.len(), g.trees.len(), g.plants.len(), g.rocks.len());
                Some(g)
            }
            Err(e) => {
                eprintln!("lwq-house: {}: {e}: no gathering", f.display());
                None
            }
        }
    }

    pub fn of(rules: &str, veins: Option<&str>) -> Result<Gather, String> {
        let file: File = serde_json::from_str(rules).map_err(|e| e.to_string())?;
        for (id, k) in &file.kinds {
            if !(k.time >= 0.0) || !(k.spent >= 0.0) || k.charges == 0 {
                return Err(format!("{id}: time, spent and charges must be sound"));
            }
        }
        for (id, t) in file.trees.iter().chain(&file.plants).chain(&file.rocks) {
            if t.hits == 0 || t.back.is_some_and(|b| !(b >= 0.0)) || !(t.min >= 0.0) {
                return Err(format!("{id}: hits, back and min must be sound"));
            }
        }
        let mut list: Vec<Vein> = match veins {
            Some(s) => serde_json::from_str(s).map_err(|e| format!("veins.json: {e}"))?,
            None => Vec::new(),
        };
        // a vein of a kind the rules do not know gives nothing: it is left out, and said
        let before = list.len();
        list.retain(|v| file.kinds.contains_key(&v.kind));
        if list.len() != before {
            eprintln!("gathering: {} veins of unknown kinds left out", before - list.len());
        }
        Ok(Gather { kinds: file.kinds, veins: list, trees: file.trees, plants: file.plants, rocks: file.rocks })
    }
}

/// What one gathering gives at a profession level (the old rule): each yield by its chance (+ `more` a level), and
/// with the chance `more` x level one more of it.
pub fn roll(yields: &[(String, f64, f64)], level: f64, dice: &mut dyn Dice) -> Vec<(String, u32)> {
    let mut got = Vec::new();
    for (id, p, more) in yields {
        if dice.roll() >= (p + more * level).min(1.0) {
            continue;
        }
        let n = 1 + u32::from(dice.roll() < more * level);
        got.push((id.clone(), n));
    }
    got
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use crate::fight::Fixed;

    pub const RULES: &str = r#"{"kinds": {
        "tree": {"name": "Tree", "prof": "woodcutter", "skill": "woodcutting", "do": "chop", "time": 2, "tool": null, "level": 0,
                 "yields": [["scrap_iron", 1, 0.15]], "spent": 5, "at": {"str": 0.3, "sta": 0.2}, "verb": "chop"},
        "herb": {"name": "Herbs", "prof": "herbalist", "skill": "herbalism", "do": "pick", "time": 1, "level": 0,
                 "yields": [["scrap_iron", 1, 0.15], ["oak_shield", 1, 0]], "spent": 5, "charges": 2},
        "copper": {"name": "Copper Vein", "prof": "miner", "skill": "mining", "do": "mine", "time": 2, "tool": "sword", "level": 0,
                   "yields": [["scrap_iron", 1, 0.1]], "spent": 5},
        "stone": {"name": "Stone", "prof": "miner", "skill": "mining", "do": "mine", "time": 1, "level": 0, "yields": [["scrap_iron", 1, 0]], "spent": 5}},
        "trees": {"oak": {"item": "scrap_iron", "min": 0, "hits": 3, "back": 5}, "pine": {"item": "scrap_iron", "min": 5, "hits": 1, "back": 5}},
        "plants": {"daisy": {"item": "scrap_iron", "min": 0, "back": 5}, "poppy": {"item": "scrap_iron", "min": 20, "back": 5}, "fern": {"item": "scrap_iron", "back": 4}},
        "rocks": {"boulder": {"item": "scrap_iron", "min": 0, "back": 5}}}"#;
    pub const VEINS: &str = r#"[{"id": "v1", "kind": "copper", "at": [10, 0]}, {"id": "v2", "kind": "gold", "at": [0, 0]}]"#;

    #[test]
    fn the_rules_are_read_and_unknown_veins_left_out() {
        let g = Gather::of(RULES, Some(VEINS)).unwrap();
        assert_eq!((g.kinds.len(), g.veins.len()), (4, 1));
        assert_eq!((g.trees["oak"].hits, g.trees["pine"].min, g.plants["fern"].min, g.plants["fern"].back, g.rocks.len(), g.kinds["copper"].min), (3, 5.0, 0.0, Some(4.0), 1, 0.0));
        // a thing gives its item by the rule of the work's first yield, unless it has a list of its own
        assert_eq!(g.trees["pine"].yields(&g.kinds["tree"]), vec![("scrap_iron".to_string(), 1.0, 0.15)]);
        assert!(Gather::of(r#"{"kinds": {}, "trees": {"oak": {"item": "x", "hits": 0}}}"#, None).is_err());
        assert_eq!((g.kinds["tree"].tool.clone(), g.kinds["copper"].tool.as_deref(), g.kinds["tree"].charges, g.kinds["herb"].charges), (None, Some("sword"), 1, 2));
        assert_eq!(Gather::of(RULES, None).unwrap().veins.len(), 0);
        assert!(Gather::of("{}", None).is_err());
    }

    /// the content's own files, where the test is told of them (LWQ_CONTENT): they load, and every yield is a thing
    #[test]
    fn the_shipped_rules_load() {
        let Ok(content) = std::env::var("LWQ_CONTENT") else { return };
        let content = std::path::PathBuf::from(content);
        if !content.join("core/rules/gather.json").exists() {
            return;
        }
        let g = Gather::load(&content).expect("gather.json");
        let rules = crate::book::Rules::load(&content).unwrap();
        for (id, k) in &g.kinds {
            for (item, _, _) in &k.yields {
                assert_eq!(rules.material(item), Some(true), "{id}: {item} is no material");
            }
        }
        // what the land's things give is a material too, and their work's kind is there
        for (base, things) in [("tree", &g.trees), ("herb", &g.plants), ("stone", &g.rocks)] {
            assert!(things.is_empty() || g.kinds.contains_key(base), "kinds.{base} is missing");
            for (id, t) in things {
                for (item, _, _) in t.yields(&g.kinds[base]) {
                    assert_eq!(rules.material(&item), Some(true), "{id}: {item} is no material");
                }
            }
        }
        println!("gather: {} kinds, {} veins", g.kinds.len(), g.veins.len());
    }

    #[test]
    fn the_yield_grows_with_the_profession() {
        let k: Kind = serde_json::from_str(r#"{"prof": "miner", "skill": "mining", "do": "mine", "time": 1, "spent": 1,
            "yields": [["copper_ore", 0.8, 0.05], ["iron_ore", 0.12, 0.1]]}"#).unwrap();
        // untrained: copper by 0.8 (a roll of 0.5 gives it, never a second), iron by 0.12 (0.5 does not)
        assert_eq!(roll(&k.yields, 0.0, &mut Fixed(vec![0.5], 0)), vec![("copper_ore".to_string(), 1)]);
        assert_eq!(roll(&k.yields, 0.0, &mut Fixed(vec![0.85], 0)), vec![]);
        // at level 4: copper by 1.0 and one more by 0.2; iron by 0.52 and one more by 0.4
        assert_eq!(roll(&k.yields, 4.0, &mut Fixed(vec![0.85, 0.1, 0.5, 0.39], 0)), vec![("copper_ore".to_string(), 2), ("iron_ore".to_string(), 2)]);
        assert_eq!(roll(&k.yields, 4.0, &mut Fixed(vec![0.99, 0.3, 0.6], 0)), vec![("copper_ore".to_string(), 1)]);
    }
}
