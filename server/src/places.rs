//! The places of the content modules (content/<module>/places/*.json): what nobody walks through (the baked solids),
//! the house doors (open or shut, the same for everyone; a shut door is solid), where a new traveller first stands
//! (the baked spawn) and who lives there (the villagers). The client draws the same files; the house decides with them.

use crate::ground::Ground;
use crate::proto;
use serde::Deserialize;
use std::path::Path;

/// a box on the ground, turned about y as three.js turns it: centre x/z, half size x/z, turn (degrees), height
#[derive(Clone, Copy)]
pub struct Solid {
    cx: f32,
    cz: f32,
    hx: f32,
    hz: f32,
    c: f32,
    s: f32,
}

pub struct Npc {
    pub id: u32,
    pub name: String,
    /// the baked figure (content/<module>/people/<figure>.glb)
    pub figure: String,
    pub pos: [f32; 3],
    pub yaw: u16,
    pub home_yaw: u16,
    pub turns: bool,
    pub lines: Vec<String>,
    /// its day: what it does from which hour on (sorted by hour; never empty)
    pub day: Vec<Stage>,
    /// the stage it is in (usize::MAX before the first tick)
    pub stage: usize,
    /// where it still has to go, in order
    pub route: std::collections::VecDeque<[f32; 2]>,
    pub moving: bool,
    /// it stands still until this tick (someone speaks to it)
    pub pause_until: u32,
    /// what the snapshot says of it: bits 0-2 how it moves (0 stands, 1 walks, 2 runs), bits 4-7 what it does (ACT_*)
    pub anim: u8,
}

/// what a villager does where it stays
pub const ACT_STAND: u8 = 0;
pub const ACT_GUARD: u8 = 1;
pub const ACT_SIT: u8 = 2;
pub const ACT_CHOP: u8 = 3;
pub const ACT_FORGE: u8 = 4;
pub const ACT_COOK: u8 = 5;

/// a part of a villager's day (content: "day": [{"from": hour, "at": [x, z], "via": [[x, z] ...], "face": [x, z],
/// "do": "stand" | "guard" | "sit" | "chop" | "forge" | "cook", "lift": metres, "round": [[x, z] ...], "speed": m/s}])
pub struct Stage {
    pub from: f32,
    /// where it stays (after going there by `via`)
    pub at: [f32; 2],
    pub via: Vec<[f32; 2]>,
    /// which way it looks there
    pub yaw: u16,
    pub act: u8,
    /// how far above the ground it is there (a seat higher than the clip's)
    pub lift: f32,
    /// a round it goes again and again instead of staying anywhere
    pub round: Vec<[f32; 2]>,
    pub speed: f32,
}

#[derive(Deserialize)]
struct StageFile {
    #[serde(default)]
    from: f32,
    #[serde(default)]
    at: Option<[f32; 2]>,
    #[serde(default)]
    via: Vec<[f32; 2]>,
    #[serde(default)]
    face: Option<[f32; 2]>,
    #[serde(default, rename = "do")]
    act: String,
    #[serde(default)]
    lift: f32,
    #[serde(default)]
    round: Vec<[f32; 2]>,
    #[serde(default)]
    speed: Option<f32>,
}

#[derive(Deserialize)]
struct NpcFile {
    #[serde(default)]
    id: String,
    name: String,
    pos: [f32; 2],
    #[serde(default, rename = "lookAt")]
    look_at: Option<[f32; 2]>,
    #[serde(default)]
    face: Option<[f32; 2]>,
    #[serde(default, rename = "talkTurn")]
    talk_turn: bool,
    #[serde(default)]
    lines: Vec<String>,
    #[serde(default)]
    day: Vec<StageFile>,
}

#[derive(Deserialize)]
struct DoorFile {
    id: String,
    at: [f32; 2],
    solid: [f32; 6],
}

/// a house door: where one stands to open it, the box it fills when shut
pub struct Door {
    pub id: String,
    pub at: [f32; 2],
    solid: Solid,
    pub open: bool,
}

/// something one switches on and off (candles): where one stands to reach it
#[derive(Deserialize)]
struct SwitchFile {
    id: String,
    at: [f32; 2],
}

pub struct Switch {
    pub id: String,
    pub at: [f32; 2],
    pub on: bool,
}

#[derive(Deserialize)]
struct PlaceFile {
    #[serde(default)]
    origin: [f32; 2],
    #[serde(default)]
    solids: Vec<[f32; 6]>,
    #[serde(default)]
    doors: Vec<DoorFile>,
    #[serde(default)]
    switches: Vec<SwitchFile>,
    #[serde(default)]
    spawn: Option<[f32; 3]>,
    #[serde(default)]
    npcs: Vec<NpcFile>,
    #[serde(default)]
    guards: Vec<NpcFile>,
}

