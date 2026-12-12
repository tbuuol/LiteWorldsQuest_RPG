//! Quests: what villagers ask of a player, as data (content/core/rules/quests.json). The house keeps each player's
//! standing in the book (`q`: quest -> {s: "on" | "done", p: a count per goal}) and decides everything: what is open
//! (those named in `after` done), what counts (a felling blow, a take that gave something, a thing made, a word with
//! someone: from the moment the quest is taken), when it is done, and what is given for it. `have` goals are looked at
//! when the quest is handed in (things of the bag that are not worn, and materials). The old game's rule (rpg.js,
//! questProgress / questTurn): a count never passes its goal; what is brought is taken; the reward is given outright.

use crate::book::{Book, Entry, Rules};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::Path;

pub enum Goal {
    Kill { what: String, n: u32 },
    Have { item: String, n: u32, take: bool },
    Make { item: String, n: u32 },
    Gather { kind: String, n: u32 },
    Talk { to: String, say: String },
}

#[derive(Default)]
pub struct Reward {
    pub things: Vec<String>,
    pub mat: Vec<(String, u32)>,
    pub bp: Vec<(String, f64)>,
    pub points: Vec<(String, f64)>,
}

pub struct Quest {
    pub name: String,
    pub giver: String,
    pub turnin: String,
    pub after: Vec<String>,
    pub offer: String,
    pub wait: String,
    pub done: String,
    pub goals: Vec<Goal>,
    pub reward: Reward,
}

pub struct Quests {
    pub quests: BTreeMap<String, Quest>,
}

