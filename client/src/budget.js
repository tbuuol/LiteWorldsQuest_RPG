// The budget: what a picture may cost on each level, and how big the whole game may be.
// A level's promise is its frame rate on the machine it is meant for; what decides that is how many triangles and
// how many draw calls one picture takes (everything drawn for it: the shadow picture, the water's mirror, the scene,
// the look pass). The status line shows both against the level's limit; over the limit it says so.
// The game's size is checked before every deploy (tools/beta_deploy.sh reads SIZE_MB from this file).

/** all that is delivered (client and content), megabytes: a mark to notice growth by, not a limit to cut detail for */
export const SIZE_MB = 100;

// per level (quality.js): triangles and draw calls of one picture
// Set 2026-12-03 from what the game draws today, plus about a fifth of room. Measured at 1280 x 720 in three places
// (the middle of Blockshire, the west beach with water and mirror, a wood), looking north, east, south and west;
// the most of each (million triangles / draw calls):
//            Blockshire     beach          wood
//   low      0.68 / 216     1.00 / 213     0.62 / 229
//   medium   0.87 / 244     1.41 / 265     1.11 / 275
//   good     2.24 / 664     3.75 / 661     3.08 / 678
//   high     3.42 / 960     6.30 / 890     5.36 / 943
//   highest  6.04 / 1032    8.70 / 527     8.93 / 824
// Most of the draw calls are the ground's tiles (64 m each, one call a tile).
export const BUDGET = [
  { tris: 1.25e6, calls: 280 },
  { tris: 1.75e6, calls: 330 },
  { tris: 4.5e6, calls: 800 },
  { tris: 7.5e6, calls: 1150 },
  { tris: 10.5e6, calls: 1250 },
];

export function createBudget(renderer) {
  const info = renderer.info;
  info.autoReset = false;          // one count for all passes of a frame, not one per pass
  let tris = 0, calls = 0, peakTris = 0, peakCalls = 0;
  return {
    /** before anything of the frame is drawn */
    begin() { info.reset(); },
    /** after the last pass of the frame */
    end() { tris = info.render.triangles; calls = info.render.calls; peakTris = Math.max(peakTris, tris); peakCalls = Math.max(peakCalls, calls); },
    get tris() { return tris; }, get calls() { return calls; },
    /** the most since the last reset() */
    get peakTris() { return peakTris; }, get peakCalls() { return peakCalls; },
    reset() { peakTris = 0; peakCalls = 0; },
    /** the status line's part for this level: the most since it was last asked, against the limit */
    line(level) {
      const b = BUDGET[level] || BUDGET[0], over = (b.tris && peakTris > b.tris) || (b.calls && peakCalls > b.calls);
      const s = `${(peakTris / 1e6).toFixed(2)} / ${(b.tris / 1e6).toFixed(1)} M tris · ${peakCalls} / ${b.calls} calls${over ? ' · OVER BUDGET' : ''}`;
      peakTris = 0; peakCalls = 0;
      return s;
    },
  };
}
