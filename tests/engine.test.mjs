import test from 'node:test';
import assert from 'node:assert/strict';
import { recommend, searchShots, potGeometry, cueAfterContact, rollingDeflection, bestNext, planRunout, suggestSafety } from '../js/engine.js';
import { rollPath, rebound } from '../js/sim.js';
import { legalTargets, isGameBall, rulesAfterPocket } from '../js/rules.js';
import { pocketById, R, ghostBall, pocketTarget, dot, sub, norm, angleBetween } from '../js/geometry.js';
import { encodeState, decodeState } from '../js/codec.js';
import { computeStats } from '../js/stats.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' expected ' + b + ' got ' + a);
const S = (balls, game, group) => ({ balls, rules: { game: game || '9', group: group || 'open' }, skill: 'intermediate' });

test('30-degree rule: rolling cue ball deflects ~30 deg near half-ball', () => {
  near(rollingDeflection(30), 33.7, 0.3);
  near(rollingDeflection(0), 0, 1e-9);
  const max = Math.max(...[10, 20, 25, 30, 35, 40, 50].map(rollingDeflection));
  assert.ok(max > 30 && max < 35);
});

test('stun follows the tangent line, follow bends forward, draw bends back', () => {
  const ob = { id: 1, x: 25, y: 40 };
  const tgt = pocketTarget(pocketById('TL'));
  const g = ghostBall(ob, tgt);
  const cue = { x: 25, y: 75 };
  const cut = angleBetween(sub(g, cue), sub(tgt, ob));
  const obDir = norm(sub(tgt, ob));
  const st = cueAfterContact(cue, g, ob, cut, 'stun', 1);
  near(dot(st.dir, obDir), 0, 1e-6, 'stun perpendicular to object ball path');
  const fo = cueAfterContact(cue, g, ob, cut, 'follow', 1);
  const dr = cueAfterContact(cue, g, ob, cut, 'draw', 1);
  const aim = norm(sub(g, cue));
  assert.ok(dot(fo.dir, aim) > dot(st.dir, aim), 'follow goes more forward');
  assert.ok(dot(dr.dir, aim) < dot(st.dir, aim), 'draw goes more backward');
});

test('straight-in stun stops dead; draw comes straight back', () => {
  const ob = { id: 1, x: 25, y: 30 };
  const tgt = { x: 25, y: -1 };
  const g = ghostBall(ob, tgt);
  const cue = { x: 25, y: 60 };
  const st = cueAfterContact(cue, g, ob, 0, 'stun', 1);
  near(st.frac, 0, 1e-9);
  const dr = cueAfterContact(cue, g, ob, 0, 'draw', 1);
  near(dr.dir.y, 1, 1e-6);
});

test('rail rebound: angle in = angle out without English; English bends it', () => {
  const d = norm({ x: 1, y: -1 });
  const out = rebound(d, 'x', 0);
  near(out.x, -d.x, 1e-9); near(out.y, d.y, 1e-9);
  const r = rebound(d, 'x', 0.5), l = rebound(d, 'x', -0.5);
  assert.ok(Math.abs(r.y - l.y) > 0.1, 'left and right English differ');
});

test('rollPath detects rails, ball contact and pockets', () => {
  const p = rollPath({ x: 25, y: 30 }, { x: 1, y: 0 }, 60, [], {});
  assert.equal(p.rails, 1);
  const hit = rollPath({ x: 25, y: 80 }, { x: 0, y: -1 }, 100, [{ id: 5, x: 25, y: 50 }], {});
  assert.equal(hit.events.at(-1).type, 'ball');
  near(hit.end.y, 50 + 2 * R, 1e-6);
  const sc = rollPath({ x: 10, y: 10 }, { x: -1, y: -1 }, 100, [], {});
  assert.equal(sc.pocketed, 'TL');
});

test('legal targets per game', () => {
  const balls = [{ id: 0 }, { id: 3 }, { id: 5 }, { id: 9 }, { id: 8 }, { id: 12 }];
  assert.deepEqual(legalTargets(balls, { game: '9' }).map(b => b.id), [3]);
  assert.deepEqual(legalTargets(balls, { game: '8', group: 'solids' }).map(b => b.id), [3, 5]);
  assert.deepEqual(legalTargets(balls, { game: '8', group: 'stripes' }).map(b => b.id), [9, 12]);
  assert.deepEqual(legalTargets([{ id: 0 }, { id: 8 }, { id: 12 }], { game: '8', group: 'solids' }).map(b => b.id), [8]);
  assert.ok(isGameBall(9, balls, { game: '9' }));
  assert.ok(isGameBall(8, balls, { game: '8' }));
  assert.equal(rulesAfterPocket({ game: '8', group: 'open' }, 12).group, 'stripes');
});

