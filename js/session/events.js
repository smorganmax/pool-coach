// Shot-event detector over a stream of detected layouts ({t, balls:[{id,x,y}]}), a few frames per second.
// Idea (our own take on what Railbird-style trackers do): wait for the table to settle, notice when balls start moving,
// wait for it to settle again, then diff the two settled layouts. A ball that vanished near a pocket was made there;
// the cue ball vanishing is a scratch; a vanished ball far from any pocket is flagged as uncertain (occlusion).
import { POCKETS, dist } from '../geometry.js';

export const DETECT_DEFAULTS = { moveIn: 1.5, stillIn: 0.8, settleFrames: 4, pocketNear: 9 };

function byId(balls) { const m = {}; balls.forEach(function (b) { m[b.id] = b; }); return m; }

export function diffLayouts(before, after, lastSeen, o) {
  const opts = Object.assign({}, DETECT_DEFAULTS, o || {});
  const A = byId(before), B = byId(after);
  const missing = before.filter(function (b) { return !B[b.id]; }).map(function (b) { return b.id; });
  const appeared = after.filter(function (b) { return !A[b.id]; }).map(function (b) { return b.id; });
  const moved = before.filter(function (b) { return B[b.id] && dist(b, B[b.id]) > opts.moveIn; })
    .map(function (b) { return { id: b.id, d: dist(b, B[b.id]) }; }).sort(function (a, b) { return b.d - a.d; });
  const pocketed = [], lost = [];
  missing.forEach(function (id) {
    const p = (lastSeen && lastSeen[id]) || A[id];
    let best = null, bd = Infinity;
    POCKETS.forEach(function (pk) { const d = dist(pk, p); if (d < bd) { bd = d; best = pk; } });
    if (bd < opts.pocketNear) pocketed.push({ id: id, pocket: best.id }); else lost.push(id);
  });
  const scratch = missing.indexOf(0) >= 0;
  const madeBalls = pocketed.filter(function (p) { return p.id !== 0; });
  const cue = B[0] || null;
  return {
    before: before, after: after, missing: missing, appeared: appeared, moved: moved, pocketed: pocketed, lost: lost,
    scratch: scratch, make: madeBalls.length > 0 && !scratch, madeBalls: madeBalls,
    cueEnd: cue ? { x: cue.x, y: cue.y } : null,
    target: madeBalls.length ? madeBalls[0].id : ((moved.find(function (m) { return m.id !== 0; }) || {}).id),
    uncertain: lost.length > 0 || appeared.length > 0,
    noChange: missing.length === 0 && moved.length === 0 && appeared.length === 0,
  };
}

export function createShotDetector(o) {
  const opts = Object.assign({}, DETECT_DEFAULTS, o || {});
  let settled = null, prev = null, still = 0, moving = false, tMove = null, lastSeen = {};
  function stable(a, b) {
    if (!a || a.length !== b.length) return false;
    const A = byId(a);
    return b.every(function (x) { return A[x.id] && dist(A[x.id], x) < opts.stillIn; });
  }
  function changed(base, cur) {
    if (base.length !== cur.length) return true;
    const A = byId(base);
    return cur.some(function (x) { return !A[x.id] || dist(A[x.id], x) > opts.moveIn; });
  }
  return {
    get settled() { return settled; },
    get moving() { return moving; },
    reset: function () { settled = null; prev = null; still = 0; moving = false; },
    push: function (frame) {
      const balls = frame.balls;
      still = stable(prev, balls) ? still + 1 : 0;
      prev = balls;
      if (!settled) { if (still >= opts.settleFrames - 1) settled = balls; return null; }
      if (!moving && changed(settled, balls)) { moving = true; tMove = frame.t; lastSeen = {}; settled.forEach(function (b) { lastSeen[b.id] = b; }); }
      if (!moving) return null;
      balls.forEach(function (b) { lastSeen[b.id] = b; });
      if (still >= opts.settleFrames - 1) {
        moving = false;
        const ev = diffLayouts(settled, balls, lastSeen, opts);
        settled = balls;
        if (ev.noChange) return null;
        ev.t0 = tMove; ev.t1 = frame.t;
        return ev;
      }
      return null;
    },
  };
}
