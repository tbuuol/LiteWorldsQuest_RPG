//! Quests: what villagers ask of a player, as data (content/core/rules/quests.json). The house keeps each player's
//! standing in the book (`q`: quest -> {s: "on" | "done", p: a count per goal}) and decides everything: what is open
//! (those named in `after` done), what counts (a felling blow, a take that gave something, a thing made, a word with
//! someone: from the moment the quest is taken), when it is done, and what is given for it. `have` goals are looked at
//! when the quest is handed in (things of the bag that are not worn, and materials). The old game's rule (rpg.js,
//! questProgress / questTurn): a count never passes its goal; what is brought is taken; the reward is given outright.

//!
//! The goals a quest may have (quests.json, "goals": [...]), each counted from the moment the quest is taken:
//!   {"type": "kill", "what": "<kind>", "n": 3}      a creature's kind (rules/creatures.json: "wolf", "spider"), "raider"
//!                                                    (one of a raid), or a stationed foe's kind (rules/foes.json "kinds":
//!                                                    "camp_raider", "raider_captain", any boss), felled by the player
//!   {"type": "have", "item": "<item or material>", "n": 3, "take": true}   owned when handing in; taken if "take"
//!                                                    (the old game's "bring")
//!   {"type": "make", "item": "<item or material>" | "weapon", "n": 1}      made at a bench by the player
//!   {"type": "gather", "kind": "tree" | "herb" | "stone" | "<vein kind>", "n": 5}   takes that gave something
//!   {"type": "talk", "to": "<villager id>", "say": "<what it says>"}       a word with a villager of any place
//!   {"type": "reach", "zone": "<id of world/zones.json>"}                  the player comes into that land
//!   {"type": "reach", "place": "<a place file's id>"}                      the player comes to that place (its box)
//! "giver" and "turnin" are villager ids of any place. A reward never holds a rune.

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
    /// come somewhere: "zone:<id>" or "place:<id>"
    Reach { at: String },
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
    /// the guild's daily orders, if the game has any (counted with the quests; their names carry `DAILY` before them)
    pub daily: Option<Dailies>,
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
    /// the player came somewhere: "zone:<id>" or "place:<id>"
    Reach(&'a str),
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

/// One goal of a quest or of a daily order, as the data has it.
fn goal_of(id: &str, g: &Value) -> Result<Goal, String> {
    let n = |g: &Value| g["n"].as_u64().unwrap_or(1).max(1) as u32;
    Ok(match g["type"].as_str().unwrap_or("") {
        "kill" => Goal::Kill { what: text(g, "what"), n: n(g) },
        "have" => Goal::Have { item: text(g, "item"), n: n(g), take: g["take"].as_bool().unwrap_or(false) },
        "make" => Goal::Make { item: text(g, "item"), n: n(g) },
        "gather" => Goal::Gather { kind: text(g, "kind"), n: n(g) },
        "talk" => Goal::Talk { to: text(g, "to"), say: text(g, "say") },
        "reach" => match (g["zone"].as_str(), g["place"].as_str()) {
            (Some(z), _) => Goal::Reach { at: format!("zone:{z}") },
            (None, Some(p)) => Goal::Reach { at: format!("place:{p}") },
            _ => return Err(format!("{id}: a reach goal names neither zone nor place")),
        },
        other => return Err(format!("{id}: a goal of unknown type '{other}'")),
    })
}

// ---- the daily orders of the adventurers' guild -----------------------------------------------------------------------
// content/core/rules/dailies.json: {"orders": [{"id", "text", "goal": one goal as a quest has them (kill / have with
// take / gather / make), "reward": {"points": {"<skill|attr>": n}, "items": [[id, n]], "mat": [[id, n]]}}]}. Each real
// day (the UTC date) three of the pool are on offer, the same for everybody (drawn by the date). A player takes an
// order at the guild master (a villager with "dailies": true), it counts from then on, and is claimed there once it is
// done; the book keeps the day's standing (`dq`: {day, o: {id: {p, claimed}}}) and forgets it when the date changes.
// The list is a list on purpose: later, orders posted by players can stand in it beside these.

pub struct Daily {
    pub id: String,
    pub text: String,
    pub goal: Goal,
    pub reward: Reward,
}

pub struct Dailies {
    pub pool: Vec<Daily>,
    /// the date the offer is of ("2026-12-13"), and the orders on offer (indexes into the pool)
    pub day: String,
    pub today: Vec<usize>,
}

/// How one of the day's orders stands with a player: it is in the book only once taken.
#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Default)]
pub struct DailyStanding {
    #[serde(default)]
    pub p: u32,
    #[serde(default)]
    pub claimed: bool,
}

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Default)]
pub struct DailyBook {
    #[serde(default)]
    pub day: String,
    #[serde(default)]
    pub o: BTreeMap<String, DailyStanding>,
}

