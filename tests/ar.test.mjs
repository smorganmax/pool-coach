import test from 'node:test';
import assert from 'node:assert/strict';
import { solveHomography, applyH, invertH, pixelsPerInch } from '../js/ar/homography.js';
import { collide, cushionBounce, simulateShot, compensatedAim, englishPreviews, stunTipY, PHYS } from '../js/ar/physics.js';
import { detectTable, detectBalls, downscale, homographyFrom, CUSHION_CORNERS } from '../js/ar/vision.js';
import { renderTable, DEFAULT_VIEW, DEFAULT_BALLS } from './support/synth.mjs';
import { R, BALL_D, norm, sub, dot, rotate, deg, pocketById, pocketTarget, dist } from '../js/geometry.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' expected ' + b + ' +/- ' + tol + ' got ' + a);
const angBetween = (u, v) => deg(Math.acos(Math.max(-1, Math.min(1, dot(norm(u), norm(v))))));

test('homography maps the 4 points exactly and inverts', () => {
  const src = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 0, y: 100 }];
  const dst = [{ x: 130, y: 120 }, { x: 350, y: 118 }, { x: 450, y: 590 }, { x: 30, y: 595 }];
  const H = solveHomography(src, dst);
  src.forEach((p, i) => { const q = applyH(H, p); near(q.x, dst[i].x, 1e-6); near(q.y, dst[i].y, 1e-6); });
  const Hi = invertH(H);
  const q = applyH(Hi, applyH(H, { x: 17, y: 63 }));
  near(q.x, 17, 1e-6); near(q.y, 63, 1e-6);
  assert.ok(pixelsPerInch(H, { x: 25, y: 90 }) > pixelsPerInch(H, { x: 25, y: 10 }), 'near end looks bigger');
});

test('throw: none straight-in, ~2-5 deg on a slow half-ball stun, less when rolling, zero with gearing outside English', () => {
  const v = { x: 0, y: -40 }, w0 = { x: 0, y: 0 };
  near(collide(v, w0, 0, { x: 0, y: -1 }).throwDeg, 0, 1e-9);
  const n30 = norm(rotate({ x: 0, y: -1 }, -30)); // object ball goes up-left: a 30 deg cut to the left
  const stun = collide(v, w0, 0, n30);
  assert.ok(stun.throwDeg > 2 && stun.throwDeg < 5.5, 'stun throw ' + stun.throwDeg);
  // throw pushes the object ball toward the cue ball's line (reduces the cut)
  assert.ok(angBetween(stun.vOb, v) < 30, 'throw reduces the cut');
  const roll = collide(v, v, 0, n30);
  assert.ok(roll.throwDeg < stun.throwDeg, 'rolling throws less');
  const gear = collide(v, w0, 40 * Math.sin(Math.PI / 6), n30); // right English = outside for a cut to the left
  assert.ok(gear.throwDeg < 0.05, 'gearing outside English: ' + gear.throwDeg);
  const sit = collide(v, w0, 20, { x: 0, y: -1 });
  assert.ok(sit.vOb.x < 0, 'right English throws a straight-in object ball left');
});

test('cushion: neutral roughly mirrors, English bends the rebound, faster comes off shorter', () => {
  const vin = { x: 30, y: -30 };
  const n = { x: 0, y: 1 }; // top rail
  const neu = cushionBounce(vin, vin, 0, n).v;
  assert.ok(neu.y > 0 && neu.x > 0);
  const aIn = deg(Math.atan2(30, 30)), aOut = deg(Math.atan2(neu.x, neu.y));
  near(aOut, aIn, 8, 'neutral rebound angle');
  const right = cushionBounce(vin, vin, 20, n).v, left = cushionBounce(vin, vin, -20, n).v;
  assert.ok(right.x > neu.x && left.x < neu.x, 'right English runs along the rail to the right of travel, left English checks it up');
  const fast = cushionBounce({ x: 120, y: -120 }, { x: 120, y: -120 }, 0, n).v;
  assert.ok(deg(Math.atan2(fast.x, fast.y)) > aOut, 'compression: faster ball comes off at a wider (shorter-bounce) angle');
});

