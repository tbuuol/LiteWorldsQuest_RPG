//! Blows: the house rolls every one of them (the old game's rules and numbers, rpg.js strike/struck and the engine's
//! values, unchanged). A blow lands by the striker's hit profession; a hit is the weapon's roll (made the most of by
//! the damage profession) plus strength, less the target's defence. One who is struck may dodge (the evader
//! profession), else takes the blow less the own defence. Every blow teaches, a miss a little; how much by how hard
//! the task is for the one who does it (the effort): by chance, not every time (book.rs: Learn). The dice are handed in, so a test rolls what it wants.

use crate::book::{Book, Rules};
use crate::proto;

/// seconds between a player's blows
pub const SWING: f32 = 0.55;
/// how far a player's blow reaches (metres, middle to middle, on the ground)
pub const REACH: f32 = 2.5;
/// one strikes what one faces: within this of where one looks (a sixth of a turn each way)
pub const FACING: f32 = std::f32::consts::PI / 3.0;
/// hit points come back out of the fight: this many a second, once nothing hurt for CALM seconds
pub const REGEN: f32 = 3.0;
pub const CALM: f32 = 6.0;
/// seconds one lies before standing in the hall again
pub const RESPAWN: f32 = 3.0;
/// a practice dummy: no armour, no level, and what a blow on it teaches is this much of a real one
pub const DUMMY_GAIN: f64 = 0.25;

pub trait Dice {
    /// the next roll: 0 <= r < 1
    fn roll(&mut self) -> f64;
}

/// the house's dice (xorshift64*), seeded from the clock
pub struct Rolls(u64);

impl Rolls {
    pub fn new() -> Rolls {
        let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(1);
        Rolls(t | 1)
    }
}

impl Dice for Rolls {
    fn roll(&mut self) -> f64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 11) as f64 / (1u64 << 53) as f64
    }
}

/// dice that roll what they are told, round and round (tests)
#[cfg(test)]
pub struct Fixed(pub Vec<f64>, pub usize);

#[cfg(test)]
impl Dice for Fixed {
    fn roll(&mut self) -> f64 {
        let r = self.0[self.1 % self.0.len()];
        self.1 += 1;
        r
    }
}

#[derive(Debug, PartialEq)]
pub struct Blow {
    /// "hit" | "miss" | "dodge"
    pub how: &'static str,
    pub dmg: i64,
    /// the weapon's kind: sword, axe, mace, unarmed
    pub skill: String,
}

/// how much a thing teaches: a foe or a task at one's own level 1, an easy one less (down to 0.1), a hard one up to 1.5
pub fn effort(task_lvl: f64, your_lvl: f64) -> f64 {
    ((task_lvl + 1.0) / (your_lvl + 1.0)).clamp(0.1, 1.5)
}

/// A blow by the book's owner on something with this defence and level. `gain`: how much of the usual it teaches.
#[cfg(test)]
pub fn strike(rules: &Rules, b: &mut Book, target_def: i64, target_lvl: f64, gain: f64, dice: &mut dyn Dice) -> Blow {
    strike_mul(rules, b, target_def, target_lvl, gain, 1.0, dice)
}

/// The same blow made more or less of (a rune's multiplier, a running battle cry's): the roll and the strength times
/// `mul`, rounded, then less the target's defence (runes.json: about).
pub fn strike_mul(rules: &Rules, b: &mut Book, target_def: i64, target_lvl: f64, gain: f64, mul: f64, dice: &mut dyn Dice) -> Blow {
    strike_hand(rules, b, "main", target_def, target_lvl, gain, mul, dice)
}

/// The blow of one hand: 'main', 'off' (what that hand holds, else the fist), or 'fist' (a shield's blow).
#[allow(clippy::too_many_arguments)]
pub fn strike_hand(rules: &Rules, b: &mut Book, hand: &str, target_def: i64, target_lvl: f64, gain: f64, mul: f64, dice: &mut dyn Dice) -> Blow {
    let s = rules.stats_hand(b, hand);
    let skill = s["skill"].as_str().unwrap_or("unarmed").to_string();
    let eff = effort(target_lvl, s["prof"][s["hitProf"].as_str().unwrap_or("")].as_f64().unwrap_or(0.0)) * gain;
    if dice.roll() >= s["hit"].as_f64().unwrap_or(0.5) {
        rules.learn(b, &[(&skill, 0.4), ("melee", 0.2), ("dex", 0.1)], eff);
        return Blow { how: "miss", dmg: 0, skill };
    }
    let (lo, hi) = (s["dmg"][0].as_i64().unwrap_or(1), s["dmg"][1].as_i64().unwrap_or(1));
    let roll = lo + (dice.roll() * (hi - lo + 1) as f64).floor() as i64;
    let d = (((roll + s["bonus"].as_i64().unwrap_or(0)) as f64 * mul).round() as i64 - target_def).max(1);
    rules.learn(b, &[(&skill, 1.0), ("melee", 0.5), ("anatomy", 0.3 + d as f64 / 40.0), ("str", 0.2), ("dex", 0.1)], eff);
    Blow { how: "hit", dmg: d, skill }
}

