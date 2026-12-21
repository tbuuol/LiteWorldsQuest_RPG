//! lwq-house: the LiteWorldsQuest beta's server, the only authority of the game world.
//!
//! Players connect over a WebSocket (behind the arcade's Caddy, same site as the arcade). Who they are comes from the
//! arcade's own sign-in: the house asks the arcade (its public API, /api/me) about the session cookie the browser sends
//! with the upgrade, so the game never sees a password or a key.
//!
//! Settings (environment):
//!   LWQ_BIND     where to listen                     (127.0.0.1:8095)
//!   LWQ_CONTENT  the content modules                 (/state/lwq/content)
//!   LWQ_STATE    where the house keeps its data      (/state/lwq/data)
//!   LWQ_ARCADE   the arcade's public API             (127.0.0.1:8091)
//!   LWQ_ORIGINS  pages allowed to connect, comma-separated (https://arcade.liteworlds.quest)
//!   LWQ_DEV      1: no arcade, players name themselves (?as=name); only for a local test, never in service

mod book;
mod fight;
mod craft;
mod creatures;
mod foes;
mod gather;
mod land;
mod ground;
mod look;
mod pace;
mod places;
mod plan;
mod plan_cave;
mod plan_ship;
mod plan_town;
mod quests;
mod runes;
mod proto;
mod store;
mod things;
mod world;
mod zones;

use futures_util::{SinkExt, StreamExt};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::handshake::server::{ErrorResponse, Request, Response};
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, WebSocketConfig};
use tokio_tungstenite::tungstenite::Message;
use world::{Event, Ident, Out};

/// Open connections at most (everything comes through Caddy, so one global cap instead of one per address).
const MAX_CONNS: usize = 200;
/// Time a client gets to finish the WebSocket handshake.
const HANDSHAKE_TIME: std::time::Duration = std::time::Duration::from_secs(10);
/// Messages that may wait for one player before the house hangs up on them.
const OUT_MAX: usize = 512;
/// Longest a single write to one player may take.
const WRITE_TIME: std::time::Duration = std::time::Duration::from_secs(10);
/// Security fix 2026-12-21 (A-L02, user: 4): connections from one address at most (IPv6: one /64), as Caddy names it
const MAX_PER_IP: usize = 4;
/// (A-L03) events that may wait for the world; when it is full, a player's reading waits (TCP holds them back)
const EVENTS_MAX: usize = 4096;

/// The address a connection counts for: Caddy's X-Forwarded-For (it sets it itself, trusts no client's), IPv6 per
/// /64; "-" for one without it (a local test)
fn addr_key(xff: &str) -> String {
    let first = xff.split(',').next().unwrap_or("").trim();
    match first.parse::<std::net::IpAddr>() {
        Ok(std::net::IpAddr::V6(a)) => match a.to_ipv4_mapped() {
            Some(v4) => v4.to_string(),
            None => {
                let s = a.segments();
                format!("{:x}:{:x}:{:x}:{:x}::/64", s[0], s[1], s[2], s[3])
            }
        },
        Ok(ip) => ip.to_string(),
        Err(_) => "-".to_string(),
    }
}

/// Connections per address (A-L02); a seat is given back when its guard goes
#[derive(Default)]
struct PerAddr(std::sync::Mutex<std::collections::HashMap<String, usize>>);

struct AddrSeat(Arc<PerAddr>, String);

impl PerAddr {
    fn take(self: &Arc<Self>, key: &str) -> Option<AddrSeat> {
        let mut m = self.0.lock().unwrap();
        let n = m.entry(key.to_string()).or_insert(0);
        if *n >= MAX_PER_IP {
            return None;
        }
        *n += 1;
        Some(AddrSeat(self.clone(), key.to_string()))
    }
}

impl Drop for AddrSeat {
    fn drop(&mut self) {
        let mut m = self.0 .0.lock().unwrap();
        if let Some(n) = m.get_mut(&self.1) {
            *n -= 1;
            if *n == 0 {
                m.remove(&self.1);
            }
        }
    }
}

