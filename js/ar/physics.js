// Time-stepped 2D ball physics for the AR overlay (and later the 2D previews).
// Units: inches and seconds, screen coordinates (y down), table model from js/geometry.js.
// Each ball carries: v (velocity), w (the "rolling velocity" its spin corresponds to; w == v means pure rolling),
// s (sidespin as surface speed R*omega_z; s > 0 = right English, which is counter-clockwise seen from above).
// Sliding friction moves v and w toward each other (w changes 2.5x as fast), which produces curved follow/draw paths
// and reproduces the 30-degree rule. Ball-ball throw uses Dr. Dave Alciatore's friction model.
import { TABLE, R, BALL_D, POCKETS, sub, add, mul, dot, len, norm, dist, rotate, deg, rad, clamp } from '../geometry.js';

import { getOffsetDeg, biasReboundDir } from '../tuning.js';

export const PHYS = {
  g: 386.09, // in/s^2
  muSlide: 0.2, // ball-cloth sliding friction
  muRoll: 0.016, // effective rolling resistance
  muCushion: 0.2,
  dt: 0.002,
  maxTime: 12,
  squirtPerTip: 2.4, // degrees of cue-ball deflection per unit of tip.x (1.2 deg at half-tip English)
  sideDecay: 0.35, // per second
  railE: 0.92, // cushion restitution at low speed (falls with speed: compression)
  speeds: { soft: 35, medium: 60, firm: 100 },
};

// Ball-ball friction coefficient vs relative surface speed (m/s), Dr. Dave TP A.14 fit.
export function muBall(vRelMs) { return 9.951e-3 + 0.108 * Math.exp(-1.088 * vRelMs); }

const cross = (a, b) => a.x * b.y - a.y * b.x;

// Cue ball (velocity v, spin w, side s) hits a stationary object ball along unit line of centers n.
// Returns the object ball's velocity and sidespin, the cue ball's velocity after contact, and the throw angle.
export function collide(v, w, s, n) {
  const vn = dot(v, n);
  if (vn <= 0) return null;
  const vt = sub(v, mul(n, vn));
  const sideVel = mul({ x: n.y, y: -n.x }, s); // surface velocity at the contact point from sidespin
  const slipH = add(vt, sideVel);
  const slipV = -dot(w, n); // vertical slip from top/back spin
  const vRel = Math.hypot(len(slipH), slipV);
  let vtOb = { x: 0, y: 0 };
  if (vRel > 1e-6) {
    const f = Math.min(muBall(vRel * 0.0254) * vn / vRel, 1 / 7);
    vtOb = mul(slipH, f);
  }
  const vOb = add(mul(n, vn), vtOb);
  return {
    vOb: vOb,
    sOb: 2.5 * cross(n, vtOb),
    vCue: sub(vt, vtOb),
    throwDeg: deg(Math.atan2(len(vtOb), vn)),
    throwSign: Math.sign(cross(n, vtOb)),
  };
}

// Cushion rebound. n = inward unit normal of the rail. Restitution drops with speed (cushion compression),
// sidespin pushes the ball along the rail (right English bends it to the right of its incoming direction),
// limited by cushion friction; part of the top/back spin is reversed by the cushion.
export function cushionBounce(v, w, s, n) {
  const vn = dot(v, n);
  if (vn >= 0) return { v: v, w: w, s: s };
  const speedN = -vn;
  const e = clamp(PHYS.railE - 0.25 * Math.min(1, speedN / 120), 0.55, 0.95);
  const vt = sub(v, mul(n, vn));
  const dIn = norm(v);
  const right = { x: -dIn.y, y: dIn.x };
  const tr = sub(right, mul(n, dot(right, n)));
  const tHat = len(tr) > 1e-6 ? norm(tr) : { x: -n.y, y: n.x };
  const push = Math.sign(s) * Math.min(Math.abs(s) * 0.35, PHYS.muCushion * (1 + e) * speedN);
  const vNew = add(add(mul(vt, 0.93), mul(tHat, push)), mul(n, e * speedN));
  const wn = dot(w, n);
  const wNew = add(sub(w, mul(n, wn)), mul(n, -0.3 * wn));
  // table tuning: shift the rebound angle by the measured session offset (0 = unchanged)
  const tune = getOffsetDeg();
  if (tune) { const wall = Math.abs(n.x) > 0.5 ? 'x' : 'y'; vNew = biasReboundDir(vNew, wall, tune); }
  return { v: vNew, w: wNew, s: s * 0.55 };
}

