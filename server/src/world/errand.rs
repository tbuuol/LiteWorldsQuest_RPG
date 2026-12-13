//! Quests in the world (quests.rs has the rules): a villager with a quest's matter for a player speaks of it with
//! choices instead of its line ({"t": "talk", "id", "name", "text", "options": [{k, label}]}; the player answers
//! {"t": "choose", "id", "k"}): `take:<quest>`, `in:<quest>`, `ask:<quest>` (several matters: the villager greets, one
//! choice per quest), `bye`. Walking 5 m away, or `bye`, ends it ({"t": "talk", "id", "options": null}). Taking and
//! handing in are told ({"t": "quest", "id", "s": "on" | "done", "got"}), the book anew; the marks over villagers
//! ({"t": "marks", "marks": {"<npc id>": "!" | "?"}}) whenever they change.

use super::*;
use crate::quests::{Goal, Matter, Quests};

/// metres from the villager at which the talk is over
const LEAVE: f32 = 5.0;

fn option(k: String, label: &str) -> Value {
    json!({"k": k, "label": label})
}

/// What the villager says about this matter, and what the player may answer.
fn matter_text(q: &Quests, id: &str, m: Matter) -> (String, Vec<Value>) {
    let quest = &q.quests[id];
    let bye = option("bye".into(), "Farewell.");
    match m {
        Matter::Offer => (quest.offer.clone(), vec![option(format!("take:{id}"), "I will do it."), bye]),
        Matter::Wait => (quest.wait.clone(), vec![bye]),
        Matter::In => (quest.wait.clone(), vec![option(format!("in:{id}"), "It is done."), bye]),
        Matter::Word(i) => (
            match quest.goals.get(i) {
                Some(Goal::Talk { say, .. }) => say.clone(),
                _ => String::new(),
            },
            vec![bye],
        ),
    }
}

/// The marks over villagers as this player is to see them, told if they changed.
/// (Only of places that are awake: who sleeps is not there to be seen.)
fn tell_marks(q: &Quests, places: &Places, awake: &[bool], p: &mut Player) {
    let mut marks = serde_json::Map::new();
    for (villager, mark) in q.marks(&p.book) {
        if let Some(n) = places.npcs.iter().find(|n| n.figure == villager && awake.get(n.zone).copied().unwrap_or(true)) {
            marks.insert(n.id.to_string(), json!(mark));
        }
    }
    let now = Value::Object(marks);
    let key = now.to_string();
    if p.marks_told.as_deref() != Some(key.as_str()) {
        p.marks_told = Some(key);
        p.send_text(json!({"t": "marks", "marks": now}));
    }
}

impl World {
    pub fn set_quests(&mut self, q: Option<Quests>) {
        for (id, quest) in q.iter().flat_map(|q| q.quests.iter()) {
            for who in [&quest.giver, &quest.turnin] {
                if !self.places.npcs.iter().any(|n| n.figure == *who) {
                    eprintln!("quests: {id}: nobody here is called '{who}'");
                }
            }
        }
        self.quests = q;
    }

    /// The guild's daily orders (they are counted with the quests: without quests there are none).
    pub fn set_dailies(&mut self, d: Option<crate::quests::Dailies>) {
        let any = self.places.npcs.iter().any(|n| n.dailies);
        match (self.quests.as_mut(), d) {
            (Some(q), Some(d)) => {
                if !any {
                    eprintln!("dailies: no villager is a guild master yet (\"dailies\": true)");
                }
                q.daily = Some(d);
            }
            (None, Some(_)) => eprintln!("dailies: no quests, so no daily orders"),
            _ => {}
        }
    }