test('blocked shots get zero make probability', () => {
  const cue = { id: 0, x: 25, y: 80 };
  const ob = { id: 1, x: 25, y: 40 };
  const blocker = { id: 2, x: 25, y: 60 };
  const g = potGeometry(cue, ob, pocketById('TL'), [cue, ob, blocker], 0.09);
  // cue-to-ghost line for TL passes near the blocker
  const tg = potGeometry(cue, ob, pocketById('TR'), [cue, ob, blocker], 0.09);
  assert.ok(g.blocked || tg.blocked);
  assert.equal((g.blocked ? g : tg).make, 0);
});

test('recommends the obvious straight-in shot into the near corner', () => {
  const st = S([{ id: 0, x: 10, y: 30 }, { id: 1, x: 6, y: 6 }, { id: 2, x: 30, y: 70 }]);
  const r = recommend(st);
  assert.equal(r.best.ballId, 1);
  assert.equal(r.best.pocketId, 'TL');
  assert.ok(r.best.make > 0.8, 'make ' + r.best.make);
  assert.ok(r.best.reason.includes('1 ball'));
  assert.ok(r.plan && r.plan.steps.length >= 1);
});

test('9-ball only targets the lowest ball and plans a full run-out', () => {
  const st = S([{ id: 0, x: 25, y: 60 }, { id: 3, x: 12, y: 20 }, { id: 1, x: 40, y: 75 }, { id: 9, x: 25, y: 30 }]);
  const r = recommend(st);
  assert.equal(r.best.ballId, 1);
  assert.deepEqual(r.legal, [1]);
  const ids = r.plan.steps.map(s => s.ballId);
  assert.deepEqual(ids.slice(0, 2), [1, 3]);
  if (r.plan.complete) assert.equal(ids.at(-1), 9);
});

test('position play beats a slightly easier pot that leaves nothing', () => {
  const st = S([{ id: 0, x: 25, y: 50 }, { id: 1, x: 20, y: 30 }, { id: 2, x: 40, y: 85 }, { id: 9, x: 8, y: 90 }]);
  const r = searchShots(st);
  const best = r.options[0];
  const worst = r.options.filter(o => o.ballId === best.ballId && o.pocketId === best.pocketId).at(-1);
  assert.ok(best.nextP >= worst.nextP);
  assert.ok(best.score >= worst.score);
});

test('safety is suggested when no good shot exists', () => {
  // the 1 is tucked behind a wall of balls near the top rail
  const balls = [{ id: 0, x: 30, y: 90 }, { id: 1, x: 25, y: 8 }, { id: 2, x: 21, y: 16 }, { id: 3, x: 25, y: 15 }, { id: 5, x: 30, y: 17 }];
  const r = recommend(S(balls));
  assert.ok(!r.best || r.best.make < 0.4);
  assert.ok(r.safety || r.kick, 'offers a safety or a kick');
  if (r.kick) { assert.equal(r.kick.ballId, 1); assert.ok(r.kick.text.includes('Kick')); }
});

test('engine is fast enough for a phone (full 8-ball rack under 1.5 s in node)', () => {
  const balls = [{ id: 0, x: 25, y: 75 }];
  let n = 1;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4 && n <= 15; c++) balls.push({ id: n++, x: 6 + c * 12 + (r % 2) * 4, y: 8 + r * 15 });
  const t = Date.now();
  const res = recommend({ balls, rules: { game: '8', group: 'open' }, skill: 'intermediate' });
  const ms = Date.now() - t;
  assert.ok(res.best, 'found a shot');
  assert.ok(ms < 1500, 'took ' + ms + ' ms');
});

test('codec round-trips a layout and rejects junk', () => {
  const st = S([{ id: 0, x: 12.3, y: 45.6 }, { id: 9, x: 40, y: 80.1 }], '9');
  const back = decodeState('#' + encodeState(st));
  assert.deepEqual(back.balls, st.balls);
  assert.equal(back.rules.game, '9');
  assert.equal(decodeState('#g=7&b=0.1.1'), null);
  assert.equal(decodeState('g=9&b=0.10.10_0.20.20_44.1.1').balls.length, 1);
});

test('stats buckets', () => {
  const shots = [
    { result: 'make', cut: 5, dCG: 20, dOP: 10, vert: 'stun', side: 0, predicted: 0.9 },
    { result: 'miss', reason: 'overcut', cut: 50, dCG: 50, dOP: 40, vert: 'draw', side: 0.5, predicted: 0.4 },
    { result: 'make', cut: 20, dCG: 30, dOP: 30, vert: 'follow', side: 0, predicted: 0.7 },
  ];
  const s = computeStats(shots);
  assert.equal(s.total, 3);
  near(s.pct, 2 / 3, 1e-9);
  assert.equal(s.byCut[0].n, 1);
  assert.equal(s.byCut[3].makes, 0);
  assert.equal(s.missReasons.overcut, 1);
  assert.equal(s.byDistance[2].n, 1);
  near(s.expectedPct, 2 / 3, 1e-9);
});