function inMouth(p, axis) {
  // true when p is in a pocket opening on that rail (no cushion there)
  if (axis === 'x') return p.y < 4.2 || p.y > TABLE.L - 4.2 || Math.abs(p.y - TABLE.L / 2) < 2.6;
  return p.x < 4.2 || p.x > TABLE.W - 4.2;
}
function captureR(pk) { return pk.type === 'corner' ? 2.6 : 2.3; }

export function makeBall(id, p, v, w, s) {
  return { id: id, p: { x: p.x, y: p.y }, v: v, w: w, s: s || 0, moving: true, pocket: null, points: [{ x: p.x, y: p.y }], events: [], lastRec: { x: p.x, y: p.y } };
}

export function stepBall(b, dt) {
  const u = sub(b.v, b.w);
  const ul = len(u);
  if (ul > 0.05) {
    const uh = mul(u, 1 / ul);
    const dv = PHYS.muSlide * PHYS.g * dt;
    if (3.5 * dv >= ul) { b.v = sub(b.v, mul(uh, ul / 3.5)); b.w = { x: b.v.x, y: b.v.y }; }
    else { b.v = sub(b.v, mul(uh, dv)); b.w = add(b.w, mul(uh, 2.5 * dv)); }
  } else {
    const sp = len(b.v);
    if (sp < 0.3) { b.v = { x: 0, y: 0 }; b.w = { x: 0, y: 0 }; b.moving = false; return; }
    const ns = Math.max(0, sp - PHYS.muRoll * PHYS.g * dt);
    b.v = mul(b.v, ns / sp);
    b.w = { x: b.v.x, y: b.v.y };
  }
  b.s *= Math.exp(-PHYS.sideDecay * dt);
  b.p = add(b.p, mul(b.v, dt));
}

function record(b, force) {
  if (force || dist(b.p, b.lastRec) > 0.4) { b.points.push({ x: b.p.x, y: b.p.y }); b.lastRec = { x: b.p.x, y: b.p.y }; }
}