    /// The player speaks to a villager: if it has a quest's matter for this player, it speaks of that (true); else
    /// false, and it says its line as ever.
    pub(super) fn converse(&mut self, conn: u64, id: u32) -> bool {
        let Some(q) = self.quests.as_ref() else { return false };
        let Some(p) = self.players.get_mut(&conn) else { return false };
        let Some(n) = id.checked_sub(places::NPC_ID0).and_then(|i| self.places.npcs.get_mut(i as usize)) else { return false };
        if (n.pos[0] - p.pos[0]).hypot(n.pos[2] - p.pos[2]) > TALK || n.anim >> 4 == places::ACT_SLEEP || p.down_until != 0 {
            return false;
        }
        let matters = q.matters(&p.book, &n.figure);
        if matters.is_empty() {
            return false;
        }
        // it stays with whoever speaks to it, and turns to them, as for its line
        n.pause_until = self.tick.wrapping_add(HZ * TALK_STAYS);
        if (n.turns || n.moving) && n.anim >> 4 != places::ACT_SIT {
            n.yaw = places::yaw_toward(n.pos, p.pos[0], p.pos[2]);
            self.npc_changed.insert(id);
        }
        p.talking = Some(id);
        let (text, options) = if let [(quest, m)] = matters.as_slice() {
            if let Matter::Word(i) = m {
                p.learnt = true;
                if q.word(&mut p.book, quest, *i) {
                    p.send_text(json!({"t": "quest", "id": quest, "s": "ready"}));
                }
            }
            matter_text(q, quest, *m)
        } else {
            // several matters: its greeting (its next line), and one choice per quest
            let k = p.talked.entry(id).or_insert(0);
            let line = if n.lines.is_empty() { "Yes?".to_string() } else { n.lines[*k % n.lines.len()].clone() };
            *k += 1;
            let mut options: Vec<Value> = matters.iter().map(|(quest, _)| option(format!("ask:{quest}"), &q.quests[quest].name)).collect();
            options.push(option("bye".into(), "Farewell."));
            (line, options)
        };
        let mut talk = json!({"t": "talk", "id": id, "name": n.name, "text": text, "options": options});
        if n.fuses {
            talk["fuse"] = json!(true);
        }
        if n.plots {
            talk["plots"] = json!(true);
        }
        if n.dailies {
            if let Some(d) = q.daily.as_ref() {
                talk["dailies"] = d.list(&p.book);
            }
        }
        p.send_text(talk);
        tell_marks(q, &self.places, &self.awake, p);
        true
    }

    /// The player's answer in a talk about a quest ({"t": "choose", "id", "k"}).
    pub(super) fn choose(&mut self, conn: u64, id: u32, k: &str) {
        let tick = self.tick;
        let Some(q) = self.quests.as_ref() else { return };
        let Some(p) = self.players.get_mut(&conn) else { return };
        if p.talking != Some(id) {
            return;
        }
        let Some(n) = id.checked_sub(places::NPC_ID0).and_then(|i| self.places.npcs.get_mut(i as usize)) else { return };
        let close = |p: &mut Player| {
            p.talking = None;
            p.send_text(json!({"t": "talk", "id": id, "options": null}));
        };
        if k == "bye" || (n.pos[0] - p.pos[0]).hypot(n.pos[2] - p.pos[2]) > LEAVE || p.down_until != 0 {
            return close(p);
        }
        n.pause_until = tick.wrapping_add(HZ * TALK_STAYS);
        let (what, quest) = k.split_once(':').unwrap_or((k, ""));
        // the matter must still stand as the choice says
        let Some(m) = q.matters(&p.book, &n.figure).into_iter().find(|(x, _)| x == quest).map(|(_, m)| m) else { return close(p) };
        let bye = vec![option("bye".into(), "Farewell.")];
        let (text, options) = match (what, m) {
            ("ask", m) => {
                if let Matter::Word(i) = m {
                    p.learnt = true;
                    if q.word(&mut p.book, quest, i) {
                        p.send_text(json!({"t": "quest", "id": quest, "s": "ready"}));
                    }
                }
                matter_text(q, quest, m)
            }
            ("take", Matter::Offer) => {
                if let Err(why) = q.take(&mut p.book, quest) {
                    p.send_text(json!({"t": "no", "why": why}));
                    return close(p);
                }
                p.send_text(json!({"t": "quest", "id": quest, "s": "on"}));
                (q.quests[quest].wait.clone(), bye)
            }
            ("in", Matter::In) => {
                let craft = self.craft.as_ref();
                match q.hand_in(&self.rules, &mut p.book, quest, |r| craft.is_none_or(|c| c.recipes.contains_key(r))) {
                    Err(why) => {
                        p.send_text(json!({"t": "no", "why": why}));
                        return close(p);
                    }
                    Ok(got) => p.send_text(json!({"t": "quest", "id": quest, "s": "done", "got": got})),
                }
                p.max = self.rules.max_hp(&p.book);
                (q.quests[quest].done.clone(), bye)
            }
            _ => return close(p),
        };
        p.send_text(json!({"t": "talk", "id": id, "name": n.name, "text": text, "options": options}));
        if what != "ask" {
            (p.learnt, p.rec_at) = (false, tick);
            p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
            self.store.save(&p.key, &p.tag, p.saved());
        }
        tell_marks(q, &self.places, &self.awake, p);
    }

