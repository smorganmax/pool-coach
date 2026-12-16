import test from 'node:test';
import assert from 'node:assert/strict';
import { R, BALL_D, POCKETS, pocketById, ghostBall, cutAngle, segPointDist, pathBlockers, approachAngle,
  pocketHalfWindow, makeProbability, pocketTarget, dist, inBounds } from '../js/geometry.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' expected ' + b + ' got ' + a);

test('six pockets, axes point into the table', () => {
  assert.equal(POCKETS.length, 6);
  for (const p of POCKETS) {
    const inside = { x: p.x + p.ax * 5, y: p.y + p.ay * 5 };
    assert.ok(inside.x > 0 && inside.x < 50 && inside.y > 0 && inside.y < 100, p.id);
  }
});

test('ghost ball sits one ball diameter behind the object ball on the pocket line', () => {
  const ob = { x: 25, y: 50 };
  const tgt = { x: 25, y: 0 };
  const g = ghostBall(ob, tgt);
  near(g.x, 25, 1e-9); near(g.y, 50 + BALL_D, 1e-9);
  near(dist(g, ob), BALL_D, 1e-9);
});

test('cut angle: straight in is 0, half-ball geometry is 30', () => {
  const tgt = { x: 25, y: 0 };
  near(cutAngle({ x: 25, y: 90 }, { x: 25, y: 50 }, tgt), 0, 1e-6);
  // place the cue so the aim line makes 30 deg with the object ball's path
  const ob = { x: 25, y: 50 };
  const g = ghostBall(ob, tgt);
  const a = 30 * Math.PI / 180;
  const cue = { x: g.x - Math.sin(a) * 30, y: g.y + Math.cos(a) * 30 };
  near(cutAngle(cue, ob, tgt), 30, 1e-6);
});

test('segment distance and blockers', () => {
  near(segPointDist({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 3 }), 3, 1e-9);
  near(segPointDist({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 13, y: 4 }), 5, 1e-9);
  const balls = [{ id: 3, x: 5, y: 1 }, { id: 4, x: 5, y: 10 }];
  assert.deepEqual(pathBlockers({ x: 0, y: 0 }, { x: 10, y: 0 }, balls, []), [3]);
  assert.deepEqual(pathBlockers({ x: 0, y: 0 }, { x: 10, y: 0 }, balls, [3]), []);
});

test('pocket windows: corner forgiving, side closes at steep angles', () => {
  const tl = pocketById('TL'), ls = pocketById('LS');
  near(approachAngle(tl, { x: 20, y: 20 }), 0, 1e-3);
  assert.ok(pocketHalfWindow(tl, 0) > pocketHalfWindow(tl, 40));
  assert.equal(pocketHalfWindow(tl, 60), 0);
  assert.ok(pocketHalfWindow(ls, 0) > pocketHalfWindow(tl, 0));
  assert.equal(pocketHalfWindow(ls, 70), 0);
  // ball frozen along the side rail can't go in the side pocket
  assert.ok(approachAngle(ls, { x: R, y: 80 }) > 80);
});

test('make probability falls with cut angle and distance', () => {
  const base = { dCG: 36, dOP: 36, halfWindow: 1.35, sigmaDeg: 0.09 };
  const p0 = makeProbability({ ...base, cutDeg: 0 });
  const p30 = makeProbability({ ...base, cutDeg: 30 });
  const p60 = makeProbability({ ...base, cutDeg: 60 });
  assert.ok(p0 > 0.75 && p0 < 0.95, 'straight 3ft/3ft ~85%: ' + p0);
  assert.ok(p0 > p30 && p30 > p60, 'monotonic in cut');
  assert.ok(makeProbability({ ...base, cutDeg: 0, dCG: 80 }) < p0, 'longer cue distance harder');
  assert.ok(makeProbability({ ...base, cutDeg: 0, dOP: 80 }) < p0, 'longer object distance harder');
  assert.equal(makeProbability({ ...base, cutDeg: 88 }), 0);
  assert.ok(makeProbability({ ...base, cutDeg: 0, sigmaDeg: 0.045 }) > p0, 'better player makes more');
});

test('inBounds respects the ball radius', () => {
  assert.ok(inBounds({ x: R, y: R }));
  assert.ok(!inBounds({ x: 0.5, y: 50 }));
});