impl DailyBook {
    pub fn is_empty(&self) -> bool {
        self.o.is_empty()
    }
}

/// orders on offer each day
pub const PER_DAY: usize = 3;
/// how a daily order is named where quests are named (the "ready" notice)
pub const DAILY: &str = "daily:";

/// The UTC date of a moment (seconds since 1970) as "YYYY-MM-DD".
pub fn utc_day(unix: u64) -> String {
    // (days to a civil date: Howard Hinnant's algorithm)
    let z = (unix / 86400) as i64 + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02}")
}

impl Dailies {
    pub fn load(content: &Path) -> Option<Dailies> {
        let f = content.join("core/rules/dailies.json");
        match std::fs::read_to_string(&f).map_err(|e| e.to_string()).and_then(|s| Dailies::of(&s)) {
            Ok(d) => {
                eprintln!("dailies: {} orders, {} a day", d.pool.len(), PER_DAY.min(d.pool.len()));
                Some(d)
            }
            Err(e) => {
                eprintln!("lwq-house: {}: {e}: no daily orders", f.display());
                None
            }
        }
    }

    pub fn of(s: &str) -> Result<Dailies, String> {
        let v: Value = serde_json::from_str(s).map_err(|e| e.to_string())?;
        let mut pool = Vec::new();
        for o in v["orders"].as_array().ok_or("no orders list")? {
            let id = text(o, "id");
            if id.is_empty() || pool.iter().any(|d: &Daily| d.id == id) {
                return Err(format!("an order without a name of its own ('{id}')"));
            }
            let goal = goal_of(&id, &o["goal"])?;
            if matches!(goal, Goal::Talk { .. } | Goal::Reach { .. }) {
                return Err(format!("{id}: a daily order is to fell, bring, gather or make"));
            }
            let r = &o["reward"];
            let pairs = |v: &Value| -> Vec<(String, f64)> {
                v.as_array().into_iter().flatten().filter_map(|x| Some((x.get(0)?.as_str()?.to_string(), x.get(1).and_then(|n| n.as_f64()).unwrap_or(1.0)))).collect()
            };
            // (points: a table {skill: n}, or pairs as quests have them)
            let points = match r["points"].as_object() {
                Some(t) => t.iter().filter_map(|(k, n)| Some((k.clone(), n.as_f64()?))).collect(),
                None => pairs(&r["points"]),
            };
            let things = pairs(&r["items"]).into_iter().flat_map(|(k, n)| std::iter::repeat(k).take(n.max(0.0) as usize)).collect();
            let mat = pairs(&r["mat"]).into_iter().map(|(k, n)| (k, n.max(0.0) as u32)).collect();
            pool.push(Daily { id, text: text(o, "text"), goal, reward: Reward { things, mat, bp: Vec::new(), points } });
        }
        Ok(Dailies { pool, day: String::new(), today: Vec::new() })
    }