/// A foe's blow of `d` on the book's owner: dodged, or taken less the own defence. The damage, and whether dodged.
/// (No foe strikes yet: the gate fight, G2, is the first to use it.)
#[allow(dead_code)]
pub fn struck(rules: &Rules, b: &mut Book, d: f64, foe_lvl: f64, dice: &mut dyn Dice) -> (i64, bool) {
    let s = rules.stats(b);
    if dice.roll() < s["evade"].as_f64().unwrap_or(0.0) {
        rules.learn(b, &[("evade", 1.0), ("dex", 0.2)], effort(foe_lvl, s["prof"]["evader"].as_f64().unwrap_or(0.0)));
        return (0, true);
    }
    rules.learn(b, &[("toughness", 0.6), ("sta", 0.25)], effort(foe_lvl, s["prof"]["defender"].as_f64().unwrap_or(0.0)));
    (((d - s["def"].as_f64().unwrap_or(0.0)).round() as i64).max(1), false)
}

/// Whether a player at `pos` looking along `yaw` (the wire's turn units; a player looks along -z at 0) faces (x, z).
pub fn faces(pos: [f32; 3], yaw: u16, x: f32, z: f32) -> bool {
    before(pos, yaw, x, z, FACING)
}

/// Whether (x, z) lies within `within` (radians, each way) of where a player at `pos` looks.
pub fn before(pos: [f32; 3], yaw: u16, x: f32, z: f32, within: f32) -> bool {
    let want = (pos[0] - x).atan2(pos[2] - z); // the way from the thing to the player, turned round: -z at 0
    let have = yaw as f32 / proto::TURN;
    let d = (want - have).rem_euclid(std::f32::consts::TAU);
    d.min(std::f32::consts::TAU - d) <= within
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::book::tests::rules;

    #[test]
    fn a_blow_hits_or_misses_by_the_dice_and_teaches() {
        let r = rules();
        let mut b = r.fresh();
        // fists: 68 in a hundred land; 2 to 3 a blow (4 less 15 %), at least 1 through any armour
        let hit = strike(&r, &mut b, 0, 0.0, 1.0, &mut Fixed(vec![0.5, 0.99], 0));
        assert_eq!(hit, Blow { how: "hit", dmg: 3, skill: "unarmed".into() });
        // (the test's dice of learning: every blow teaches, the least there is: 0.002 for the heaviest, the others by weight)
        let near = |a: f64, b: f64| (a - b).abs() < 1e-6;
        assert!(near(b.sk["unarmed"], 0.002) && near(b.sk["melee"], 0.001) && near(b.at["str"], 0.0004) && near(b.sk["anatomy"], 0.00075), "{:?}", b.sk);
        let miss = strike(&r, &mut b, 0, 0.0, 1.0, &mut Fixed(vec![0.7], 0));
        assert_eq!((miss.how, miss.dmg), ("miss", 0));
        assert!(near(b.sk["unarmed"], 0.004), "a miss teaches too: {:?}", b.sk);
        assert_eq!(strike(&r, &mut b, 50, 0.0, 1.0, &mut Fixed(vec![0.0, 0.0], 0)).dmg, 1);
        // a dummy teaches a quarter as often: by 0.075, not by 0.3
        let mut c = r.fresh();
        r.set_luck(vec![0.08]);
        strike(&r, &mut c, 0, 0.0, DUMMY_GAIN, &mut Fixed(vec![0.0, 0.0], 0));
        assert!(c.sk.is_empty());
        r.set_luck(vec![0.07, 0.0]);
        strike(&r, &mut c, 0, 0.0, DUMMY_GAIN, &mut Fixed(vec![0.0, 0.0], 0));
        assert!(near(c.sk["unarmed"], 0.002));
        // the other hand strikes with what it holds (here: nothing, the fist), a shield's blow is a fist's
        assert_eq!(strike_hand(&r, &mut c, "off", 0, 0.0, 1.0, 1.0, &mut Fixed(vec![0.5, 0.99], 0)).skill, "unarmed");
    }

    #[test]
    fn what_is_learnt_grows_slower_the_more_there_is() {
        let r = rules();
        let mut b = r.fresh();
        let near = |a: f64, b: f64| (a - b).abs() < 1e-6;
        // a deed teaches by chance: 0.3 at full effort; a roll at or over it gives nothing
        r.set_luck(vec![0.3]);
        assert!(!r.learn(&mut b, &[("sword", 1.0)], 1.0) && b.sk.is_empty());
        // under it: each gets a roll between 0.002 and 0.1 (here: the middle), by its weight; attributes in their own box
        r.set_luck(vec![0.29, 0.5, 0.5, 0.5]);
        assert!(r.learn(&mut b, &[("sword", 1.0), ("melee", 0.5), ("dex", 0.2)], 1.0));
        assert!(near(b.sk["sword"], 0.051) && near(b.sk["melee"], 0.0255) && near(b.at["dex"], 0.0102), "{:?} {:?}", b.sk, b.at);
        // an easy deed teaches less often (half the effort: by 0.15), a hard one no more often than by 0.3
        r.set_luck(vec![0.29]);
        assert!(!r.learn(&mut b, &[("sword", 1.0)], 0.5));
        r.set_luck(vec![0.3]);
        assert!(!r.learn(&mut b, &[("sword", 1.0)], 1.5));
        // the more there is the less it is worth: at 800 points half (the highest roll: 0.1)
        b.sk.insert("sword".into(), 800.0);
        r.set_luck(vec![0.0, 1.0]);
        r.learn(&mut b, &[("sword", 1.0)], 1.0);
        assert!(near(b.sk["sword"], 800.05));
        // the multiplier for all of it (a skill event): twice as much
        let mut twice = rules();
        twice.learn.mult = 2.0;
        twice.set_luck(vec![0.0, 0.5, 0.5]);
        let mut c = twice.fresh();
        twice.learn(&mut c, &[("sword", 1.0), ("dex", 0.5)], 1.0);
        assert!(near(c.sk["sword"], 0.102) && near(c.at["dex"], 0.051));
        // the effort: an easy task teaches a tenth at least, a hard one half as much again at most
        assert_eq!((effort(0.0, 0.0), effort(0.0, 99.0), effort(9.0, 0.0), effort(1.0, 3.0)), (1.0, 0.1, 1.5, 0.5));
    }

    #[test]
    fn one_who_is_struck_dodges_or_takes_it_less_the_armour() {
        let r = rules();
        let mut b = r.fresh();
        assert_eq!(struck(&r, &mut b, 10.0, 0.0, &mut Fixed(vec![0.02], 0)), (0, true));
        assert!((b.sk["evade"] - 0.002).abs() < 1e-6);
        assert_eq!(struck(&r, &mut b, 10.0, 0.0, &mut Fixed(vec![0.5], 0)), (10, false));
        assert!((b.sk["toughness"] - 0.002).abs() < 1e-6);
        b.n += 1;
        b.bag.push(crate::book::Entry(b.n - 1, "oak_shield".into(), serde_json::Value::Null));
        let uid = b.n - 1;
        r.equip(&mut b, uid).unwrap();
        assert_eq!(struck(&r, &mut b, 10.0, 0.0, &mut Fixed(vec![0.5], 0)), (6, false));
        assert_eq!(struck(&r, &mut b, 2.0, 0.0, &mut Fixed(vec![0.5], 0)), (1, false));
    }

    #[test]
    fn one_strikes_what_one_faces() {
        // at yaw 0 a player looks along -z
        assert!(faces([0.0, 0.0, 0.0], 0, 0.0, -2.0));
        assert!(!faces([0.0, 0.0, 0.0], 0, 0.0, 2.0));
        assert!(faces([0.0, 0.0, 0.0], 0, -1.0, -1.0) && !faces([0.0, 0.0, 0.0], 0, -2.0, -0.5));
        // a quarter turn (yaw grows to the left): along -x
        assert!(faces([0.0, 0.0, 0.0], 16384, -2.0, 0.0) && !faces([0.0, 0.0, 0.0], 16384, 2.0, 0.0));
        let _ = Rolls::new().roll();
    }
}
