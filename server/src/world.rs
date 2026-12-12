//! The simulation: one task owns the world and steps it at a fixed tick. Connections only hand it events; it is
//! the single place where anything about the game changes, so there are no locks around the game state.

mod errand;
mod gate;
mod harvest;
mod spells;
mod workshop;
mod wild;

use crate::ground::Ground;
use crate::book::{Book, Rules};
use crate::fight::{self, Dice};
use crate::look::Looks;
use crate::pace::Heights;
use crate::places::{self, Places};
use crate::proto::{self, SnapEntry};
use crate::store::{Saved, Store};
use crate::things::r3;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc;

pub const HZ: u32 = 20;
/// how far a player sees other things (metres)
const VIEW: f32 = 160.0;
/// grid cell for finding who is near whom
const CELL: f32 = 32.0;
/// walking / running speed the client may not exceed (m/s), with some slack for lag
const WALK: f32 = 4.6;
const RUN: f32 = 7.8;
const SLACK: f32 = 1.3;
/// the land's solids count this much thinner for a player's step than the client has them (metres)
const LAND_SLACK: f32 = 0.15;
/// how high above the ground a player may be (a jump, a ledge)
const AIR: f32 = 3.2;
/// at most this many messages a second from one connection
const RATE: u32 = 60;
const SAVE_EVERY: Duration = Duration::from_secs(30);
/// how close a player must stand to talk to a villager (metres)
const TALK: f32 = 4.0;
/// how long a villager stays with someone who spoke to it (seconds)
const TALK_STAYS: u32 = 6;
/// how near a player must stand to a seat to sit down on it (metres)
const SEAT_REACH: f32 = 2.5;
/// a seat is taken if someone is this near to it (metres)
const SEAT_NEAR: f32 = 0.4;
/// seconds a villager takes to get up from its bed (the clip's length)
const GET_UP: f32 = 2.1;
/// the world's clock, as the client's (client/src/clock.js): a game day is six real hours, day 0 began 2026-11-14 UTC
const DAY_S: f64 = 6.0 * 3600.0;
const EPOCH: f64 = 1_794_614_400.0;

pub struct Ident {
    pub key: String,
    pub tag: String,
    pub address: String,
}

pub enum Event {
    Join { conn: u64, ident: Ident, out: mpsc::UnboundedSender<Out> },
    Bin { conn: u64, data: Vec<u8> },
    Text { conn: u64, data: String },
    Leave { conn: u64 },
    /// the house stops: save everyone and end (open connections still hold senders, so the channel never closes)
    Quit,
}

pub enum Out {
    Bin(Vec<u8>),
    Text(String),
    Close(String),
}

struct Player {
    id: u32,
    conn: u64,
    key: String,
    tag: String,
    out: mpsc::UnboundedSender<Out>,
    pos: [f32; 3],
    yaw: u16,
    pitch: i16,
    anim: u8,
    moved_at: Instant,
    changed: bool,
    known: HashSet<u32>,
    rate_n: u32,
    rate_at: Instant,
    saved_at: Instant,
    /// the next line each villager will say to this player
    talked: HashMap<u32, usize>,
    /// how this player looks (a checked recipe), once chosen
    look: Option<Value>,
    /// what it can do and owns (book.rs)
    book: Book,
    /// how fast this body walks (pace.rs): the speeds it may not exceed are times this
    pace: f32,
    /// the seat it sits on
    seat: Option<Sit>,
    /// it is getting up from its seat until this tick (0: it is not)
    rise: u32,
    /// hit points now (they come back out of the fight) and the most the book gives
    hp: f32,
    max: i64,
    /// what the player was last told of them
    hp_told: (i64, i64),
    hp_told_at: u32,
    /// the tick from which the next blow may fall (the right hand's, `main`), and the tick something last hurt
    blow_at: u32,
    hurt_at: u32,
    /// the tick from which the left hand's (`off`) next blow may fall: each hand has its own swing
    blow_off: u32,
    /// the weapons are drawn (else they are put away: the first blow or rune only draws them); not kept
    drawn: bool,
    /// the shield is held up: a blow from the front does half, and the right hand's blow is the shield's
    blocking: bool,
    /// struck down: it lies until this tick, then stands in the hall again (0: it is up)
    down_until: u32,
    /// the book changed by learning and the owner was not told yet; when it was last told
    learnt: bool,
    rec_at: u32,
    /// what it is gathering from (world/harvest.rs)
    work: Option<harvest::Work>,
    /// what it is making at a bench (world/workshop.rs)
    crafting: Option<workshop::Crafting>,
    /// the villager it speaks with about a quest (world/errand.rs), and the marks it was last told
    talking: Option<u32>,
    marks_told: Option<String>,
    /// a battle cry runs: every blow times this, until this tick (world/spells.rs)
    boost: (f32, u32),
    /// the runes' cooldowns: a rune's key -> the tick from which it can be used again (not kept)
    cds: HashMap<String, u32>,
}

/// The blow a hit is: which hand's numbers count (`main`, `off`, or `fist`: a shield's blow), which hand is seen
/// swinging, and whether it is the shield's.
#[derive(Clone, Copy)]
struct Arm {
    stat: &'static str,
    wire: &'static str,
    bash: bool,
}

impl Arm {
    /// the blow's kind as it is told: the weapon's, a shield's blow 'bash'
    fn skill<'a>(&self, of: &'a str) -> &'a str {
        if self.bash {
            "bash"
        } else {
            of
        }
    }
}

impl Player {
    /// The blow a hit with this hand ('off': the left; anything else: the right) would be, if one can fall now: the
    /// player up and not seated, that hand's swing over. A shield does not strike by a plain hit; while it is held
    /// up the right hand's hit is the shield's blow instead (a fist's, on the left hand's time).
    fn arm(&self, rules: &Rules, hand: &str, tick: u32) -> Option<Arm> {
        if self.down_until != 0 || self.seat.is_some() {
            return None;
        }
        let arm = match hand {
            "off" if rules.shield(&self.book) => return None,
            "off" => Arm { stat: "off", wire: "off", bash: false },
            _ if self.blocking => Arm { stat: "fist", wire: "off", bash: true },
            _ => Arm { stat: "main", wire: "main", bash: false },
        };
        (tick >= if arm.wire == "off" { self.blow_off } else { self.blow_at }).then_some(arm)
    }

    /// that hand swung: its next blow after the swing
    fn swung(&mut self, arm: Arm, tick: u32) {
        let next = tick + (fight::SWING * HZ as f32).ceil() as u32;
        if arm.wire == "off" {
            self.blow_off = next;
        } else {
            self.blow_at = next;
        }
    }

    /// A blow of `dmg` (after the armour) that landed, from `from`: with the shield up and the striker in the half
    /// before the player it is blocked: half of it, at least 1. How it is told, and what it takes.
    fn blocked(&self, from: Option<[f32; 3]>, dmg: i64) -> (&'static str, i64) {
        match from {
            Some(f) if self.blocking && fight::before(self.pos, self.yaw, f[0], f[2], std::f32::consts::FRAC_PI_2) => ("block", (dmg / 2).max(1)),
            _ => ("hit", dmg),
        }
    }
}

struct Sit {
    /// which seat (index into Places::seats)
    #[allow(dead_code)]
    seat: usize,
    /// where it stands once it is up: the point before the seat
    stand: [f32; 3],
}

impl Player {
    fn send_text(&self, v: Value) {
        let _ = self.out.send(Out::Text(v.to_string()));
    }
    fn saved(&self) -> Saved {
        // (one who sits is kept as standing before the seat: coming back, it stands)
        let pos = self.seat.as_ref().map(|s| s.stand).unwrap_or(self.pos);
        Saved { zone: "world".into(), pos, yaw: self.yaw as f32 / proto::TURN, look: self.look.clone(), book: Some(self.book.clone()) }
    }
}

pub struct World {
    /// local test only (LWQ_DEV): players may jump anywhere ({"t": "tp", "x", "z"})
    pub dev: bool,
    ground: Arc<Ground>,
    places: Places,
    store: Store,
    looks: Looks,
    rules: Rules,
    heights: Heights,
    spawn: [f32; 3],
    players: HashMap<u64, Player>, // by connection
    next_id: u32,
    tick: u32,
    /// villagers that turned or moved this tick
    npc_changed: HashSet<u32>,
    /// (dev) the clock set forward by this many game hours
    clock_shift: f64,
    /// the hour of the last tick (what grows and burns at an hour happens when the clock passes it)
    last_hour: f32,
    /// the dice every blow is rolled with
    dice: Box<dyn Dice + Send>,
    /// the fight at the gate (world/gate.rs); none: no raids
    gate: Option<gate::Gate>,
    /// the creatures of the land (world/wild.rs); none: there are none
    wild: Option<wild::Wild>,
    /// what grows and lies on the land (land.rs); none: the land is bare
    land: Option<crate::land::Land>,
    /// gathering (world/harvest.rs); none: nothing is gathered
    harvest: Option<harvest::Harvest>,
    /// crafting (world/workshop.rs); none: nothing is crafted
    craft: Option<crate::craft::Craft>,
    /// the quests (world/errand.rs); none: villagers only say their lines
    quests: Option<crate::quests::Quests>,
    /// the runes' rules (content/core/rules/runes.json; none: no abilities), and the poisons that run
    runes: Option<crate::runes::Runes>,
    dots: Vec<spells::Dot>,
}

fn cell_of(x: f32, z: f32) -> (i32, i32) {
    ((x / CELL).floor() as i32, (z / CELL).floor() as i32)
}

impl World {
    pub fn new(ground: Arc<Ground>, places: Places, store: Store, looks: Looks, rules: Rules, heights: Heights, spawn: [f32; 3]) -> World {
        let mut places = places;
        if let Some(m) = store.load_doors() {
            places.set_door_states(&m);
        }
        let mut w = World {
            dev: false,
            ground,
            places,
            store,
            looks,
            rules,
            heights,
            spawn,
            players: HashMap::new(),
            next_id: 1,
            tick: 0,
            npc_changed: HashSet::new(),
            clock_shift: 0.0,
            last_hour: 0.0,
            dice: Box::new(fight::Rolls::new()),
            gate: None,
            wild: None,
            land: None,
            harvest: None,
            craft: None,
            quests: None,
            runes: None,
            dots: Vec::new(),
        };
        w.replay_things();
        w
    }

    /// The land's trees, rocks and flowers (land.rs), or none. What lies in something solid of a place (in a house's
    /// wall, a well) is not there: the client does not draw it either.
    pub fn set_land(&mut self, land: Option<crate::land::Land>) {
        self.land = land;
        if let Some(l) = self.land.as_mut() {
            let n = l.mask(|x, z| self.places.is_inside(x, z));
            if n > 0 {
                eprintln!("land: {n} things lie in something of a place and are left out");
            }
        }
    }

    /// What lies about is what the day so far left there (the house starts; (dev) the clock was set). What to tell
    /// everyone.
    fn replay_things(&mut self) -> Vec<Value> {
        let hour = self.hour();
        self.last_hour = hour;
        let ops = self.places.day_ops();
        let said = self.places.things.replay(hour, &ops);
        // the villagers' stages up to this hour are played with it: none of them is still to do
        for n in self.places.npcs.iter_mut() {
            let now = n.day.iter().rposition(|s| s.from <= hour).unwrap_or(n.day.len() - 1);
            n.op = None;
            n.op_done = if n.stage == now { None } else { Some(now) };
        }
        said
    }

    fn tell_all(&self, msgs: Vec<Value>) {
        for m in msgs {
            for q in self.players.values() {
                q.send_text(m.clone());
            }
        }
    }