fn env(k: &str, d: &str) -> String {
    std::env::var(k).unwrap_or_else(|_| d.to_string())
}

/// The arcade's answer for this session cookie: who is signed in, or None.
fn who(arcade: &str, cookie: &str) -> Option<Ident> {
    let mut s = std::net::TcpStream::connect(arcade).ok()?;
    s.set_read_timeout(Some(std::time::Duration::from_secs(20))).ok();
    let req = format!("GET /api/me HTTP/1.0\r\nHost: {arcade}\r\nCookie: {cookie}\r\n\r\n");
    s.write_all(req.as_bytes()).ok()?;
    let mut resp = Vec::new();
    s.read_to_end(&mut resp).ok()?;
    let split = resp.windows(4).position(|w| w == b"\r\n\r\n")?;
    if !resp.starts_with(b"HTTP/1.0 200") && !resp.starts_with(b"HTTP/1.1 200") {
        return None;
    }
    let v: serde_json::Value = serde_json::from_slice(&resp[split + 4..]).ok()?;
    let key = v["pubkey"].as_str()?.to_string();
    Some(Ident { key, tag: v["tag"].as_str().unwrap_or("").to_string(), address: v["address"].as_str().unwrap_or("").to_string() })
}

struct Cfg {
    arcade: String,
    origins: Vec<String>,
    dev: bool,
}

async fn connection(stream: TcpStream, conn: u64, cfg: Arc<Cfg>, events: mpsc::Sender<Event>, per_addr: Arc<PerAddr>) {
    let mut cookie = String::new();
    let mut xff = String::new();
    let mut query = String::new();
    let mut origin_ok = false;
    let ws_cfg = WebSocketConfig { max_message_size: Some(64 * 1024), max_frame_size: Some(64 * 1024), ..Default::default() };
    let accept = tokio::time::timeout(HANDSHAKE_TIME, tokio_tungstenite::accept_hdr_async_with_config(
        stream,
        |req: &Request, resp: Response| -> Result<Response, ErrorResponse> {
            cookie = req.headers().get("cookie").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
            query = req.uri().query().unwrap_or("").to_string();
            xff = req.headers().get("x-forwarded-for").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
            let origin = req.headers().get("origin").and_then(|v| v.to_str().ok()).unwrap_or("");
            origin_ok = cfg.dev || cfg.origins.iter().any(|o| o == origin);
            Ok(resp)
        },
        Some(ws_cfg),
    ))
    .await;
    let Ok(Ok(mut ws)) = accept else { return };
    let close = |why: &str| Message::Close(Some(CloseFrame { code: CloseCode::Policy, reason: why.to_string().into() }));
    if !origin_ok {
        let _ = ws.send(close("not from the arcade")).await;
        return;
    }
    // (A-L02) at most MAX_PER_IP from one address (not in the local test, LWQ_DEV)
    let _seat = if cfg.dev {
        None
    } else {
        match per_addr.take(&addr_key(&xff)) {
            Some(s) => Some(s),
            None => {
                let _ = ws.send(close("too many connections from your address")).await;
                return;
            }
        }
    };
    let ident = if cfg.dev {
        let name: String = query.split('&').find_map(|kv| kv.strip_prefix("as=")).unwrap_or("guest").chars().filter(|c| c.is_ascii_alphanumeric()).take(20).collect();
        Some(Ident { key: format!("dev:{name}"), tag: name, address: String::new() })
    } else {
        let (arcade, c) = (cfg.arcade.clone(), cookie.clone());
        tokio::task::spawn_blocking(move || who(&arcade, &c)).await.ok().flatten()
    };
    let Some(ident) = ident else {
        let _ = ws.send(close("sign in at the arcade first")).await;
        return;
    };
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<Out>();
    if events.send(Event::Join { conn, ident, out: out_tx }).await.is_err() {
        return;
    }
    let (mut sink, mut source) = ws.split();
    // A player who does not read (slow or stalled link) must not make the house hoard their messages:
    // more than OUT_MAX waiting, or one write stuck for WRITE_TIME, ends the connection.
    let mut writer = tokio::spawn(async move {
        while let Some(o) = out_rx.recv().await {
            if out_rx.len() > OUT_MAX {
                eprintln!("conn {conn}: ended by the house, {} messages waiting (too slow)", out_rx.len());
                let _ = sink.send(Message::Close(Some(CloseFrame { code: CloseCode::Policy, reason: "too slow".into() }))).await;
                break;
            }
            let msg = match o {
                Out::Bin(b) => Message::Binary(b),
                Out::Text(t) => Message::Text(t),
                Out::Close(why) => {
                    let _ = sink.send(Message::Close(Some(CloseFrame { code: CloseCode::Policy, reason: why.into() }))).await;
                    break;
                }
            };
            match tokio::time::timeout(WRITE_TIME, sink.send(msg)).await {
                Ok(Ok(())) => {}
                Ok(Err(e)) => {
                    eprintln!("conn {conn}: writing failed: {e}");
                    break;
                }
                Err(_) => {
                    eprintln!("conn {conn}: a write stuck for {} s", WRITE_TIME.as_secs());
                    break;
                }
            }
        }
    });
    let reader = async {
        loop {
            let msg = match source.next().await {
                Some(Ok(m)) => m,
                Some(Err(e)) => {
                    eprintln!("conn {conn}: reading failed: {e}");
                    break;
                }
                None => {
                    eprintln!("conn {conn}: the other side is gone (no close)");
                    break;
                }
            };
            let ev = match msg {
                Message::Binary(data) => Event::Bin { conn, data },
                Message::Text(data) => Event::Text { conn, data },
                Message::Close(c) => {
                    eprintln!("conn {conn}: closed by the client ({})", c.map(|c| format!("{} {}", u16::from(c.code), c.reason)).unwrap_or_default());
                    break;
                }
                _ => continue,
            };
            if events.send(ev).await.is_err() {
                break;
            }
        }
    };
    tokio::select! {
        _ = reader => {}
        _ = &mut writer => {}
    }
    let _ = events.send(Event::Leave { conn }).await;
    writer.abort();
}