/// A player's standing in one quest (in the book).
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Default)]
pub struct Standing {
    pub s: String,
    #[serde(default)]
    pub p: Vec<u32>,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum State {
    Locked,
    Offer,
    On,
    Done,
}

/// What happened that a quest may count.
pub enum Ev<'a> {
    Kill(&'a str),
    /// a thing or material made, and how many of it
    Make(&'a str, u32),
    Gather(&'a str),
}

/// What a villager has to say to a player about a quest.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Matter {
    Offer,
    /// it runs (and cannot be handed in here now)
    Wait,
    /// it can be handed in here
    In,
    /// a word this villager owes the player (the goal's number)
    Word(usize),
}

pub const BP: &str = "bp:";

fn text(v: &Value, k: &str) -> String {
    v[k].as_str().unwrap_or("").to_string()
}

impl Quests {
    pub fn load(content: &Path) -> Option<Quests> {
        let f = content.join("core/rules/quests.json");
        match std::fs::read_to_string(&f).map_err(|e| e.to_string()).and_then(|s| Quests::of(&s)) {
            Ok(q) => {
                eprintln!("quests: {}", q.quests.len());
                Some(q)
            }
            Err(e) => {
                eprintln!("lwq-house: {}: {e}: no quests", f.display());
                None
            }
        }
    }

    pub fn of(s: &str) -> Result<Quests, String> {
        let v: Value = serde_json::from_str(s).map_err(|e| e.to_string())?;
        let table = v["quests"].as_object().ok_or("no quests table")?;
        let mut quests = BTreeMap::new();
        for (id, q) in table {
            let n = |g: &Value| g["n"].as_u64().unwrap_or(1).max(1) as u32;
            let mut goals = Vec::new();
            for g in q["goals"].as_array().into_iter().flatten() {
                goals.push(match g["type"].as_str().unwrap_or("") {
                    "kill" => Goal::Kill { what: text(g, "what"), n: n(g) },
                    "have" => Goal::Have { item: text(g, "item"), n: n(g), take: g["take"].as_bool().unwrap_or(false) },
                    "make" => Goal::Make { item: text(g, "item"), n: n(g) },
                    "gather" => Goal::Gather { kind: text(g, "kind"), n: n(g) },
                    "talk" => Goal::Talk { to: text(g, "to"), say: text(g, "say") },
                    other => return Err(format!("{id}: a goal of unknown type '{other}'")),
                });
            }
            let pairs = |v: &Value| -> Vec<(String, f64)> {
                v.as_array().into_iter().flatten().filter_map(|x| Some((x.get(0)?.as_str()?.to_string(), x.get(1).and_then(|n| n.as_f64()).unwrap_or(1.0)))).collect()
            };
            let r = &q["reward"];
            let giver = text(q, "giver");
            if giver.is_empty() {
                return Err(format!("{id}: no giver"));
            }
            quests.insert(
                id.clone(),
                Quest {
                    name: q["name"].as_str().unwrap_or(id).to_string(),
                    turnin: q["turnin"].as_str().unwrap_or(&giver).to_string(),
                    giver,
                    after: q["after"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(|s| s.to_string())).collect(),
                    offer: text(q, "offer"),
                    wait: text(q, "wait"),
                    done: text(q, "done"),
                    goals,
                    reward: Reward {
                        things: r["things"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(|s| s.to_string())).collect(),
                        mat: pairs(&r["mat"]).into_iter().map(|(k, n)| (k, n.max(0.0) as u32)).collect(),
                        bp: pairs(&r["bp"]),
                        points: pairs(&r["points"]),
                    },
                },
            );
        }
        Ok(Quests { quests })
    }

    pub fn state(&self, b: &Book, id: &str) -> State {
        match b.q.get(id).map(|s| s.s.as_str()) {
            Some("done") => State::Done,
            Some(_) => State::On,
            None => match self.quests.get(id) {
                Some(q) if q.after.iter().all(|a| b.q.get(a).is_some_and(|s| s.s == "done")) => State::Offer,
                _ => State::Locked,
            },
        }
    }

    /// How many of a thing the book has to give: of a material its count, else the things of the bag not worn.
    fn has(b: &Book, item: &str) -> u32 {
        b.mat.get(item).copied().unwrap_or(0) + b.bag.iter().filter(|e| e.1 == item && !b.eq.values().any(|u| *u == e.0)).count() as u32
    }

    /// Is every goal that is counted met (kills, takes, things made, words)?
    fn counted(q: &Quest, st: &Standing) -> bool {
        q.goals.iter().enumerate().all(|(i, g)| {
            let have = st.p.get(i).copied().unwrap_or(0);
            match g {
                Goal::Kill { n, .. } | Goal::Make { n, .. } | Goal::Gather { n, .. } => have >= *n,
                Goal::Talk { .. } => have >= 1,
                Goal::Have { .. } => true,
            }
        })
    }

    /// May the running quest be handed in now: all counted, and all that is to be had is there?
    pub fn ready(&self, b: &Book, id: &str) -> bool {
        let (Some(q), Some(st)) = (self.quests.get(id), b.q.get(id)) else { return false };
        st.s == "on"
            && Quests::counted(q, st)
            && q.goals.iter().all(|g| match g {
                Goal::Have { item, n, .. } => Quests::has(b, item) >= *n,
                _ => true,
            })
    }

    /// Something happened: the running quests that ask for it count it (never past the goal). Whether anything was
    /// counted, and the quests whose counted goals are all met by it now.
    pub fn note(&self, rules: &Rules, b: &mut Book, ev: Ev) -> (bool, Vec<String>) {
        let (mut any, mut met) = (false, Vec::new());
        for (id, q) in &self.quests {
            let Some(st) = b.q.get_mut(id).filter(|s| s.s == "on") else { continue };
            st.p.resize(q.goals.len(), 0);
            let mut counted = false;
            for (i, g) in q.goals.iter().enumerate() {
                let (n, by) = match (g, &ev) {
                    (Goal::Kill { what, n }, Ev::Kill(k)) if what == k => (*n, 1),
                    // (the old game's "any weapon": a thing that deals damage)
                    (Goal::Make { item, n }, Ev::Make(k, made)) if item == k || (item == "weapon" && rules.item(k).is_some_and(|it| it["dmg"].is_array())) => (*n, *made),
                    (Goal::Gather { kind, n }, Ev::Gather(k)) if kind == k => (*n, 1),
                    _ => continue,
                };
                if st.p[i] < n {
                    st.p[i] = (st.p[i] + by).min(n);
                    counted = true;
                }
            }
            if counted {
                any = true;
                if Quests::counted(q, st) {
                    met.push(id.clone());
                }
            }
        }
        (any, met)
    }

    /// What this villager (by its name in the place file) has to say to the book's owner, quest by quest.
    pub fn matters(&self, b: &Book, villager: &str) -> Vec<(String, Matter)> {
        let mut out = Vec::new();
        for (id, q) in &self.quests {
            match self.state(b, id) {
                State::Offer if q.giver == villager => out.push((id.clone(), Matter::Offer)),
                State::On => {
                    let st = &b.q[id];
                    let word = q.goals.iter().enumerate().find(|(i, g)| matches!(g, Goal::Talk { to, .. } if to == villager) && st.p.get(*i).copied().unwrap_or(0) == 0);
                    if let Some((i, _)) = word {
                        out.push((id.clone(), Matter::Word(i)));
                    } else if q.turnin == villager && self.ready(b, id) {
                        out.push((id.clone(), Matter::In));
                    } else if q.giver == villager {
                        out.push((id.clone(), Matter::Wait));
                    }
                }
                _ => {}
            }
        }
        out
    }

    /// The marks over villagers for this book: "!" where a quest is offered, "?" where one can be handed in ("?" wins).
    pub fn marks(&self, b: &Book) -> BTreeMap<&str, &'static str> {
        let mut out: BTreeMap<&str, &'static str> = BTreeMap::new();
        for (id, q) in &self.quests {
            match self.state(b, id) {
                State::Offer => {
                    out.entry(q.giver.as_str()).or_insert("!");
                }
                State::On if self.ready(b, id) => {
                    out.insert(q.turnin.as_str(), "?");
                }
                _ => {}
            }
        }
        out
    }

    /// The quest is taken, if it is open to this book.
    pub fn take(&self, b: &mut Book, id: &str) -> Result<(), String> {
        if self.state(b, id) != State::Offer {
            return Err("that quest is not open to you".into());
        }
        b.q.insert(id.to_string(), Standing { s: "on".into(), p: vec![0; self.quests[id].goals.len()] });
        Ok(())
    }

    /// The villager said its word: that goal is met. The quest, if its counted goals are all met by it now.
    pub fn word(&self, b: &mut Book, id: &str, goal: usize) -> bool {
        let (Some(q), Some(st)) = (self.quests.get(id), b.q.get_mut(id)) else { return false };
        st.p.resize(q.goals.len(), 0);
        if goal >= st.p.len() || st.p[goal] > 0 {
            return false;
        }
        st.p[goal] = 1;
        Quests::counted(q, st)
    }

    /// The quest is handed in: what was to be brought is taken (materials first, then things of the bag not worn),
    /// the reward given. What was given ({things, mat, bp, points}), or why not.
    pub fn hand_in(&self, rules: &Rules, b: &mut Book, id: &str, recipe_known: impl Fn(&str) -> bool) -> Result<Value, String> {
        if !self.ready(b, id) {
            return Err("it is not done yet".into());
        }
        let q = &self.quests[id];
        for g in &q.goals {
            let Goal::Have { item, n, take: true } = g else { continue };
            let mut left = *n;
            if let Some(m) = b.mat.get_mut(item) {
                let d = left.min(*m);
                *m -= d;
                left -= d;
                if *m == 0 {
                    b.mat.remove(item);
                }
            }
            while left > 0 {
                let Some(i) = b.bag.iter().position(|e| e.1 == *item && !b.eq.values().any(|u| *u == e.0)) else { break };
                b.bag.remove(i);
                left -= 1;
            }
        }
        let (mut things, mut mat, mut bp, mut points) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        for t in &q.reward.things {
            match rules.material(t) {
                Some(true) => {
                    *b.mat.entry(t.clone()).or_insert(0) += 1;
                    mat.push(json!([t, 1]));
                }
                Some(false) => {
                    // (a rune comes at its first rank, as one made does)
                    let extra = if rules.item(t).is_some_and(|it| it["rune"].as_bool() == Some(true) || it["rune"].is_string()) { json!({"rk": 1, "rx": 0}) } else { Value::Null };
                    b.bag.push(Entry(b.n, t.clone(), extra));
                    b.n += 1;
                    things.push(json!(t));
                }
                None => {}
            }
        }
        for (m, n) in &q.reward.mat {
            if rules.material(m) == Some(true) && *n > 0 {
                *b.mat.entry(m.clone()).or_insert(0) += n;
                mat.push(json!([m, n]));
            }
        }
        for (r, qr) in &q.reward.bp {
            if recipe_known(r) {
                b.bag.push(Entry(b.n, format!("{BP}{r}"), json!({"qr": qr})));
                b.n += 1;
                bp.push(json!([r, qr]));
            }
        }
        for (k, n) in &q.reward.points {
            rules.add_points(b, k, *n);
            points.push(json!([k, n]));
        }
        b.q.insert(id.to_string(), Standing { s: "done".into(), p: Vec::new() });
        Ok(json!({"things": things, "mat": mat, "bp": bp, "points": points}))
    }

    /// (dev) put a quest where one wants it: "on" (just taken), "ready" (all counted), "done", "none".
    pub fn set(&self, b: &mut Book, id: &str, to: &str) -> bool {
        let Some(q) = self.quests.get(id) else { return false };
        match to {
            "on" => b.q.insert(id.to_string(), Standing { s: "on".into(), p: vec![0; q.goals.len()] }),
            "ready" => {
                let p = q.goals.iter().map(|g| match g {
                    Goal::Kill { n, .. } | Goal::Make { n, .. } | Goal::Gather { n, .. } => *n,
                    Goal::Talk { .. } => 1,
                    Goal::Have { .. } => 0,
                });
                b.q.insert(id.to_string(), Standing { s: "on".into(), p: p.collect() })
            }
            "done" => b.q.insert(id.to_string(), Standing { s: "done".into(), p: Vec::new() }),
            "none" => b.q.remove(id),
            _ => return false,
        };
        true
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub const RULES: &str = r#"{"quests": {
        "a_wolves": {"name": "Wolves at the Edge", "giver": "bram", "offer": "Wolves. Fell two.", "wait": "Two, I said.", "done": "Good.",
            "goals": [{"type": "kill", "what": "boar", "n": 2}],
            "reward": {"things": ["copper_sword", "scrap_iron"], "mat": [["oak_log", 3]], "bp": [["copper_bar", 12.5], ["no_such", 1]], "points": [["sword", 5]]}},
        "b_wood": {"name": "Wood for Odo", "giver": "bram", "turnin": "odo", "after": ["a_wolves"], "offer": "Odo needs wood.", "wait": "Bring it to Odo.", "done": "That will burn.",
            "goals": [{"type": "gather", "kind": "tree", "n": 1}, {"type": "have", "item": "oak_log", "n": 2, "take": true}, {"type": "talk", "to": "sitter", "say": "Tell Odo the axe is dull."},
                      {"type": "make", "item": "copper_bar", "n": 2}],
            "reward": {}, "extra": true}
    }}"#;