    /// The date is this now: a new date brings a new offer (true), drawn by the date alone.
    pub fn set_day(&mut self, day: &str) -> bool {
        if self.day == day {
            return false;
        }
        self.day = day.to_string();
        // (FNV-1a of the date seeds a small generator; a partial shuffle picks the day's orders)
        let mut s = day.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3));
        let mut next = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 33) as usize
        };
        let mut all: Vec<usize> = (0..self.pool.len()).collect();
        let n = PER_DAY.min(all.len());
        for i in 0..n {
            let j = i + next() % (all.len() - i);
            all.swap(i, j);
        }
        all.truncate(n);
        self.today = all;
        true
    }

    fn at(&self, id: &str) -> Option<&Daily> {
        self.today.iter().map(|i| &self.pool[*i]).find(|d| d.id == id)
    }

    /// The book's standing is of today, or it is forgotten.
    fn fresh(&self, b: &mut Book) {
        if b.dq.day != self.day {
            b.dq = DailyBook { day: self.day.clone(), o: BTreeMap::new() };
        }
    }

    fn n(g: &Goal) -> u32 {
        match g {
            Goal::Kill { n, .. } | Goal::Make { n, .. } | Goal::Gather { n, .. } | Goal::Have { n, .. } => *n,
            Goal::Talk { .. } | Goal::Reach { .. } => 1,
        }
    }

    /// How far a taken order is: what was counted, or (to bring) what the book holds of it now.
    fn progress(d: &Daily, st: &DailyStanding, b: &Book) -> u32 {
        match &d.goal {
            Goal::Have { item, n, .. } => Quests::has(b, item).min(*n),
            g => st.p.min(Dailies::n(g)),
        }
    }

    fn reward_view(r: &Reward) -> Value {
        let mut items: Vec<(String, u32)> = Vec::new();
        for t in &r.things {
            match items.iter_mut().find(|(k, _)| k == t) {
                Some(e) => e.1 += 1,
                None => items.push((t.clone(), 1)),
            }
        }
        json!({"points": r.points, "items": items, "mat": r.mat})
    }

    /// The day's orders as this book stands with them: [{id, text, p, n, taken, done, claimed, reward}].
    pub fn list(&self, b: &Book) -> Value {
        let today = b.dq.day == self.day;
        Value::Array(
            self.today
                .iter()
                .map(|i| {
                    let d = &self.pool[*i];
                    let st = b.dq.o.get(&d.id).filter(|_| today);
                    let (n, p) = (Dailies::n(&d.goal), st.map_or(0, |st| if st.claimed { Dailies::n(&d.goal) } else { Dailies::progress(d, st, b) }));
                    json!({"id": d.id, "text": d.text, "p": p, "n": n, "taken": st.is_some(), "done": st.is_some() && p >= n,
                           "claimed": st.is_some_and(|st| st.claimed), "reward": Dailies::reward_view(&d.reward)})
                })
                .collect(),
        )
    }

    pub fn take(&self, b: &mut Book, id: &str) -> Result<(), String> {
        let Some(d) = self.at(id) else { return Err("that order is not on the board today".into()) };
        self.fresh(b);
        if b.dq.o.contains_key(&d.id) {
            return Err("you have that order already".into());
        }
        b.dq.o.insert(d.id.clone(), DailyStanding::default());
        Ok(())
    }

    /// A done order is claimed: what was to be brought is taken, the reward given, once. What was given
    /// ({things, mat, points}), or why not.
    pub fn claim(&self, rules: &Rules, b: &mut Book, id: &str) -> Result<Value, String> {
        let Some(d) = self.at(id) else { return Err("that order is not on the board today".into()) };
        self.fresh(b);
        let Some(st) = b.dq.o.get(&d.id).cloned() else { return Err("you have not taken that order".into()) };
        if st.claimed {
            return Err("that order is paid already".into());
        }
        if Dailies::progress(d, &st, b) < Dailies::n(&d.goal) {
            return Err("it is not done yet".into());
        }
        if let Goal::Have { item, n, take: true } = &d.goal {
            Quests::take_from(b, item, *n);
        }
        let (mut things, mut mat, mut points) = (Vec::new(), Vec::new(), Vec::new());
        for t in &d.reward.things {
            match rules.material(t) {
                Some(true) => {
                    *b.mat.entry(t.clone()).or_insert(0) += 1;
                    mat.push(json!([t, 1]));
                }
                // (no order pays a rune: they are taken from the mighty)
                Some(false) if !rules.item(t).is_some_and(|it| it["rune"].as_bool() == Some(true) || it["rune"].is_string()) => {
                    b.bag.push(Entry(b.n, t.clone(), Value::Null));
                    b.n += 1;
                    things.push(json!(t));
                }
                _ => {}
            }
        }
        for (m, n) in &d.reward.mat {
            if rules.material(m) == Some(true) && *n > 0 {
                *b.mat.entry(m.clone()).or_insert(0) += n;
                mat.push(json!([m, n]));
            }
        }
        for (k, n) in &d.reward.points {
            rules.add_points(b, k, *n);
            points.push(json!([k, n]));
        }
        b.dq.o.insert(d.id.clone(), DailyStanding { p: Dailies::n(&d.goal), claimed: true });
        Ok(json!({"things": things, "mat": mat, "points": points}))
    }

    /// Something happened: the taken orders of today that ask for it count it. Whether anything was counted, and
    /// the orders it brought to their goal.
    fn count(&self, rules: &Rules, b: &mut Book, ev: &Ev) -> (bool, Vec<String>) {
        if b.dq.o.is_empty() || b.dq.day != self.day {
            return (false, Vec::new());
        }
        let (mut any, mut met) = (false, Vec::new());
        for i in &self.today {
            let d = &self.pool[*i];
            let Some(st) = b.dq.o.get_mut(&d.id).filter(|st| !st.claimed) else { continue };
            let (n, by) = match (&d.goal, ev) {
                (Goal::Kill { what, n }, Ev::Kill(k)) if what == k => (*n, 1),
                (Goal::Make { item, n }, Ev::Make(k, made)) if item == k || (item == "weapon" && rules.item(k).is_some_and(|it| it["dmg"].is_array())) => (*n, *made),
                (Goal::Gather { kind, n }, Ev::Gather(k)) if kind == k => (*n, 1),
                _ => continue,
            };
            if st.p < n {
                st.p = (st.p + by).min(n);
                any = true;
                if st.p >= n {
                    met.push(d.id.clone());
                }
            }
        }
        (any, met)
    }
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
            let mut goals = Vec::new();
            for g in q["goals"].as_array().into_iter().flatten() {
                goals.push(goal_of(id, g)?);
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
        Ok(Quests { quests, daily: None })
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

    /// What is brought is taken: materials first, then things of the bag that are not worn.
    fn take_from(b: &mut Book, item: &str, n: u32) {
        let mut left = n;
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

    /// Is every goal that is counted met (kills, takes, things made, words)?
    fn counted(q: &Quest, st: &Standing) -> bool {
        q.goals.iter().enumerate().all(|(i, g)| {
            let have = st.p.get(i).copied().unwrap_or(0);
            match g {
                Goal::Kill { n, .. } | Goal::Make { n, .. } | Goal::Gather { n, .. } => have >= *n,
                Goal::Talk { .. } | Goal::Reach { .. } => have >= 1,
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
                    (Goal::Reach { at }, Ev::Reach(k)) if at == k => (1, 1),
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
        if let Some(d) = &self.daily {
            let (counted, done) = d.count(rules, b, &ev);
            any |= counted;
            met.extend(done.into_iter().map(|id| format!("{DAILY}{id}")));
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
            Quests::take_from(b, item, *n);
        }
        let (mut things, mut mat, mut bp, mut points) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        for t in &q.reward.things {
            match rules.material(t) {
                Some(true) => {
                    *b.mat.entry(t.clone()).or_insert(0) += 1;
                    mat.push(json!([t, 1]));
                }
                Some(false) => {
                    // (no quest gives a rune: they are taken from the mighty; should the data still name one, it is left out)
                    if rules.item(t).is_some_and(|it| it["rune"].as_bool() == Some(true) || it["rune"].is_string()) {
                        continue;
                    }
                    let extra = Value::Null;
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
                    Goal::Talk { .. } | Goal::Reach { .. } => 1,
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

    const ORDERS: &str = r#"{"orders": [
        {"id": "a", "text": "Fell two boars.", "goal": {"type": "kill", "what": "boar", "n": 2}, "reward": {"points": {"sword": 0.5}, "items": [["copper_sword", 1], ["rune_heavy", 1]]}},
        {"id": "b", "text": "Bring two logs.", "goal": {"type": "have", "item": "oak_log", "n": 2, "take": true}, "reward": {"mat": [["scrap_iron", 3]]}},
        {"id": "c", "text": "Fell wood.", "goal": {"type": "gather", "kind": "tree", "n": 2}, "reward": {}},
        {"id": "d", "text": "Fell a wolf.", "goal": {"type": "kill", "what": "wolf", "n": 1}, "reward": {}},
        {"id": "e", "text": "Make a bar.", "goal": {"type": "make", "item": "copper_bar", "n": 1}, "reward": {}},
        {"id": "f", "text": "Fell spiders.", "goal": {"type": "kill", "what": "spider", "n": 3}, "reward": {}},
        {"id": "g", "text": "Bring iron.", "goal": {"type": "have", "item": "scrap_iron", "n": 1, "take": true}, "reward": {}}]}"#;

    #[test]
    fn the_date_is_told_as_a_date() {
        assert_eq!((utc_day(0), utc_day(86399), utc_day(86400), utc_day(951782400), utc_day(1797120000)), ("1970-01-01".into(), "1970-01-01".into(), "1970-01-02".into(), "2000-02-29".into(), "2026-12-13".to_string()));
    }

    #[test]
    fn three_orders_a_day_the_same_for_all_and_others_another_day() {
        assert!(Dailies::of(r#"{"orders": [{"id": "x", "goal": {"type": "talk", "to": "bram"}}]}"#).is_err());
        assert!(Dailies::of(r#"{"orders": [{"id": "x", "goal": {"type": "kill", "what": "wolf"}}, {"id": "x", "goal": {"type": "kill", "what": "wolf"}}]}"#).is_err());
        let (mut d, mut e) = (Dailies::of(ORDERS).unwrap(), Dailies::of(ORDERS).unwrap());
        assert!(d.set_day("2026-12-13") && !d.set_day("2026-12-13") && e.set_day("2026-12-13"));
        let ids = |d: &Dailies| d.today.iter().map(|i| d.pool[*i].id.clone()).collect::<Vec<_>>();
        assert_eq!((ids(&d).len(), ids(&d)), (3, ids(&e)));
        let mut seen = std::collections::BTreeSet::new();
        for day in 1..=28 {
            assert!(e.set_day(&format!("2026-11-{day:02}")));
            let mut t = ids(&e);
            seen.insert(t.clone());
            t.sort();
            t.dedup();
            assert_eq!(t.len(), 3, "three different orders");
        }
        assert!(seen.len() > 10, "the offer changes with the date ({} offers in 28 days)", seen.len());
    }

    #[test]
    fn an_order_is_taken_counted_claimed_once_and_gone_the_next_day() {
        let r = crate::craft::tests::rules();
        let mut q = quests();
        let mut d = Dailies::of(ORDERS).unwrap();
        d.day = "2026-12-13".into();
        d.today = vec![0, 1, 2];
        q.daily = Some(d);
        let d = || q.daily.as_ref().unwrap();
        let mut b = r.fresh();
        let at = |b: &Book, id: &str| d().list(b).as_array().unwrap().iter().find(|o| o["id"] == id).unwrap().clone();
        assert_eq!(at(&b, "a"), json!({"id": "a", "text": "Fell two boars.", "p": 0, "n": 2, "taken": false, "done": false, "claimed": false,
            "reward": {"points": [["sword", 0.5]], "items": [["copper_sword", 1], ["rune_heavy", 1]], "mat": []}}));
        // not taken: nothing counts, nothing is claimed; not of today: not to be taken
        assert_eq!(q.note(&r, &mut b, Ev::Kill("boar")), (false, vec![]));
        assert_eq!((d().claim(&r, &mut b, "a").unwrap_err().as_str(), d().take(&mut b, "d").unwrap_err().as_str()), ("you have not taken that order", "that order is not on the board today"));
        d().take(&mut b, "a").unwrap();
        assert!(d().take(&mut b, "a").is_err());
        assert_eq!(b.dq, DailyBook { day: "2026-12-13".into(), o: [("a".to_string(), DailyStanding::default())].into() });
        // counted, never past the goal; met: told with the quests' notices under "daily:<id>"
        assert_eq!(q.note(&r, &mut b, Ev::Kill("wolf")), (false, vec![]));
        assert_eq!(q.note(&r, &mut b, Ev::Kill("boar")), (true, vec![]));
        assert_eq!((at(&b, "a")["p"].clone(), d().claim(&r, &mut b, "a").unwrap_err()), (json!(1), "it is not done yet".to_string()));
        assert_eq!(q.note(&r, &mut b, Ev::Kill("boar")), (true, vec!["daily:a".to_string()]));
        assert_eq!(q.note(&r, &mut b, Ev::Kill("boar")), (false, vec![]));
        assert_eq!((at(&b, "a")["p"].clone(), at(&b, "a")["done"].clone()), (json!(2), json!(true)));
        // claimed once: the sword and the points, never the rune
        let (bag, sword) = (b.bag.len(), b.sk.get("sword").copied().unwrap_or(0.0));
        assert_eq!(d().claim(&r, &mut b, "a").unwrap(), json!({"things": ["copper_sword"], "mat": [], "points": [["sword", 0.5]]}));
        assert_eq!((b.bag.len(), b.bag.last().unwrap().1.as_str(), b.sk["sword"] - sword), (bag + 1, "copper_sword", 0.5));
        assert_eq!((d().claim(&r, &mut b, "a").unwrap_err().as_str(), at(&b, "a")["claimed"].clone()), ("that order is paid already", json!(true)));
        // to bring: what the book holds counts, and is taken on the claim
        d().take(&mut b, "b").unwrap();
        b.mat.insert("oak_log".into(), 1);
        assert_eq!((at(&b, "b")["p"].clone(), at(&b, "b")["done"].clone()), (json!(1), json!(false)));
        b.mat.insert("oak_log".into(), 5);
        assert_eq!(d().claim(&r, &mut b, "b").unwrap(), json!({"things": [], "mat": [["scrap_iron", 3]], "points": []}));
        assert_eq!((b.mat["oak_log"], b.mat["scrap_iron"]), (3, 3));
        // gathering counts by the work's kind
        d().take(&mut b, "c").unwrap();
        assert_eq!(q.note(&r, &mut b, Ev::Gather("tree")), (true, vec![]));
        // the next day: yesterday's standing counts no more and is dropped with the first take
        let mut q = q;
        let d2 = q.daily.as_mut().unwrap();
        d2.day = "2026-12-14".into();
        assert_eq!(q.note(&r, &mut b, Ev::Gather("tree")), (false, vec![]));
        let d = q.daily.as_ref().unwrap();
        assert!(d.list(&b).as_array().unwrap().iter().all(|o| o["taken"] == false && o["p"] == 0 && o["claimed"] == false));
        d.take(&mut b, "a").unwrap();
        assert_eq!(b.dq, DailyBook { day: "2026-12-14".into(), o: [("a".to_string(), DailyStanding::default())].into() });
        // the book keeps it, and one without orders keeps nothing
        let kept: Book = serde_json::from_str(&serde_json::to_string(&b).unwrap()).unwrap();
        assert_eq!(kept.dq, b.dq);
        assert!(!serde_json::to_string(&r.fresh()).unwrap().contains("dq"));
    }

    /// The shipped orders (LWQ_CONTENT): they read, and name only things and kinds the game has.
    #[test]
    #[ignore]
    fn the_shipped_orders_name_what_there_is() {
        let Ok(dir) = std::env::var("LWQ_CONTENT") else { return };
        let dir = std::path::PathBuf::from(dir);
        let d = Dailies::load(&dir).expect("dailies.json");
        let r = Rules::load(&dir).unwrap();
        let read = |f: &str| serde_json::from_str::<Value>(&std::fs::read_to_string(dir.join(f)).unwrap()).unwrap();
        let (creatures, foes, gather) = (read("core/rules/creatures.json"), read("core/rules/foes.json"), read("core/rules/gather.json"));
        assert!(d.pool.len() >= 12);
        for o in &d.pool {
            match &o.goal {
                Goal::Kill { what, .. } => assert!(what == "raider" || creatures["kinds"][what].is_object() || foes["kinds"][what].is_object(), "{}: no kind {what}", o.id),
                Goal::Have { item, take, .. } => assert!(r.item(item).is_some() && *take, "{}: no item {item}", o.id),
                Goal::Gather { kind, .. } => assert!(gather["kinds"][kind].is_object() || ["tree", "herb", "stone"].contains(&kind.as_str()), "{}: no kind {kind}", o.id),
                _ => {}
            }
            for t in o.reward.things.iter().chain(o.reward.mat.iter().map(|m| &m.0)) {
                let it = r.item(t).unwrap_or_else(|| panic!("{}: no item {t}", o.id));
                assert!(it["rune"].is_null(), "{}: pays a rune", o.id);
            }
            assert!(o.reward.points.iter().all(|(k, n)| *n > 0.0 && *n <= 3.0 && !k.is_empty()), "{}: points", o.id);
        }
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
        // a goal to come somewhere: a land or a place, counted once
        let q2 = Quests::of(r#"{"quests": {"c": {"giver": "bram", "goals": [{"type": "reach", "zone": "cove"}, {"type": "reach", "place": "camp"}], "reward": {}}}}"#).unwrap();
        q2.take(&mut b, "c").unwrap();
        assert_eq!(q2.note(&r, &mut b, Ev::Reach("zone:beach")), (false, vec![]));
        assert_eq!(q2.note(&r, &mut b, Ev::Reach("zone:cove")), (true, vec![]));
        assert_eq!(q2.note(&r, &mut b, Ev::Reach("place:camp")), (true, vec!["c".to_string()]));
        assert!(q2.ready(&b, "c") && Quests::of(r#"{"quests": {"c": {"giver": "bram", "goals": [{"type": "reach"}]}}}"#).is_err());
        b.q.remove("c");
        // kept and read back
        let back: Book = serde_json::from_str(&serde_json::to_string(&b).unwrap()).unwrap();
        assert_eq!(back.q, b.q);
        // (dev) set
        assert!(q.set(&mut b, "a_wolves", "ready") && q.ready(&b, "a_wolves"));
        assert!(q.set(&mut b, "a_wolves", "none") && q.state(&b, "a_wolves") == State::Offer && !q.set(&mut b, "nope", "on"));
    }
}
