//! The wire. Binary frames for what is frequent (movement, snapshots), JSON text frames for what is rare.
//! All numbers little endian; positions in centimetres (i32), angles in 1/65536 of a turn (yaw u16, pitch i16).
//!
//! Client -> house (binary)
//!   0x01 MOVE    seq u16, x i32, y i32, z i32, yaw u16, pitch i16, flags u8 (1 run, 2 jump, 4 crouch, 8 in air)
//!                (from one who sits or gets up only yaw and pitch are taken: the head turns, the body stays)
//! House -> client (binary)
//!   0x81 SNAP    tick u32, n u16, then n x [id u32, x i32, y i32, z i32, yaw u16, pitch i16, anim u8]
//!                anim of a player: bits 0-2 how it moves (0 stands, 1 walks, 2 runs), bit 3 in the air,
//!                  bits 4-7 what it does (2 sits, 10 gets up from its seat; else 0)
//!                anim of a villager: bits 0-1 how it moves, bit 2 it talks, bits 4-7 what it does (places.rs, ACT_*)
//!   0x82 FIX     seq u16, x i32, y i32, z i32        the house did not accept the move: be here
//! Both ways (text, JSON) {"t": ...}
//!   house: welcome {id, tag, zone, pos, yaw, hz, look, doors {id: open}, switches {id: on},
//!                   things [{id, kind, x, y, z, yaw, n}]}
//!          spawn {id, kind: "player", tag, look}  ·  spawn {id, kind: "npc", name, figure, since}  ·  despawn {id}
//!            (since: seconds the villager has been in its present anim, so that a clip played once is seen
//!            where it is by now)
//!          say {from, text}  ·  door {id, open}  ·  switch {id, on}  ·  look {id, look}  ·  kick {why}
//!          thing {id, kind, x, y, z, yaw, n}   something lies there now, or its n changed (to everyone)
//!            (kind "wood": a stack of n bundles, "bucket"; id u32 from 1; y the ground; yaw radians)
//!          unthing {id}                        it is gone (to everyone)
//!          seat {id, x, y, z, yaw}             you sit on seat `id` now: be there, look that way (yaw: the camera's,
//!                                              radians, as welcome's)
//!          stood {x, y, z}                     you are up from your seat and stand here (before the seat)
//!   client: say {text}  ·  use {id} (a door one stands by opens/shuts, candles go on/out; door {id} as before)
//!           talk {id}  ·  look {look}
//!           sit {id}     sit down on that seat (it is open, at most 2.5 m away, nobody on it or on the way to it;
//!                        else there is no answer)
//!           stand        get up: the house shows the getting up for as long as its clip takes, then says stood
//!           (dev only: tp {x, z}  ·  hour {h})

pub const MOVE: u8 = 0x01;
pub const SNAP: u8 = 0x81;
pub const FIX: u8 = 0x82;

pub const CM: f32 = 100.0;
pub const TURN: f32 = 65536.0 / std::f32::consts::TAU;

pub struct Move {
    pub seq: u16,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: u16,
    pub pitch: i16,
    pub flags: u8,
}

fn i32_at(b: &[u8], i: usize) -> i32 {
    i32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}

pub fn parse_move(b: &[u8]) -> Option<Move> {
    if b.len() != 20 || b[0] != MOVE {
        return None;
    }
    Some(Move {
        seq: u16::from_le_bytes([b[1], b[2]]),
        x: i32_at(b, 3) as f32 / CM,
        y: i32_at(b, 7) as f32 / CM,
        z: i32_at(b, 11) as f32 / CM,
        yaw: u16::from_le_bytes([b[15], b[16]]),
        pitch: i16::from_le_bytes([b[17], b[18]]),
        flags: b[19],
    })
}

pub fn fix(seq: u16, x: f32, y: f32, z: f32) -> Vec<u8> {
    let mut o = Vec::with_capacity(15);
    o.push(FIX);
    o.extend_from_slice(&seq.to_le_bytes());
    for v in [x, y, z] {
        o.extend_from_slice(&((v * CM).round() as i32).to_le_bytes());
    }
    o
}

pub struct SnapEntry {
    pub id: u32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub yaw: u16,
    pub pitch: i16,
    pub anim: u8,
}

pub fn snap(tick: u32, list: &[SnapEntry]) -> Vec<u8> {
    let mut o = Vec::with_capacity(7 + list.len() * 21);
    o.push(SNAP);
    o.extend_from_slice(&tick.to_le_bytes());
    o.extend_from_slice(&(list.len() as u16).to_le_bytes());
    for e in list {
        o.extend_from_slice(&e.id.to_le_bytes());
        for v in [e.x, e.y, e.z] {
            o.extend_from_slice(&((v * CM).round() as i32).to_le_bytes());
        }
        o.extend_from_slice(&e.yaw.to_le_bytes());
        o.extend_from_slice(&e.pitch.to_le_bytes());
        o.push(e.anim);
    }
    o
}
