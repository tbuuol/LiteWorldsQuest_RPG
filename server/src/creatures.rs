//! The creatures of the land, as data (content/core/rules/creatures.json): the kinds and what each can do, the
//! maturities one kind comes in (the same beast, only stronger: the old game's MAT table), the areas they live in,
//! and the codex (every beast of a kind killed counts; at each rank a reward of skill points). What they do is
//! world/wild.rs.

use serde::Deserialize;
use std::collections::BTreeMap;
use std::path::Path;

fn one() -> f64 {
    1.0
}
fn one32() -> f32 {
    1.0
}
fn leash() -> f32 {
    20.0
}
fn respawn() -> f32 {
    25.0
}
fn home() -> f32 {
    1.4
}
fn chase() -> f32 {
    25.0
}
fn sleep() -> f32 {
    150.0
}

/// what one kind of creature can do (a Mature one; the maturity scales hit points, damage and level)
#[derive(Deserialize, Clone)]
pub struct Kind {
    #[serde(default)]
    pub name: String,
    /// what the client draws it as
    #[serde(default)]
    pub model: String,
    pub hp: f32,
    /// armour: taken off every blow a player lands on it
    #[serde(default)]
    pub def: i64,
    /// a blow's roll, lowest to highest
    pub dmg: [i64; 2],
    /// the share of its blows that land
    #[serde(default = "one")]
    pub hit: f64,
    /// the share of a player's landed blows it dodges
    #[serde(default)]
    pub evade: f64,
    /// metres a second: wandering, and (run) after someone
    pub speed: f32,
    #[serde(default)]
    pub run: f32,
    /// seconds between its blows
    pub swing: f32,
    /// how far its blow reaches (metres)
    pub reach: f32,
    #[serde(default)]
    pub level: f64,
    /// it goes for a player who comes this near (metres); 0: peaceful until struck
    #[serde(default)]
    pub aggro: f32,
    /// it lives in the shallows and on the beach ("water": true): it wades where land creatures stay out
    #[serde(default)]
    pub water: bool,
    /// it gives up this far outside its area (metres), goes home and is whole again
    #[serde(default = "leash")]
    pub leash: f32,
    /// seconds until another one comes in its place
    #[serde(default = "respawn")]
    pub respawn: f32,
    /// what it leaves: [thing, chance]
    #[serde(default)]
    pub loot: Vec<(String, f64)>,
    /// the skills this kind teaches: a codex reward for it goes to one of them (none named: any of the codex's)
    #[serde(default)]
    pub codex: Vec<String>,
    /// one of the mighty: one to an area, always the kind as it stands (no maturity), named by its own name; felled,
    /// it leaves runes
    #[serde(default)]
    pub boss: bool,
    /// the runes a boss leaves: [rune, chance], each rolled by itself, at the first rank
    #[serde(default)]
    pub runes: Vec<(String, f64)>,
    /// seconds until a boss is there again (none: `respawn`)
    #[serde(default)]
    pub back: Option<f32>,
}

impl Kind {
    /// seconds until another comes in its place (a boss: its own `back`, if it names one)
    pub fn again(&self) -> f32 {
        self.back.filter(|b| self.boss && *b > 0.0).unwrap_or(self.respawn)
    }

    /// how fast it goes after someone (a file that says nothing: twice its walk)
    pub fn runs(&self) -> f32 {
        if self.run > 0.0 {
            self.run
        } else {
            self.speed * 2.0
        }
    }
}

#[derive(Deserialize, Clone)]
pub struct Maturity {
    pub name: String,
    /// factors on the kind's hit points and damage
    #[serde(default = "one32")]
    pub hp: f32,
    #[serde(default = "one32")]
    pub dmg: f32,
    /// levels above (below) the kind's
    #[serde(default)]
    pub level: f64,
    /// its size, told to the client
    #[serde(default = "one32")]
    pub scale: f32,
    /// how many of a kind are of this maturity (the shares need not add up to 1)
    #[serde(default = "one")]
    pub share: f64,
}

/// the points a codex rank gives: the same for every rank, or each rank's own
#[derive(Deserialize, Clone)]
#[serde(untagged)]
pub enum Bonus {
    Same(f64),
    Each(Vec<f64>),
}

