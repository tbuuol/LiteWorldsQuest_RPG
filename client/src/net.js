// The connection to the house: one WebSocket. Binary for what is frequent (moves, snapshots), JSON for the rest.
// The wire is described in server/src/proto.rs; this is its other end.

const MOVE = 0x01, SNAP = 0x81, FIX = 0x82;
const CM = 100, TURN = 65536 / (Math.PI * 2);

export function connect(url, on) {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  let seq = 0;
  ws.onmessage = ev => {
    if (typeof ev.data === 'string') {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (on[m.t]) on[m.t](m);
      return;
    }
    const v = new DataView(ev.data);
    const kind = v.getUint8(0);
    if (kind === SNAP) {
      const tick = v.getUint32(1, true), n = v.getUint16(5, true), list = [];
      for (let i = 0, o = 7; i < n; i++, o += 21) {
        list.push({
          id: v.getUint32(o, true),
          x: v.getInt32(o + 4, true) / CM, y: v.getInt32(o + 8, true) / CM, z: v.getInt32(o + 12, true) / CM,
          yaw: v.getUint16(o + 16, true) / TURN, pitch: v.getInt16(o + 18, true) / TURN, anim: v.getUint8(o + 20),
        });
      }
      if (on.snap) on.snap(tick, list);
    } else if (kind === FIX) {
      if (on.fix) on.fix(v.getUint16(1, true), v.getInt32(3, true) / CM, v.getInt32(7, true) / CM, v.getInt32(11, true) / CM);
    }
  };
  ws.onopen = () => on.open && on.open();
  ws.onclose = ev => on.close && on.close(ev.reason || (ev.code === 1006 ? 'the house cannot be reached' : 'closed'));
  return {
    get open() { return ws.readyState === 1; },
    move(x, y, z, yaw, pitch, flags) {
      if (ws.readyState !== 1) return;
      const b = new ArrayBuffer(20), v = new DataView(b);
      seq = (seq + 1) & 0xffff;
      v.setUint8(0, MOVE); v.setUint16(1, seq, true);
      v.setInt32(3, Math.round(x * CM), true); v.setInt32(7, Math.round(y * CM), true); v.setInt32(11, Math.round(z * CM), true);
      v.setUint16(15, ((Math.round(yaw * TURN) % 65536) + 65536) % 65536, true);
      v.setInt16(17, Math.max(-32767, Math.min(32767, Math.round(pitch * TURN))), true);
      v.setUint8(19, flags);
      ws.send(b);
    },
    talk(id) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'talk', id })); },
    /** an answer in a conversation (talk.js): one of the keys the house offered, or 'bye' */
    choose(id, k) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'choose', id, k })); },
    /** open or shut the house door one stands by (the house checks, everyone sees it) */
    door(id) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'door', id })); },
    /** use the thing one stands by and looks at (a door, candles) */
    use(id) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'use', id })); },
    /** sit down on the seat one looks at (the house answers 'seat' if it may be) / stand up again ('stood') */
    sit(id) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'sit', id })); },
    stand() { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'stand' })); },
    say(text) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'say', text })); },
    /** how this player chose to look (creator.js); the house checks it, keeps it and shows it to everyone */
    look(look) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'look', look })); },
    /** strike what the crosshair is on (its id); the house decides whether and how, and tells everyone ('blow') */
    /** (hand: 'main' the right hand, 'off' the left) */
    hit(on, hand = 'main') { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'hit', on, hand })); },
    /** draw the weapons (true) or put them away; the house tells everyone ('drawn') */
    draw(on) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'draw', on: !!on })); },
    /** hold the shield up (true) or let it down; the house tells everyone ('block') */
    block(on) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'block', on: !!on })); },
    /** put a thing of the bag on (its number) / take off what is worn at a place; the house answers 'rec' (the book anew) or 'no' */
    /** after a fall, how one wants to rise (death.js; the house checks the way and the time) */
    wake(way) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'wake', way })); },
    wear(uid) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'wear', uid })); },
    unwear(slot) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'unwear', slot })); },
    /** the codex: a rank reached with a kind of creature, taken as points of this skill (the house answers 'rec' or 'no') */
    codex(kind, skill) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'codex', kind, skill })); },
    /** gather what the crosshair is on: a tree ({tree: its number}), a tuft of flowers ({plant}), a fern or rock ({clutter}) or a vein ({on: its id}); the house answers 'work', then 'loot' (and 'gone' when it is taken away) */
    /** make a recipe at a bench (bp: the blueprint's number in the bag, or null) / take a thing of the bag apart there; the house answers 'work' then 'made', or 'no' */
    craft(bench, recipe, bp = null) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'craft', bench, recipe, bp })); },
    salvage(bench, uid) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'salvage', bench, uid })); },
    gather(what) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'gather', ...what })); },
    /** use the rune on a place of the ability bar (on: the foe or player looked at, or null) / put a rune of the bag on a place (uid null: take it off) */
    cast(i, on) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'cast', i, on })); },
    slot(i, uid) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'slot', i, uid })); },
    /** have a rune scholar (a villager who fuses) make three runes alike (uid: one of them) into one of the next rank; the house answers 'fused' and 'rec', or 'no' */
    fuse(who, uid) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'fuse', with: who, uid })); },
    /** dailies: take one of the guild's orders of the day, or claim its pay (what: 'take' | 'claim'); the house answers 'dailies' (the list anew) or 'no' */
    daily(id, what) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'daily', id, do: what })); },
    // only a house in dev mode answers this (local tests, screenshots)
    tp(x, z) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'tp', x, z })); },
    /** (dev house only) set the hour of the game day */
    hour(h) { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'hour', h })); },
    close() { ws.close(); },
  };
}