    pub async fn run(mut self, mut rx: mpsc::UnboundedReceiver<Event>) {
        let mut every = tokio::time::interval(Duration::from_millis(1000 / HZ as u64));
        every.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            tokio::select! {
                ev = rx.recv() => match ev {
                    Some(Event::Quit) | None => break,
                    Some(ev) => self.event(ev),
                },
                _ = every.tick() => self.step(),
            }
        }
        for p in self.players.values() {
            self.store.save(&p.key, &p.tag, p.saved());
        }
        self.store.flush();
    }

    fn event(&mut self, ev: Event) {
        match ev {
            Event::Join { conn, ident, out } => self.join(conn, ident, out),
            Event::Leave { conn } => self.leave(conn),
            Event::Quit => {}
            Event::Bin { conn, data } => {
                if !self.rate_ok(conn) {
                    return;
                }
                if let Some(m) = proto::parse_move(&data) {
                    self.moved(conn, m);
                }
            }
            Event::Text { conn, data } => {
                if !self.rate_ok(conn) {
                    return;
                }
                let Ok(v) = serde_json::from_str::<Value>(&data) else { return };
                if self.dev && v["t"] == "tp" {
                    let ground = self.ground.clone();
                    let (x, z) = (v["x"].as_f64().unwrap_or(0.0) as f32, v["z"].as_f64().unwrap_or(0.0) as f32);
                    if let Some(p) = self.players.get_mut(&conn) {
                        if ground.inside(x, z) {
                            (p.seat, p.rise, p.anim) = (None, 0, 0);
                            p.pos = [x, ground.height(x, z), z];
                            p.moved_at = Instant::now();
                            p.changed = true;
                            let _ = p.out.send(Out::Bin(proto::fix(0, p.pos[0], p.pos[1], p.pos[2])));
                        }
                    }
                    return;
                }
                if self.dev && v["t"] == "raid" {
                    // (dev) a wave of raiders now
                    self.raid_now();
                    return;
                }
                if self.dev && v["t"] == "hour" {
                    // (dev) make it this hour of the day now
                    let want = v["h"].as_f64().unwrap_or(12.0);
                    self.clock_shift = 0.0;
                    self.clock_shift = (want - self.hour() as f64).rem_euclid(24.0);
                    let said = self.replay_things();
                    self.tell_all(said);
                    return;
                }
                if v["t"] == "sit" {
                    self.sit(conn, v["id"].as_str().unwrap_or(""));
                    return;
                }
                if v["t"] == "stand" {
                    self.stand(conn);
                    return;
                }
                if v["t"] == "look" {
                    self.set_look(conn, &v["look"]);
                    return;
                }
                if v["t"] == "hit" {
                    self.hit(conn, &v["on"], if v["hand"] == "off" { "off" } else { "main" });
                    return;
                }
                if v["t"] == "draw" {
                    self.draw(conn, v["on"] != false);
                    return;
                }
                if v["t"] == "block" {
                    self.block(conn, v["on"] != false);
                    return;
                }
                if v["t"] == "slot" {
                    self.slot(conn, &v);
                    return;
                }
                if v["t"] == "cast" {
                    self.cast(conn, &v);
                    return;
                }
                if v["t"] == "gather" {
                    self.gather(conn, &v);
                    return;
                }
                if v["t"] == "craft" {
                    self.craft(conn, &v);
                    return;
                }
                if v["t"] == "salvage" {
                    self.salvage(conn, &v);
                    return;
                }
                if self.dev && v["t"] == "give" {
                    self.give(conn, &v);
                    return;
                }
                if v["t"] == "codex" {
                    self.codex(conn, v["kind"].as_str().unwrap_or(""), v["skill"].as_str().unwrap_or(""));
                    return;
                }
                if self.dev && v["t"] == "beast" {
                    // (dev) a creature of this kind before oneself
                    self.beast_now(conn, v["kind"].as_str().unwrap_or(""), v["mat"].as_u64().map(|m| m as usize));
                    return;
                }
                if self.dev && v["t"] == "hurt" {
                    // (dev) take hit points from oneself: to see falling and coming back
                    let n = v["n"].as_f64().unwrap_or(0.0).clamp(0.0, 10000.0) as f32;
                    self.hurt(conn, n);
                    return;
                }
                if v["t"] == "wear" || v["t"] == "unwear" {
                    self.wear(conn, &v);
                    return;
                }
                if v["t"] == "door" || v["t"] == "use" {
                    // use what one stands by: a door opens or shuts (everyone walks against it shut), candles go on
                    // or out; everyone sees it, and it is kept
                    let id = v["id"].as_str().unwrap_or("").to_string();
                    let Some(p) = self.players.get(&conn) else { return };
                    let (x, z) = (p.pos[0], p.pos[2]);
                    if let Some(on) = self.places.toggle_switch(&id, x, z) {
                        self.store.save_doors(&self.places.kept_states());
                        let msg = json!({"t": "switch", "id": id, "on": on});
                        for q in self.players.values() {
                            q.send_text(msg.clone());
                        }
                        return;
                    }
                    if let Some(open) = self.places.toggle_door(&id, x, z) {
                        self.store.save_doors(&self.places.kept_states());
                        let msg = json!({"t": "door", "id": id, "open": open});
                        for q in self.players.values() {
                            q.send_text(msg.clone());
                        }
                    }
                    return;
                }
                if v["t"] == "talk" {
                    let id = v["id"].as_u64().unwrap_or(0) as u32;
                    // a villager with a quest's matter for this player speaks of it (world/errand.rs); else its line
                    if !self.converse(conn, id) {
                        self.talk(conn, id);
                    }
                    return;
                }
                if v["t"] == "choose" {
                    self.choose(conn, v["id"].as_u64().unwrap_or(0) as u32, v["k"].as_str().unwrap_or(""));
                    return;
                }
                if self.dev && v["t"] == "quest" {
                    self.quest_set(conn, v["id"].as_str().unwrap_or(""), v["set"].as_str().unwrap_or(""));
                    return;
                }
                if v["t"] == "say" {
                    let text: String = v["text"].as_str().unwrap_or("").chars().take(200).collect();
                    if text.trim().is_empty() {
                        return;
                    }
                    let Some(p) = self.players.get(&conn) else { return };
                    let (from, at) = (p.tag.clone(), p.pos);
                    let msg = json!({"t": "say", "from": from, "text": text});
                    for q in self.players.values() {
                        if (q.pos[0] - at[0]).hypot(q.pos[2] - at[2]) <= VIEW {
                            q.send_text(msg.clone());
                        }
                    }
                }
            }
        }
    }

    fn rate_ok(&mut self, conn: u64) -> bool {
        let Some(p) = self.players.get_mut(&conn) else { return false };
        if p.rate_at.elapsed() >= Duration::from_secs(1) {
            p.rate_at = Instant::now();
            p.rate_n = 0;
        }
        p.rate_n += 1;
        if p.rate_n > RATE {
            let _ = p.out.send(Out::Close("too many messages".into()));
            return false;
        }
        true
    }

    fn join(&mut self, conn: u64, ident: Ident, out: mpsc::UnboundedSender<Out>) {
        // the same account twice: the older connection goes
        let old: Vec<u64> = self.players.values().filter(|p| p.key == ident.key).map(|p| p.conn).collect();
        for c in old {
            if let Some(p) = self.players.get(&c) {
                let _ = p.out.send(Out::Close("signed in elsewhere".into()));
            }
            self.leave(c);
        }
        let saved = self.store.load(&ident.key);
        // a look saved earlier is checked again (the catalogue may have changed since)
        let mut look = saved.as_ref().and_then(|s| s.look.as_ref()).and_then(|l| self.looks.check(l));
        // the book: a new one for a new player and for one from before there were books; the clothes of the look
        // become things once, and from then on the figure wears what the book says is worn
        let mut book = saved.as_ref().and_then(|s| s.book.clone()).unwrap_or_else(|| self.rules.fresh());
        // (one from before the newest starter kit is given what it lacks of it, once: the tools)
        self.rules.starter_kit(&mut book);
        if let Some(l) = look.as_mut() {
            self.rules.dress(&mut book, &l["wear"]);
            l["wear"] = Value::Object(self.rules.wear(&book));
        }
        let pace = self.heights.of_look(look.as_ref());
        let (pos, yaw) = match saved {
            Some(s) if self.ground.inside(s.pos[0], s.pos[2]) => (s.pos, s.yaw),
            _ => {
                let [x, z, yaw] = self.spawn;
                ([x, self.ground.height(x, z) + 0.05, z], yaw)
            }
        };
        let id = self.next_id;
        self.next_id += 1;
        let now = Instant::now();
        // (hit points are not kept yet: one comes in whole)
        let max = self.rules.max_hp(&book);
        let p = Player {
            id,
            conn,
            key: ident.key,
            tag: ident.tag,
            out,
            pos,
            yaw: ((yaw * proto::TURN).rem_euclid(65536.0)) as u16,
            pitch: 0,
            anim: 0,
            moved_at: now,
            changed: true,
            known: HashSet::new(),
            rate_n: 0,
            rate_at: now,
            saved_at: now,
            talked: HashMap::new(),
            look,
            book,
            pace,
            seat: None,
            rise: 0,
            hp: max as f32,
            max,
            hp_told: (max, max),
            hp_told_at: 0,
            blow_at: 0,
            hurt_at: 0,
            blow_off: 0,
            drawn: false,
            blocking: false,
            down_until: 0,
            learnt: false,
            rec_at: 0,
            work: None,
            crafting: None,
            talking: None,
            marks_told: None,
            boost: (1.0, 0),
            cds: HashMap::new(),
        };
        p.send_text(json!({"t": "welcome", "id": id, "tag": p.tag, "zone": "world", "pos": pos, "yaw": yaw, "hz": HZ, "look": p.look, "hold": self.rules.hold(&p.book), "hp": [max, max], "drawn": false, "spent": self.spent_now(), "gone": self.gone_now(), "doors": self.places.door_states(), "switches": self.places.switch_states(), "things": self.places.things.list()}));
        p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
        eprintln!("join {} ({}), {} playing", if p.tag.is_empty() { "guest" } else { &p.tag }, ident.address, self.players.len() + 1);
        self.players.insert(conn, p);
    }

    /// A player strikes ({"t": "hit", "on"}): a thing of the place by its name (a practice dummy; beings, by number, come
    /// later). It counts if the player is up, the thing within reach and before the player, and the last blow long
    /// enough ago; else nothing happens. The dice decide (fight.rs); the striker and all who see it are told the blow.
    /// Each hand strikes with what it holds ({"hand": "main" | "off"}: the right, the left; a hand without a weapon
    /// with the fist) and has its own swing. With the weapons put away a hit only draws them.
    fn hit(&mut self, conn: u64, on: &Value, hand: &str) {
        if !self.ready(conn) {
            return;
        }
        if let Some(id) = on.as_u64() {
            // a being: a creature (world/wild.rs) or a raider (world/gate.rs)
            if id as u32 >= wild::BEAST_ID0 {
                self.hit_beast(conn, id as u32, hand);
            } else {
                self.hit_foe(conn, id as u32, hand);
            }
            return;
        }
        let Some(name) = on.as_str() else { return };
        let Some((_, x, z)) = self.places.dummies.iter().find(|d| d.0 == name) else { return };
        let tick = self.tick;
        let Some(p) = self.players.get_mut(&conn) else { return };
        let Some(arm) = p.arm(&self.rules, hand, tick) else { return };
        if (p.pos[0] - x).hypot(p.pos[2] - z) > fight::REACH || !fight::faces(p.pos, p.yaw, *x, *z) {
            return;
        }
        p.swung(arm, tick);
        // a dummy: no armour, no level; it never falls, and teaches little
        let boost = if tick < p.boost.1 { p.boost.0 as f64 } else { 1.0 };
        let b = fight::strike_hand(&self.rules, &mut p.book, arm.stat, 0, 0.0, fight::DUMMY_GAIN, boost, self.dice.as_mut());
        p.learnt = true;
        p.max = self.rules.max_hp(&p.book);
        let id = p.id;
        let msg = json!({"t": "blow", "by": id, "on": name, "how": b.how, "dmg": b.dmg, "hp": null, "max": null, "skill": arm.skill(&b.skill), "hand": arm.wire});
        for q in self.players.values() {
            if q.id == id || q.known.contains(&id) {
                q.send_text(msg.clone());
            }
        }
    }

    /// Whether the player's weapons are drawn. If not, and it is up and not seated, they are drawn now (told to all
    /// who see it), and that is all the asking does.
    fn ready(&mut self, conn: u64) -> bool {
        match self.players.get(&conn) {
            Some(p) if p.drawn => true,
            Some(p) if p.down_until == 0 && p.seat.is_none() => {
                self.draw(conn, true);
                false
            }
            _ => false,
        }
    }

    /// The player draws its weapons or puts them away ({"t": "draw", "on"}): told to it and all who see it
    /// ({"t": "drawn", "id", "on"}). Putting away lets a shield held up down first.
    fn draw(&mut self, conn: u64, on: bool) {
        let Some(p) = self.players.get(&conn) else { return };
        if p.down_until != 0 || p.drawn == on {
            return;
        }
        if !on {
            self.unblock(conn);
        }
        let Some(p) = self.players.get_mut(&conn) else { return };
        p.drawn = on;
        let id = p.id;
        self.tell_seeing(&[id], &json!({"t": "drawn", "id": id, "on": on}));
    }

    /// The player holds its shield up or lets it down ({"t": "block", "on"}): up only with a shield in the left hand,
    /// the weapons drawn, standing, not at work. Told to it and all who see it ({"t": "block", "id", "on"}).
    fn block(&mut self, conn: u64, on: bool) {
        if !on {
            return self.unblock(conn);
        }
        let Some(p) = self.players.get_mut(&conn) else { return };
        if p.blocking || !p.drawn || p.down_until != 0 || p.seat.is_some() || p.work.is_some() || p.crafting.is_some() || !self.rules.shield(&p.book) {
            return;
        }
        p.blocking = true;
        let id = p.id;
        self.tell_seeing(&[id], &json!({"t": "block", "id": id, "on": true}));
    }

    /// The shield comes down, if it was up (putting the weapons away, falling, sitting down, work, the shield taken off).
    fn unblock(&mut self, conn: u64) {
        let Some(p) = self.players.get_mut(&conn).filter(|p| p.blocking) else { return };
        p.blocking = false;
        let id = p.id;
        self.tell_seeing(&[id], &json!({"t": "block", "id": id, "on": false}));
    }

    /// Something takes `d` hit points from a player. At none left it is struck down: it lies, and everyone who sees it
    /// is told; after a while it stands in the hall again (fights()).
    fn hurt(&mut self, conn: u64, d: f32) {
        let tick = self.tick;
        let Some(p) = self.players.get_mut(&conn) else { return };
        if p.down_until != 0 || !(d > 0.0) {
            return;
        }
        p.hp = (p.hp - d).max(0.0);
        p.hurt_at = tick;
        p.hp_told = (p.hp.ceil() as i64, p.max);
        p.hp_told_at = tick;
        p.send_text(json!({"t": "hp", "hp": p.hp_told.0, "max": p.max}));
        if p.hp > 0.0 {
            return;
        }
        p.down_until = tick + (fight::RESPAWN * HZ as f32).ceil() as u32;
        (p.seat, p.rise, p.anim) = (None, 0, 0);
        p.changed = true;
        // who falls lets go: the shield is down, the weapons put away (told after the fall, to whom it was told drawn)
        let (id, was) = (p.id, (p.blocking, p.drawn));
        (p.blocking, p.drawn) = (false, false);
        for q in self.players.values() {
            if q.id == id || q.known.contains(&id) {
                q.send_text(json!({"t": "down", "id": id}));
                if was.0 {
                    q.send_text(json!({"t": "block", "id": id, "on": false}));
                }
                if was.1 {
                    q.send_text(json!({"t": "drawn", "id": id, "on": false}));
                }
            }
        }
    }

    /// Each tick: who lay long enough stands in the hall again, whole; out of the fight hit points come back; what
    /// was learnt is told (the book anew, now and then).
    fn fights(&mut self) {
        let tick = self.tick;
        let [sx, sz, syaw] = self.spawn;
        let hall = [sx, self.ground.height(sx, sz) + 0.05, sz];
        let mut said: Vec<(u32, Value)> = Vec::new();
        for p in self.players.values_mut() {
            if p.down_until != 0 {
                if tick < p.down_until {
                    continue;
                }
                p.down_until = 0;
                p.hp = p.max as f32;
                p.pos = hall;
                p.yaw = ((syaw * proto::TURN).rem_euclid(65536.0)) as u16;
                p.anim = 0;
                p.moved_at = Instant::now();
                p.changed = true;
                let _ = p.out.send(Out::Bin(proto::fix(0, hall[0], hall[1], hall[2])));
                said.push((p.id, json!({"t": "up", "id": p.id, "pos": hall, "yaw": syaw})));
            } else if p.hp < p.max as f32 && tick.wrapping_sub(p.hurt_at) as f32 >= fight::CALM * HZ as f32 {
                p.hp = (p.hp + fight::REGEN / HZ as f32).min(p.max as f32);
            }
            // the hit points as the player was told them: anew when they differ, once a second at most
            let now = (p.hp.ceil() as i64, p.max);
            if now != p.hp_told && (tick.wrapping_sub(p.hp_told_at) >= HZ || now.0 >= now.1) {
                p.hp_told = now;
                p.hp_told_at = tick;
                p.send_text(json!({"t": "hp", "hp": now.0, "max": now.1}));
            }
            if p.learnt && tick.wrapping_sub(p.rec_at) >= 2 * HZ {
                p.learnt = false;
                p.rec_at = tick;
                p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
            }
        }
        for (id, msg) in said {
            for q in self.players.values() {
                if q.id == id || q.known.contains(&id) {
                    q.send_text(msg.clone());
                }
            }
        }
    }

    /// The player puts a thing of the bag on ({"t": "wear", "uid"}) or takes off what is worn at a place ({"t":
    /// "unwear", "slot"}). The book decides (book.rs); the player is told the book anew (or why not), and everyone who
    /// sees the player sees the clothes and what is in the hands.
    fn wear(&mut self, conn: u64, v: &Value) {
        let Some(p) = self.players.get_mut(&conn) else { return };
        let (worn, held) = (self.rules.wear(&p.book), self.rules.hold(&p.book));
        let done = if v["t"] == "wear" {
            self.rules.equip(&mut p.book, v["uid"].as_u64().unwrap_or(0) as u32).map(|_| ())
        } else {
            self.rules.unequip(&mut p.book, v["slot"].as_str().unwrap_or(""))
        };
        if let Err(why) = done {
            p.send_text(json!({"t": "no", "why": why}));
            return;
        }
        p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
        let (id, key, tag) = (p.id, p.key.clone(), p.tag.clone());
        let mut said = Vec::new();
        let now = self.rules.wear(&p.book);
        if now != worn {
            if let Some(l) = p.look.as_mut() {
                l["wear"] = Value::Object(now);
                said.push(json!({"t": "look", "id": id, "look": l}));
            }
        }
        // (a ring of stamina: more hit points to have; taken off, no more than the book gives)
        p.max = self.rules.max_hp(&p.book);
        p.hp = p.hp.min(p.max as f32);
        let hold = self.rules.hold(&p.book);
        if hold != held {
            said.push(json!({"t": "hold", "id": id, "hold": hold}));
        }
        self.store.save(&key, &tag, p.saved());
        let shield = p.blocking && !self.rules.shield(&p.book);
        for q in self.players.values() {
            if q.id == id || q.known.contains(&id) {
                for m in &said {
                    q.send_text(m.clone());
                }
            }
        }
        // (the shield taken off while it was held up)
        if shield {
            self.unblock(conn);
        }
    }

    /// The player chose how to look (the creator): checked, kept, and shown to everyone who sees the player.
    fn set_look(&mut self, conn: u64, rec: &Value) {
        let Some(mut look) = self.looks.check(rec) else { return };
        let pace = self.heights.of_look(Some(&look));
        let Some(p) = self.players.get_mut(&conn) else { return };
        // the first look's clothes become things (book.rs); after that the creator changes the body, not the clothes
        let first = !p.book.dressed;
        self.rules.dress(&mut p.book, &look["wear"]);
        look["wear"] = Value::Object(self.rules.wear(&p.book));
        p.look = Some(look.clone());
        p.pace = pace;
        let (id, key, tag, saved) = (p.id, p.key.clone(), p.tag.clone(), p.saved());
        p.send_text(json!({"t": "look", "id": id, "look": look}));
        if first {
            p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
        }
        self.store.save(&key, &tag, saved);
        let msg = json!({"t": "look", "id": id, "look": look});
        for q in self.players.values() {
            if q.known.contains(&id) {
                q.send_text(msg.clone());
            }
        }
    }

    fn leave(&mut self, conn: u64) {
        let Some(p) = self.players.remove(&conn) else { return };
        self.store.save(&p.key, &p.tag, p.saved());
        for q in self.players.values_mut() {
            if q.known.remove(&p.id) {
                q.send_text(json!({"t": "despawn", "id": p.id}));
            }
        }
        eprintln!("leave {}, {} playing", p.tag, self.players.len());
    }

    /// A move the client made: accepted if it could have walked there, else the client is put back.
    fn moved(&mut self, conn: u64, m: proto::Move) {
        let ground = self.ground.clone();
        let Some(p) = self.players.get_mut(&conn) else { return };
        let now = Instant::now();
        if p.down_until != 0 {
            // struck down: it lies where it fell
            p.moved_at = now;
            return;
        }
        if p.seat.is_some() {
            // sitting or getting up: the head turns, the body stays where it is
            if (p.yaw, p.pitch) != (m.yaw, m.pitch) {
                (p.yaw, p.pitch) = (m.yaw, m.pitch);
                p.changed = true;
            }
            p.moved_at = now;
            return;
        }
        let dt = now.duration_since(p.moved_at).as_secs_f32().clamp(0.02, 1.0);
        let run = m.flags & 1 != 0;
        let reach = (if run { RUN } else { WALK }) * p.pace * dt * SLACK + 0.35;
        let horiz = (m.x - p.pos[0]).hypot(m.z - p.pos[2]);
        let ok_where = ground.inside(m.x, m.z) && m.x.is_finite() && m.y.is_finite() && m.z.is_finite();
        let floor = if ok_where { ground.height(m.x, m.z) } else { 0.0 };
        let ok = ok_where
            && horiz <= reach
            && m.y >= floor - 0.4
            && m.y <= floor + AIR
            && self.places.path_free(p.pos[0], p.pos[2], m.x, m.z)
            // trunks and rocks, a little thinner than the client has them: nobody is pulled back for a hair's breadth
            && self.land.as_ref().is_none_or(|l| l.path_free(p.pos[0], p.pos[2], m.x, m.z, -LAND_SLACK));
        if ok {
            p.pos = [m.x, m.y.max(floor), m.z];
            p.yaw = m.yaw;
            p.pitch = m.pitch;
            p.anim = if horiz < 0.01 { 0 } else if run { 2 } else { 1 } | (m.flags & 8);
            p.moved_at = now;
            p.changed = true;
        } else {
            // too far, under the ground, flying or outside the world: back to where the house has the player
            let _ = p.out.send(Out::Bin(proto::fix(m.seq, p.pos[0], p.pos[1], p.pos[2])));
            p.moved_at = now;
        }
    }

    /// A player sits down on the seat `id`: if it is one for players, near enough and free (nobody on it, no villager
    /// on its way to it). The player is on the seat then, looking the way the seat looks, and is told so.
    fn sit(&mut self, conn: u64, id: &str) {
        let Some(i) = self.places.seats.iter().position(|s| s.id == id) else { return };
        let seat = &self.places.seats[i];
        let Some(p) = self.players.get(&conn) else { return };
        let [sx, sz] = seat.at;
        let near = |x: f32, z: f32| (x - sx).hypot(z - sz) <= SEAT_NEAR;
        if !seat.open || p.seat.is_some() || p.down_until != 0 || (p.pos[0] - sx).hypot(p.pos[2] - sz) > SEAT_REACH {
            return;
        }
        if self.players.values().any(|q| q.conn != conn && near(q.pos[0], q.pos[2])) {
            return;
        }
        let taken = |n: &places::Npc| {
            near(n.pos[0], n.pos[2])
                || n.day.get(n.stage).is_some_and(|s| s.act == places::ACT_SIT && s.round.is_empty() && near(s.at[0], s.at[1]))
        };
        if self.places.npcs.iter().any(taken) {
            return;
        }
        let [fx, fz] = seat.front(self.places.sit_ahead);
        let stand = [fx, self.ground.height(fx, fz), fz];
        let pos = [sx, self.ground.height(sx, sz) + seat.lift, sz];
        // a player looks along -z at yaw 0, a villager along +z: half a turn between them
        let yaw = (seat.yaw + std::f32::consts::PI).rem_euclid(std::f32::consts::TAU);
        let msg = json!({"t": "seat", "id": seat.id, "x": r3(pos[0]), "y": r3(pos[1]), "z": r3(pos[2]), "yaw": yaw});
        let Some(p) = self.players.get_mut(&conn) else { return };
        p.pos = pos;
        p.yaw = ((yaw * proto::TURN).rem_euclid(65536.0)) as u16;
        p.anim = places::ACT_SIT << 4;
        p.seat = Some(Sit { seat: i, stand });
        p.rise = 0;
        p.moved_at = Instant::now();
        p.changed = true;
        p.send_text(msg);
        self.unblock(conn);
    }

    /// A player gets up from its seat: it rises for as long as the clip takes (the tick sees to the rest).
    fn stand(&mut self, conn: u64) {
        let ticks = (self.places.stand_up * HZ as f32).ceil() as u32;
        let Some(p) = self.players.get_mut(&conn) else { return };
        if p.seat.is_some() && p.rise == 0 {
            p.rise = self.tick.wrapping_add(ticks).max(1);
            p.anim = places::ACT_RISE << 4;
            p.changed = true;
        }
    }

    /// Who has risen from a seat stands before it now, and is told so.
    fn risen(&mut self) {
        let tick = self.tick;
        for p in self.players.values_mut().filter(|p| p.rise != 0 && tick >= p.rise) {
            if let Some(s) = p.seat.take() {
                p.pos = s.stand;
            }
            p.rise = 0;
            p.anim = 0;
            p.moved_at = Instant::now();
            p.changed = true;
            p.send_text(json!({"t": "stood", "x": r3(p.pos[0]), "y": r3(p.pos[1]), "z": r3(p.pos[2])}));
        }
    }

    /// A player speaks to a villager: the next of its lines, to that player only; it turns to them if it does that.
    fn talk(&mut self, conn: u64, id: u32) {
        let Some(p) = self.players.get_mut(&conn) else { return };
        let Some(n) = id.checked_sub(places::NPC_ID0).and_then(|i| self.places.npcs.get_mut(i as usize)) else { return };
        // (one who sleeps does not answer)
        if (n.pos[0] - p.pos[0]).hypot(n.pos[2] - p.pos[2]) > TALK || n.lines.is_empty() || n.anim >> 4 == places::ACT_SLEEP {
            return;
        }
        let k = p.talked.entry(id).or_insert(0);
        let line = n.lines[*k % n.lines.len()].clone();
        *k += 1;
        // it stays with whoever speaks to it; it turns to them if it does that, or was on its way (not from a seat)
        n.pause_until = self.tick.wrapping_add(HZ * TALK_STAYS);
        if (n.turns || n.moving) && n.anim >> 4 != places::ACT_SIT {
            n.yaw = places::yaw_toward(n.pos, p.pos[0], p.pos[2]);
            self.npc_changed.insert(id);
        }
        p.send_text(json!({"t": "say", "from": n.name, "npc": id, "text": line}));
    }

    /// the hour of the game day (0..24), the same as every client's sky shows
    fn hour(&self) -> f32 {
        let unix = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0);
        let days = (unix - EPOCH) / DAY_S + self.clock_shift / 24.0;
        ((days - days.floor()) * 24.0) as f32
    }

    /// The villagers' day: each is in the stage its day gives for this hour; when the stage changes it goes there
    /// (doors open for it), then does what the stage says; one that has a round goes it again and again.
    fn villagers(&mut self) {
        let hour = self.hour();
        let dt = 1.0 / HZ as f32;
        let tick = self.tick;
        let ahead = self.places.sit_ahead;
        let mut npcs = std::mem::take(&mut self.places.npcs);
        let mut opened: Vec<String> = Vec::new();
        let mut shut: Vec<String> = Vec::new();
        // what changed about the things that lie about; the seats villagers set off to
        let mut said: Vec<Value> = Vec::new();
        let mut claimed: Vec<[f32; 2]> = Vec::new();
        let people: Vec<[f32; 2]> = self.players.values().map(|p| [p.pos[0], p.pos[2]]).collect();
        for n in npcs.iter_mut() {
            // one who fights at the gate (or lies struck down there): its day waits (world/gate.rs)
            if n.fight {
                continue;
            }
            // what it sets down is there, what it takes up is gone, a moment after it began to
            if let Some((due, store, d)) = n.op {
                if due != 0 && tick >= due {
                    n.op = None;
                    said.extend(self.places.things.add(store, d));
                }
            }
            let now = n.day.iter().rposition(|s| s.from <= hour).unwrap_or(n.day.len() - 1);
            // already where the next part of its day has it (asleep over midnight, a guard who eats at its post)?
            let there = n.stage != usize::MAX && now != n.stage && {
                let s = &n.day[now];
                s.round.is_empty() && !n.moving && (s.at[0] - n.pos[0]).hypot(s.at[1] - n.pos[2]) < 0.05
            };
            // (up from a seat: the free spot straight before it, where its way begins)
            let mut up: Option<[f32; 2]> = None;
            let leaves = now != n.stage && n.stage != usize::MAX && !there && !n.moving;
            let act = n.anim >> 4;
            if leaves && (act == places::ACT_SLEEP || act == places::ACT_SIT) || n.rise != 0 {
                // out of bed, off its seat: it gets up first, then it goes
                if n.rise == 0 {
                    n.from_seat = act == places::ACT_SIT;
                    let secs = if n.from_seat { self.places.stand_up } else { GET_UP };
                    n.rise = tick.wrapping_add((secs * HZ as f32).ceil() as u32).max(1);
                    n.anim = places::ACT_RISE << 4;
                    self.npc_changed.insert(n.id);
                }
                if tick < n.rise {
                    continue;
                }
                n.rise = 0;
                if std::mem::take(&mut n.from_seat) {
                    // up from the seat: it stands before it
                    let s = &n.day[n.stage];
                    let [x, z] = s.front(ahead);
                    n.pos = [x, self.ground.height(x, z), z];
                    up = self.places.seat_out([x, z], s.yaw as f32 / proto::TURN);
                }
            }
            if now != n.stage {
                let first = n.stage == usize::MAX;
                // what the stage it leaves had to do to a store and did not get to (it was held up) happens now
                if let Some((_, store, d)) = n.op.take() {
                    said.extend(self.places.things.add(store, d));
                }
                n.stage = now;
                let s = &n.day[now];
                if !first && n.op_done != Some(now) {
                    n.op = s.store.map(|(i, d)| (0, i, d));
                }
                n.op_done = None;
                n.route.clear();
                n.hop = None;
                // a seat is reached by the point before it; from there it is on the seat in one step
                let sits = s.act == places::ACT_SIT && s.round.is_empty();
                if sits {
                    claimed.push(s.at);
                }
                if first && s.round.is_empty() {
                    // the house starts: everyone is where the hour has them
                    n.pos = [s.at[0], self.ground.height(s.at[0], s.at[1]), s.at[1]];
                } else if there {
                    // nothing to walk
                } else if !s.via.is_empty() {
                    n.route.extend(s.via.iter().copied());
                    if sits {
                        n.route.push_back(s.front(ahead));
                        n.hop = Some(s.at);
                    } else {
                        n.route.push_back(s.at);
                    }
                } else {
                    // its own way to where it stays, or to where its round begins. To a seat: to the free spot
                    // straight before it, then straight to the point before the seat; from a seat: from that spot
                    let front = s.front(ahead);
                    let to = if sits {
                        self.places.seat_out(front, s.yaw as f32 / proto::TURN).unwrap_or(front)
                    } else {
                        s.round.first().copied().unwrap_or(s.at)
                    };
                    let (mut way, into) = self.places.way(up.unwrap_or([n.pos[0], n.pos[2]]), to);
                    if let Some(u) = up {
                        n.route.push_back(u);
                    } else if self.places.is_inside(n.pos[0], n.pos[2]) {
                        // out of the bed: one step to the free spot beside it
                        if let Some(&[x, z]) = way.first() {
                            n.pos = [x, self.ground.height(x, z), z];
                        }
                    }
                    if sits {
                        // (no free spot before the seat: from the last free spot onto the seat)
                        if into {
                            way.pop();
                        }
                        n.route.extend(way);
                        if !into && to != front {
                            n.route.push_back(front);
                        }
                        n.hop = Some(s.at);
                    } else {
                        n.route.extend(way);
                        if into {
                            n.hop = n.route.pop_back();
                        }
                        n.route.extend(s.round.iter().skip(1).copied());
                    }
                }
                n.moving = true;
            }
            let s = &n.day[n.stage];
            let before = (n.pos, n.yaw, n.anim);
            if self.tick < n.pause_until && n.moving {
                n.anim = 0; // stays with whoever spoke to it
            } else if n.moving {
                match n.route.front().copied() {
                    None if !s.round.is_empty() => n.route.extend(s.round.iter().copied()),
                    None => {
                        // there: it does what this part of its day says
                        if let Some([x, z]) = n.hop.take() {
                            n.pos = [x, 0.0, z];
                        }
                        n.moving = false;
                        n.yaw = s.yaw;
                        n.home_yaw = s.yaw;
                        n.anim = s.act << 4 | if s.talk { places::TALKS } else { 0 };
                        n.pos[1] = self.ground.height(n.pos[0], n.pos[2]) + s.lift;
                        // setting down, taking up: the thing follows when the hands let go / take hold
                        if let Some(op) = n.op.as_mut().filter(|op| op.0 == 0) {
                            let secs = self.places.things.stores.get(op.1).map(|st| if op.2 > 0 { st.put_at() } else { st.lift_at() }).unwrap_or(0.0);
                            op.0 = tick.wrapping_add((secs * HZ as f32).round() as u32).max(1);
                        }
                    }
                    Some([tx, tz]) => {
                        let (dx, dz) = (tx - n.pos[0], tz - n.pos[2]);
                        let (d, reach) = (dx.hypot(dz), s.speed * n.pace * dt);
                        let (x, z) = if d <= reach { (tx, tz) } else { (n.pos[0] + dx / d * reach, n.pos[2] + dz / d * reach) };
                        if d <= reach {
                            n.route.pop_front();
                        }
                        if !self.places.path_free(n.pos[0], n.pos[2], x, z) {
                            opened.extend(self.places.open_doors_near(n.pos[0], n.pos[2], &mut n.opened));
                        }
                        if d > 0.001 {
                            n.yaw = places::yaw_toward(n.pos, tx, tz);
                        }
                        n.pos = [x, self.ground.height(x, z), z];
                        n.anim = if s.speed >= 2.5 { 2 } else { 1 } | s.carry << 4;
                    }
                }
            }
            if !n.opened.is_empty() {
                shut.extend(self.places.shut_behind(&mut n.opened, n.pos[0], n.pos[2], &people));
            }
            if before != (n.pos, n.yaw, n.anim) {
                self.npc_changed.insert(n.id);
            }
        }
        // since when each is at what it does now (a newcomer's "since"; talking or not makes no difference)
        for n in npcs.iter_mut() {
            let a = n.anim & !places::TALKS;
            if a != n.anim_seen {
                // (at the house's start everyone has long been at what the hour has them at)
                n.anim_tick = if n.anim_seen == u8::MAX { tick.wrapping_sub(HZ * 3600) } else { tick };
                n.anim_seen = a;
            }
        }
        self.places.npcs = npcs;
        self.tell_all(said);
        // a player on a seat a villager sets off to gets up for it
        if !claimed.is_empty() {
            let ticks = (self.places.stand_up * HZ as f32).ceil() as u32;
            for p in self.players.values_mut().filter(|p| p.seat.is_some() && p.rise == 0) {
                if claimed.iter().any(|c| (c[0] - p.pos[0]).hypot(c[1] - p.pos[2]) <= SEAT_NEAR) {
                    p.rise = tick.wrapping_add(ticks).max(1);
                    p.anim = places::ACT_RISE << 4;
                    p.changed = true;
                }
            }
        }
        if !opened.is_empty() || !shut.is_empty() {
            self.store.save_doors(&self.places.kept_states());
            for (id, open) in opened.into_iter().map(|i| (i, true)).chain(shut.into_iter().map(|i| (i, false))) {
                let msg = json!({"t": "door", "id": id, "open": open});
                for q in self.players.values() {
                    q.send_text(msg.clone());
                }
            }
        }
    }

    /// One tick: who sees whom, and what changed.
    fn step(&mut self) {
        self.tick = self.tick.wrapping_add(1);
        // what grows and burns at the hours the clock passed (over midnight too; a clock set back passes none)
        let hour = self.hour();
        if (hour - self.last_hour).rem_euclid(24.0) < 12.0 {
            let said = self.places.things.hours(self.last_hour, hour);
            self.last_hour = hour;
            self.tell_all(said);
        }
        self.villagers();
        self.gate_tick();
        self.wild_tick();
        self.spell_tick();
        self.harvest_tick();
        self.craft_tick();
        self.risen();
        self.fights();
        self.errand_tick();
        let full = self.tick % HZ == 0; // once a second everything visible, also what did not move
        let mut grid: HashMap<(i32, i32), Vec<u64>> = HashMap::new();
        for p in self.players.values() {
            grid.entry(cell_of(p.pos[0], p.pos[2])).or_default().push(p.conn);
        }
        let reach = (VIEW / CELL).ceil() as i32;
        let conns: Vec<u64> = self.players.keys().copied().collect();
        let mut outgoing: Vec<(u64, Vec<Value>, Vec<SnapEntry>)> = Vec::new();
        for &c in &conns {
            let p = &self.players[&c];
            let (cx, cz) = cell_of(p.pos[0], p.pos[2]);
            let mut seen: HashSet<u32> = HashSet::new();
            let mut texts = Vec::new();
            let mut snap = Vec::new();
            for gx in cx - reach..=cx + reach {
                for gz in cz - reach..=cz + reach {
                    let Some(list) = grid.get(&(gx, gz)) else { continue };
                    for &oc in list {
                        if oc == c {
                            continue;
                        }
                        let q = &self.players[&oc];
                        if (q.pos[0] - p.pos[0]).hypot(q.pos[2] - p.pos[2]) > VIEW {
                            continue;
                        }
                        seen.insert(q.id);
                        let new = !p.known.contains(&q.id);
                        if new {
                            texts.push(json!({"t": "spawn", "id": q.id, "kind": "player", "tag": q.tag, "look": q.look, "hold": self.rules.hold(&q.book), "down": q.down_until != 0, "drawn": q.drawn, "block": q.blocking}));
                        }
                        if new || full || q.changed {
                            snap.push(SnapEntry { id: q.id, x: q.pos[0], y: q.pos[1], z: q.pos[2], yaw: q.yaw, pitch: q.pitch, anim: q.anim });
                        }
                    }
                }
            }
            for n in &self.places.npcs {
                if (n.pos[0] - p.pos[0]).hypot(n.pos[2] - p.pos[2]) > VIEW {
                    continue;
                }
                seen.insert(n.id);
                let new = !p.known.contains(&n.id);
                if new {
                    let since = (self.tick.wrapping_sub(n.anim_tick) as f32 / HZ as f32 * 100.0).round() / 100.0;
                    let mut v = json!({"t": "spawn", "id": n.id, "kind": "npc", "name": n.name, "figure": n.figure, "since": since});
                    if let Some(g) = &self.gate {
                        g.npc_extra(n, &mut v);
                    }
                    texts.push(v);
                }
                if new || full || self.npc_changed.contains(&n.id) {
                    snap.push(SnapEntry { id: n.id, x: n.pos[0], y: n.pos[1], z: n.pos[2], yaw: n.yaw, pitch: 0, anim: n.anim });
                }
            }
            for f in self.gate.iter().flat_map(|g| g.foes.iter().map(move |f| (g, f))).filter(|(_, f)| (f.pos[0] - p.pos[0]).hypot(f.pos[2] - p.pos[2]) <= VIEW) {
                let (g, f) = f;
                seen.insert(f.id);
                let new = !p.known.contains(&f.id);
                if new {
                    texts.push(g.spawn_text(f));
                }
                if new || full || f.changed {
                    snap.push(SnapEntry { id: f.id, x: f.pos[0], y: f.pos[1], z: f.pos[2], yaw: f.yaw, pitch: 0, anim: f.anim });
                }
            }
            for (wl, b) in self.wild.iter().flat_map(|wl| wl.beasts.iter().map(move |b| (wl, b))).filter(|(_, b)| (b.pos[0] - p.pos[0]).hypot(b.pos[2] - p.pos[2]) <= VIEW) {
                seen.insert(b.id);
                let new = !p.known.contains(&b.id);
                if new {
                    texts.push(wl.spawn_text(b));
                }
                if new || full || b.changed {
                    snap.push(SnapEntry { id: b.id, x: b.pos[0], y: b.pos[1], z: b.pos[2], yaw: b.yaw, pitch: 0, anim: b.anim });
                }
            }
            for gone in p.known.difference(&seen) {
                texts.push(json!({"t": "despawn", "id": gone}));
            }
            outgoing.push((c, texts, snap));
            // remember what this player knows now
            let pm = self.players.get_mut(&c).unwrap();
            pm.known = seen;
        }
        for (c, texts, snap) in outgoing {
            let p = &self.players[&c];
            for t in texts {
                p.send_text(t);
            }
            if !snap.is_empty() {
                let _ = p.out.send(Out::Bin(proto::snap(self.tick, &snap)));
            }
        }
        self.npc_changed.clear();
        for f in self.gate.iter_mut().flat_map(|g| g.foes.iter_mut()) {
            f.changed = false;
        }
        for b in self.wild.iter_mut().flat_map(|wl| wl.beasts.iter_mut()) {
            b.changed = false;
        }
        // a villager that turned to someone looks back where it looked after a while
        if self.tick % (HZ * 12) == 0 {
            let tick = self.tick;
            for n in self.places.npcs.iter_mut().filter(|n| !n.moving && n.yaw != n.home_yaw && tick >= n.pause_until) {
                n.yaw = n.home_yaw;
                self.npc_changed.insert(n.id);
            }
        }
        for p in self.players.values_mut() {
            p.changed = false;
            if p.saved_at.elapsed() >= SAVE_EVERY {
                p.saved_at = Instant::now();
                self.store.save(&p.key, &p.tag, p.saved());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    static N: AtomicU32 = AtomicU32::new(0);
    const H: Heights = Heights { m: 1.75, f: 1.6228 };

    const PLACE: &str = r#"{
        "spawn": [0, 0, 0],
        "stores": [{"id": "block", "kind": "wood", "at": [20, 1], "yaw": 0.5, "start": 2, "max": 5, "grow": [7, 8], "burn": []},
                   {"id": "kitchen", "kind": "wood", "at": [24, 1], "yaw": 0, "start": 0, "max": 3, "grow": [], "burn": [18]}],
        "seats": [{"id": "bench", "at": [5, 0], "yaw": 0, "lift": 0.2, "open": true},
                  {"id": "free", "at": [1, 0], "yaw": 1.5707964, "lift": 0.3, "open": true},
                  {"id": "throne", "at": [0, 1], "yaw": 0, "lift": 0.3, "open": false},
                  {"id": "far", "at": [9, 9], "yaw": 0, "lift": 0.3, "open": true}],
        "clips": {"sit_down": 1.5, "stand_up": 1.0},
        "npcs": [{"id": "sitter", "name": "Sitter", "pos": [3, 3], "body": {"gender": 1.0, "height": 0.5},
                  "day": [{"from": 0, "at": [3, 3]},
                          {"from": 10, "at": [5, 0], "face": [5, 9], "do": "sit", "lift": 0.2},
                          {"from": 11, "at": [5, 0], "face": [5, 9], "do": "sit", "lift": 0.2, "talk": true},
                          {"from": 12, "at": [3, 3]}]},
                 {"id": "carrier", "name": "Carrier", "pos": [20, 0], "body": {"gender": 0.0, "height": 0.0},
                  "day": [{"from": 0, "at": [22, 0]},
                          {"from": 10, "at": [20, 0], "do": "lift", "store": "block", "speed": 2.0},
                          {"from": 10.02, "at": [24, 0], "do": "put", "store": "kitchen", "carry": "wood", "speed": 2.0},
                          {"from": 10.04, "at": [22, 0]}]}]}"#;

    fn world(place: &str, hour: f64) -> World {
        let dir = std::env::temp_dir().join(format!("lwq-world-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
        std::fs::create_dir_all(dir.join("core/people/kit")).unwrap();
        std::fs::write(dir.join("core/people/kit/kit.json"), "{}").unwrap();
        let ground = Arc::new(Ground::flat(100.0, 2.0));
        let places = Places::of(&[place], &ground, &H);
        let mut w = World::new(ground, places, Store::open(&dir.join("data")).unwrap(), Looks::load(&dir).unwrap(), crate::book::tests::rules(), H, [0.0, 0.0, 0.0]);
        w.dev = true;
        hour_is(&mut w, hour);
        w
    }

    /// the clock set as the dev message sets it
    fn hour_is(w: &mut World, h: f64) {
        w.clock_shift = 0.0;
        w.clock_shift = (h - w.hour() as f64).rem_euclid(24.0);
        let said = w.replay_things();
        w.tell_all(said);
    }

    /// the clock runs on to `h` (nothing is played again)
    fn hour_passes(w: &mut World, h: f64) {
        let shift = w.clock_shift;
        w.clock_shift = 0.0;
        w.clock_shift = (h - w.hour() as f64).rem_euclid(24.0);
        // (forwards, whatever the real hour is: the shift itself wraps at 24)
        assert!((w.clock_shift - shift).rem_euclid(24.0) < 12.0 || h < 1.0);
    }

    fn join(w: &mut World, conn: u64, name: &str) -> mpsc::UnboundedReceiver<Out> {
        let (tx, rx) = mpsc::unbounded_channel();
        w.event(Event::Join { conn, ident: Ident { key: format!("dev:{name}"), tag: name.into(), address: String::new() }, out: tx });
        // (in these tests one comes in with the weapons drawn; the drawing itself: weapons_are_drawn_and_put_away)
        if let Some(p) = w.players.get_mut(&conn) {
            p.drawn = true;
        }
        rx
    }

    fn texts(rx: &mut mpsc::UnboundedReceiver<Out>) -> Vec<Value> {
        let mut out = Vec::new();
        while let Ok(o) = rx.try_recv() {
            if let Out::Text(t) = o {
                out.push(serde_json::from_str(&t).unwrap());
            }
        }
        out
    }

    fn send(w: &mut World, conn: u64, v: Value) {
        w.event(Event::Text { conn, data: v.to_string() });
    }

    fn steps(w: &mut World, n: u32) {
        for _ in 0..n {
            w.step();
        }
    }

    #[test]
    fn what_a_player_puts_on_is_kept_and_seen() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        let first = texts(&mut a);
        // told the book on coming in: the sword waits in the bag, the hands are empty
        let rec = first.iter().find(|m| m["t"] == "rec").expect("the book");
        assert_eq!(rec["rec"]["bag"], json!([[1, "training_sword", null]]));
        assert_eq!(first.iter().find(|m| m["t"] == "welcome").unwrap()["hold"], json!({"main": null, "off": null}));
        steps(&mut w, 2);
        let seen = texts(&mut b);
        assert!(seen.iter().any(|m| m["t"] == "spawn" && m["tag"] == "ann" && m["hold"]["main"].is_null()));
        texts(&mut a);
        // the sword in hand: the owner is told the book, both are told what is held
        send(&mut w, 1, json!({"t": "wear", "uid": 1}));
        let (mine, theirs) = (texts(&mut a), texts(&mut b));
        assert_eq!(mine.iter().find(|m| m["t"] == "rec").unwrap()["rec"]["eq"], json!({"main": 1}));
        assert_eq!(mine.iter().find(|m| m["t"] == "hold").unwrap()["hold"]["main"]["model"], "sword");
        assert_eq!(theirs.iter().find(|m| m["t"] == "hold").unwrap()["hold"]["main"]["model"], "sword");
        // what is not there is refused, and said so; nobody else hears of it
        send(&mut w, 1, json!({"t": "wear", "uid": 77}));
        send(&mut w, 1, json!({"t": "unwear", "slot": "head"}));
        assert_eq!(texts(&mut a).iter().filter(|m| m["t"] == "no").count(), 2);
        assert!(texts(&mut b).is_empty());
        // gone and back: the sword is still in hand
        w.event(Event::Leave { conn: 1 });
        w.store.flush();
        let mut a = join(&mut w, 3, "ann");
        let back = texts(&mut a);
        assert_eq!(back.iter().find(|m| m["t"] == "rec").unwrap()["rec"]["eq"], json!({"main": 1}));
        assert_eq!(back.iter().find(|m| m["t"] == "welcome").unwrap()["hold"]["main"]["model"], "sword");
        send(&mut w, 3, json!({"t": "unwear", "slot": "main"}));
        assert_eq!(texts(&mut a).iter().find(|m| m["t"] == "hold").unwrap()["hold"]["main"], Value::Null);
    }

    #[test]
    fn a_blow_on_the_dummy_counts_from_where_it_can_land() {
        let mut w = world(r#"{"id": "t", "dummies": [{"id": "dummy1", "at": [0, -2], "yaw": 0}]}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.1, 0.99, 0.9], 0));
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        assert_eq!(texts(&mut a).iter().find(|m| m["t"] == "welcome").unwrap()["hp"], json!([90, 90]));
        steps(&mut w, 2);
        (texts(&mut a), texts(&mut b));
        // ann stands at 0, 0 and looks along -z: the dummy is before her, two metres off
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1"}));
        let blow = json!({"t": "blow", "by": 1, "on": "dummy1", "how": "hit", "dmg": 3, "hp": null, "max": null, "skill": "unarmed", "hand": "main"});
        assert_eq!(texts(&mut a), vec![blow.clone()]);
        assert_eq!(texts(&mut b), vec![blow]);
        // the next blow only after the swing; then a miss (the third roll)
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1"}));
        assert!(texts(&mut a).is_empty());
        steps(&mut w, 11);
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1"}));
        assert_eq!(texts(&mut a).iter().find(|m| m["t"] == "blow").unwrap()["how"], "miss");
        // what was learnt is told with the book, after a while (here every blow teaches, the least there is: twice 0.002)
        steps(&mut w, 40);
        let rec = texts(&mut a).into_iter().find(|m| m["t"] == "rec").expect("the book anew");
        assert!((rec["rec"]["sk"]["unarmed"].as_f64().unwrap() - 0.004).abs() < 1e-5);
        // turned away, or too far, or no such thing, or a being (a number): nothing
        let none = |a: &mut mpsc::UnboundedReceiver<Out>, b: &mut mpsc::UnboundedReceiver<Out>, why: &str| {
            assert!(!texts(a).iter().chain(texts(b).iter()).any(|m| m["t"] == "blow"), "{why}");
        };
        texts(&mut b);
        w.moved(1, mv(0.0, 0.0, 32768));
        assert_eq!(w.players[&1].yaw, 32768);
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1"}));
        none(&mut a, &mut b, "turned away");
        w.moved(1, mv(0.0, 0.0, 0));
        send(&mut w, 2, json!({"t": "tp", "x": 0.0, "z": 3.0}));
        send(&mut w, 2, json!({"t": "hit", "on": "dummy1"}));
        none(&mut a, &mut b, "too far");
        send(&mut w, 1, json!({"t": "hit", "on": "dummy9"}));
        send(&mut w, 1, json!({"t": "hit", "on": 2}));
        none(&mut a, &mut b, "no such thing");
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1"}));
        assert!(texts(&mut a).iter().any(|m| m["t"] == "blow"));
    }

    #[test]
    fn struck_down_one_lies_then_stands_in_the_hall_whole() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.spawn = [6.0, 4.0, 1.0];
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        send(&mut w, 1, json!({"t": "tp", "x": 1.0, "z": 1.0}));
        steps(&mut w, 2);
        (texts(&mut a), texts(&mut b));
        // hurt: told at once; nothing comes back while the hurt is fresh, then three a second
        send(&mut w, 1, json!({"t": "hurt", "n": 30}));
        assert_eq!(texts(&mut a), vec![json!({"t": "hp", "hp": 60, "max": 90})]);
        steps(&mut w, 119);
        assert!(!texts(&mut a).iter().any(|m| m["t"] == "hp"));
        steps(&mut w, 40);
        let hp: Vec<i64> = texts(&mut a).iter().filter(|m| m["t"] == "hp").map(|m| m["hp"].as_i64().unwrap()).collect();
        assert_eq!(hp, vec![61, 64], "once a second at most");
        steps(&mut w, 400);
        assert_eq!(texts(&mut a).iter().filter(|m| m["t"] == "hp").last().unwrap()["hp"], 90);
        // struck down: both are told; lying, it neither walks nor strikes nor sits
        send(&mut w, 1, json!({"t": "hurt", "n": 500}));
        assert!(texts(&mut a).contains(&json!({"t": "down", "id": 1})) && texts(&mut b).contains(&json!({"t": "down", "id": 1})));
        w.moved(1, mv(1.5, 1.0, 0));
        send(&mut w, 1, json!({"t": "hurt", "n": 5}));
        steps(&mut w, 59);
        assert!((w.players[&1].pos[0], w.players[&1].pos[2]) == (1.0, 1.0) && texts(&mut a).iter().all(|m| m["t"] != "up" && m["t"] != "hp"));
        // after three seconds: in the hall, whole, and everyone who saw it fall is told
        steps(&mut w, 2);
        let up = texts(&mut a);
        let m = up.iter().find(|m| m["t"] == "up").expect("up again");
        assert_eq!((m["id"].as_i64(), m["pos"][0].as_f64(), m["pos"][2].as_f64(), m["yaw"].as_f64()), (Some(1), Some(6.0), Some(4.0), Some(1.0)));
        assert!(up.contains(&json!({"t": "hp", "hp": 90, "max": 90})) && texts(&mut b).iter().any(|m| m["t"] == "up"));
        assert_eq!((w.players[&1].pos[0], w.players[&1].pos[2], w.players[&1].down_until), (6.0, 4.0, 0));
    }

    // --- hands, drawing, the shield, tools, the starter kit ---

    const DUMMY: &str = r#"{"id": "t", "dummies": [{"id": "dummy1", "at": [0, -2], "yaw": 0}]}"#;

    #[test]
    fn weapons_are_drawn_and_put_away_and_a_hit_while_they_are_away_only_draws() {
        let mut w = world(DUMMY, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.1, 0.99], 0));
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        // one comes in with the weapons put away (the join of these tests draws them: undone here)
        w.players.get_mut(&1).unwrap().drawn = false;
        assert_eq!(texts(&mut a).iter().find(|m| m["t"] == "welcome").unwrap()["drawn"], false);
        steps(&mut w, 2);
        let seen = texts(&mut b);
        let ann = seen.iter().find(|m| m["t"] == "spawn" && m["id"] == 1).expect("ann");
        assert_eq!((&ann["drawn"], &ann["block"]), (&json!(false), &json!(false)));
        texts(&mut a);
        // a hit: only the drawing, told to both; the next one strikes
        let hit = json!({"t": "hit", "on": "dummy1"});
        send(&mut w, 1, hit.clone());
        let drawn = json!({"t": "drawn", "id": 1, "on": true});
        assert_eq!((texts(&mut a), texts(&mut b)), (vec![drawn.clone()], vec![drawn.clone()]));
        send(&mut w, 1, hit.clone());
        assert_eq!(texts(&mut a)[0]["t"], "blow");
        // put away and drawn by asking; asked twice, told once
        texts(&mut b);
        send(&mut w, 1, json!({"t": "draw", "on": false}));
        send(&mut w, 1, json!({"t": "draw", "on": false}));
        let away = json!({"t": "drawn", "id": 1, "on": false});
        assert_eq!((texts(&mut a), texts(&mut b)), (vec![away.clone()], vec![away.clone()]));
        send(&mut w, 1, json!({"t": "draw", "on": true}));
        assert_eq!(texts(&mut a), vec![drawn]);
        // who comes by later sees them drawn
        let mut c = join(&mut w, 3, "cat");
        steps(&mut w, 2);
        assert_eq!(texts(&mut c).iter().find(|m| m["t"] == "spawn" && m["id"] == 1).expect("ann")["drawn"], true);
        // who falls puts them away
        texts(&mut a);
        send(&mut w, 1, json!({"t": "hurt", "n": 500}));
        let told = texts(&mut a);
        let at = |m: &Value| told.iter().position(|x| x == m).expect("told");
        assert!(at(&json!({"t": "down", "id": 1})) < at(&away) && !w.players[&1].drawn);
    }

    #[test]
    fn each_hand_strikes_with_what_it_holds_in_its_own_time() {
        let mut w = world(DUMMY, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.1, 0.99], 0));
        let mut a = join(&mut w, 1, "ann");
        // the sword in the right hand, a hatchet in the left
        send(&mut w, 1, json!({"t": "wear", "uid": 1}));
        let hatchet = given(&mut w, 1, "old_hatchet");
        send(&mut w, 1, json!({"t": "wear", "uid": hatchet}));
        assert_eq!(w.players[&1].book.eq, [("main".to_string(), 1), ("off".to_string(), hatchet)].into_iter().collect());
        steps(&mut w, 2);
        texts(&mut a);
        let blows = |rx: &mut mpsc::UnboundedReceiver<Out>| -> Vec<Value> { texts(rx).into_iter().filter(|m| m["t"] == "blow").collect() };
        let blow = |dmg: i64, skill: &str, hand: &str| json!({"t": "blow", "by": 1, "on": "dummy1", "how": "hit", "dmg": dmg, "hp": null, "max": null, "skill": skill, "hand": hand});
        // the right: the sword's 7 (8 less 15 %); the left at once after it: the hatchet's 2. No hand named: the right
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1", "hand": "main"}));
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1", "hand": "off"}));
        assert_eq!(blows(&mut a), vec![blow(7, "sword", "main"), blow(2, "sword", "off")]);
        // each waits for its own swing: the left, struck later, is ready later
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1"}));
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1", "hand": "off"}));
        assert!(blows(&mut a).is_empty());
        steps(&mut w, 5);
        w.players.get_mut(&1).unwrap().blow_at = 0;
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1"}));
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1", "hand": "off"}));
        assert_eq!(blows(&mut a), vec![blow(7, "sword", "main")], "the right is free, the left still swings");
        steps(&mut w, 11);
        // an empty left hand strikes with the fist
        send(&mut w, 1, json!({"t": "unwear", "slot": "off"}));
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1", "hand": "off"}));
        assert_eq!(blows(&mut a), vec![blow(3, "unarmed", "off")]);
        // a shield in it does not strike by a plain hit
        let shield = given(&mut w, 1, "oak_shield");
        send(&mut w, 1, json!({"t": "wear", "uid": shield}));
        steps(&mut w, 11);
        send(&mut w, 1, json!({"t": "hit", "on": "dummy1", "hand": "off"}));
        assert!(blows(&mut a).is_empty());
    }

    #[test]
    fn a_shield_held_up_halves_a_blow_from_the_front_and_strikes_itself() {
        let mut w = world(r#"{"id": "t", "spawn": [0, 0, 0], "raid": {"from": [[0, 6]], "front": [0, 3]}}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_foes(Some(foes(500.0, 15, 0)));
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        send(&mut w, 2, json!({"t": "tp", "x": 60.0, "z": 0.0}));
        w.moved(1, mv(0.0, 0.0, 32768));
        steps(&mut w, 2);
        // no shield: nothing to hold up; with one, but the weapons put away: neither
        let none = |w: &mut World, rx: &mut mpsc::UnboundedReceiver<Out>, why: &str| {
            send(w, 1, json!({"t": "block", "on": true}));
            assert!(!texts(rx).iter().any(|m| m["t"] == "block"), "{why}");
        };
        none(&mut w, &mut a, "no shield");
        let shield = given(&mut w, 1, "oak_shield");
        send(&mut w, 1, json!({"t": "wear", "uid": shield}));
        w.players.get_mut(&1).unwrap().drawn = false;
        none(&mut w, &mut a, "put away");
        send(&mut w, 1, json!({"t": "draw", "on": true}));
        (texts(&mut a), texts(&mut b));
        // held up: told to both, once
        send(&mut w, 1, json!({"t": "block", "on": true}));
        send(&mut w, 1, json!({"t": "block", "on": true}));
        let up = json!({"t": "block", "id": 1, "on": true});
        assert_eq!((texts(&mut a), texts(&mut b)), (vec![up.clone()], vec![up]));
        // the raider before her strikes: 16, less the shield's 4, half of it
        let (told, _) = until(&mut w, &mut a, 400, |m| m["t"] == "blow" && m["by"] == FOE);
        assert!(told.contains(&json!({"t": "blow", "by": FOE, "on": 1, "how": "block", "dmg": 6, "hp": 84, "max": 90, "skill": "axe"})), "{told:?}");
        // her right hand's hit is the shield's blow now: a fist's 3, on the left hand's time; the shield's own hand has no plain hit
        send(&mut w, 1, json!({"t": "hit", "on": FOE}));
        assert_eq!(by_me(&texts(&mut a), "blow"), vec![json!({"t": "blow", "by": 1, "on": FOE, "how": "hit", "dmg": 3, "hp": 497, "max": 500, "skill": "bash", "hand": "off"})]);
        let p = &w.players[&1];
        assert!(p.blow_off > w.tick && p.blow_at <= w.tick);
        send(&mut w, 1, json!({"t": "hit", "on": FOE}));
        send(&mut w, 1, json!({"t": "hit", "on": FOE, "hand": "off"}));
        assert!(by_me(&texts(&mut a), "blow").is_empty());
        // her back to it: the blow is whole
        w.moved(1, mv(0.0, 0.0, 0));
        let (told, _) = until(&mut w, &mut a, 60, |m| m["t"] == "blow" && m["by"] == FOE);
        assert!(told.contains(&json!({"t": "blow", "by": FOE, "on": 1, "how": "hit", "dmg": 12, "hp": 72, "max": 90, "skill": "axe"})), "{told:?}");
        // the weapons put away: the shield comes down first; so it does for work, and with the shield taken off
        send(&mut w, 1, json!({"t": "draw", "on": false}));
        let told = texts(&mut a);
        let at = |m: Value| told.iter().position(|x| *x == m).expect("told");
        assert!(at(json!({"t": "block", "id": 1, "on": false})) < at(json!({"t": "drawn", "id": 1, "on": false})));
        send(&mut w, 1, json!({"t": "draw", "on": true}));
        send(&mut w, 1, json!({"t": "block", "on": true}));
        assert!(w.players[&1].blocking);
        send(&mut w, 1, json!({"t": "unwear", "slot": "off"}));
        assert!(!w.players[&1].blocking && texts(&mut a).contains(&json!({"t": "block", "id": 1, "on": false})));
    }

    #[test]
    fn a_tree_wants_an_axe_in_a_hand_and_a_tool_put_away_is_drawn() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        let rules = crate::gather::tests::RULES.replace("\"tool\": null", "\"tool\": \"axe\"").replace("\"tool\": \"sword\"", "\"tool\": \"pick\"");
        w.set_gather(Some(crate::gather::Gather::of(&rules, Some(crate::gather::tests::VEINS)).unwrap()));
        w.set_land(Some(the_land()));
        let mut a = join(&mut w, 1, "ann");
        steps(&mut w, 1);
        let why = |rx: &mut mpsc::UnboundedReceiver<Out>| texts(rx).iter().find(|m| m["t"] == "no").map(|m| m["why"].as_str().unwrap_or("").to_string());
        let tree = json!({"t": "gather", "tree": 0});
        // empty hands, and a sword: no axe
        send(&mut w, 1, tree.clone());
        assert_eq!(why(&mut a).as_deref(), Some("you need an axe in your hand for that"));
        send(&mut w, 1, json!({"t": "wear", "uid": 1}));
        send(&mut w, 1, tree.clone());
        assert_eq!(why(&mut a).as_deref(), Some("you need an axe in your hand for that"));
        // a vein wants the pickaxe
        w.players.get_mut(&1).unwrap().pos = [7.0, 2.0, 0.0];
        send(&mut w, 1, json!({"t": "gather", "on": "v1"}));
        assert_eq!(why(&mut a).as_deref(), Some("you need a pickaxe in your hand for that"));
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, 0.0];
        // the hatchet in the left hand, put away: it is drawn, and the work begins
        let hatchet = given(&mut w, 1, "old_hatchet");
        send(&mut w, 1, json!({"t": "wear", "uid": hatchet}));
        assert_eq!(w.players[&1].book.eq["off"], hatchet);
        w.players.get_mut(&1).unwrap().drawn = false;
        texts(&mut a);
        send(&mut w, 1, tree);
        assert_eq!(texts(&mut a), vec![json!({"t": "drawn", "id": 1, "on": true}), json!({"t": "work", "id": 1, "do": "chop", "dur": 2.0, "at": [1.5, 1.5], "tree": 0})]);
        steps(&mut w, 41);
        assert!(texts(&mut a).contains(&json!({"t": "loot", "got": [["scrap_iron", 1]]})));
    }

    #[test]
    fn one_from_before_the_tools_is_given_the_starter_things_on_coming_in() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        let _a = join(&mut w, 1, "ann");
        let p = w.players.get_mut(&1).unwrap();
        (p.book.kit, p.book.bag) = (0, Vec::new());
        w.event(Event::Leave { conn: 1 });
        w.store.flush();   // the write runs on its own thread
        let mut a = join(&mut w, 2, "ann");
        let rec = texts(&mut a).into_iter().find(|m| m["t"] == "rec").expect("the book");
        assert_eq!((&rec["rec"]["bag"], &rec["rec"]["eq"]), (&json!([[2, "training_sword", null]]), &json!({})));
        assert_eq!(w.players[&2].book.kit, 1);
        // once: lost again, it stays lost
        w.players.get_mut(&2).unwrap().book.bag.clear();
        w.event(Event::Leave { conn: 2 });
        w.store.flush();
        let _a = join(&mut w, 3, "ann");
        assert!(w.players[&3].book.bag.is_empty());
    }

    #[test]
    fn raiders_come_only_at_night_fight_on_after_dawn_and_are_not_all_alike() {
        let mut f = foes(500.0, 5, 0);
        f.raid.hours = [20.0, 6.0];
        f.raider.wear = vec![json!([{"piece": "tunic", "color": "#5b3a2a"}]), json!([{"piece": "robe", "color": "#222222"}])];
        f.raider.holds = vec![json!({"main": {"model": "axe"}, "off": null}), json!({"main": {"model": "sword"}, "off": {"model": "shield"}, "skill": "sword"})];
        let mut w = world(r#"{"id": "t", "spawn": [0, 0, 0], "raid": {"from": [[0, 6]], "front": [0, 3]}}"#, 12.0);
        // a wave's rolls: the pause, the size, the point, then each raider's clothes and weapons
        w.dice = Box::new(fight::Fixed(vec![0.0, 0.0, 0.0, 0.9, 0.9, 0.0, 0.0, 0.0, 0.1, 0.1], 0));
        w.set_foes(Some(f));
        let mut a = join(&mut w, 1, "ann");
        send(&mut w, 1, json!({"t": "tp", "x": 40.0, "z": 0.0}));
        // by day nobody comes, however long she waits
        steps(&mut w, 400);
        assert!(w.gate.as_ref().unwrap().foes.is_empty());
        texts(&mut a);
        // night falls: five seconds later the first, five more the second; each as the dice dressed and armed it
        hour_passes(&mut w, 20.01);
        let (told, n) = until(&mut w, &mut a, 110, |m| m["t"] == "spawn" && m["id"] == FOE);
        assert!((99..=103).contains(&n), "{n}");
        let r = told.iter().find(|m| m["id"] == FOE).unwrap();
        assert_eq!((&r["wear"][0]["piece"], &r["hold"]), (&json!("robe"), &json!({"main": {"model": "sword"}, "off": {"model": "shield"}})));
        let (told, _) = until(&mut w, &mut a, 110, |m| m["t"] == "spawn" && m["id"] == FOE + 1);
        let r = told.iter().find(|m| m["id"] == FOE + 1).unwrap();
        assert_eq!((&r["wear"][0]["piece"], &r["hold"]), (&json!("tunic"), &json!({"main": {"model": "axe"}, "off": null})));
        // dawn: no more come, and those who are there stay and fight on
        hour_passes(&mut w, 6.01);
        let n = w.gate.as_ref().unwrap().foes.len();
        steps(&mut w, 400);
        assert_eq!(w.gate.as_ref().unwrap().foes.len(), n);
        send(&mut w, 1, json!({"t": "tp", "x": 0.0, "z": 0.0}));
        let (mut told, _) = until(&mut w, &mut a, 600, |m| m["t"] == "blow" && m["by"] == FOE + 1 && m["on"] == 1);
        if !told.iter().any(|m| m["t"] == "blow" && m["by"] == FOE) {
            told.extend(until(&mut w, &mut a, 100, |m| m["t"] == "blow" && m["by"] == FOE && m["on"] == 1).0);
        }
        assert!(told.iter().any(|m| m["t"] == "blow" && m["by"] == FOE && m["on"] == 1 && m["skill"] == "sword"), "the one with the sword swings a sword");
        assert_eq!(told.iter().find(|m| m["by"] == FOE + 1 && m["t"] == "blow").unwrap()["skill"], "axe");
    }

    // --- the fight at the gate (world/gate.rs) ---

    /// the rules of a small gate fight: one raider a wave, every five seconds
    fn foes(raider_hp: f32, raider_dmg: i64, guard_dmg: i64) -> crate::foes::Foes {
        crate::foes::Foes::of(
            &json!({
                "raider": {"name": "Raider", "hp": raider_hp, "def": 0, "dmg": [raider_dmg, raider_dmg + 2], "speed": 2.3, "swing": 1.45, "reach": 1.4, "level": 3, "skill": "axe",
                           "hold": {"main": {"model": "axe"}, "off": null}, "wear": [[{"piece": "tunic", "color": "#5b3a2a"}]],
                           "loot": [["scrap_iron", 1.0], ["oak_shield", 1.0], ["no_such_thing", 1.0]]},
                "guard": {"name": "Guard", "hp": 140, "dmg": [guard_dmg, guard_dmg], "speed": 3.2, "swing": 1.0, "reach": 1.7, "skill": "sword",
                          "hold": {"main": {"model": "sword"}, "off": {"model": "shield"}}, "rise": 6},
                "raid": {"first": 5, "every": [5, 5], "size": [1, 1], "max": 8, "hours": [0, 24]}
            })
            .to_string(),
        )
        .unwrap()
    }

    const GATE: &str = r#"{"id": "t", "spawn": [0, 0, 0],
        "guards": [{"id": "g1", "name": "Hilda the Guard", "pos": [0, 10], "face": [0, 40]}],
        "raid": {"from": [[0, 30]], "front": [0, 12]}}"#;
    const GUARD_ID: u32 = places::NPC_ID0;
    const FOE: u32 = gate::FOE_ID0;

    /// step until a message like this comes (at most `most` ticks): everything told until then, and the ticks it took
    fn until(w: &mut World, rx: &mut mpsc::UnboundedReceiver<Out>, most: u32, what: impl Fn(&Value) -> bool) -> (Vec<Value>, u32) {
        let mut all = Vec::new();
        for n in 1..=most {
            w.step();
            all.extend(texts(rx));
            if all.iter().any(&what) {
                return (all, n);
            }
        }
        panic!("it never came; told: {all:?}");
    }

    #[test]
    fn a_wave_comes_the_guard_fights_it_and_goes_back_to_its_day() {
        let mut w = world(GATE, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_foes(Some(foes(20.0, 5, 17)));
        let mut a = join(&mut w, 1, "ann");
        steps(&mut w, 2);
        let first = texts(&mut a);
        // the guard as a newcomer is told it: whole, nothing in its hands
        let g = first.iter().find(|m| m["t"] == "spawn" && m["id"] == GUARD_ID).expect("the guard");
        assert_eq!((&g["hp"], g.get("hold")), (&json!([140, 140]), None));
        let (home, yaw, anim) = (w.places.npcs[0].pos, w.places.npcs[0].yaw, w.places.npcs[0].anim);
        // five seconds after someone is there: a raider, outside, on its way to the gate
        let (told, n) = until(&mut w, &mut a, 110, |m| m["t"] == "spawn" && m["foe"] == true);
        assert!((96..=101).contains(&n), "{n}");
        let r = told.iter().find(|m| m["foe"] == true).unwrap();
        assert_eq!((&r["id"], &r["kind"], &r["name"], &r["hp"], &r["hold"]["main"]["model"], &r["wear"][0]["piece"]), (&json!(FOE), &json!("npc"), &json!("Raider"), &json!([20, 20]), &json!("axe"), &json!("tunic")));
        let z0 = w.gate.as_ref().unwrap().foes[0].pos[2];
        assert!(z0 > 30.0);
        steps(&mut w, 40);
        assert!(w.gate.as_ref().unwrap().foes[0].pos[2] < z0 - 4.0 && w.gate.as_ref().unwrap().foes[0].anim == 1, "it walks to the gate");
        assert!(!w.places.npcs[0].fight);
        // within eight metres of the guard: the guard takes its weapons and goes for it; they exchange blows; two of the
        // guard's fell it; it lies two seconds and is gone
        let (told, _) = until(&mut w, &mut a, 600, |m| m["t"] == "despawn" && m["id"] == FOE);
        let at = |what: &dyn Fn(&Value) -> bool| told.iter().position(what).expect("told");
        let hold = at(&|m| m["t"] == "hold" && m["id"] == GUARD_ID && m["hold"]["main"]["model"] == "sword");
        let blow = at(&|m| m["t"] == "blow" && m["by"] == GUARD_ID && m["on"] == FOE);
        assert_eq!(told[blow], json!({"t": "blow", "by": GUARD_ID, "on": FOE, "how": "hit", "dmg": 17, "hp": 3, "max": 20, "skill": "sword"}));
        assert!(told.contains(&json!({"t": "blow", "by": FOE, "on": GUARD_ID, "how": "hit", "dmg": 6, "hp": 134, "max": 140, "skill": "axe"})));
        let down = at(&|m| m["t"] == "down" && m["id"] == FOE);
        assert!(hold < blow && blow < down);
        assert!(w.places.npcs[0].fight || w.places.npcs[0].pos == home);
        // no raider near: the guard walks back to where its day had it, puts its weapons away, and its day goes on
        let (told, _) = until(&mut w, &mut a, 400, |m| m["t"] == "hold" && m["id"] == GUARD_ID && m["hold"]["main"].is_null());
        assert!(!told.iter().any(|m| m["t"] == "down" && m["id"] == GUARD_ID));
        let n = &w.places.npcs[0];
        assert_eq!((n.fight, n.pos, n.yaw, n.anim), (false, home, yaw, anim));
        // nobody at the gate any more: no raiders
        w.event(Event::Leave { conn: 1 });
        steps(&mut w, 2);
        assert!(w.gate.as_ref().unwrap().foes.is_empty());
    }

    #[test]
    fn a_guard_struck_down_gets_up_again_with_half() {
        let mut w = world(GATE, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_foes(Some(foes(500.0, 200, 0)));
        let mut a = join(&mut w, 1, "ann");
        send(&mut w, 1, json!({"t": "tp", "x": 40.0, "z": 0.0}));
        send(&mut w, 1, json!({"t": "raid"}));
        let (told, _) = until(&mut w, &mut a, 600, |m| m["t"] == "down" && m["id"] == GUARD_ID);
        assert!(told.iter().any(|m| m["t"] == "blow" && m["on"] == GUARD_ID && m["hp"] == 0));
        assert!(w.places.npcs[0].fight);
        // it never dies: six seconds later it is up, with half its hit points
        let (told, n) = until(&mut w, &mut a, 200, |m| m["t"] == "up" && m["id"] == GUARD_ID);
        assert!((119..=121).contains(&n), "{n}");
        assert_eq!(told.iter().find(|m| m["t"] == "up").unwrap()["hp"], json!([70, 140]));
        // one who comes by while it lies is told so
        until(&mut w, &mut a, 200, |m| m["t"] == "down" && m["id"] == GUARD_ID);
        let mut b = join(&mut w, 2, "bob");
        steps(&mut w, 1);
        let g = texts(&mut b).into_iter().find(|m| m["t"] == "spawn" && m["id"] == GUARD_ID).unwrap();
        assert_eq!((&g["down"], &g["hp"], &g["hold"]["main"]["model"]), (&json!(true), &json!([0, 140]), &json!("sword")));
    }

    #[test]
    fn the_priest_heals_who_needs_it_and_calls_the_blessing_down() {
        let place = r#"{"id": "t", "spawn": [0, 0, 0],
            "guards": [{"id": "g1", "name": "Hilda the Guard", "pos": [0, 10], "face": [0, 40]}],
            "priest": {"id": "pr", "name": "Brother Anselm", "pos": [0, 5], "face": [0, 40], "ae": {"radius": 10, "min": 1, "every": 10, "heal": 40, "dmg": 35}},
            "raid": {"from": [[0, 30]], "front": [0, 12]}}"#;
        let mut w = world(place, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_foes(Some(foes(68.0, 5, 0)));
        let priest = GUARD_ID + 1;
        let mut a = join(&mut w, 1, "ann");
        steps(&mut w, 2);
        assert_eq!(texts(&mut a).iter().find(|m| m["t"] == "spawn" && m["id"] == priest).unwrap()["hp"], json!([80, 80]));
        // hurt, near him: he blesses her, sixteen at a time, until she is whole
        send(&mut w, 1, json!({"t": "hurt", "n": 30}));
        let (told, _) = until(&mut w, &mut a, 5, |m| m["t"] == "heal");
        assert!(told.contains(&json!({"t": "heal", "by": priest, "on": [1], "n": 16})));
        assert_eq!(w.players[&1].hp, 76.0);
        steps(&mut w, 60);
        assert_eq!(w.players[&1].hp, 90.0);
        assert_eq!(texts(&mut a).iter().filter(|m| m["t"] == "heal").count(), 1);
        // raiders round him (here: one is enough): the blessing of the gate burns them and heals his friends
        let (told, _) = until(&mut w, &mut a, 600, |m| m["t"] == "heal" && m["all"] == true);
        assert!(told.contains(&json!({"t": "blow", "by": priest, "on": FOE, "how": "hit", "dmg": 35, "hp": 33, "max": 68, "skill": "blessing"})));
        assert!(told.iter().any(|m| m["t"] == "heal" && m["all"] == true && m["n"] == 40 && m["on"].as_array().unwrap().contains(&json!(1))));
        // ten seconds later again: that fells it (33 left, 35 burn; the guard's blows do nothing here)
        let (_, n) = until(&mut w, &mut a, 300, |m| m["t"] == "down" && m["id"] == FOE);
        assert!((195..=205).contains(&n), "{n}");
    }

    #[test]
    fn a_player_fells_a_raider_for_its_material_and_is_struck_down_by_the_next() {
        let mut w = world(r#"{"id": "t", "spawn": [0, 0, 0], "raid": {"from": [[0, 6]], "front": [0, 3]}}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_foes(Some(foes(5.0, 5, 0)));
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        send(&mut w, 2, json!({"t": "tp", "x": 60.0, "z": 0.0}));
        w.moved(1, mv(0.0, 0.0, 32768));
        // the raider comes for the player near it, stops at arm's length and strikes: 6, nothing dodged, no armour
        let (told, _) = until(&mut w, &mut a, 400, |m| m["t"] == "blow" && m["by"] == FOE);
        assert!(told.contains(&json!({"t": "blow", "by": FOE, "on": 1, "how": "hit", "dmg": 6, "hp": 84, "max": 90, "skill": "axe"})));
        assert!(told.contains(&json!({"t": "hp", "hp": 84, "max": 90})));
        let far = (w.gate.as_ref().unwrap().foes[0].pos[2] - w.players[&1].pos[2]).abs();
        assert!(far > 2.0 && far <= 2.12, "{far}");
        assert!(texts(&mut b).iter().any(|m| m["t"] == "blow" && m["on"] == 1), "who sees it is told");
        // her fists: 3 a blow; the second fells it. It leaves her what is counted, not what is worn; the book anew
        send(&mut w, 1, json!({"t": "hit", "on": FOE}));
        assert_eq!(texts(&mut a), vec![json!({"t": "blow", "by": 1, "on": FOE, "how": "hit", "dmg": 3, "hp": 2, "max": 5, "skill": "unarmed", "hand": "main"})]);
        send(&mut w, 1, json!({"t": "hit", "on": FOE}));
        assert!(texts(&mut a).is_empty(), "not before the swing is over");
        steps(&mut w, 11);
        texts(&mut a);
        send(&mut w, 1, json!({"t": "hit", "on": FOE}));
        let told = texts(&mut a);
        assert_eq!(told[0]["hp"], 0);
        assert_eq!(told[1], json!({"t": "down", "id": FOE}));
        assert_eq!(told[2], json!({"t": "loot", "got": [["scrap_iron", 1]]}));
        assert_eq!((&told[3]["t"], &told[3]["rec"]["mat"]), (&json!("rec"), &json!({"scrap_iron": 1})));
        assert_eq!(w.players[&1].book.bag.len(), 1, "no shield in the bag");
        send(&mut w, 1, json!({"t": "hit", "on": FOE}));
        let (told, n) = until(&mut w, &mut a, 60, |m| m["t"] == "despawn" && m["id"] == FOE);
        assert!((39..=41).contains(&n) && !told.iter().any(|m| m["t"] == "blow" && m["by"] == 1), "{n}");
        // the next one finds her nearly spent: struck down, she lies, then stands in the hall, whole
        w.players.get_mut(&1).unwrap().hp = 5.0;
        let (told, _) = until(&mut w, &mut a, 600, |m| m["t"] == "up" && m["id"] == 1);
        let down = told.iter().position(|m| *m == json!({"t": "down", "id": 1})).expect("down");
        assert!(told[..down].iter().any(|m| m["t"] == "blow" && m["on"] == 1 && m["hp"] == 0));
        assert_eq!((w.players[&1].hp, w.players[&1].pos[0], w.players[&1].pos[2]), (90.0, 0.0, 0.0));
        // a villager or another player is no foe: nothing
        send(&mut w, 1, json!({"t": "hit", "on": 2}));
        assert!(!texts(&mut a).iter().any(|m| m["t"] == "blow" && m["by"] == 1));
    }

    // --- the creatures of the land (world/wild.rs) ---

    /// boars: 10 hit points, 6 a blow, walk 1, run 3; `n` of them in 10 m round the middle; codex ranks at 1 and 3 kills
    fn creatures(aggro: f32, n: usize) -> crate::creatures::Creatures {
        crate::creatures::Creatures::of(
            &json!({
                "kinds": {"boar": {"name": "Boar", "model": "boar", "hp": 10, "def": 0, "dmg": [6, 6], "speed": 1.0, "run": 3.0, "swing": 1.6, "reach": 1.5, "level": 2,
                                   "aggro": aggro, "leash": 20, "respawn": 25, "codex": ["sword"], "loot": [["scrap_iron", 1.0], ["oak_shield", 1.0], ["no_such_thing", 1.0]]}},
                "maturity": [{"name": "Young", "hp": 0.7, "dmg": 0.75, "level": -1, "scale": 0.85, "share": 0.4}, {"name": "Mature", "share": 0.35},
                             {"name": "Old", "hp": 1.35, "dmg": 1.2, "level": 1, "scale": 1.12, "share": 0.18}, {"name": "Elder", "hp": 1.8, "dmg": 1.45, "level": 2, "scale": 1.25, "share": 0.07}],
                "codex": {"ranks": [1, 3], "bonus": 8, "reward": [8, 15], "skills": ["sword", "mace"]},
                "areas": [{"kind": "boar", "at": [0, 0], "r": 10, "n": n}]
            })
            .to_string(),
        )
        .unwrap()
    }
    const BEAST: u32 = wild::BEAST_ID0;
    fn beasts(w: &World) -> &Vec<wild::Beast> {
        &w.wild.as_ref().unwrap().beasts
    }

    #[test]
    fn creatures_are_there_once_someone_is_near_and_rest_when_nobody_is() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5, 0.25, 0.8, 0.1], 0));
        w.set_creatures(Some(creatures(0.0, 2)));
        let mut a = join(&mut w, 1, "ann");
        // far off: the area is empty
        w.players.get_mut(&1).unwrap().pos = [-175.0, 2.0, 0.0];
        steps(&mut w, 5);
        assert!(beasts(&w).is_empty());
        // within 150 m of its edge: its two boars are there, and the player is told of them
        w.players.get_mut(&1).unwrap().pos = [-100.0, 2.0, 0.0];
        steps(&mut w, 2);
        assert_eq!(beasts(&w).len(), 2);
        let told = texts(&mut a);
        let s = told.iter().find(|m| m["t"] == "spawn" && m["id"] == BEAST).expect("the boar");
        assert_eq!((&s["kind"], &s["beast"], &s["model"], &s["down"]), (&json!("beast"), &json!("boar"), &json!("boar"), &json!(false)));
        assert!(s["name"].as_str().unwrap().ends_with(" Boar") && s["hp"][0] == s["hp"][1] && s["scale"].is_number());
        // they wander in their land, at a walk
        let start: Vec<[f32; 3]> = beasts(&w).iter().map(|b| b.pos).collect();
        let mut walked = false;
        for _ in 0..400 {
            w.step();
            walked |= beasts(&w).iter().any(|b| b.anim == 1);
            assert!(beasts(&w).iter().all(|b| b.pos[0].hypot(b.pos[2]) <= 10.01));
        }
        assert!(walked && beasts(&w).iter().zip(&start).any(|(b, s)| (b.pos[0] - s[0]).hypot(b.pos[2] - s[2]) > 0.5));
        // nobody within 150 m: they stand where they are
        w.players.get_mut(&1).unwrap().pos = [-175.0, 2.0, 0.0];
        steps(&mut w, 1);
        let rest: Vec<[f32; 3]> = beasts(&w).iter().map(|b| b.pos).collect();
        steps(&mut w, 200);
        assert!(beasts(&w).iter().zip(&rest).all(|(b, r)| b.pos == *r && b.anim == 0));
    }

    #[test]
    fn an_aggressive_creature_goes_for_who_comes_near_and_gives_up_at_its_leash() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_creatures(Some(creatures(7.0, 1)));
        let mut a = join(&mut w, 1, "ann");
        // (the dice put it 7.07 m north of the middle) the player 7 m off and more: it does not care
        steps(&mut w, 40);
        assert!((beasts(&w)[0].pos[2] + 7.07).abs() < 0.01 && texts(&mut a).iter().all(|m| m["t"] != "blow"));
        // nearer than 7 m: it runs up, stops at arm's length and strikes (6; nothing dodged, no armour)
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, -2.0];
        let mut ran = false;
        let mut told = Vec::new();
        for _ in 0..100 {
            w.step();
            ran |= beasts(&w)[0].anim == 2;
            told.extend(texts(&mut a));
            if told.iter().any(|m| m["t"] == "blow") {
                break;
            }
        }
        assert!(ran && told.contains(&json!({"t": "blow", "by": BEAST, "on": 1, "how": "hit", "dmg": 6, "hp": 84, "max": 90, "skill": "bite"})));
        assert!(((beasts(&w)[0].pos[2] + 2.0).abs() - 2.1).abs() < 0.05, "at arm's length: {:?}", beasts(&w)[0].pos);
        // hurt, it follows the player out of its land, 20 m beyond it and no further (seen here a step into its way
        // back): home at a run, whole again
        w.wild.as_mut().unwrap().beasts[0].hp = 5.0;
        let mut gave_up = None;
        for _ in 0..600 {
            let z = beasts(&w)[0].pos[2];
            w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, z - 23.0];
            w.step();
            if beasts(&w)[0].evade {
                gave_up = Some(beasts(&w)[0].pos[2]);
                break;
            }
        }
        let z = gave_up.expect("it gives up");
        assert!((-30.3..=-29.7).contains(&z), "{z}");
        assert_eq!(beasts(&w)[0].hp, 10.0);
        steps(&mut w, 300);
        let b = &beasts(&w)[0];
        assert!(!b.evade && b.pos[0].hypot(b.pos[2]) <= 10.01 && b.hp == 10.0);
    }

    #[test]
    fn a_creature_goes_round_a_boulder_to_its_prey() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_creatures(Some(creatures(7.0, 1)));
        // a boulder of 1 m between the boar (7.07 m north of the middle) and the player
        w.set_land(Some(crate::land::tests::land(&[], &[(0.0, -4.3, 2.0, 1, 0)], &[])));
        let mut a = join(&mut w, 1, "ann");
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, -1.5];
        let (mut aside, mut struck) = (0.0f32, false);
        for _ in 0..300 {
            w.step();
            let b = &beasts(&w)[0];
            aside = aside.max(b.pos[0].abs());
            assert!(b.pos[0].hypot(b.pos[2] + 4.3) >= 1.04, "in the boulder: {:?}", b.pos);
            struck |= texts(&mut a).iter().any(|m| m["t"] == "blow" && m["by"] == BEAST);
            if struck {
                break;
            }
        }
        assert!(struck && aside > 1.0, "struck {struck}, aside {aside}");
    }

    #[test]
    fn a_creature_that_finds_no_way_gives_up() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_creatures(Some(creatures(7.0, 1)));
        // the player stands in a ring of boulders
        let ring: Vec<(f32, f32, f32, u8, u8)> = (0..8).map(|i| { let a = i as f32 * std::f32::consts::TAU / 8.0; (a.sin() * 3.0, -1.5 + a.cos() * 3.0, 2.0, 1, 0) }).collect();
        w.set_land(Some(crate::land::tests::land(&[], &ring, &[])));
        let mut a = join(&mut w, 1, "ann");
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, -1.5];
        let (mut after, mut gave_up) = (false, false);
        for _ in 0..600 {
            w.step();
            let b = &beasts(&w)[0];
            after |= b.aggro.is_some();
            gave_up |= b.evade;
            assert!(b.pos[0].hypot(b.pos[2] + 1.5) > 2.4, "through the ring: {:?}", b.pos);
            assert!(texts(&mut a).iter().all(|m| m["t"] != "blow"));
        }
        assert!(after && gave_up);
    }

    /// what the creatures cost: 40 of them after a player in a wood of 400 trees
    #[test]
    fn forty_creatures_in_a_wood_cost_little() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.1, 0.7, 0.3, 0.9, 0.5, 0.2, 0.8], 0));
        w.set_creatures(Some(creatures(30.0, 40)));
        let mut seed = 7u32;
        let mut rnd = || { seed = seed.wrapping_mul(1664525).wrapping_add(1013904223); (seed >> 8) as f32 / 16777216.0 };
        let trees: Vec<(f32, f32, f32, u8)> = (0..400).map(|_| (rnd() * 40.0 - 20.0, rnd() * 40.0 - 20.0, 1.0 + rnd(), 0)).filter(|t| t.0.hypot(t.1 + 2.0) > 1.5).collect();
        w.set_land(Some(crate::land::tests::land(&trees, &[], &[])));
        let _a = join(&mut w, 1, "ann");
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, -2.0];
        steps(&mut w, 2);
        assert_eq!(beasts(&w).len(), 40);
        let t = std::time::Instant::now();
        let mut most = std::time::Duration::ZERO;
        for i in 0..400 {
            // (the player is kept on its feet and moves about, so ways are searched all the time)
            let p = w.players.get_mut(&1).unwrap();
            (p.hp, p.down_until) = (90.0, 0);
            p.pos = [((i / 40) as f32 * 1.7).sin() * 8.0, 2.0, -2.0 + ((i / 40) as f32 * 1.1).cos() * 8.0];
            let t1 = std::time::Instant::now();
            w.step();
            most = most.max(t1.elapsed());
        }
        let each = t.elapsed() / 400;
        println!("40 creatures in a wood: {each:?} a tick, at most {most:?}");
        assert!(each < std::time::Duration::from_millis(5), "{each:?} a tick");
    }

    #[test]
    fn a_peaceful_creature_fights_back_and_its_death_counts_and_it_comes_back() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_creatures(Some(creatures(0.0, 1)));
        let mut a = join(&mut w, 1, "ann");
        // right before it (it stands 7.07 m north of the middle; a player looks north at yaw 0): it does nothing
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, -5.5];
        w.players.get_mut(&1).unwrap().yaw = 0;
        steps(&mut w, 60);
        assert!(texts(&mut a).iter().all(|m| m["t"] != "blow"));
        // struck (fists: 3), it strikes back
        send(&mut w, 1, json!({"t": "hit", "on": BEAST}));
        assert!(texts(&mut a).contains(&json!({"t": "blow", "by": 1, "on": BEAST, "how": "hit", "dmg": 3, "hp": 7, "max": 10, "skill": "unarmed", "hand": "main"})));
        let (told, _) = until(&mut w, &mut a, 40, |m| m["t"] == "blow" && m["by"] == BEAST);
        assert!(told.iter().any(|m| m["t"] == "blow" && m["by"] == BEAST && m["on"] == 1 && m["dmg"] == 6));
        // three more blows fell it: it lies, counts in the codex and leaves its material (not what is worn, not what is unknown)
        let mut told = Vec::new();
        for _ in 0..3 {
            steps(&mut w, 12);
            send(&mut w, 1, json!({"t": "hit", "on": BEAST}));
            told.extend(texts(&mut a));
        }
        assert!(told.contains(&json!({"t": "down", "id": BEAST})));
        assert!(told.contains(&json!({"t": "loot", "got": [["scrap_iron", 1]]})));
        let rec = told.iter().rev().find(|m| m["t"] == "rec").expect("the book anew");
        assert_eq!((&rec["rec"]["cx"], &rec["rec"]["mat"]), (&json!({"boar": [1, 0]}), &json!({"scrap_iron": 1})));
        // a fallen one is struck no more
        steps(&mut w, 12);
        send(&mut w, 1, json!({"t": "hit", "on": BEAST}));
        assert!(texts(&mut a).iter().all(|m| m["t"] != "blow" || m["by"] != 1));
        // the first rank's reward waits: into a skill the codex allows, once
        send(&mut w, 1, json!({"t": "codex", "kind": "boar", "skill": "mace"}));
        send(&mut w, 1, json!({"t": "codex", "kind": "boar", "skill": "sword"}));
        send(&mut w, 1, json!({"t": "codex", "kind": "boar", "skill": "sword"}));
        send(&mut w, 1, json!({"t": "codex", "kind": "wolf", "skill": "sword"}));
        let told = texts(&mut a);
        assert_eq!(told.iter().filter(|m| m["t"] == "no").map(|m| m["why"].as_str().unwrap()).collect::<Vec<_>>(),
            vec!["that skill is not taught by this creature", "no codex reward is waiting there", "no codex reward is waiting there"]);
        let rec = told.iter().find(|m| m["t"] == "rec").expect("the book anew");
        assert_eq!((&rec["rec"]["cx"], &rec["rec"]["sk"]["sword"]), (&json!({"boar": [1, 1]}), &json!(8.0)));
        // it lies two seconds and is gone; 25 seconds later another one is there
        let (_, n) = until(&mut w, &mut a, 60, |m| m["t"] == "despawn" && m["id"] == BEAST);
        assert!(n <= 41, "{n}");
        assert!(beasts(&w).is_empty());
        let (_, n) = until(&mut w, &mut a, 600, |m| m["t"] == "spawn" && m["kind"] == "beast");
        assert!((495..=505).contains(&n), "{n}");
        assert_eq!(beasts(&w)[0].id, BEAST + 1);
    }

    #[test]
    fn a_creatures_maturity_makes_it_stronger() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_creatures(Some(creatures(0.0, 0)));
        let mut a = join(&mut w, 1, "ann");
        w.players.get_mut(&1).unwrap().yaw = 0;
        // (dev) a young one and an elder, each 6 m before the player
        send(&mut w, 1, json!({"t": "beast", "kind": "boar", "mat": 0}));
        send(&mut w, 1, json!({"t": "beast", "kind": "boar", "mat": 3}));
        send(&mut w, 1, json!({"t": "beast", "kind": "dragon"}));
        steps(&mut w, 2);
        let told = texts(&mut a);
        let of = |id: u32| told.iter().find(|m| m["t"] == "spawn" && m["id"] == id).expect("a boar");
        assert_eq!((&of(BEAST)["name"], &of(BEAST)["hp"], &of(BEAST)["scale"]), (&json!("Young Boar"), &json!([7, 7]), &json!(0.85)));
        assert_eq!((&of(BEAST + 1)["name"], &of(BEAST + 1)["hp"], &of(BEAST + 1)["scale"]), (&json!("Elder Boar"), &json!([18, 18]), &json!(1.25)));
        assert_eq!(beasts(&w).len(), 2);
        // struck, the elder strikes back: 6 times 1.45
        let y = w.players[&1].pos[1];
        w.players.get_mut(&1).unwrap().pos = [0.0, y, -4.0];
        send(&mut w, 1, json!({"t": "hit", "on": BEAST + 1}));
        let (told, _) = until(&mut w, &mut a, 40, |m| m["t"] == "blow" && m["by"] == BEAST + 1);
        assert!(told.iter().any(|m| m["t"] == "blow" && m["by"] == BEAST + 1 && m["dmg"] == 9));
    }


    // --- crafting (world/workshop.rs) ---

    fn workshop(hour: f64) -> World {
        let mut w = world(r#"{"id": "t", "benches": [{"id": "forge1", "kind": "forge", "at": [2, 1]}, {"id": "bench1", "kind": "bench", "at": [2, -1]}, {"id": "forge2", "kind": "forge", "at": [30, 0]}]}"#, hour);
        w.rules = crate::craft::tests::rules();
        w.set_craft(Some(crate::craft::Craft::of(crate::craft::tests::RULES).unwrap()));
        w.dev = true;
        w
    }

    fn why(rx: &mut mpsc::UnboundedReceiver<Out>) -> Option<String> {
        texts(rx).iter().find(|m| m["t"] == "no").and_then(|m| m["why"].as_str().map(|s| s.to_string()))
    }

    #[test]
    fn a_bar_is_made_at_the_forge_and_nowhere_else() {
        let mut w = workshop(12.0);
        w.rules.set_luck(vec![0.0]);
        w.dice = Box::new(fight::Fixed(vec![0.2, 0.9], 0));
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        steps(&mut w, 2);
        (texts(&mut a), texts(&mut b));
        // nothing to make it of; then the dev house gives the ore
        send(&mut w, 1, json!({"t": "craft", "bench": "forge1", "recipe": "copper_bar", "bp": null}));
        assert_eq!(why(&mut a).as_deref(), Some("not enough Copper Ore"));
        send(&mut w, 1, json!({"t": "give", "item": "copper_ore", "n": 4}));
        assert_eq!(texts(&mut a)[0]["rec"]["mat"]["copper_ore"], 4);
        // the wrong bench, a bench too far, no such bench, no such recipe
        for (bench, recipe, say) in [("bench1", "copper_bar", "you need a forge for that"), ("forge2", "copper_bar", "you are too far from the bench"),
                                     ("anvil9", "copper_bar", "you need a forge for that"), ("forge1", "moon_blade", "there is no such recipe")] {
            send(&mut w, 1, json!({"t": "craft", "bench": bench, "recipe": recipe}));
            assert_eq!(why(&mut a).as_deref(), Some(say));
        }
        // begun: both see the work; while it lasts nothing else is begun
        send(&mut w, 1, json!({"t": "craft", "bench": "forge1", "recipe": "copper_bar", "bp": null}));
        let work = json!({"t": "work", "id": 1, "do": "forge", "dur": 2.0, "at": [2.0, 1.0]});
        assert!(texts(&mut a).contains(&work) && texts(&mut b).contains(&work));
        send(&mut w, 1, json!({"t": "craft", "bench": "forge1", "recipe": "copper_bar"}));
        assert_eq!(why(&mut a).as_deref(), Some("you are already at it"));
        steps(&mut w, 41);
        let told = texts(&mut a);
        let made = told.iter().find(|m| m["t"] == "made").expect("made");
        assert_eq!(*made, json!({"t": "made", "recipe": "copper_bar", "ok": true, "item": null, "mat": ["copper_bar", 1], "q": null, "bp": null, "lost": [], "qr": null}));
        let rec = &told.iter().find(|m| m["t"] == "rec").expect("the book anew")["rec"];
        assert_eq!((rec["mat"]["copper_ore"].as_i64(), rec["mat"]["copper_bar"].as_i64(), rec["sk"]["smithing"].as_f64()), (Some(2), Some(1), Some(0.002)));
        // a step away breaks it off: nothing is used up
        send(&mut w, 1, json!({"t": "craft", "bench": "forge1", "recipe": "copper_bar"}));
        steps(&mut w, 5);
        w.players.get_mut(&1).unwrap().pos[0] += 0.8;
        steps(&mut w, 60);
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "work", "id": 1, "do": null})) && told.iter().all(|m| m["t"] != "made"));
        assert_eq!(w.players[&1].book.mat["copper_ore"], 2);
    }

    #[test]
    fn a_thing_is_made_with_its_blueprint_and_taken_apart_at_its_bench() {
        let mut w = workshop(12.0);
        let mut a = join(&mut w, 1, "ann");
        steps(&mut w, 2);
        for (item, n) in [("copper_bar", 4), ("oak_plank", 1)] {
            send(&mut w, 1, json!({"t": "give", "item": item, "n": n}));
        }
        send(&mut w, 1, json!({"t": "craft", "bench": "forge1", "recipe": "copper_sword"}));
        assert_eq!(why(&mut a).as_deref(), Some("you have no blueprint for it in your bag"));
        send(&mut w, 1, json!({"t": "give", "item": "bp:copper_sword"}));
        send(&mut w, 1, json!({"t": "give", "item": "bp:moon_blade"}));
        let told = texts(&mut a);
        assert_eq!(told.iter().filter(|m| m["t"] == "no").count(), 1);
        let bp = told.iter().rev().find(|m| m["t"] == "rec").unwrap()["rec"]["bag"][1].clone();
        assert_eq!(bp, json!([2, "bp:copper_sword", {"qr": 0}]));
        // the rating rises (0.1, by 0.05 + 0.5 x 0.15), it succeeds (0.2), quality roll 0.5 at grade 0, no blueprint turns up
        w.dice = Box::new(fight::Fixed(vec![0.1, 0.5, 0.2, 0.5, 0.9], 0));
        send(&mut w, 1, json!({"t": "craft", "bench": "forge1", "recipe": "copper_sword", "bp": 2}));
        steps(&mut w, 61);
        let told = texts(&mut a);
        let made = told.iter().find(|m| m["t"] == "made").expect("made");
        assert_eq!(*made, json!({"t": "made", "recipe": "copper_sword", "ok": true, "item": [3, "copper_sword", {"q": 35.0}], "mat": null, "q": 35.0, "bp": null, "lost": [], "qr": 0.13}));
        // taken apart: not while worn, not at the carpenter's, then half comes back
        send(&mut w, 1, json!({"t": "wear", "uid": 3}));
        send(&mut w, 1, json!({"t": "salvage", "bench": "forge1", "uid": 3}));
        assert_eq!(why(&mut a).as_deref(), Some("take it off first"));
        send(&mut w, 1, json!({"t": "unwear", "slot": "main"}));
        send(&mut w, 1, json!({"t": "salvage", "bench": "bench1", "uid": 3}));
        assert_eq!(why(&mut a).as_deref(), Some("you need a forge for that"));
        send(&mut w, 1, json!({"t": "salvage", "bench": "forge1", "uid": 3}));
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "loot", "got": [["copper_bar", 2], ["oak_plank", 1]]})));
        let rec = &told.iter().find(|m| m["t"] == "rec").unwrap()["rec"];
        assert_eq!((rec["mat"]["copper_bar"].as_i64(), rec["bag"].as_array().unwrap().len()), (Some(2), 2));
        send(&mut w, 1, json!({"t": "salvage", "bench": "forge1", "uid": 3}));
        assert_eq!(why(&mut a).as_deref(), Some("it is not in your bag"));
    }

    // --- gathering (world/harvest.rs) ---

    /// a small land: an oak (0) by the spawn and a pine (1) far off; a boulder (0), a fern (1) and a pebble (2); a
    /// tuft of daisies (0) and one of poppies (1)
    fn the_land() -> crate::land::Land {
        crate::land::tests::land(&[(1.5, 1.5, 1.0, 0), (30.0, 30.0, 1.0, 1)], &[(-3.0, 0.0, 1.0, 1, 0), (0.0, -2.0, 1.0, 2, 0), (0.0, 2.0, 0.2, 0, 0)], &[(0.5, -1.0, 0), (1.0, -1.0, 1)])
    }

    fn gathering(w: &mut World) {
        w.set_gather(Some(crate::gather::Gather::of(crate::gather::tests::RULES, Some(crate::gather::tests::VEINS)).unwrap()));
        w.set_land(Some(the_land()));
    }

    #[test]
    fn a_tree_gives_its_wood_blow_by_blow_falls_at_the_last_and_stands_again() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        gathering(&mut w);
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        let welcome = texts(&mut a).into_iter().find(|m| m["t"] == "welcome").unwrap();
        assert_eq!((&welcome["spent"], &welcome["gone"]), (&json!([]), &json!({"tree": [], "plant": [], "clutter": []})));
        steps(&mut w, 2);
        texts(&mut b);
        // begun: both see the work; while it lasts nothing is gained, and a second asking is refused
        send(&mut w, 1, json!({"t": "gather", "tree": 0}));
        let work = json!({"t": "work", "id": 1, "do": "chop", "dur": 2.0, "at": [1.5, 1.5], "tree": 0});
        assert!(texts(&mut a).contains(&work));
        assert!(texts(&mut b).contains(&work));
        send(&mut w, 1, json!({"t": "gather", "tree": 0}));
        steps(&mut w, 38);
        let told = texts(&mut a);
        assert_eq!(told.iter().filter(|m| m["t"] == "no").count(), 1);
        assert!(told.iter().all(|m| m["t"] != "loot"));
        // done after its 2 s: the wood (here: iron) in the book, the skill and the attributes learnt; the tree stands
        steps(&mut w, 3);
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "loot", "got": [["scrap_iron", 1]]})));
        let rec = &told.iter().find(|m| m["t"] == "rec").expect("the book anew")["rec"];
        assert_eq!((rec["mat"]["scrap_iron"].as_i64(), rec["sk"]["woodcutting"].as_f64(), rec["at"]["str"].as_f64()), (Some(1), Some(0.002), Some(0.0006)));
        assert!(told.iter().all(|m| m["t"] != "gone" && m["t"] != "spent"));
        // the blows are the tree's, whoever strikes: bob's two fell it, away from him; everyone is told
        for round in 0..2 {
            send(&mut w, 2, json!({"t": "gather", "tree": 0}));
            steps(&mut w, 41);
            assert!(texts(&mut b).contains(&json!({"t": "loot", "got": [["scrap_iron", 1]]})), "round {round}");
            let gone = json!({"t": "gone", "what": "tree", "ids": [0], "fall": 0.785});
            assert_eq!(texts(&mut a).contains(&gone), round == 1);
        }
        // felled: nothing to gather, nothing in the way, and a newcomer is told
        send(&mut w, 1, json!({"t": "gather", "tree": 0}));
        assert_eq!(why(&mut a).as_deref(), Some("there is nothing there"));
        assert!(!w.land.as_ref().unwrap().hit(1.5, 1.5, 0.0));
        let mut c = join(&mut w, 3, "cat");
        assert_eq!(texts(&mut c).iter().find(|m| m["t"] == "welcome").unwrap()["gone"], json!({"tree": [0], "plant": [], "clutter": []}));
        // after its 5 s it stands again, in the way as before, and gives
        let (told, n) = until(&mut w, &mut c, 110, |m| m["t"] == "back");
        assert!(told.contains(&json!({"t": "back", "what": "tree", "ids": [0]})) && n >= 55, "{n}");
        assert!(w.land.as_ref().unwrap().hit(1.5, 1.5, 0.0));
        send(&mut w, 2, json!({"t": "gather", "tree": 0}));
        assert!(texts(&mut b).iter().any(|m| m["t"] == "work" && m["id"] == 2));
    }

    #[test]
    fn nobody_walks_through_a_trunk_but_out_of_one() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        gathering(&mut w);
        let _a = join(&mut w, 1, "ann");
        let at = |w: &World| [w.players[&1].pos[0], w.players[&1].pos[2]];
        // the oak's trunk is 0.4 m round (0.25 m for the house): a step into it is not taken, one past it is
        w.players.get_mut(&1).unwrap().pos = [1.5, 2.0, 2.0];
        w.moved(1, mv(1.5, 1.7, 0));
        assert_eq!(at(&w), [1.5, 2.0]);
        w.moved(1, mv(1.8, 1.9, 0));
        assert_eq!(at(&w), [1.8, 1.9]);
        // one who stands in it (it grew again) walks out
        w.players.get_mut(&1).unwrap().pos = [1.5, 2.0, 1.5];
        w.moved(1, mv(1.5, 1.8, 0));
        assert_eq!(at(&w), [1.5, 1.8]);
        // felled, it is in nobody's way; a pebble and a fern never are
        w.land.as_mut().unwrap().fell(0);
        w.moved(1, mv(1.5, 1.5, 0));
        assert_eq!(at(&w), [1.5, 1.5]);
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, 1.8];
        w.moved(1, mv(0.0, 2.0, 0));
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, -1.8];
        w.moved(1, mv(0.0, -2.0, 0));
        assert_eq!(at(&w), [0.0, -2.0]);
        // the boulder (0.5 m; 0.35 m for the house)
        w.players.get_mut(&1).unwrap().pos = [-2.5, 2.0, 0.0];
        w.moved(1, mv(-2.7, 0.0, 0));
        assert_eq!(at(&w), [-2.5, 0.0]);
    }

    #[test]
    fn flowers_and_ferns_are_picked_and_grow_again_and_a_rock_is_worked_out() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        gathering(&mut w);
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        steps(&mut w, 1);
        texts(&mut a);
        // what is not there, the old way of asking, a thing too far: refused
        for bad in [json!({"t": "gather", "tree": 7}), json!({"t": "gather", "plant": 9}), json!({"t": "gather", "clutter": 2}), json!({"t": "gather", "clutter": 99}), json!({"t": "gather", "kind": "tree", "at": [1.5, 1.5]})] {
            send(&mut w, 1, bad.clone());
            assert_eq!(why(&mut a).as_deref(), Some("there is nothing there"), "{bad}");
        }
        send(&mut w, 1, json!({"t": "gather", "tree": 1}));
        assert_eq!(why(&mut a).as_deref(), Some("you are too far away to reach it"));
        // the poppies want 20 herbalism, the pine 5 woodcutting
        send(&mut w, 1, json!({"t": "gather", "plant": 1}));
        assert_eq!(why(&mut a).as_deref(), Some("you need 20 herbalism for that"));
        w.players.get_mut(&1).unwrap().pos = [29.0, 2.0, 30.0];
        send(&mut w, 1, json!({"t": "gather", "tree": 1}));
        assert_eq!(why(&mut a).as_deref(), Some("you need 5 woodcutting for that"));
        w.players.get_mut(&1).unwrap().book.sk.insert("woodcutting".into(), 5.0);
        send(&mut w, 1, json!({"t": "gather", "tree": 1}));
        // (one blow fells the pine)
        let (told, _) = until(&mut w, &mut a, 45, |m| m["t"] == "gone");
        assert!(told.iter().any(|m| m["t"] == "loot") && told.contains(&json!({"t": "gone", "what": "tree", "ids": [1], "fall": 1.571})));
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, 0.0];
        texts(&mut b);
        // the daisies: picked once, gone for everyone, back after their 5 s
        send(&mut w, 1, json!({"t": "gather", "plant": 0}));
        assert!(texts(&mut a).contains(&json!({"t": "work", "id": 1, "do": "pick", "dur": 1.0, "at": [0.5, -1.0], "plant": 0})));
        steps(&mut w, 21);
        assert!(texts(&mut a).contains(&json!({"t": "loot", "got": [["scrap_iron", 1]]})));
        assert!(texts(&mut b).contains(&json!({"t": "gone", "what": "plant", "ids": [0]})));
        send(&mut w, 2, json!({"t": "gather", "plant": 0}));
        assert_eq!(why(&mut b).as_deref(), Some("there is nothing there"));
        // the fern: a thing of the clutter, back after its 4 s
        send(&mut w, 2, json!({"t": "gather", "clutter": 1}));
        steps(&mut w, 21);
        let told = texts(&mut b);
        assert!(told.contains(&json!({"t": "gone", "what": "clutter", "ids": [1]})) && told.iter().any(|m| m["t"] == "loot"));
        assert_eq!(w.gone_now(), json!({"tree": [1], "plant": [0], "clutter": [1]}));
        let (told, _) = until(&mut w, &mut b, 85, |m| m["t"] == "back" && m["what"] == "clutter");
        assert!(told.contains(&json!({"t": "back", "what": "plant", "ids": [0]})));
        // the boulder stays where it is: one take, then it is worked out for its 5 s (for everyone), then it gives again
        w.players.get_mut(&1).unwrap().pos = [-1.5, 2.0, 0.0];
        send(&mut w, 1, json!({"t": "gather", "clutter": 0}));
        assert!(texts(&mut a).contains(&json!({"t": "work", "id": 1, "do": "mine", "dur": 1.0, "at": [-3.0, 0.0], "clutter": 0})));
        steps(&mut w, 21);
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "loot", "got": [["scrap_iron", 1]]})) && told.contains(&json!({"t": "spent", "clutter": 0, "for": 5.0})));
        assert!(told.iter().all(|m| m["t"] != "gone") && w.land.as_ref().unwrap().hit(-3.0, 0.0, 0.0));
        w.players.get_mut(&2).unwrap().pos = [-1.5, 2.0, 0.5];
        send(&mut w, 2, json!({"t": "gather", "clutter": 0}));
        let told = texts(&mut b);
        assert!(told.iter().any(|m| m["t"] == "no" && m["why"] == "this rock is worked out for now") && told.iter().any(|m| m["t"] == "spent" && m["clutter"] == 0));
        steps(&mut w, 101);
        send(&mut w, 2, json!({"t": "gather", "clutter": 0}));
        assert!(texts(&mut b).iter().any(|m| m["t"] == "work" && m["id"] == 2));
    }

    #[test]
    fn a_step_away_or_a_blow_breaks_the_work_off() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        gathering(&mut w);
        let mut a = join(&mut w, 1, "ann");
        steps(&mut w, 1);
        send(&mut w, 1, json!({"t": "gather", "tree": 0}));
        steps(&mut w, 5);
        w.players.get_mut(&1).unwrap().pos[0] += 0.8;
        steps(&mut w, 60);
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "work", "id": 1, "do": null})));
        assert!(told.iter().all(|m| m["t"] != "loot" && m["t"] != "gone"));
        // again, and struck meanwhile
        send(&mut w, 1, json!({"t": "gather", "tree": 0}));
        steps(&mut w, 5);
        w.hurt(1, 5.0);
        steps(&mut w, 60);
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "work", "id": 1, "do": null})));
        assert!(told.iter().all(|m| m["t"] != "loot"));
        assert!(w.players[&1].book.mat.is_empty());
    }

    #[test]
    fn a_vein_wants_one_near_the_tool_in_hand_and_its_skill() {
        let mut w = world(r#"{"id": "t"}"#, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        gathering(&mut w);
        let mut a = join(&mut w, 1, "ann");
        steps(&mut w, 1);
        // the vein lies 10 m off: too far; a vein nobody knows, nothing named: nothing
        send(&mut w, 1, json!({"t": "gather", "on": "v1"}));
        assert_eq!(why(&mut a).as_deref(), Some("you are too far away to reach it"));
        for bad in [json!({"t": "gather", "on": "v2"}), json!({"t": "gather"})] {
            send(&mut w, 1, bad);
            assert_eq!(why(&mut a).as_deref(), Some("there is nothing to gather"));
        }
        // by it, with empty hands: the tool is missing; with it in hand (here: the sword) the work begins and gives
        w.players.get_mut(&1).unwrap().pos = [7.0, 2.0, 0.0];
        send(&mut w, 1, json!({"t": "gather", "on": "v1"}));
        assert!(why(&mut a).unwrap().contains("sword"));
        send(&mut w, 1, json!({"t": "wear", "uid": 1}));
        send(&mut w, 1, json!({"t": "gather", "on": "v1"}));
        assert!(texts(&mut a).contains(&json!({"t": "work", "id": 1, "do": "mine", "dur": 2.0, "at": [10.0, 0.0]})));
        steps(&mut w, 41);
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "loot", "got": [["scrap_iron", 1]]})));
        assert!(told.contains(&json!({"t": "spent", "kind": "copper", "at": null, "on": "v1", "for": 5.0})));
        send(&mut w, 1, json!({"t": "gather", "on": "v1"}));
        assert_eq!(why(&mut a).as_deref(), Some("there is nothing left here for now"));
        // a vein that wants skill (`min`): refused until one has it
        if let Some(h) = w.harvest.as_mut() {
            h.min_of("copper", 10.0);
        }
        steps(&mut w, 101);
        send(&mut w, 1, json!({"t": "gather", "on": "v1"}));
        assert_eq!(why(&mut a).as_deref(), Some("you need 10 mining for that"));
        w.players.get_mut(&1).unwrap().book.sk.insert("mining".into(), 10.0);
        send(&mut w, 1, json!({"t": "gather", "on": "v1"}));
        assert!(texts(&mut a).iter().any(|m| m["t"] == "work"));
    }

    const TALKERS: &str = r#"{"id": "t", "spawn": [0, 0, 0],
        "npcs": [{"id": "sitter", "name": "Sitter", "pos": [3, 3], "lines": ["Fine day."], "body": {"gender": 1.0, "height": 0.5}, "day": [{"from": 0, "at": [3, 3]}]},
                 {"id": "carrier", "name": "Carrier", "pos": [22, 0], "lines": ["Heavy, this."], "body": {"gender": 0.0, "height": 0.0}, "day": [{"from": 0, "at": [22, 0]}]}]}"#;
    const ERRANDS: &str = r#"{"quests": {
        "a_first": {"name": "A First Errand", "giver": "sitter", "offer": "Fetch wood and ask the carrier.", "wait": "Well?", "done": "Good.",
            "goals": [{"type": "gather", "kind": "tree", "n": 1}, {"type": "talk", "to": "carrier", "say": "Tell her it is heavy."}],
            "reward": {"mat": [["oak_log", 2]], "points": [["sword", 5]], "bp": [["copper_bar", 10]]}},
        "b_second": {"name": "Iron for the Carrier", "giver": "sitter", "turnin": "carrier", "after": ["a_first"], "offer": "Bring him iron.", "wait": "Iron?", "done": "Thanks.",
            "goals": [{"type": "have", "item": "scrap_iron", "n": 1, "take": true}], "reward": {"things": ["copper_sword"]}}
    }}"#;

    #[test]
    fn a_villager_speaks_of_its_quest_and_it_is_taken_done_and_paid() {
        const SITTER: u32 = places::NPC_ID0;
        const CARRIER: u32 = places::NPC_ID0 + 1;
        let mut w = world(TALKERS, 9.0);
        w.rules = crate::craft::tests::rules();
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        gathering(&mut w);
        w.set_quests(Some(crate::quests::Quests::of(ERRANDS).unwrap()));
        let mut a = join(&mut w, 1, "ann");
        steps(&mut w, 1);
        let marks = |told: &[Value]| told.iter().rev().find(|m| m["t"] == "marks").map(|m| m["marks"].clone());
        let talk = |told: &[Value]| told.iter().rev().find(|m| m["t"] == "talk").cloned().expect("a talk");
        let keys = |m: &Value| m["options"].as_array().map(|o| o.iter().map(|x| x["k"].as_str().unwrap().to_string()).collect::<Vec<_>>());
        assert_eq!(marks(&texts(&mut a)), Some(json!({SITTER.to_string(): "!"})));
        // the carrier has no matter: its line, as ever; too far from the sitter: nothing
        send(&mut w, 1, json!({"t": "talk", "id": SITTER}));
        assert!(texts(&mut a).is_empty());
        send(&mut w, 1, json!({"t": "tp", "x": 22.0, "z": 1.0}));
        send(&mut w, 1, json!({"t": "talk", "id": CARRIER}));
        assert!(texts(&mut a).iter().any(|m| m["t"] == "say" && m["text"] == "Heavy, this."));
        // the sitter offers; a choice out of turn is refused by closing; taken: told, the book anew, the mark gone
        send(&mut w, 1, json!({"t": "tp", "x": 3.0, "z": 2.0}));
        send(&mut w, 1, json!({"t": "choose", "id": SITTER, "k": "take:a_first"}));
        assert!(texts(&mut a).iter().all(|m| m["t"] != "quest"), "not without the talk");
        send(&mut w, 1, json!({"t": "talk", "id": SITTER}));
        let m = talk(&texts(&mut a));
        assert_eq!((m["name"].as_str(), m["text"].as_str(), keys(&m)), (Some("Sitter"), Some("Fetch wood and ask the carrier."), Some(vec!["take:a_first".into(), "bye".into()])));
        send(&mut w, 1, json!({"t": "choose", "id": SITTER, "k": "in:a_first"}));
        assert_eq!(talk(&texts(&mut a))["options"], Value::Null);
        send(&mut w, 1, json!({"t": "talk", "id": SITTER}));
        send(&mut w, 1, json!({"t": "choose", "id": SITTER, "k": "take:a_first"}));
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "quest", "id": "a_first", "s": "on"})));
        assert_eq!((talk(&told)["text"].as_str(), keys(&talk(&told))), (Some("Well?"), Some(vec!["bye".into()])));
        assert_eq!(told.iter().rev().find(|m| m["t"] == "rec").unwrap()["rec"]["q"], json!({"a_first": {"s": "on", "p": [0, 0]}}));
        assert_eq!(marks(&told), Some(json!({})));
        send(&mut w, 1, json!({"t": "choose", "id": SITTER, "k": "bye"}));
        assert_eq!(texts(&mut a), vec![json!({"t": "talk", "id": SITTER, "options": null})]);
        // a take that gives counts; the word is still owed, so it is not ready
        send(&mut w, 1, json!({"t": "gather", "tree": 0}));
        let (told, _) = until(&mut w, &mut a, 60, |m| m["t"] == "loot");
        assert!(told.iter().all(|m| m["t"] != "quest"));
        assert_eq!(told.iter().rev().find(|m| m["t"] == "rec").unwrap()["rec"]["q"]["a_first"]["p"], json!([1, 0]));
        // the carrier says its word: all is counted; walking away ends the talk; the sitter is marked
        send(&mut w, 1, json!({"t": "tp", "x": 22.0, "z": 1.0}));
        send(&mut w, 1, json!({"t": "talk", "id": CARRIER}));
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "quest", "id": "a_first", "s": "ready"})));
        assert_eq!((talk(&told)["text"].as_str(), keys(&talk(&told))), (Some("Tell her it is heavy."), Some(vec!["bye".into()])));
        assert_eq!(marks(&told), Some(json!({SITTER.to_string(): "?"})));
        send(&mut w, 1, json!({"t": "tp", "x": 3.0, "z": 2.0}));
        steps(&mut w, 1);
        assert!(texts(&mut a).contains(&json!({"t": "talk", "id": CARRIER, "options": null})));
        // handed in: the reward of every kind, the next quest opens at the same villager
        send(&mut w, 1, json!({"t": "talk", "id": SITTER}));
        assert_eq!(keys(&talk(&texts(&mut a))), Some(vec!["in:a_first".into(), "bye".into()]));
        send(&mut w, 1, json!({"t": "choose", "id": SITTER, "k": "in:a_first"}));
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "quest", "id": "a_first", "s": "done", "got": {"things": [], "mat": [["oak_log", 2]], "bp": [["copper_bar", 10.0]], "points": [["sword", 5.0]]}})));
        assert_eq!(talk(&told)["text"], "Good.");
        let rec = &told.iter().rev().find(|m| m["t"] == "rec").unwrap()["rec"];
        assert_eq!((rec["q"]["a_first"]["s"].as_str(), rec["mat"]["oak_log"].as_u64(), rec["sk"]["sword"].as_f64()), (Some("done"), Some(2), Some(5.0)));
        assert!(rec["bag"].as_array().unwrap().iter().any(|e| e[1] == "bp:copper_bar" && e[2]["qr"] == 10.0));
        assert_eq!(marks(&told), Some(json!({SITTER.to_string(): "!"})));
        // the second: what is to be had is there already (the iron of the tree), handed in at the carrier, and taken
        send(&mut w, 1, json!({"t": "choose", "id": SITTER, "k": "bye"}));
        send(&mut w, 1, json!({"t": "talk", "id": SITTER}));
        send(&mut w, 1, json!({"t": "choose", "id": SITTER, "k": "take:b_second"}));
        assert_eq!(marks(&texts(&mut a)), Some(json!({CARRIER.to_string(): "?"})));
        let iron = w.players[&1].book.mat["scrap_iron"];
        send(&mut w, 1, json!({"t": "tp", "x": 22.0, "z": 1.0}));
        steps(&mut w, 1);
        send(&mut w, 1, json!({"t": "talk", "id": CARRIER}));
        send(&mut w, 1, json!({"t": "choose", "id": CARRIER, "k": "in:b_second"}));
        let told = texts(&mut a);
        assert!(told.contains(&json!({"t": "quest", "id": "b_second", "s": "done", "got": {"things": ["copper_sword"], "mat": [], "bp": [], "points": []}})));
        assert_eq!(w.players[&1].book.mat.get("scrap_iron").copied().unwrap_or(0), iron - 1);
        assert_eq!(marks(&told), Some(json!({})));
        // nothing more to speak of: the line again; gone and back, the book still knows
        send(&mut w, 1, json!({"t": "choose", "id": CARRIER, "k": "bye"}));
        send(&mut w, 1, json!({"t": "talk", "id": CARRIER}));
        assert!(texts(&mut a).iter().any(|m| m["t"] == "say"));
        w.event(Event::Leave { conn: 1 });
        w.store.flush();
        let mut a = join(&mut w, 2, "ann");
        let q = texts(&mut a).iter().find(|m| m["t"] == "rec").unwrap()["rec"]["q"].clone();
        assert_eq!((q["a_first"]["s"].as_str(), q["b_second"]["s"].as_str()), (Some("done"), Some("done")));
        // (dev) a quest set back, and the marks with it
        send(&mut w, 2, json!({"t": "quest", "id": "b_second", "set": "none"}));
        assert_eq!(marks(&texts(&mut a)), Some(json!({SITTER.to_string(): "!"})));
    }

    #[test]
    fn a_villager_with_two_matters_greets_and_lets_one_ask() {
        const SITTER: u32 = places::NPC_ID0;
        let mut w = world(TALKERS, 9.0);
        w.rules = crate::craft::tests::rules();
        w.set_quests(Some(crate::quests::Quests::of(&ERRANDS.replace(r#""after": ["a_first"], "#, "")).unwrap()));
        let mut a = join(&mut w, 1, "ann");
        send(&mut w, 1, json!({"t": "tp", "x": 3.0, "z": 2.0}));
        texts(&mut a);
        send(&mut w, 1, json!({"t": "talk", "id": SITTER}));
        let told = texts(&mut a);
        let m = told.iter().find(|m| m["t"] == "talk").unwrap();
        assert_eq!(m["text"], "Fine day.");
        assert_eq!(m["options"], json!([{"k": "ask:a_first", "label": "A First Errand"}, {"k": "ask:b_second", "label": "Iron for the Carrier"}, {"k": "bye", "label": "Farewell."}]));
        send(&mut w, 1, json!({"t": "choose", "id": SITTER, "k": "ask:b_second"}));
        let told = texts(&mut a);
        let m = told.iter().find(|m| m["t"] == "talk").unwrap();
        assert_eq!(m["text"], "Bring him iron.");
        assert_eq!(m["options"][0], json!({"k": "take:b_second", "label": "I will do it."}));
        assert!(told.iter().all(|m| m["t"] != "rec"), "asking changes nothing");
    }

    fn mv(x: f32, z: f32, yaw: u16) -> proto::Move {
        proto::Move { seq: 1, x, y: 2.0, z, yaw, pitch: 7, flags: 0 }
    }

    #[test]
    fn a_villager_sits_down_by_the_point_before_the_seat_and_gets_up() {
        let mut w = world(PLACE, 9.9);
        steps(&mut w, 2);
        assert_eq!(w.places.npcs[0].pos, [3.0, 2.0, 3.0]);
        hour_passes(&mut w, 10.001);
        // it walks to the point before the seat (5, 0.42), not to the seat
        let mut before = false;
        for _ in 0..200 {
            w.step();
            let n = &w.places.npcs[0];
            if n.moving {
                before |= (n.pos[0] - 5.0).abs() < 1e-3 && (n.pos[2] - 0.42).abs() < 1e-3;
                assert!(n.pos[2] >= 0.419, "walked into the seat: {:?}", n.pos);
            }
        }
        let n = &w.places.npcs[0];
        assert!(before && !n.moving);
        assert_eq!(n.pos, [5.0, 2.2, 0.0]);
        assert_eq!(n.anim, places::ACT_SIT << 4);
        assert_eq!(n.yaw, 0);
        let sat_at = n.anim_tick;
        // the next sitting at the same seat: it stays seated and only begins to talk; "since" runs on
        hour_passes(&mut w, 11.001);
        steps(&mut w, 3);
        let n = &w.places.npcs[0];
        assert_eq!((n.pos, n.anim, n.rise), ([5.0, 2.2, 0.0], places::ACT_SIT << 4 | places::TALKS, 0));
        assert_eq!(n.anim_tick, sat_at);
        // it leaves: up from the seat for as long as the clip takes (1.0 s), still on the seat
        hour_passes(&mut w, 12.001);
        w.step();
        let up_at = w.tick;
        for _ in 0..19 {
            let n = &w.places.npcs[0];
            assert_eq!((n.pos, n.anim), ([5.0, 2.2, 0.0], places::ACT_RISE << 4));
            w.step();
        }
        // then it stands before the seat and goes
        w.step();
        let n = &w.places.npcs[0];
        assert_eq!(w.tick, up_at + 20);
        assert!(n.moving && n.anim == 1, "{} {}", n.moving, n.anim);
        assert!((n.pos[0] - 5.0).abs() < 0.1 && (n.pos[2] - 0.42).abs() < 0.1 && n.pos[1] == 2.0, "{:?}", n.pos);
        steps(&mut w, 200);
        assert_eq!(w.places.npcs[0].pos, [3.0, 2.0, 3.0]);
    }

    #[test]
    fn what_villagers_put_and_lift_lies_about() {
        let mut w = world(PLACE, 9.9);
        // the day so far: the block's 2 and what grew at 7 and 8
        assert_eq!(w.places.things.stores.iter().map(|s| s.n).collect::<Vec<_>>(), [4, 0]);
        let mut rx = join(&mut w, 1, "a");
        let t = texts(&mut rx);
        let things = t[0]["things"].as_array().unwrap();
        assert_eq!(things.len(), 1);
        let block = things[0]["id"].as_u64().unwrap();
        assert!(block >= 1);
        assert_eq!((things[0]["kind"].as_str(), things[0]["n"].as_u64()), (Some("wood"), Some(4)));
        assert_eq!((things[0]["x"].as_f64(), things[0]["y"].as_f64(), things[0]["z"].as_f64(), things[0]["yaw"].as_f64()), (Some(20.0), Some(2.0), Some(1.0), Some(0.5)));
        steps(&mut w, 2);
        // a newcomer is told since when each villager does what it does (at the start: long)
        let t = texts(&mut rx);
        let spawns: Vec<&Value> = t.iter().filter(|m| m["t"] == "spawn").collect();
        assert_eq!(spawns.len(), 2);
        assert!(spawns.iter().all(|m| m["since"].as_f64().unwrap() >= 3600.0));
        // it goes to the block (2 m at 2 m/s times its pace) and takes a bundle up: 1.4 s after it began to
        hour_passes(&mut w, 10.001);
        let pace = w.places.npcs[1].pace;
        assert!((pace - H.pace("f", -1.0)).abs() < 1e-6 && pace < 1.0);
        w.step();
        let x0 = w.places.npcs[1].pos[0];
        w.step();
        assert!(((x0 - w.places.npcs[1].pos[0]) - 2.0 * pace / HZ as f32).abs() < 1e-4);
        let mut there = 0;
        let mut taken = 0;
        for _ in 0..100 {
            w.step();
            if there == 0 && !w.places.npcs[1].moving {
                there = w.tick;
                assert_eq!(w.places.npcs[1].anim, places::ACT_LIFT << 4);
            }
            if taken == 0 && w.places.things.stores[0].n == 3 {
                taken = w.tick;
            }
        }
        assert!(there > 0 && taken == there + 28, "{there} {taken}");
        let t = texts(&mut rx);
        let said: Vec<&Value> = t.iter().filter(|m| m["t"] == "thing").collect();
        assert_eq!(said.len(), 1);
        assert_eq!((said[0]["id"].as_u64(), said[0]["n"].as_u64()), (Some(block), Some(3)));
        // a second player comes while it stands there: since = the time since it began to lift
        let mut rx2 = join(&mut w, 2, "b");
        w.step();
        let t = texts(&mut rx2);
        let since = t.iter().find(|m| m["t"] == "spawn" && m["name"] == "Carrier").unwrap()["since"].as_f64().unwrap();
        assert!((since - (w.tick - there) as f64 / HZ as f64).abs() < 0.011, "{since}");
        // it carries the bundle to the kitchen and sets it down: there 1.5 s after it began to
        hour_passes(&mut w, 10.021);
        w.step();
        assert_eq!(w.places.npcs[1].anim, 1 | places::ACT_WOOD << 4);
        let (mut there, mut put) = (0, 0);
        for _ in 0..120 {
            w.step();
            if there == 0 && !w.places.npcs[1].moving {
                there = w.tick;
                assert_eq!(w.places.npcs[1].anim, places::ACT_PUT << 4);
            }
            if put == 0 && w.places.things.stores[1].n == 1 {
                put = w.tick;
            }
        }
        assert!(there > 0 && put == there + 30, "{there} {put}");
        // everyone is told of the new thing
        for rx in [&mut rx, &mut rx2] {
            let t = texts(rx);
            let m = t.iter().find(|m| m["t"] == "thing").unwrap();
            assert_eq!((m["kind"].as_str(), m["n"].as_u64(), m["x"].as_f64(), m["z"].as_f64()), (Some("wood"), Some(1), Some(24.0), Some(1.0)));
            assert!(m["id"].as_u64().unwrap() != block);
        }
        // the kitchen burns it at 18: gone, to everyone
        let kitchen = w.places.things.stores[1].thing;
        hour_passes(&mut w, 18.001);
        w.step();
        assert_eq!(w.places.things.stores[1].n, 0);
        assert!(texts(&mut rx).iter().any(|m| m["t"] == "unthing" && m["id"] == kitchen));
        // over midnight nothing starts anew
        hour_passes(&mut w, 0.001);
        w.step();
        assert_eq!(w.places.things.stores.iter().map(|s| s.n).collect::<Vec<_>>(), [3, 0]);
    }

    #[test]
    fn a_stage_left_early_still_does_its_part() {
        let mut w = world(PLACE, 9.9);
        steps(&mut w, 2);
        // the lift's stage begins and ends before the villager is at the block: the bundle is taken all the same
        hour_passes(&mut w, 10.001);
        w.step();
        assert!(w.places.npcs[1].moving && w.places.things.stores[0].n == 4);
        hour_passes(&mut w, 10.021);
        w.step();
        assert_eq!(w.places.things.stores[0].n, 3);
        // and a house that starts in the middle of a stage has it done: nothing happens twice
        let mut w = world(PLACE, 10.03);
        assert_eq!(w.places.things.stores.iter().map(|s| s.n).collect::<Vec<_>>(), [3, 1]);
        steps(&mut w, 100);
        assert_eq!(w.places.things.stores.iter().map(|s| s.n).collect::<Vec<_>>(), [3, 1]);
        assert_eq!(w.places.npcs[1].anim, places::ACT_PUT << 4);
    }

    #[test]
    fn a_place_without_stores_has_no_things() {
        let place = r#"{"npcs": [{"id": "a", "name": "A", "pos": [0, 0],
            "day": [{"from": 0, "at": [0, 0]}, {"from": 8, "at": [1, 1], "do": "lift_bucket"}, {"from": 8.01, "at": [2, 2], "do": "put", "carry": "bucket"}]}]}"#;
        let mut w = world(place, 7.99);
        let mut rx = join(&mut w, 1, "a");
        steps(&mut w, 2);
        hour_passes(&mut w, 8.001);
        steps(&mut w, 100);
        assert_eq!(w.places.npcs[0].anim, places::ACT_LIFT << 4 | places::TALKS);
        hour_passes(&mut w, 8.011);
        steps(&mut w, 100);
        assert_eq!(w.places.npcs[0].anim, places::ACT_PUT << 4);
        let t = texts(&mut rx);
        assert_eq!(t[0]["things"].as_array().map(|a| a.len()), Some(0));
        assert!(!t.iter().any(|m| m["t"] == "thing" || m["t"] == "unthing"));
    }

    #[test]
    fn a_player_sits_and_stands() {
        let mut w = world(PLACE, 9.0);
        let mut rx = join(&mut w, 1, "a");
        let mut rx2 = join(&mut w, 2, "b");
        steps(&mut w, 2);
        texts(&mut rx);
        // not for players, too far, unknown: no answer
        for id in ["throne", "far", "nothing"] {
            send(&mut w, 1, json!({"t": "sit", "id": id}));
        }
        assert!(texts(&mut rx).is_empty() && w.players[&1].seat.is_none());
        // a seat a villager is on its way to is not free (the sitter's stage from 10 on)
        hour_passes(&mut w, 10.001);
        w.step();
        w.players.get_mut(&1).unwrap().pos = [4.0, 2.0, 0.0];
        send(&mut w, 1, json!({"t": "sit", "id": "bench"}));
        assert!(w.players[&1].seat.is_none());
        w.players.get_mut(&1).unwrap().pos = [0.0, 2.0, 0.0];
        texts(&mut rx);
        // a free one: the player is on it, looks its way (+x: the camera's yaw is the seat's + half a turn)
        send(&mut w, 1, json!({"t": "sit", "id": "free"}));
        let t = texts(&mut rx);
        assert_eq!(t.len(), 1);
        let m = &t[0];
        assert_eq!((m["t"].as_str(), m["id"].as_str()), (Some("seat"), Some("free")));
        assert_eq!((m["x"].as_f64(), m["z"].as_f64()), (Some(1.0), Some(0.0)));
        assert!((m["y"].as_f64().unwrap() - 2.3).abs() < 1e-5);
        assert!((m["yaw"].as_f64().unwrap() - 1.5 * std::f64::consts::PI).abs() < 1e-5);
        let p = &w.players[&1];
        assert_eq!((p.pos, p.anim, p.yaw), ([1.0, 2.3, 0.0], places::ACT_SIT << 4, 49152));
        // someone else cannot sit there too, nor the sitter anywhere else
        send(&mut w, 2, json!({"t": "sit", "id": "free"}));
        assert!(w.players[&2].seat.is_none());
        send(&mut w, 1, json!({"t": "sit", "id": "throne"}));
        // seated, a move only turns the head
        w.moved(1, mv(0.5, 0.5, 1000));
        let p = &w.players[&1];
        assert_eq!((p.pos, p.yaw, p.pitch, p.anim), ([1.0, 2.3, 0.0], 1000, 7, places::ACT_SIT << 4));
        // the others see it sitting
        w.step();
        let snap = |rx: &mut mpsc::UnboundedReceiver<Out>, id: u32| {
            let mut anim = None;
            while let Ok(o) = rx.try_recv() {
                if let Out::Bin(b) = o {
                    for e in b[7..].chunks_exact(21).filter(|e| e[..4] == id.to_le_bytes()) {
                        anim = Some(e[20]);
                    }
                }
            }
            anim
        };
        let id = w.players[&1].id;
        assert_eq!(snap(&mut rx2, id), Some(places::ACT_SIT << 4));
        // up: getting up for the clip's 1.0 s (still on the seat, the head still turns), then before the seat
        texts(&mut rx);
        send(&mut w, 1, json!({"t": "stand"}));
        assert_eq!(w.players[&1].anim, places::ACT_RISE << 4);
        steps(&mut w, 19);
        w.moved(1, mv(0.0, 0.0, 2000));
        let p = &w.players[&1];
        assert_eq!((p.pos, p.yaw, p.anim), ([1.0, 2.3, 0.0], 2000, places::ACT_RISE << 4));
        assert!(texts(&mut rx).is_empty());
        assert_eq!(snap(&mut rx2, id), Some(places::ACT_RISE << 4));
        w.step();
        let p = &w.players[&1];
        assert!(p.seat.is_none() && p.anim == 0 && p.rise == 0);
        assert!((p.pos[0] - 1.42).abs() < 1e-5 && p.pos[1] == 2.0 && p.pos[2].abs() < 1e-5, "{:?}", p.pos);
        let t = texts(&mut rx);
        assert_eq!(t.len(), 1);
        assert_eq!(t[0]["t"], "stood");
        assert!((t[0]["x"].as_f64().unwrap() - 1.42).abs() < 1e-5 && t[0]["y"] == 2.0);
        assert_eq!(snap(&mut rx2, id), Some(0));
        // it walks again; the seat is free for the other
        w.moved(1, mv(1.5, 0.0, 0));
        assert_eq!(w.players[&1].pos[0], 1.5);
        w.players.get_mut(&1).unwrap().pos = [3.0, 2.0, -3.0];
        send(&mut w, 2, json!({"t": "sit", "id": "free"}));
        assert!(w.players[&2].seat.is_some());
    }

    #[test]
    fn who_leaves_seated_comes_back_standing() {
        let mut w = world(PLACE, 9.0);
        let _rx = join(&mut w, 1, "a");
        send(&mut w, 1, json!({"t": "sit", "id": "free"}));
        assert!(w.players[&1].seat.is_some());
        w.event(Event::Leave { conn: 1 });
        w.store.flush();
        let mut rx = join(&mut w, 2, "a");
        let t = texts(&mut rx);
        let pos = t[0]["pos"].as_array().unwrap();
        assert!((pos[0].as_f64().unwrap() - 1.42).abs() < 1e-5 && pos[1] == 2.0 && pos[2].as_f64().unwrap().abs() < 1e-5, "{pos:?}");
        let p = &w.players[&2];
        assert!(p.seat.is_none() && p.anim == 0);
    }

    #[test]
    fn a_player_gets_up_for_the_villager_whose_seat_it_is() {
        let mut w = world(PLACE, 9.0);
        let mut rx = join(&mut w, 1, "a");
        steps(&mut w, 2);
        w.players.get_mut(&1).unwrap().pos = [5.0, 2.0, 1.0];
        send(&mut w, 1, json!({"t": "sit", "id": "bench"}));
        assert!(w.players[&1].seat.is_some());
        texts(&mut rx);
        hour_passes(&mut w, 10.001);
        w.step();
        assert_eq!(w.players[&1].anim, places::ACT_RISE << 4);
        steps(&mut w, 20);
        assert!(w.players[&1].seat.is_none());
        assert!(texts(&mut rx).iter().any(|m| m["t"] == "stood"));
    }

    /// A bench (a solid) behind the seat, as at the fire: the sitter comes from behind it and leaves to behind it.
    /// It never walks across the bench: it comes to the seat straight from before it and leaves straight ahead.
    #[test]
    fn nobody_walks_through_the_bench() {
        let place = r#"{
            "solids": [[0.0, -3.1, 0.95, 0.11, 0, 0.51]],
            "seats": [{"id": "bench", "at": [0, -2.82], "yaw": 0, "lift": 0, "open": true}],
            "clips": {"sit_down": 1.6, "stand_up": 1.0, "sit_ahead": 0.16},
            "npcs": [{"id": "s", "name": "S", "pos": [0, -6],
                      "day": [{"from": 0, "at": [0, -6]},
                              {"from": 10, "at": [0, -2.82], "face": [0, 0], "do": "sit"},
                              {"from": 12, "at": [0, -6]}]}]}"#;
        let mut w = world(place, 9.9);
        steps(&mut w, 2);
        let front = [0.0f32, -2.66];
        for (hour, end) in [(10.001, [0.0, -2.82]), (12.001, [0.0, -6.0])] {
            hour_passes(&mut w, hour);
            let mut track: Vec<[f32; 2]> = Vec::new();
            for _ in 0..600 {
                w.step();
                let n = &w.places.npcs[0];
                if n.moving {
                    assert_eq!(w.places.in_solid(n.pos[0], n.pos[2]), None, "in the bench at {:?}", n.pos);
                    track.push([n.pos[0], n.pos[2]]);
                }
            }
            let n = &w.places.npcs[0];
            assert!(!n.moving && (n.pos[0] - end[0]).abs() < 1e-3 && (n.pos[2] - end[1]).abs() < 1e-3, "{:?}", n.pos);
            // every step is a short one (no leap across anything), so the points tell the whole way
            assert!(track.windows(2).all(|p| (p[0][0] - p[1][0]).hypot(p[0][1] - p[1][1]) < 0.11), "a leap");
            // it begins (ends) at the point before the seat
            let at_front = |p: &[f32; 2]| (p[0] - front[0]).abs() < 1e-3 && (p[1] - front[1]).abs() < 1e-3;
            if hour < 11.0 {
                assert!(at_front(track.last().unwrap()), "{:?}", track.last());
            } else {
                assert!(at_front(&track[0]), "{:?}", track[0]);
            }
            // and it went round the bench's end, not over it
            assert!(track.iter().any(|p| p[0].abs() > 0.95 + 0.25));
        }
    }

    /// The whole day of the real content (LWQ_CONTENT), a tick at a time: what lies about when, and what a villager
    /// did not get to in its stage's time. Not a check of its own; run it to read it:
    /// LWQ_CONTENT=... cargo test --release the_real_day -- --ignored --nocapture
    #[test]
    #[ignore]
    fn the_real_day() {
        let Ok(content) = std::env::var("LWQ_CONTENT") else { return };
        let content = std::path::PathBuf::from(content);
        let dir = std::env::temp_dir().join(format!("lwq-day-{}", std::process::id()));
        let ground = Arc::new(Ground::load(&content.join("core/world")).unwrap());
        let heights = Heights::load(&content);
        let places = Places::load(&content, &ground, &heights);
        let mut w = World::new(ground, places, Store::open(&dir.join("data")).unwrap(), Looks::load(&content).unwrap(), Rules::load(&content).unwrap(), heights, [0.0, 0.0, 0.0]);
        hour_is(&mut w, 0.0);
        println!("at 0: {:?}", w.places.things.stores.iter().map(|s| (s.id.as_str(), s.n)).collect::<Vec<_>>());
        let mut rx = join(&mut w, 1, "day");
        let (mut late, mut unsat) = (0, 0);
        // who walks inside something solid (a bench, the fire, a block): name, solid, from when to when, where first
        let mut inside: Vec<(String, [f32; 4], f64, f64, [f32; 2])> = Vec::new();
        for t in 1..24 * 900 * HZ + 200 {
            let h = t as f64 / (900.0 * HZ as f64);
            w.clock_shift = 0.0;
            w.clock_shift = (h - w.hour() as f64).rem_euclid(24.0);
            let hour = w.hour();
            for n in &w.places.npcs {
                let now = n.day.iter().rposition(|s| s.from <= hour).unwrap_or(n.day.len() - 1);
                if n.stage == usize::MAX || now == n.stage {
                    continue;
                }
                if n.op.is_some() {
                    late += 1;
                    println!("{h:7.3} {}: left its stage (from {}) before it was done with its store", n.name, n.day[n.stage].from);
                }
                let s = &n.day[n.stage];
                if s.act == places::ACT_SIT && n.moving {
                    unsat += 1;
                    println!("{h:7.3} {}: left its stage (from {}) before it sat", n.name, s.from);
                }
            }
            w.step();
            for n in w.places.npcs.iter().filter(|n| n.moving) {
                if let Some(b) = w.places.in_solid(n.pos[0], n.pos[2]) {
                    match inside.iter_mut().find(|i| i.0 == n.name && i.1 == b && h - i.3 < 0.001) {
                        Some(i) => i.3 = h,
                        None => inside.push((n.name.clone(), b, h, h, [n.pos[0], n.pos[2]])),
                    }
                }
            }
            if std::env::var("LWQ_TRACK").is_ok_and(|v| h >= 20.8 && h < 20.812 && t % 8 == 0 && w.places.npcs.iter().any(|n| n.name.starts_with(&v))) {
                let n = w.places.npcs.iter().find(|n| n.name.starts_with(&std::env::var("LWQ_TRACK").unwrap())).unwrap();
                println!("{h:.4} {} ({:.2}, {:.2}) anim {} moving {}", n.name, n.pos[0], n.pos[2], n.anim, n.moving);
            }
            for m in texts(&mut rx) {
                if m["t"] == "thing" || m["t"] == "unthing" {
                    let at = w.places.things.stores.iter().map(|s| format!("{} {}", s.id, s.n)).collect::<Vec<_>>().join(", ");
                    println!("{h:7.3} {m}   [{at}]");
                }
            }
        }
        println!("late with a store: {late}, never sat: {unsat}");
        for (name, b, from, to, at) in &inside {
            println!("{name} walks inside the solid at ({}, {}) half {} x {} from {from:.4} to {to:.4}, first at {at:?}", b[0], b[1], b[2], b[3]);
        }
        assert!(inside.is_empty(), "villagers walk inside solids");
        w.store.flush();
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_taller_body_may_walk_faster() {
        let mut w = world(PLACE, 9.0);
        let _rx = join(&mut w, 1, "a");
        assert_eq!(w.players[&1].pace, 1.0);
        let try_move = |w: &mut World, pace: f32| {
            let p = w.players.get_mut(&1).unwrap();
            p.pace = pace;
            p.pos = [0.0, 2.0, 0.0];
            p.moved_at = Instant::now() - Duration::from_secs(1);
            // a second of walking: 4.6 m/s * pace * slack + 0.35 m
            w.moved(1, mv(6.0, 0.0, 0));
            w.players[&1].pos[0] == 6.0
        };
        assert!(try_move(&mut w, 1.0));
        assert!(try_move(&mut w, 1.08));
        assert!(!try_move(&mut w, 0.88));
    }

    // --- the ability bar and the runes (world/spells.rs) ---

    fn rune_world(place: &str) -> World {
        let mut w = world(place, 12.0);
        w.dice = Box::new(fight::Fixed(vec![0.5], 0));
        w.set_runes(Some(crate::runes::Runes::of(crate::runes::tests::RUNES).unwrap()));
        w.set_creatures(Some(creatures(0.0, 0)));
        w
    }

    /// (dev) a thing given; its number in the bag
    fn given(w: &mut World, conn: u64, id: &str) -> u32 {
        send(w, conn, json!({"t": "give", "item": id}));
        w.players[&conn].book.bag.iter().rev().find(|e| e.1 == id).expect("given").0
    }

    /// a rune given and put on a place of the bar
    fn rune(w: &mut World, conn: u64, id: &str, i: usize) -> u32 {
        let uid = given(w, conn, id);
        send(w, conn, json!({"t": "slot", "i": i, "uid": uid}));
        uid
    }

    /// a grown boar with so many hit points, standing at (x, z)
    fn boar_at(w: &mut World, x: f32, z: f32, hp: f32) -> u32 {
        send(w, 1, json!({"t": "beast", "kind": "boar", "mat": 1}));
        let b = w.wild.as_mut().unwrap().beasts.last_mut().unwrap();
        (b.pos[0], b.pos[2], b.hp, b.max) = (x, z, hp, hp);
        b.id
    }

    fn by_me(told: &[Value], t: &str) -> Vec<Value> {
        told.iter().filter(|m| m["t"] == t && m["by"] == 1).cloned().collect()
    }

    #[test]
    fn a_rune_goes_on_a_place_of_the_bar_moves_and_comes_off() {
        let mut w = rune_world(r#"{"id": "t"}"#);
        let mut a = join(&mut w, 1, "ann");
        let first = texts(&mut a);
        let rec = first.iter().find(|m| m["t"] == "rec").expect("the book");
        assert_eq!(rec["rec"]["bar"], json!([null, null, null, null, null, null]));
        let (h, v) = (given(&mut w, 1, "rune_heavy"), given(&mut w, 1, "rune_venom"));
        texts(&mut a);
        let mut bar = |w: &mut World, i: Value, uid: Value| {
            send(w, 1, json!({"t": "slot", "i": i, "uid": uid}));
            texts(&mut a).pop().expect("an answer")
        };
        assert_eq!(bar(&mut w, json!(0), json!(h))["rec"]["bar"], json!([h, null, null, null, null, null]));
        // onto another place: it leaves the first; another rune there is replaced; a place is emptied
        assert_eq!(bar(&mut w, json!(2), json!(h))["rec"]["bar"], json!([null, null, h, null, null, null]));
        assert_eq!(bar(&mut w, json!(0), json!(v))["rec"]["bar"], json!([v, null, h, null, null, null]));
        assert_eq!(bar(&mut w, json!(2), json!(v))["rec"]["bar"], json!([null, null, v, null, null, null]));
        assert_eq!(bar(&mut w, json!(2), Value::Null)["rec"]["bar"], json!([null, null, null, null, null, null]));
        // no such place; a sword is no rune; nor is what one does not have
        assert_eq!(bar(&mut w, json!(6), json!(h))["t"], "no");
        assert_eq!(bar(&mut w, json!(0), json!(1)), json!({"t": "no", "why": "that is no rune of yours"}));
        assert_eq!(bar(&mut w, json!(0), json!(999))["t"], "no");
        // the bar is kept with the book
        bar(&mut w, json!(5), json!(h));
        assert_eq!(w.players[&1].saved().book.unwrap().bar, vec![None, None, None, None, None, Some(h)]);
    }

    #[test]
    fn a_heavy_blow_does_more_waits_its_cooldown_and_runes_say_what_they_need() {
        let mut w = rune_world(r#"{"id": "t"}"#);
        let mut a = join(&mut w, 1, "ann");
        w.moved(1, mv(0.0, 0.0, 0));
        rune(&mut w, 1, "rune_heavy", 0);
        rune(&mut w, 1, "rune_cleave", 1);
        rune(&mut w, 1, "rune_bash", 2);
        rune(&mut w, 1, "rune_salve", 4);
        texts(&mut a);
        let mut cast = |w: &mut World, i: u32| {
            send(w, 1, json!({"t": "cast", "i": i}));
            texts(&mut a)
        };
        let no = |why: &str| vec![json!({"t": "no", "why": why})];
        assert_eq!(cast(&mut w, 3), no("no rune in that place"));
        assert_eq!(cast(&mut w, 1), no("needs sword or axe"));
        assert_eq!(cast(&mut w, 2), no("needs a shield in the left hand"));
        assert_eq!(cast(&mut w, 4), no("needs Herbalist level 0.5"));
        w.players.get_mut(&1).unwrap().book.sk.insert("herbalism".into(), 100.0);
        assert_eq!(cast(&mut w, 4), no("needs a Wild Herb"));
        send(&mut w, 1, json!({"t": "wear", "uid": 1}));
        assert_eq!(cast(&mut w, 1).last().unwrap(), &no("needs Swordsman (damage) level 1")[0]);
        w.players.get_mut(&1).unwrap().book.sk.insert("sword".into(), 300.0);
        // nothing to strike: no blow, and no cooldown either
        assert_eq!(cast(&mut w, 1), no("No foe in reach."));
        assert_eq!(cast(&mut w, 0), no("No foe in reach."));
        send(&mut w, 1, json!({"t": "unwear", "slot": "main"}));
        assert_eq!(w.rules.stats(&w.players[&1].book)["weapon"], "Fists");
        // a boar before her: her fists do 3, the heavy blow 3 * 1.7 = 5
        let boar = boar_at(&mut w, 0.0, -2.0, 100.0);
        cast(&mut w, 3);
        let told = cast(&mut w, 0);
        assert_eq!(told[0], json!({"t": "cast", "by": 1, "i": 0, "rune": "rune_heavy", "cd": 6.0, "on": [boar]}));
        assert_eq!(told[1], json!({"t": "blow", "by": 1, "on": boar, "how": "hit", "dmg": 5, "hp": 95, "max": 100, "skill": "rune_heavy"}));
        // while the cooldown runs a request is passed over without a word; 0.4 s before its end it is taken
        assert!(cast(&mut w, 0).is_empty());
        steps(&mut w, 100);
        assert!(by_me(&cast(&mut w, 0), "cast").is_empty());
        steps(&mut w, 13);
        let told = cast(&mut w, 0);
        assert_eq!(by_me(&told, "cast").len(), 1);
        assert_eq!(by_me(&told, "blow")[0]["hp"], 90);
        // one who is down uses none
        w.players.get_mut(&1).unwrap().down_until = u32::MAX;
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": boar}));
        w.players.get_mut(&1).unwrap().down_until = 0;
        steps(&mut w, 125);
        assert_eq!(by_me(&cast(&mut w, 0), "cast").len(), 1, "the request while down started no cooldown");
    }

    #[test]
    fn a_cleave_strikes_those_before_one_the_nearest_first() {
        let mut w = rune_world(r#"{"id": "t"}"#);
        let mut a = join(&mut w, 1, "ann");
        w.moved(1, mv(0.0, 0.0, 0));
        send(&mut w, 1, json!({"t": "wear", "uid": 1}));
        w.players.get_mut(&1).unwrap().book.sk.insert("sword".into(), 300.0);
        rune(&mut w, 1, "rune_cleave", 0);
        let ahead = boar_at(&mut w, 0.0, -2.0, 100.0);
        let aside = boar_at(&mut w, 1.0, -1.5, 100.0);
        let behind = boar_at(&mut w, 0.0, 2.0, 100.0);
        let far = boar_at(&mut w, 0.0, -5.0, 100.0);
        texts(&mut a);
        send(&mut w, 1, json!({"t": "cast", "i": 0}));
        let told = texts(&mut a);
        assert_eq!(told[0], json!({"t": "cast", "by": 1, "i": 0, "rune": "rune_cleave", "cd": 9.0, "on": [aside, ahead]}));
        // the sword does 6 (4 to 7), a cleave 6 * 0.8 = 5 on each
        let blows = by_me(&told, "blow");
        assert_eq!(blows.len(), 2);
        assert!(blows.iter().all(|b| b["dmg"] == 5 && b["hp"] == 95 && b["skill"] == "rune_cleave" && b["how"] == "hit"), "{blows:?}");
        assert_eq!((&blows[0]["on"], &blows[1]["on"]), (&json!(aside), &json!(ahead)));
        let hp = |id: u32| beasts(&w).iter().find(|b| b.id == id).unwrap().hp;
        assert_eq!((hp(behind), hp(far)), (100.0, 100.0));
    }

    #[test]
    fn a_stunned_creature_stands_and_does_not_bite_then_goes_on() {
        let mut w = rune_world(r#"{"id": "t"}"#);
        let mut a = join(&mut w, 1, "ann");
        w.moved(1, mv(0.0, 0.0, 0));
        let shield = given(&mut w, 1, "oak_shield");
        send(&mut w, 1, json!({"t": "wear", "uid": shield}));
        rune(&mut w, 1, "rune_bash", 0);
        let boar = boar_at(&mut w, 0.0, -2.5, 100.0);
        texts(&mut a);
        // the bash: her fists' 3 * 0.6 = 2, and two seconds of doing nothing
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": boar}));
        let told = texts(&mut a);
        assert_eq!(told[1], json!({"t": "blow", "by": 1, "on": boar, "how": "hit", "dmg": 2, "hp": 98, "max": 100, "skill": "rune_bash"}));
        assert_eq!(told[2], json!({"t": "state", "id": boar, "stun": 2.0}));
        let at = beasts(&w)[0].pos;
        steps(&mut w, 39);
        assert_eq!(beasts(&w)[0].pos, at);
        assert!(!texts(&mut a).iter().any(|m| m["t"] == "blow" && m["by"] == boar), "it does not bite while stunned");
        // then it comes for whoever struck it, and bites
        let (_, n) = until(&mut w, &mut a, 30, |m| m["t"] == "blow" && m["by"] == boar && m["on"] == 1);
        assert!(n <= 10, "{n}");
        assert_ne!(beasts(&w)[0].pos, at);
    }

    #[test]
    fn a_stunned_raider_stands_and_does_not_strike_then_goes_on() {
        let mut w = rune_world(r#"{"id": "t", "spawn": [0, 0, 0], "raid": {"from": [[0, 6]], "front": [0, 3]}}"#);
        w.set_foes(Some(foes(500.0, 5, 0)));
        let mut a = join(&mut w, 1, "ann");
        w.moved(1, mv(0.0, 0.0, 32768));
        let shield = given(&mut w, 1, "oak_shield");
        send(&mut w, 1, json!({"t": "wear", "uid": shield}));
        rune(&mut w, 1, "rune_bash", 0);
        // the raider comes and strikes; its next blow would fall 1.45 s later
        until(&mut w, &mut a, 400, |m| m["t"] == "blow" && m["by"] == FOE);
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": FOE}));
        let told = texts(&mut a);
        assert_eq!(by_me(&told, "blow")[0]["skill"], "rune_bash");
        assert!(told.contains(&json!({"t": "state", "id": FOE, "stun": 2.0})));
        let at = w.gate.as_ref().unwrap().foes[0].pos;
        steps(&mut w, 39);
        assert_eq!(w.gate.as_ref().unwrap().foes[0].pos, at);
        assert!(!texts(&mut a).iter().any(|m| m["t"] == "blow" && m["by"] == FOE), "it does not strike while stunned");
        let (_, n) = until(&mut w, &mut a, 30, |m| m["t"] == "blow" && m["by"] == FOE && m["on"] == 1);
        assert!(n <= 3, "{n}");
    }

    #[test]
    fn venom_ticks_four_times_and_can_fell() {
        let mut w = rune_world(r#"{"id": "t"}"#);
        let mut a = join(&mut w, 1, "ann");
        w.moved(1, mv(0.0, 0.0, 0));
        rune(&mut w, 1, "rune_venom", 0);
        let boar = boar_at(&mut w, 0.0, -2.0, 100.0);
        texts(&mut a);
        // the blow does 3; the poison a third of it (1 at least) each second, four times, as her blows
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": boar}));
        let mut told = texts(&mut a);
        assert_eq!(by_me(&told, "blow")[0]["hp"], 97);
        told.clear();
        let mut at = Vec::new();
        for n in 1..=200 {
            w.step();
            for m in texts(&mut a) {
                if m["skill"] == "poison" {
                    at.push(n);
                    told.push(m);
                }
            }
        }
        assert_eq!(at, vec![20, 40, 60, 80]);
        assert_eq!(told[0], json!({"t": "blow", "by": 1, "on": boar, "how": "hit", "dmg": 1, "hp": 96, "max": 100, "skill": "poison"}));
        assert_eq!(told[3]["hp"], 93);
        // a boar nearly spent: the first tick fells it; it counts and leaves its material as any she felled
        w.wild.as_mut().unwrap().beasts[0].hp = 4.0;
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": boar}));
        assert_eq!(by_me(&texts(&mut a), "blow")[0]["hp"], 1);
        let (told, n) = until(&mut w, &mut a, 30, |m| m["t"] == "down" && m["id"] == boar);
        assert_eq!(n, 20);
        assert!(told.contains(&json!({"t": "blow", "by": 1, "on": boar, "how": "hit", "dmg": 1, "hp": 0, "max": 100, "skill": "poison"})));
        assert!(told.contains(&json!({"t": "down", "id": boar})) && told.contains(&json!({"t": "loot", "got": [["scrap_iron", 1]]})));
        assert_eq!(w.players[&1].book.cx["boar"][0], 1);
        steps(&mut w, 100);
        assert!(!texts(&mut a).iter().any(|m| m["skill"] == "poison"), "the poison ends with it");
        assert!(w.dots.is_empty());
    }

    #[test]
    fn a_battle_cry_makes_every_blow_more_for_its_time() {
        let mut w = rune_world(r#"{"id": "t"}"#);
        let mut a = join(&mut w, 1, "ann");
        w.moved(1, mv(0.0, 0.0, 0));
        rune(&mut w, 1, "rune_battlecry", 0);
        rune(&mut w, 1, "rune_heavy", 1);
        let boar = boar_at(&mut w, 0.0, -2.0, 100.0);
        texts(&mut a);
        send(&mut w, 1, json!({"t": "cast", "i": 0}));
        assert_eq!(texts(&mut a), vec![json!({"t": "cast", "by": 1, "i": 0, "rune": "rune_battlecry", "cd": 30.0, "on": []}), json!({"t": "buff", "id": 1, "mul": 1.3, "for": 8.0})]);
        // the plain blow: 3 * 1.3 = 4; the heavy one: 3 * 1.7 * 1.3 = 7
        send(&mut w, 1, json!({"t": "hit", "on": boar}));
        assert_eq!(by_me(&texts(&mut a), "blow")[0]["dmg"], 4);
        send(&mut w, 1, json!({"t": "cast", "i": 1, "on": boar}));
        assert_eq!(by_me(&texts(&mut a), "blow")[0]["dmg"], 7);
        // eight seconds on it is over
        steps(&mut w, 159);
        texts(&mut a);
        send(&mut w, 1, json!({"t": "hit", "on": boar}));
        assert_eq!(by_me(&texts(&mut a), "blow")[0]["dmg"], 4);
        steps(&mut w, 12);
        texts(&mut a);
        send(&mut w, 1, json!({"t": "hit", "on": boar}));
        assert_eq!(by_me(&texts(&mut a), "blow")[0]["dmg"], 3);
    }

    #[test]
    fn the_salve_heals_the_friend_before_one_or_oneself_and_uses_a_herb() {
        let mut w = rune_world(r#"{"id": "t"}"#);
        let (mut a, mut b) = (join(&mut w, 1, "ann"), join(&mut w, 2, "bob"));
        w.moved(1, mv(0.0, 0.0, 0));
        w.moved(2, mv(0.0, -3.0, 0));
        rune(&mut w, 1, "rune_salve", 0);
        send(&mut w, 1, json!({"t": "give", "item": "wild_herb", "n": 2}));
        w.players.get_mut(&1).unwrap().book.sk.insert("herbalism".into(), 100.0);
        w.players.get_mut(&2).unwrap().hp = 50.0;
        steps(&mut w, 2);
        (texts(&mut a), texts(&mut b));
        // herbalist level 1: 20 + 4 = 24 for bob, who stands before her; a herb is gone, and she learns of herbs
        send(&mut w, 1, json!({"t": "cast", "i": 0}));
        let told = texts(&mut a);
        assert_eq!(told[0], json!({"t": "cast", "by": 1, "i": 0, "rune": "rune_salve", "cd": 8.0, "on": [2]}));
        assert_eq!(told[1], json!({"t": "heal", "by": 1, "on": [2], "n": 24}));
        assert!(texts(&mut b).contains(&json!({"t": "heal", "by": 1, "on": [2], "n": 24})));
        assert_eq!(w.players[&2].hp, 74.0);
        let book = &w.players[&1].book;
        assert_eq!(book.mat["wild_herb"], 1);
        assert!(book.sk["herbalism"] > 100.0 && book.at["int"] > 0.0, "{:?} {:?}", book.sk, book.at);
        // bob gone far off: naming him fails and costs nothing; with nobody before her she heals herself
        steps(&mut w, 160);
        send(&mut w, 2, json!({"t": "tp", "x": 60.0, "z": 0.0}));
        w.players.get_mut(&1).unwrap().hp = 50.0;
        texts(&mut a);
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": 2}));
        assert_eq!(texts(&mut a), vec![json!({"t": "no", "why": "too far away"})]);
        send(&mut w, 1, json!({"t": "cast", "i": 0}));
        let told = texts(&mut a);
        assert_eq!(told[1], json!({"t": "heal", "by": 1, "on": [1], "n": 24}));
        assert_eq!(w.players[&1].hp, 74.0);
        assert!(!w.players[&1].book.mat.contains_key("wild_herb"));
        steps(&mut w, 160);
        texts(&mut a);
        send(&mut w, 1, json!({"t": "cast", "i": 0}));
        assert_eq!(texts(&mut a), vec![json!({"t": "no", "why": "needs a Wild Herb"})]);
    }

    #[test]
    fn a_taunt_turns_the_foes_about_to_the_one_who_calls() {
        let mut w = rune_world(GATE);
        w.set_foes(Some(foes(500.0, 5, 0)));
        let mut a = join(&mut w, 1, "ann");
        w.moved(1, mv(4.0, 12.0, 0));
        let shield = given(&mut w, 1, "oak_shield");
        send(&mut w, 1, json!({"t": "wear", "uid": shield}));
        rune(&mut w, 1, "rune_taunt", 0);
        // the raider goes for the guard, not for her
        until(&mut w, &mut a, 900, |m| m["t"] == "blow" && m["by"] == FOE && m["on"] == GUARD_ID);
        // she steps up, three metres beside it (the guard went to meet it); a boar on its way home, six metres from her
        let f = w.gate.as_ref().unwrap().foes[0].pos;
        send(&mut w, 1, json!({"t": "tp", "x": f[0] + 3.0, "z": f[2]}));
        let boar = boar_at(&mut w, f[0] + 3.0, f[2] - 6.0, 100.0);
        w.wild.as_mut().unwrap().beasts[0].evade = true;
        texts(&mut a);
        send(&mut w, 1, json!({"t": "cast", "i": 0}));
        let told = texts(&mut a);
        assert_eq!((&told[0]["t"], &told[0]["rune"], &told[0]["cd"]), (&json!("cast"), &json!("rune_taunt"), &json!(12.0)));
        let on = told[0]["on"].as_array().unwrap();
        assert!(on.contains(&json!(FOE)) && on.contains(&json!(boar)), "{on:?}");
        assert_eq!(w.gate.as_ref().unwrap().foes[0].aggro, Some(1));
        assert_eq!((beasts(&w)[0].aggro, beasts(&w)[0].evade), (Some(1), false));
        // both come for her
        until(&mut w, &mut a, 200, |m| m["t"] == "blow" && m["by"] == FOE && m["on"] == 1);
        until(&mut w, &mut a, 200, |m| m["t"] == "blow" && m["by"] == boar && m["on"] == 1);
    }

    #[test]
    fn a_rune_gains_a_rank_by_use_and_then_does_more_and_comes_back_sooner() {
        let mut w = rune_world(r#"{"id": "t"}"#);
        let mut a = join(&mut w, 1, "ann");
        w.moved(1, mv(0.0, 0.0, 0));
        let uid = rune(&mut w, 1, "rune_heavy", 0);
        let boar = boar_at(&mut w, 0.0, -20.0, 1000.0);
        texts(&mut a);
        let extra = |w: &World| w.players[&1].book.bag.iter().find(|e| e.0 == uid).unwrap().2.clone();
        // a blow at a named foe out of reach goes into the air: a use all the same
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": boar}));
        assert_eq!(texts(&mut a), vec![json!({"t": "cast", "by": 1, "i": 0, "rune": "rune_heavy", "cd": 6.0, "on": []})]);
        assert_eq!(extra(&w), json!({"rk": 1, "rx": 1}));
        // the book is told anew by the usual rule
        let (told, _) = until(&mut w, &mut a, 50, |m| m["t"] == "rec");
        assert!(told.last().unwrap()["rec"]["bag"].as_array().unwrap().contains(&json!([uid, "rune_heavy", {"rk": 1, "rx": 1}])));
        // the second use (this rule's number) makes it rank 2
        let near = |w: &mut World| w.wild.as_mut().unwrap().beasts[0].pos = [0.0, 2.0, -2.0];
        steps(&mut w, 120);
        texts(&mut a);
        near(&mut w);
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": boar}));
        let told = texts(&mut a);
        assert_eq!(told[0]["cd"], 6.0);
        assert!(told.contains(&json!({"t": "rank", "uid": uid, "rune": "rune_heavy", "rk": 2, "text": "Rune of the Heavy Blow is rank 2 now"})));
        assert_eq!(extra(&w), json!({"rk": 2, "rx": 0}));
        // rank 2 comes back in 6 * 0.97 = 5.8 s; rank 5 in 5.3 s and does 3 * 1.7 * 1.24 = 6
        steps(&mut w, 120);
        texts(&mut a);
        near(&mut w);
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": boar}));
        assert_eq!(by_me(&texts(&mut a), "cast")[0]["cd"], 5.8);
        w.players.get_mut(&1).unwrap().book.bag.iter_mut().find(|e| e.0 == uid).unwrap().2 = json!({"rk": 5, "rx": 0});
        steps(&mut w, 120);
        texts(&mut a);
        near(&mut w);
        send(&mut w, 1, json!({"t": "cast", "i": 0, "on": boar}));
        let told = texts(&mut a);
        assert_eq!(by_me(&told, "cast")[0]["cd"], 5.3);
        assert_eq!(by_me(&told, "blow")[0]["dmg"], 6);
        assert_eq!(extra(&w), json!({"rk": 5, "rx": 1}));
    }
}