#[derive(Deserialize, Clone)]
pub struct Codex {
    /// kills of one kind at which a reward waits
    pub ranks: Vec<u32>,
    /// each rank's points (the old game's table); a file without it: `bonus`
    #[serde(default)]
    pub reward: Vec<f64>,
    #[serde(default)]
    pub bonus: Option<Bonus>,
    /// the skills (or attributes) a reward may go to
    #[serde(default)]
    pub skills: Vec<String>,
}

impl Codex {
    /// how many ranks so many kills have reached
    pub fn reached(&self, kills: u32) -> u32 {
        self.ranks.iter().filter(|k| kills >= **k).count() as u32
    }
    /// the points of the rank with this number (0: the first)
    pub fn points(&self, rank: u32) -> f64 {
        let of = |v: &Vec<f64>| v.get(rank as usize).or(v.last()).copied().unwrap_or(0.0);
        match (&self.reward, &self.bonus) {
            (r, _) if !r.is_empty() => of(r),
            (_, Some(Bonus::Same(p))) => *p,
            (_, Some(Bonus::Each(v))) => of(v),
            _ => 0.0,
        }
    }
}

#[derive(Deserialize, Clone)]
pub struct Area {
    pub kind: String,
    /// its middle (world coordinates) and how far it reaches (metres)
    pub at: [f32; 2],
    pub r: f32,
    /// how many live there
    pub n: usize,
    /// the area lies on the floors of a place (a cave, a deck), about this height (absolute): its creatures live on
    /// what there is to stand on there, not on the terrain above or below
    #[serde(default)]
    pub y: Option<f32>,
    /// the place it lies in (for whoever reads the file; the house finds the place by where the area is)
    #[allow(dead_code)]
    #[serde(default)]
    pub place: Option<String>,
}

#[derive(Deserialize, Clone)]
pub struct Creatures {
    pub kinds: BTreeMap<String, Kind>,
    #[serde(default)]
    pub maturity: Vec<Maturity>,
    #[serde(default)]
    pub codex: Option<Codex>,
    #[serde(default)]
    pub areas: Vec<Area>,
    /// going home it runs this much faster than it chases
    #[serde(default = "home")]
    pub home: f32,
    /// it gives up when the one it is after is further off than this (metres)
    #[serde(default = "chase")]
    pub chase: f32,
    /// beyond this from every player a creature rests (metres)
    #[serde(default = "sleep")]
    pub sleep: f32,
}

impl Creatures {
    /// The rules, or none (the house runs without creatures then, and says so once).
    pub fn load(content: &Path) -> Option<Creatures> {
        let f = content.join("core/rules/creatures.json");
        let r = std::fs::read_to_string(&f).map_err(|e| e.to_string()).and_then(|s| Creatures::of(&s));
        match r {
            Ok(x) => Some(x),
            Err(e) => {
                eprintln!("lwq-house: {}: {e}: no creatures", f.display());
                None
            }
        }
    }

    pub fn of(s: &str) -> Result<Creatures, String> {
        let mut c: Creatures = serde_json::from_str(s).map_err(|e| e.to_string())?;
        for (id, k) in &c.kinds {
            if !(k.hp > 0.0 && k.speed > 0.0 && k.swing > 0.0 && k.reach > 0.0 && k.dmg[0] <= k.dmg[1] && k.respawn > 0.0) {
                return Err(format!("{id}: hp, speed, swing, reach and respawn must be more than 0, dmg lowest first"));
            }
        }
        if c.maturity.is_empty() {
            // a file that names none: every one is the kind as it stands
            c.maturity.push(Maturity { name: String::new(), hp: 1.0, dmg: 1.0, level: 0.0, scale: 1.0, share: 1.0 });
        }
        if c.maturity.iter().any(|m| !(m.hp > 0.0 && m.dmg > 0.0 && m.scale > 0.0 && m.share >= 0.0)) || c.maturity.iter().map(|m| m.share).sum::<f64>() <= 0.0 {
            return Err("maturity: hp, dmg and scale must be more than 0, some share too".into());
        }
        for a in &mut c.areas {
            if !c.kinds.contains_key(&a.kind) || !(a.r > 0.0) {
                return Err(format!("an area of '{}': no such kind, or no reach", a.kind));
            }
            // one of the mighty is alone in its area
            if c.kinds[&a.kind].boss {
                a.n = a.n.min(1);
            }
        }
        Ok(c)
    }

    /// the maturity that leaves a kind as it stands (a boss is always that): the first with no factor on hit points
    /// and damage, else the first
    pub fn plain(&self) -> usize {
        self.maturity.iter().position(|m| m.hp == 1.0 && m.dmg == 1.0).unwrap_or(0)
    }