/// ids of villagers start here, far above any player id
pub const NPC_ID0: u32 = 1 << 24;
/// the player's radius for the house: a little less than the client's 0.32 m, so prediction never gets corrected
const BODY: f32 = 0.24;

pub fn yaw_toward(from: [f32; 3], to_x: f32, to_z: f32) -> u16 {
    // as the client turns figures: atan2(dx, dz)
    let a = (to_x - from[0]).atan2(to_z - from[2]);
    ((a * proto::TURN).rem_euclid(65536.0)) as u16
}

pub struct Places {
    solids: Vec<Solid>,
    pub doors: Vec<Door>,
    pub switches: Vec<Switch>,
    /// where a new traveller first stands: x, z, yaw (radians); the first place that names one
    pub spawn: Option<[f32; 3]>,
    pub npcs: Vec<Npc>,
}

/// how near one must stand to a door to open or shut it (metres)
pub const DOOR_REACH: f32 = 2.6;

fn solid_of([cx, cz, hx, hz, deg, _h]: [f32; 6], ox: f32, oz: f32) -> Solid {
    let a = deg.to_radians();
    Solid { cx: cx + ox, cz: cz + oz, hx, hz, c: a.cos(), s: a.sin() }
}

impl Places {
    pub fn load(content: &Path, ground: &Ground) -> Places {
        let mut files: Vec<_> = std::fs::read_dir(content)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|m| std::fs::read_dir(m.path().join("places")).ok())
            .flatten()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|e| e == "json"))
            .collect();
        files.sort();
        let mut out = Places { solids: Vec::new(), doors: Vec::new(), switches: Vec::new(), spawn: None, npcs: Vec::new() };
        for f in files {
            let p: PlaceFile = match std::fs::read(&f).map_err(|e| e.to_string()).and_then(|b| serde_json::from_slice(&b).map_err(|e| e.to_string())) {
                Ok(p) => p,
                Err(e) => {
                    eprintln!("place {}: {e}", f.display());
                    continue;
                }
            };
            let [ox, oz] = p.origin;
            for s in p.solids {
                out.solids.push(solid_of(s, ox, oz));
            }
            for d in p.doors {
                out.doors.push(Door { id: d.id, at: [d.at[0] + ox, d.at[1] + oz], solid: solid_of(d.solid, ox, oz), open: false });
            }
            for s in p.switches {
                out.switches.push(Switch { id: s.id, at: [s.at[0] + ox, s.at[1] + oz], on: true });
            }
            if let (None, Some([x, z, yaw])) = (out.spawn, p.spawn) {
                out.spawn = Some([x + ox, z + oz, yaw]);
            }
            for n in p.npcs.into_iter().chain(p.guards) {
                let (x, z) = (n.pos[0] + ox, n.pos[1] + oz);
                let pos = [x, ground.height(x, z), z];
                let yaw = match n.look_at.or(n.face) {
                    Some([lx, lz]) => yaw_toward([n.pos[0], 0.0, n.pos[1]], lx, lz),
                    None => 0,
                };
                let id = NPC_ID0 + out.npcs.len() as u32;
                // its day; one that has none stays where it is all day
                let mut day: Vec<Stage> = n
                    .day
                    .into_iter()
                    .map(|d| {
                        let at = d.at.map(|[ax, az]| [ax + ox, az + oz]).unwrap_or([x, z]);
                        Stage {
                            from: d.from.rem_euclid(24.0),
                            at,
                            via: d.via.iter().map(|[ax, az]| [ax + ox, az + oz]).collect(),
                            yaw: d.face.map(|[lx, lz]| yaw_toward([at[0], 0.0, at[1]], lx + ox, lz + oz)).unwrap_or(yaw),
                            act: match d.act.as_str() {
                                "guard" => ACT_GUARD,
                                "sit" => ACT_SIT,
                                "chop" => ACT_CHOP,
                                "forge" => ACT_FORGE,
                                "cook" => ACT_COOK,
                                _ => ACT_STAND,
                            },
                            lift: d.lift,
                            round: d.round.iter().map(|[ax, az]| [ax + ox, az + oz]).collect(),
                            speed: d.speed.unwrap_or(1.4).clamp(0.3, 6.0),
                        }
                    })
                    .collect();
                if day.is_empty() {
                    day.push(Stage { from: 0.0, at: [x, z], via: Vec::new(), yaw, act: ACT_STAND, lift: 0.0, round: Vec::new(), speed: 1.4 });
                }
                day.sort_by(|a, b| a.from.total_cmp(&b.from));
                out.npcs.push(Npc {
                    id,
                    name: n.name,
                    figure: n.id,
                    pos,
                    yaw,
                    home_yaw: yaw,
                    turns: n.talk_turn,
                    lines: n.lines,
                    day,
                    stage: usize::MAX,
                    route: Default::default(),
                    moving: false,
                    pause_until: 0,
                    anim: 0,
                });
            }
        }
        eprintln!("places: {} solids, {} doors, {} villagers", out.solids.len(), out.doors.len(), out.npcs.len());
        out
    }

    /// is a body at (x, z) inside something solid (a shut door too)?
    fn blocked(&self, x: f32, z: f32) -> bool {
        let hit = |b: &Solid| {
            let (dx, dz) = (x - b.cx, z - b.cz);
            let (lx, lz) = (dx * b.c - dz * b.s, dx * b.s + dz * b.c); // into the box's frame
            let (ex, ez) = (lx.abs() - b.hx, lz.abs() - b.hz);
            let (ox, oz) = (ex.max(0.0), ez.max(0.0));
            ox * ox + oz * oz < BODY * BODY
        };
        self.solids.iter().any(hit) || self.doors.iter().any(|d| !d.open && hit(&d.solid))
    }

    /// open or shut the door `id` for someone standing at (x, z); the door's new state, or None (no such door, too far)
    pub fn toggle_door(&mut self, id: &str, x: f32, z: f32) -> Option<bool> {
        let d = self.doors.iter_mut().find(|d| d.id == id)?;
        if (d.at[0] - x).hypot(d.at[1] - z) > DOOR_REACH {
            return None;
        }
        d.open = !d.open;
        Some(d.open)
    }

    /// a villager at (x, z) finds its way shut: the shut doors within its reach open; their ids
    pub fn open_doors_near(&mut self, x: f32, z: f32) -> Vec<String> {
        let mut ids = Vec::new();
        for d in self.doors.iter_mut().filter(|d| !d.open && (d.at[0] - x).hypot(d.at[1] - z) <= DOOR_REACH) {
            d.open = true;
            ids.push(d.id.clone());
        }
        ids
    }

    /// set the doors and switches as they were kept ({id: open/on}; doors not named stay shut, switches on)
    pub fn set_door_states(&mut self, m: &serde_json::Map<String, serde_json::Value>) {
        for d in &mut self.doors {
            d.open = m.get(&d.id).and_then(|v| v.as_bool()).unwrap_or(false);
        }
        for s in &mut self.switches {
            s.on = m.get(&s.id).and_then(|v| v.as_bool()).unwrap_or(true);
        }
    }

    /// switch `id` on or off for someone standing at (x, z); its new state, or None (no such switch, too far)
    pub fn toggle_switch(&mut self, id: &str, x: f32, z: f32) -> Option<bool> {
        let s = self.switches.iter_mut().find(|s| s.id == id)?;
        if (s.at[0] - x).hypot(s.at[1] - z) > DOOR_REACH {
            return None;
        }
        s.on = !s.on;
        Some(s.on)
    }

    /// every switch's state, for a newcomer: {id: on}
    pub fn switch_states(&self) -> serde_json::Map<String, serde_json::Value> {
        self.switches.iter().map(|s| (s.id.clone(), serde_json::Value::Bool(s.on))).collect()
    }

    /// doors and switches together, to keep
    pub fn kept_states(&self) -> serde_json::Map<String, serde_json::Value> {
        let mut m = self.door_states();
        m.extend(self.switch_states());
        m
    }

    /// every door's state, for a newcomer: {id: open}
    pub fn door_states(&self) -> serde_json::Map<String, serde_json::Value> {
        self.doors.iter().map(|d| (d.id.clone(), serde_json::Value::Bool(d.open))).collect()
    }

    /// may a body walk in a straight line from a to b? (checked every 10 cm, so no wall is stepped through)
    pub fn path_free(&self, ax: f32, az: f32, bx: f32, bz: f32) -> bool {
        if self.solids.is_empty() {
            return true;
        }
        let n = ((bx - ax).hypot(bz - az) / 0.1).ceil().max(1.0) as usize;
        // starting inside something (an older save, a teleport) must not lock the player in
        let start_blocked = self.blocked(ax, az);
        (1..=n).all(|i| {
            let t = i as f32 / n as f32;
            let (x, z) = (ax + (bx - ax) * t, az + (bz - az) * t);
            start_blocked || !self.blocked(x, z)
        })
    }
}