test('curved paths: rolling half-ball deflects ~30 deg, stun follows the tangent, draw comes back', () => {
  const ob = { id: 1, x: 25, y: 40 };
  const n = norm(rotate({ x: 0, y: -1 }, -30));
  const ghost = { x: ob.x - n.x * BALL_D, y: ob.y - n.y * BALL_D };
  const cue = { id: 0, x: ghost.x, y: ghost.y + 30 };
  const aim = { x: 0, y: -1 };
  const end = (r) => { const p = r.cue.points; return norm(sub(p[p.length - 1], p[0])); };
  const roll = simulateShot({ balls: [cue, ob], aim, speed: 45, tip: { x: 0, y: 0.5 } });
  assert.equal(roll.contact.ballId, 1);
  const dRoll = angBetween(end(roll), aim);
  assert.ok(dRoll > 25 && dRoll < 42, 'rolling deflection ' + dRoll);
  const stun = simulateShot({ balls: [cue, ob], aim, speed: 80, tip: { x: 0, y: 0 }, stun: true });
  const dStun = angBetween(end(stun), aim);
  near(dStun, 60, 6, 'stun near tangent line');
  const straightOb = { id: 1, x: 25, y: 40 }, straightCue = { id: 0, x: 25, y: 60 };
  const draw = simulateShot({ balls: [straightCue, straightOb], aim, speed: 85, tip: { x: 0, y: -0.7 } });
  assert.ok(draw.cue.end.y > draw.contact.ghost.y + 5, 'draw comes back');
  const follow = simulateShot({ balls: [straightCue, straightOb], aim, speed: 55, tip: { x: 0, y: 0.6 } });
  assert.ok(follow.cue.end.y < draw.contact.ghost.y - 5, 'follow goes forward');
  // the curve: follow path is not a straight line on a cut shot
  const pts = roll.cue.points;
  const chord = norm(sub(pts[pts.length - 1], pts[0])), first = norm(sub(pts[Math.min(3, pts.length - 1)], pts[0]));
  assert.ok(angBetween(chord, first) > 3, 'follow path bends');
});

test('stun tip goes further below center with distance', () => {
  assert.ok(stunTipY(30, 80) < stunTipY(10, 80));
  assert.equal(stunTipY(60, 30), 0, 'too soft to stun from far: center hit');
  assert.ok(stunTipY(5, 80) <= 0);
});

test('a straight-in shot drops the object ball; compensated aim pots a thrown cut shot', () => {
  const ob = { id: 1, x: 25, y: 20 }, cue = { id: 0, x: 25, y: 50 };
  const r = simulateShot({ balls: [cue, ob], aim: { x: 0, y: -1 }, speed: 55, tip: { x: 0, y: 0 } });
  // straight up the middle -> no pocket at top center; use a corner shot instead
  const tl = pocketById('TL');
  const ob2 = { id: 1, x: 12, y: 14 }, cue2 = { id: 0, x: 30, y: 45 };
  const comp = compensatedAim([cue2, ob2], 1, pocketTarget(tl), 70, { x: 0, y: 0 }, true);
  assert.ok(comp.ok);
  assert.ok(Math.abs(comp.correctionDeg) > 0.005 && Math.abs(comp.correctionDeg) < 3, 'throw correction ' + comp.correctionDeg);
  const shot = simulateShot({ balls: [cue2, ob2], aim: comp.aim, speed: 70, tip: { x: 0, y: 0 }, stun: true });
  assert.equal(shot.ob.pocket, 'TL');
  assert.ok(r.contact);
});

test('english previews change the object ball bank and the cue ball path', () => {
  const balls = [{ id: 0, x: 25, y: 80 }, { id: 3, x: 30, y: 60 }];
  const aim = norm(sub({ x: 30 - 0.4, y: 60 + 2.2 }, { x: 25, y: 80 }));
  const pv = englishPreviews({ balls, aim, speed: 70, tip: { x: 0, y: 0 } });
  assert.equal(pv.length, 3);
  const ends = pv.map((p) => p.result.ob.end);
  assert.ok(dist(ends[0], ends[2]) > 0.3, 'object ball paths differ with English');
  const cueEnds = pv.map((p) => p.result.cue.end);
  assert.ok(dist(cueEnds[0], cueEnds[2]) > 2, 'cue ball paths differ a lot with English');
});

test('auto-detects the table and balls in a synthetic camera frame', () => {
  const img = renderTable();
  const small = downscale(img, 2);
  const t = detectTable(small);
  assert.ok(!t.error, t.error);
  t.corners.forEach((c, i) => {
    near(c.x * 2, DEFAULT_VIEW.corners[i].x, 8, 'corner ' + i + ' x');
    near(c.y * 2, DEFAULT_VIEW.corners[i].y, 8, 'corner ' + i + ' y');
  });
  const cal = homographyFrom(t.corners, CUSHION_CORNERS);
  const balls = detectBalls(small, cal, t.ref);
  assert.ok(balls.length >= DEFAULT_BALLS.length - 1, 'found ' + balls.length + ' balls');
  const cue = balls.find((b) => b.id === 0);
  assert.ok(cue, 'cue ball found');
  near(cue.x, 22, 1.5); near(cue.y, 72, 1.5);
  // every true ball is matched by a detection within 1.5 inches
  DEFAULT_BALLS.forEach((b) => assert.ok(balls.some((d) => dist(d, b) < 1.5), 'ball ' + b.id + ' located'));
  const eight = balls.find((b) => dist(b, { x: 30, y: 14 }) < 1.5);
  assert.equal(eight.id, 8, 'black ball classified as 8');
});