// Moves one ball among stationary balls until it stops, drops, or touches a ball.
// opts.stopOnContact: return the contact instead of stopping there (used for the cue ball before it hits the object ball).
export function runBall(b, statics, opts) {
  const o = opts || {};
  const dt = PHYS.dt;
  let t = 0;
  while (b.moving && t < PHYS.maxTime) {
    const prev = { x: b.p.x, y: b.p.y };
    stepBall(b, dt);
    t += dt;
    if (!b.moving) break;
    // pockets
    for (let i = 0; i < POCKETS.length; i++) {
      if (dist(b.p, POCKETS[i]) < captureR(POCKETS[i])) {
        b.pocket = POCKETS[i].id; b.moving = false; record(b, true);
        b.events.push({ type: 'pocket', pocket: POCKETS[i].id, at: { x: b.p.x, y: b.p.y } });
        return { pocket: b.pocket };
      }
    }
    if (b.p.x < -R || b.p.x > TABLE.W + R || b.p.y < -R || b.p.y > TABLE.L + R) {
      // left through a pocket mouth without hitting the capture circle
      let best = POCKETS[0];
      POCKETS.forEach(function (pk) { if (dist(pk, b.p) < dist(best, b.p)) best = pk; });
      b.pocket = best.id; b.moving = false; record(b, true);
      b.events.push({ type: 'pocket', pocket: best.id, at: { x: b.p.x, y: b.p.y } });
      return { pocket: b.pocket };
    }
    // cushions
    const walls = [
      { hit: b.p.x < R, n: { x: 1, y: 0 }, axis: 'x', fix: function () { b.p.x = 2 * R - b.p.x; } },
      { hit: b.p.x > TABLE.W - R, n: { x: -1, y: 0 }, axis: 'x', fix: function () { b.p.x = 2 * (TABLE.W - R) - b.p.x; } },
      { hit: b.p.y < R, n: { x: 0, y: 1 }, axis: 'y', fix: function () { b.p.y = 2 * R - b.p.y; } },
      { hit: b.p.y > TABLE.L - R, n: { x: 0, y: -1 }, axis: 'y', fix: function () { b.p.y = 2 * (TABLE.L - R) - b.p.y; } },
    ];
    for (let i = 0; i < walls.length; i++) {
      const wl = walls[i];
      if (!wl.hit || inMouth(b.p, wl.axis) || dot(b.v, wl.n) >= 0) continue;
      record(b, true);
      const r = cushionBounce(b.v, b.w, b.s, wl.n);
      b.v = r.v; b.w = r.w; b.s = r.s;
      wl.fix();
      b.events.push({ type: 'rail', at: { x: b.p.x, y: b.p.y } });
    }
    // balls
    for (let i = 0; i < statics.length; i++) {
      const q = statics[i];
      if (dist(b.p, q.p) < BALL_D) {
        // back up to the exact touching point on this step
        const d = sub(b.p, prev), f = sub(prev, q.p);
        const A = dot(d, d), B = 2 * dot(f, d), C = dot(f, f) - BALL_D * BALL_D;
        const disc = B * B - 4 * A * C;
        const tt = A > 0 && disc >= 0 ? clamp((-B - Math.sqrt(disc)) / (2 * A), 0, 1) : 0;
        b.p = add(prev, mul(d, tt));
        record(b, true);
        if (o.stopOnContact) return { contact: q };
        b.moving = false;
        b.events.push({ type: 'ball', id: q.id, at: { x: b.p.x, y: b.p.y } });
        return { kiss: q.id };
      }
    }
    record(b, false);
  }
  record(b, true);
  return {};
}

// Tip offset for a stun hit: below center so the cue ball arrives with no spin after dist inches.
export function stunTipY(distIn, v0) {
  const mg = PHYS.muSlide * PHYS.g;
  const disc = v0 * v0 - 2 * mg * distIn;
  if (disc <= 0) return 0; // too soft to arrive stunned from this far: hit center and it arrives rolling
  const t = (v0 - Math.sqrt(disc)) / mg;
  const k = -2.5 * mg * t / v0;
  return clamp(k / 2, -0.75, 0);
}

