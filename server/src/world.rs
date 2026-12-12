//! The simulation: one task owns the world and steps it at a fixed tick. Connections only hand it events; it is
//! the single place where anything about the game changes, so there are no locks around the game state.

use crate::ground::Ground;
use crate::book::{Book, Rules};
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
        };
        w.replay_things();
        w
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
                    self.talk(conn, id);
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
        };
        p.send_text(json!({"t": "welcome", "id": id, "tag": p.tag, "zone": "world", "pos": pos, "yaw": yaw, "hz": HZ, "look": p.look, "hold": self.rules.hold(&p.book), "doors": self.places.door_states(), "switches": self.places.switch_states(), "things": self.places.things.list()}));
        p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
        eprintln!("join {} ({}), {} playing", if p.tag.is_empty() { "guest" } else { &p.tag }, ident.address, self.players.len() + 1);
        self.players.insert(conn, p);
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
        let hold = self.rules.hold(&p.book);
        if hold != held {
            said.push(json!({"t": "hold", "id": id, "hold": hold}));
        }
        self.store.save(&key, &tag, p.saved());
        for q in self.players.values() {
            if q.id == id || q.known.contains(&id) {
                for m in &said {
                    q.send_text(m.clone());
                }
            }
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
            && self.places.path_free(p.pos[0], p.pos[2], m.x, m.z);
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
        if !seat.open || p.seat.is_some() || (p.pos[0] - sx).hypot(p.pos[2] - sz) > SEAT_REACH {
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
        self.risen();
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
                            texts.push(json!({"t": "spawn", "id": q.id, "kind": "player", "tag": q.tag, "look": q.look, "hold": self.rules.hold(&q.book)}));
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
                    texts.push(json!({"t": "spawn", "id": n.id, "kind": "npc", "name": n.name, "figure": n.figure, "since": since}));
                }
                if new || full || self.npc_changed.contains(&n.id) {
                    snap.push(SnapEntry { id: n.id, x: n.pos[0], y: n.pos[1], z: n.pos[2], yaw: n.yaw, pitch: 0, anim: n.anim });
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
}