    /// the maturity a roll (0..1) draws, by the shares
    pub fn draw(&self, roll: f64) -> usize {
        let all: f64 = self.maturity.iter().map(|m| m.share).sum();
        let mut acc = 0.0;
        for (i, m) in self.maturity.iter().enumerate() {
            acc += m.share / all;
            if roll < acc {
                return i;
            }
        }
        self.maturity.len() - 1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_that_make_no_sense_are_none_and_maturities_are_drawn_by_their_shares() {
        assert!(Creatures::of("{}").is_err());
        let ok = r#"{"kinds": {"boar": {"name": "Boar", "model": "boar", "hp": 60, "dmg": [6, 8], "speed": 0.9, "swing": 1.6, "reach": 1.5, "more": 1}},
                     "maturity": [{"name": "Young", "hp": 0.7, "dmg": 0.75, "level": -1, "scale": 0.85, "share": 0.4}, {"name": "Mature", "share": 0.35},
                                  {"name": "Old", "hp": 1.35, "share": 0.18}, {"name": "Elder", "hp": 1.8, "share": 0.07}],
                     "codex": {"ranks": [5, 15], "bonus": [8, 15], "skills": ["sword"]},
                     "areas": [{"kind": "boar", "at": [0, 0], "r": 10, "n": 3}], "extra": true}"#;
        let c = Creatures::of(ok).unwrap();
        // what a file leaves out: every blow lands, peaceful, 20 m beyond its area, back after 25 s, runs twice its walk
        let k = &c.kinds["boar"];
        assert_eq!((k.hit, k.evade, k.aggro, k.leash, k.respawn, k.runs()), (1.0, 0.0, 0.0, 20.0, 25.0, 1.8));
        assert_eq!((c.draw(0.0), c.draw(0.39), c.draw(0.41), c.draw(0.76), c.draw(0.94), c.draw(0.999)), (0, 0, 1, 2, 3, 3));
        let cx = c.codex.as_ref().unwrap();
        assert_eq!((cx.reached(4), cx.reached(5), cx.reached(99), cx.points(0), cx.points(1), cx.points(7)), (0, 1, 2, 8.0, 15.0, 15.0));
        assert_eq!(Creatures::of(&ok.replace("[8, 15]", "10")).unwrap().codex.unwrap().points(1), 10.0);
        // the old game's table of rewards goes before `bonus`
        assert_eq!(Creatures::of(&ok.replace("\"bonus\": [8, 15]", "\"bonus\": 8, \"reward\": [8, 15, 30]")).unwrap().codex.unwrap().points(2), 30.0);
        assert_eq!((c.home, c.chase, c.sleep), (1.4, 25.0, 150.0));
        assert!(Creatures::of(&ok.replace("\"kind\": \"boar\"", "\"kind\": \"wolf\"")).is_err());
        assert!(Creatures::of(&ok.replace("\"hp\": 60", "\"hp\": 0")).is_err());
        // one of the mighty: alone in its area, the kind as it stands, back after its own while; an area on a floor
        let boss = Creatures::of(&ok.replace("\"more\": 1", "\"boss\": true, \"runes\": [[\"rune_heavy\", 0.5]], \"back\": 600").replace("\"n\": 3", "\"n\": 3, \"y\": -4, \"place\": \"cave\"")).unwrap();
        assert_eq!((boss.areas[0].n, boss.areas[0].y, boss.plain(), boss.kinds["boar"].again(), c.kinds["boar"].again(), c.areas[0].y), (1, Some(-4.0), 1, 600.0, 25.0, None));
    }

    /// the rules the game ships (LWQ_CONTENT), if it ships any: they load, and what creatures leave are things the game knows
    #[test]
    #[ignore]
    fn the_real_rules() {
        let Ok(content) = std::env::var("LWQ_CONTENT") else { return };
        let content = std::path::PathBuf::from(content);
        if !content.join("core/rules/creatures.json").exists() {
            return;
        }
        let c = Creatures::load(&content).expect("content/core/rules/creatures.json");
        let rules = crate::book::Rules::load(&content).unwrap();
        for (id, k) in &c.kinds {
            for (item, chance) in &k.loot {
                assert!(rules.material(item).is_some() && (0.0..=1.0).contains(chance), "{id}: {item}");
            }
        }
    }
}