// Full shot: cue ball travels along aim (with squirt), hits the first ball, then both balls roll out.
// opts: { balls:[{id,x,y}], aim:{x,y}, speed (in/s), tip:{x,y} (x: English -1..1, y: follow/draw -1..1), stun:bool, phase2 }
export function simulateShot(opts) {
  const cue0 = opts.balls.find(function (b) { return b.id === 0; });
  if (!cue0) return null;
  const v0 = opts.speed;
  const tip = opts.tip || { x: 0, y: 0 };
  const dir = rotate(norm(opts.aim), -PHYS.squirtPerTip * tip.x);
  const statics = opts.balls.filter(function (b) { return b.id !== 0; }).map(function (b) { return { id: b.id, p: { x: b.x, y: b.y } }; });
  let ty = tip.y;
  if (opts.stun) {
    // estimate distance to the first ball along the line
    let dmin = 60;
    statics.forEach(function (q) { const f = sub(q.p, cue0); const along = dot(f, dir); const off = Math.abs(cross(dir, f)); if (along > 0 && off < BALL_D) dmin = Math.min(dmin, along - Math.sqrt(BALL_D * BALL_D - off * off)); });
    ty = stunTipY(dmin, v0);
  }
  const cue = makeBall(0, cue0, mul(dir, v0), mul(dir, 2 * ty * v0), 2 * tip.x * v0);
  const r1 = runBall(cue, statics, { stopOnContact: true });
  const out = { tipUsed: { x: tip.x, y: ty }, aimDir: dir };
  if (!r1.contact) { out.cue = summarize(cue); out.contact = null; return out; }
  const q = r1.contact;
  const n = norm(sub(q.p, cue.p));
  const c = collide(cue.v, cue.w, cue.s, n);
  out.preContact = cue.points.slice();
  out.contact = { ballId: q.id, ghost: { x: cue.p.x, y: cue.p.y }, point: add(cue.p, mul(n, R)), n: n, obStart: { x: q.p.x, y: q.p.y } };
  if (!c) { out.cue = summarize(cue); return out; }
  out.throwDeg = c.throwDeg;
  out.obDir = norm(c.vOb);
  if (opts.phase2 === false) return out;
  const rest = statics.filter(function (x) { return x.id !== q.id; });
  const ob = makeBall(q.id, q.p, c.vOb, { x: 0, y: 0 }, c.sOb);
  cue.v = c.vCue; cue.points = [{ x: cue.p.x, y: cue.p.y }]; cue.lastRec = { x: cue.p.x, y: cue.p.y }; cue.events = []; cue.moving = len(c.vCue) > 0.3 || len(sub(cue.w, c.vCue)) > 0.3;
  runBall(cue, rest);
  runBall(ob, rest);
  out.cue = summarize(cue);
  out.ob = summarize(ob);
  return out;
}

function summarize(b) {
  return { points: b.points, end: { x: b.p.x, y: b.p.y }, pocket: b.pocket, events: b.events, rails: b.events.filter(function (e) { return e.type === 'rail'; }).length };
}

// Aim that actually pots the ball once throw and squirt are included (a few secant iterations from the ghost-ball line).
export function compensatedAim(balls, obId, target, speed, tip, stun) {
  const cue = balls.find(function (b) { return b.id === 0; });
  const ob = balls.find(function (b) { return b.id === obId; });
  const want = norm(sub(target, ob));
  const ghost = sub(ob, mul(want, BALL_D));
  let aim = norm(sub(ghost, cue));
  const err = function (a) {
    const r = simulateShot({ balls: balls, aim: a, speed: speed, tip: tip, stun: stun, phase2: false });
    if (!r || !r.contact || r.contact.ballId !== obId || !r.obDir) return null;
    return cross(want, r.obDir); // signed sine of the miss angle
  };
  let e0 = err(aim);
  if (e0 === null) return { aim: aim, correctionDeg: 0, ok: false };
  let a1 = rotate(aim, 0.5), e1 = err(a1);
  for (let i = 0; i < 6 && e1 !== null && Math.abs(e1) > 1e-4; i++) {
    const ang0 = Math.atan2(aim.y, aim.x), ang1 = Math.atan2(a1.y, a1.x);
    if (Math.abs(e1 - e0) < 1e-9) break;
    const angN = ang1 - e1 * (ang1 - ang0) / (e1 - e0);
    aim = a1; e0 = e1;
    a1 = { x: Math.cos(angN), y: Math.sin(angN) };
    e1 = err(a1);
  }
  const final = e1 !== null && Math.abs(e1) < Math.abs(e0) ? a1 : aim;
  const base = norm(sub(ghost, cue));
  return { aim: final, correctionDeg: deg(Math.atan2(cross(base, final), dot(base, final))), ok: true };
}

// Same aim, three English settings: shows how the object ball and cue ball change off the rails.
export function englishPreviews(opts) {
  return [-0.5, 0, 0.5].map(function (x) {
    const tip = { x: x, y: (opts.tip || { y: 0 }).y };
    return { side: x, result: simulateShot(Object.assign({}, opts, { tip: tip })) };
  });
}