    /// The guild's daily orders ({"t": "daily", "id", "do": "take" | "claim"}), with the guild master near: taken, an
    /// order counts from then on; claimed when done, it pays once. Answer: the day's list anew ({"t": "dailies",
    /// "list"}), on a claim what was given ({"t": "daily", "id", "s": "done", "got"}) and the book; else why not.
    pub(super) fn daily(&mut self, conn: u64, id: &str, what: &str) {
        let tick = self.tick;
        let Some(p) = self.players.get_mut(&conn) else { return };
        let Some(d) = self.quests.as_ref().and_then(|q| q.daily.as_ref()) else {
            return p.send_text(json!({"t": "no", "why": "there are no orders"}));
        };
        let awake = &self.awake;
        let near = self.places.npcs.iter().any(|n| {
            n.dailies && awake.get(n.zone).copied().unwrap_or(true) && n.anim >> 4 != places::ACT_SLEEP && (n.pos[0] - p.pos[0]).hypot(n.pos[2] - p.pos[2]) <= LEAVE
        });
        if !near || p.down_until != 0 {
            return p.send_text(json!({"t": "no", "why": "the guild master is not with you"}));
        }
        let done = match what {
            "take" => d.take(&mut p.book, id).map(|_| None),
            "claim" => d.claim(&self.rules, &mut p.book, id).map(Some),
            _ => Err("take it or claim it".to_string()),
        };
        match done {
            Err(why) => p.send_text(json!({"t": "no", "why": why})),
            Ok(got) => {
                if let Some(got) = got {
                    p.send_text(json!({"t": "daily", "id": id, "s": "done", "got": got}));
                    p.max = self.rules.max_hp(&p.book);
                } else {
                    p.send_text(json!({"t": "daily", "id": id, "s": "on"}));
                }
                p.send_text(json!({"t": "dailies", "list": d.list(&p.book)}));
                (p.learnt, p.rec_at) = (false, tick);
                p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
                self.store.save(&p.key, &p.tag, p.saved());
            }
        }
    }

    /// (dev) put a quest where one wants it ({"t": "quest", "id", "set": "on" | "ready" | "done" | "none"}).
    pub(super) fn quest_set(&mut self, conn: u64, quest: &str, to: &str) {
        let tick = self.tick;
        let Some(q) = self.quests.as_ref() else { return };
        let Some(p) = self.players.get_mut(&conn) else { return };
        if !q.set(&mut p.book, quest, to) {
            return p.send_text(json!({"t": "no", "why": "there is no such quest"}));
        }
        if to == "ready" {
            p.send_text(json!({"t": "quest", "id": quest, "s": "ready"}));
        }
        (p.learnt, p.rec_at) = (false, tick);
        p.send_text(json!({"t": "rec", "rec": self.rules.view(&p.book)}));
        tell_marks(q, &self.places, &self.awake, p);
    }

    /// Each tick: a talk ends when the player walks away (or falls); the marks are looked at once a second (what is
    /// to be brought may have come into the bag meanwhile) and at once for one who was never told.
    pub(super) fn errand_tick(&mut self) {
        let tick = self.tick;
        // the date of the daily orders: looked at once a second; a new day brings a new offer
        if tick % HZ == 0 {
            let day = self.date.clone().unwrap_or_else(|| {
                crate::quests::utc_day(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0))
            });
            if let Some(d) = self.quests.as_mut().and_then(|q| q.daily.as_mut()) {
                if d.set_day(&day) {
                    eprintln!("dailies: {day}: {}", d.today.iter().map(|i| d.pool[*i].id.as_str()).collect::<Vec<_>>().join(", "));
                }
            }
        }
        let Some(q) = self.quests.as_ref() else { return };
        for p in self.players.values_mut() {
            if let Some(id) = p.talking {
                let far = match id.checked_sub(places::NPC_ID0).and_then(|i| self.places.npcs.get(i as usize)) {
                    Some(n) => (n.pos[0] - p.pos[0]).hypot(n.pos[2] - p.pos[2]) > LEAVE,
                    None => true,
                };
                if far || p.down_until != 0 {
                    p.talking = None;
                    p.send_text(json!({"t": "talk", "id": id, "options": null}));
                }
            }
            if p.marks_told.is_none() || tick % HZ == 0 {
                tell_marks(q, &self.places, &self.awake, p);
            }
        }
    }
}
