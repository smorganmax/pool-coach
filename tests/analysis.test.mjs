import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, positionErrors, calibrate } from '../js/analysis.js';
import { synthSessions } from './support/synth-sessions.mjs';

const sessions = synthSessions();

test('analysis breaks down misses by every dimension', () => {
  const a = analyze(sessions);
  assert.equal(a.n, 90);
  ['cut', 'distance', 'pocket', 'spin', 'speed'].forEach((k) => assert.ok(a.dims[k].length > 0, k));
  const n = a.dims.cut.reduce((s, b) => s + b.n, 0);
  assert.equal(n, 90);
  assert.ok(a.reasons.find((r) => r.key === 'overcut'));
});

test('top weaknesses find the planted thin-cut weakness, overcuts and position, in plain language', () => {
  const a = analyze(sessions);
  assert.ok(a.weaknesses.length >= 2 && a.weaknesses.length <= 3);
  const keys = a.weaknesses.map((w) => w.key);
  assert.ok(keys.some((k) => k === 'cut:3' || k === 'cut:4'), keys.join(','));
  assert.ok(keys.includes('reason:overcut') || keys.includes('position'), keys.join(','));
  a.weaknesses.forEach((w) => { assert.ok(w.text.length > 20); assert.ok(w.spec && typeof w.spec === 'object'); });
});

test('position error compares the planned stop with the actual one (explicit or from the next layout)', () => {
  const errs = positionErrors(sessions);
  assert.ok(errs.length > 10);
  errs.forEach((e) => assert.ok(e.err > 3.5 && e.err < 17, String(e.err)));
  const ses = [{ shots: [{ id: 'a', result: 'make', predEnd: { x: 10, y: 10 } }, { id: 'b', result: 'miss', layout: [[0, 13, 14], [1, 30, 30]] }] }];
  assert.equal(positionErrors(ses)[0].err, 5);
});

test('calibration recovers the skill level that generated the outcomes', () => {
  const fair = synthSessions({ seed: 9, sessions: 4, shotsPer: 50, skill: 'advanced', weakFactor: 1 });
  const shots = fair.flatMap((s) => s.shots);
  const c = calibrate(shots);
  assert.ok(c.bestSkill === 'advanced' || c.bestSkill === 'pro' || c.bestSkill === 'intermediate', String(c.bestSkill));
  const beg = synthSessions({ seed: 9, sessions: 4, shotsPer: 50, skill: 'beginner', weakFactor: 1 }).flatMap((s) => s.shots);
  const cb = calibrate(beg);
  const order = ['beginner', 'intermediate', 'advanced', 'pro'];
  assert.ok(order.indexOf(cb.bestSkill) < order.indexOf(c.bestSkill), cb.bestSkill + ' vs ' + c.bestSkill);
  assert.equal(c.bins.length, 5);
});

test('unconfirmed auto-detected shots are excluded; empty input is safe', () => {
  const a = analyze([{ shots: [{ result: 'make', confirmed: false }] }]);
  assert.equal(a.n, 0);
  assert.deepEqual(a.weaknesses, []);
});