    pub fn quests() -> Quests {
        Quests::of(RULES).unwrap()
    }

    #[test]
    fn a_quest_opens_counts_and_pays() {
        let (r, q) = (crate::craft::tests::rules(), quests());
        let mut b = r.fresh();
        assert_eq!((q.state(&b, "a_wolves"), q.state(&b, "b_wood"), q.state(&b, "none")), (State::Offer, State::Locked, State::Locked));
        assert_eq!(q.matters(&b, "bram"), vec![("a_wolves".to_string(), Matter::Offer)]);
        assert_eq!(q.marks(&b).get("bram"), Some(&"!"));
        // nothing counts before it is taken; taken, a kill of its kind counts, another kind does not, never past the goal
        assert_eq!(q.note(&r, &mut b, Ev::Kill("boar")), (false, vec![]));
        assert!(q.take(&mut b, "b_wood").is_err());
        q.take(&mut b, "a_wolves").unwrap();
        assert!(q.take(&mut b, "a_wolves").is_err());
        assert_eq!(q.note(&r, &mut b, Ev::Kill("wolf")), (false, vec![]));
        assert_eq!(q.note(&r, &mut b, Ev::Kill("boar")), (true, vec![]));
        assert!(!q.ready(&b, "a_wolves") && q.matters(&b, "bram") == vec![("a_wolves".to_string(), Matter::Wait)] && q.marks(&b).is_empty());
        assert!(q.hand_in(&r, &mut b, "a_wolves", |_| true).is_err());
        assert_eq!(q.note(&r, &mut b, Ev::Kill("boar")), (true, vec!["a_wolves".to_string()]));
        assert_eq!(q.note(&r, &mut b, Ev::Kill("boar")), (false, vec![]));
        assert_eq!(b.q["a_wolves"], Standing { s: "on".into(), p: vec![2] });
        assert_eq!(q.marks(&b).get("bram"), Some(&"?"));
        // handed in: every kind of reward (a material named among the things is counted; an unknown recipe is not given)
        let bag = b.bag.len();
        let got = q.hand_in(&r, &mut b, "a_wolves", |k| k == "copper_bar").unwrap();
        assert_eq!(got, json!({"things": ["copper_sword"], "mat": [["scrap_iron", 1], ["oak_log", 3]], "bp": [["copper_bar", 12.5]], "points": [["sword", 5.0]]}));
        assert_eq!(b.bag.len(), bag + 2);
        assert_eq!(b.bag.last().unwrap().1, "bp:copper_bar");
        assert_eq!(b.bag.last().unwrap().2, json!({"qr": 12.5}));
        assert_eq!((b.mat["oak_log"], b.sk["sword"]), (3, 5.0));
        assert_eq!(q.state(&b, "a_wolves"), State::Done);
        // the next one opens; its word, its take, what is made and what is brought (taken at the hand-in)
        assert_eq!(q.marks(&b).get("bram"), Some(&"!"));
        q.take(&mut b, "b_wood").unwrap();
        assert_eq!(q.matters(&b, "sitter"), vec![("b_wood".to_string(), Matter::Word(2))]);
        assert!(!q.word(&mut b, "b_wood", 2) && !q.word(&mut b, "b_wood", 2));
        assert!(q.matters(&b, "sitter").is_empty());
        assert_eq!(q.note(&r, &mut b, Ev::Gather("tree")), (true, vec![]));
        assert_eq!(q.note(&r, &mut b, Ev::Make("copper_bar", 2)), (true, vec!["b_wood".to_string()]));
        assert!(q.ready(&b, "b_wood"), "three logs are there");
        assert_eq!(q.matters(&b, "odo"), vec![("b_wood".to_string(), Matter::In)]);
        assert_eq!(q.matters(&b, "bram"), vec![("b_wood".to_string(), Matter::Wait)]);
        b.mat.insert("oak_log".into(), 1);
        assert!(!q.ready(&b, "b_wood") && q.matters(&b, "odo").is_empty(), "one log is not two");
        b.mat.insert("oak_log".into(), 5);
        q.hand_in(&r, &mut b, "b_wood", |_| true).unwrap();
        assert_eq!(b.mat["oak_log"], 3);
        // kept and read back
        let back: Book = serde_json::from_str(&serde_json::to_string(&b).unwrap()).unwrap();
        assert_eq!(back.q, b.q);
        // (dev) set
        assert!(q.set(&mut b, "a_wolves", "ready") && q.ready(&b, "a_wolves"));
        assert!(q.set(&mut b, "a_wolves", "none") && q.state(&b, "a_wolves") == State::Offer && !q.set(&mut b, "nope", "on"));
    }
}
