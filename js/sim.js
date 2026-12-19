// Simplified 2D rolling-ball simulation: straight segments, cushion rebounds with English, pockets, first ball contact.
import { TABLE, R, BALL_D, POCKETS, sub, add, mul, dot, norm, segPointDist } from './geometry.js';
import { getOffsetDeg, biasReboundDir } from './tuning.js';

export const RAIL_ENERGY = 0.62; // fraction of remaining roll distance kept after a cushion
export const ENGLISH_RAIL = 0.35; // how hard side spin bends the rebound along the rail

function captureRadius(p) { return p.type === 'corner' ? 2.6 : 2.3; }

// English convention: side > 0 is right English (tip right of center), side < 0 is left English.
// Off a cushion right English pushes the ball toward the shooter's right of its travel direction.
// o: optional tuning offset in degrees (defaults to the saved session tuning; 0 = unchanged).
export function rebound(dIn, wall, side, o) {
  let d = wall === 'x' ? { x: -dIn.x, y: dIn.y } : { x: dIn.x, y: -dIn.y };
  if (side) {
    const right = { x: -dIn.y, y: dIn.x }; // visual right in y-down coordinates
    if (wall === 'x') d = { x: d.x, y: d.y + side * ENGLISH_RAIL * right.y * 2 };
    else d = { x: d.x + side * ENGLISH_RAIL * right.x * 2, y: d.y };
    d = norm(d);
  }
  const tune = o === undefined ? getOffsetDeg() : o;
  if (tune) d = biasReboundDir(d, wall, tune);
  return d;
}

export function rollPath(start, dir, distance, balls, opts) {
  const o = opts || {};
  const ignore = o.ignore || [];
  let side = o.side || 0;
  let p = { x: start.x, y: start.y };
  let d = norm(dir);
  let remaining = distance;
  const points = [{ x: p.x, y: p.y }];
  const events = [];
  let rails = 0;
  const minX = R, maxX = TABLE.W - R, minY = R, maxY = TABLE.L - R;
  for (let iter = 0; iter < 10 && remaining > 0.05; iter++) {
    let tWall = Infinity, wall = null, t;
    if (d.x > 1e-9) { t = (maxX - p.x) / d.x; if (t < tWall) { tWall = t; wall = 'x'; } }
    if (d.x < -1e-9) { t = (minX - p.x) / d.x; if (t < tWall) { tWall = t; wall = 'x'; } }
    if (d.y > 1e-9) { t = (maxY - p.y) / d.y; if (t < tWall) { tWall = t; wall = 'y'; } }
    if (d.y < -1e-9) { t = (minY - p.y) / d.y; if (t < tWall) { tWall = t; wall = 'y'; } }
    tWall = Math.max(0, tWall);
    let tEnd = Math.min(tWall, remaining);
    let hit = null, pocket = null;
    for (let i = 0; i < balls.length; i++) {
      const b = balls[i];
      if (ignore.indexOf(b.id) >= 0) continue;
      const f = sub(p, b);
      const bq = dot(f, d);
      const c = dot(f, f) - BALL_D * BALL_D;
      const disc = bq * bq - c;
      if (disc >= 0) {
        const tt = -bq - Math.sqrt(disc);
        if (tt > 1e-6 && tt < tEnd) { tEnd = tt; hit = b; }
      }
    }
    const segEnd = add(p, mul(d, tEnd));
    for (let i = 0; i < POCKETS.length; i++) {
      const pk = POCKETS[i];
      const toP = sub(pk, p);
      const along = dot(toP, d);
      if (along < 0.3 && iter === 0) continue; // moving away from a pocket it starts beside
      if (segPointDist(p, segEnd, pk) < captureRadius(pk)) {
        const tt = Math.max(0, Math.min(tEnd, along));
        if (!pocket || tt < pocket.t) pocket = { t: tt, pk: pk };
      }
    }
    if (pocket && (!hit || pocket.t <= tEnd)) {
      p = add(p, mul(d, pocket.t));
      points.push({ x: p.x, y: p.y });
      events.push({ type: 'pocket', pocket: pocket.pk.id, at: { x: p.x, y: p.y } });
      return { points: points, end: p, events: events, rails: rails, pocketed: pocket.pk.id };
    }
    p = segEnd;
    points.push({ x: p.x, y: p.y });
    remaining -= tEnd;
    if (hit) { events.push({ type: 'ball', id: hit.id, at: { x: p.x, y: p.y } }); break; }
    if (tEnd >= tWall - 1e-9 && remaining > 0.05) {
      rails++;
      events.push({ type: 'rail', wall: wall, at: { x: p.x, y: p.y } });
      d = rebound(d, wall, side);
      side *= 0.5;
      remaining *= RAIL_ENERGY;
    }
  }
  return { points: points, end: p, events: events, rails: rails, pocketed: null };
}