#[tokio::main]
async fn main() {
    // (lwq-house --plan <place file>: what the house reckons for a place, and what does not fit in it)
    let args: Vec<String> = std::env::args().collect();
    if args.len() == 3 && args[1] == "--plan" {
        std::process::exit(crate::plan::print(&args[2]));
    }
    let bind = env("LWQ_BIND", "127.0.0.1:8095");
    let content = PathBuf::from(env("LWQ_CONTENT", "/state/lwq/content"));
    let state = PathBuf::from(env("LWQ_STATE", "/state/lwq/data"));
    let cfg = Arc::new(Cfg {
        arcade: env("LWQ_ARCADE", "127.0.0.1:8091"),
        origins: env("LWQ_ORIGINS", "https://arcade.liteworlds.quest").split(',').map(|s| s.trim().to_string()).collect(),
        dev: env("LWQ_DEV", "") == "1",
    });
    let ground = match ground::Ground::load(&content.join("core/world")) {
        Ok(g) => Arc::new(g),
        Err(e) => {
            eprintln!("lwq-house: the world's ground: {e}");
            std::process::exit(2);
        }
    };
    let store = match store::Store::open(&state) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("lwq-house: {e}");
            std::process::exit(2);
        }
    };
    let (tx, rx) = mpsc::channel(EVENTS_MAX);
    let heights = pace::Heights::load(&content);
    let places = places::Places::load(&content, &ground, &heights);
    if !places.errors.is_empty() {
        // two places name the same thing: which one is meant nobody could say
        for e in &places.errors {
            eprintln!("lwq-house: {e}");
        }
        std::process::exit(1);
    }
    let looks = match look::Looks::load(&content) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("lwq-house: {e}");
            std::process::exit(1);
        }
    };
    // where a new traveller first stands: the place's baked spawn (the elder's hall), else the middle of the world
    let spawn = places.spawn.unwrap_or([0.0, 0.0, 0.0]);
    let rules = match book::Rules::load(&content) {
        Ok(r) => r,
        Err(e) => {
            eprintln!("lwq-house: {e}");
            std::process::exit(1);
        }
    };
    let mut world = world::World::new(ground, places, store, looks, rules, heights, spawn);
    world.set_foes(foes::Foes::load(&content));
    world.set_creatures(creatures::Creatures::load(&content));
    world.set_land(land::Land::load(&content));
    world.set_gather(gather::Gather::load(&content));
    world.set_craft(craft::Craft::load(&content));
    world.set_quests(quests::Quests::load(&content));
    world.set_dailies(quests::Dailies::load(&content));
    world.set_lands(zones::Lands::load(&content));
    world.set_runes(runes::Runes::load(&content));
    world.dev = cfg.dev;
    world.sleep = true;
    let sim = tokio::spawn(world.run(rx));
    let listener = match TcpListener::bind(&bind).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("lwq-house: {bind}: {e}");
            std::process::exit(1);
        }
    };
    eprintln!("lwq-house: listening on {bind}{}", if cfg.dev { " (DEV: no sign-in)" } else { "" });
    let next = AtomicU64::new(1);
    let slots = Arc::new(tokio::sync::Semaphore::new(MAX_CONNS));
    let per_addr = Arc::new(PerAddr::default());
    let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).expect("SIGTERM");
    loop {
        tokio::select! {
            r = listener.accept() => {
                let Ok((stream, _)) = r else { continue };
                let Ok(permit) = slots.clone().try_acquire_owned() else { continue }; // full: drop the socket
                stream.set_nodelay(true).ok();
                let conn = next.fetch_add(1, Ordering::Relaxed);
                let (cfg, tx, per_addr) = (cfg.clone(), tx.clone(), per_addr.clone());
                tokio::spawn(async move {
                    connection(stream, conn, cfg, tx, per_addr).await;
                    drop(permit);
                });
            }
            _ = tokio::signal::ctrl_c() => break,
            _ = term.recv() => break,
        }
    }
    eprintln!("lwq-house: stopping, saving everyone");
    let _ = tx.send(world::Event::Quit).await;
    drop(tx);
    let _ = tokio::time::timeout(std::time::Duration::from_secs(15), sim).await;
    eprintln!("lwq-house: saved, bye");
    // open connections must not keep the process (their tasks hold the runtime)
    std::process::exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A-L02: Caddy's address, IPv6 per /64; at most MAX_PER_IP at once, and a seat comes back when it goes
    #[test]
    fn connections_are_counted_per_address() {
        assert_eq!(addr_key("203.0.113.7"), "203.0.113.7");
        assert_eq!(addr_key("203.0.113.7, 10.0.0.1"), "203.0.113.7");
        assert_eq!(addr_key("2001:db8:1:2:aa::1"), "2001:db8:1:2::/64");
        assert_eq!(addr_key("2001:db8:1:2:bb::9"), "2001:db8:1:2::/64");
        assert_eq!(addr_key("::ffff:203.0.113.7"), "203.0.113.7");
        assert_eq!(addr_key(""), "-");
        let pa = Arc::new(PerAddr::default());
        let seats: Vec<AddrSeat> = (0..MAX_PER_IP).map(|_| pa.take("a").unwrap()).collect();
        assert!(pa.take("a").is_none(), "one more from the same address is refused");
        assert!(pa.take("b").is_some(), "another address is not affected");
        drop(seats);
        assert!(pa.take("a").is_some(), "seats come back");
    }
}
