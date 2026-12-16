import test from 'node:test';
import assert from 'node:assert/strict';
import { createShotDetector, diffLayouts } from '../js/session/events.js';
import { fromEvent } from '../js/session/shotlog.js';

const A = [{ id: 0, x: 25, y: 70 }, { id: 1, x: 10, y: 12 }, { id: 2, x: 40, y: 30 }, { id: 9, x: 30, y: 55 }];
function frames(list, t0) { return list.map(function (b, i) { return { t: (t0 || 0) + i * 330, balls: b }; }); }
function run(seq) { const d = createShotDetector(); const evs = []; seq.forEach(function (f) { const e = d.push(f); if (e) evs.push(e); }); return evs; }
const still = (b, n) => Array.from({ length: n }, () => b.map((x) => Object.assign({}, x)));
const moved = (b, id, x, y) => b.map((q) => q.id === id ? { id: id, x: x, y: y } : q);
const without = (b, id) => b.filter((q) => q.id !== id);

test('detects a make: ball vanishes near a pocket, cue ball moves', () => {
  const seq = frames([].concat(still(A, 5),
    [moved(A, 0, 20, 40), moved(moved(A, 0, 14, 20), 1, 5, 6), without(moved(A, 0, 15, 22), 1)],
    still(without(moved(A, 0, 15, 22), 1), 5)));
  const evs = run(seq);
  assert.equal(evs.length, 1);
  const e = evs[0];
  assert.equal(e.make, true);
  assert.deepEqual(e.pocketed, [{ id: 1, pocket: 'TL' }]);
  assert.equal(e.scratch, false);
  assert.ok(e.t1 > e.t0);
  assert.deepEqual(e.cueEnd, { x: 15, y: 22 });
});

test('cue ball pocketed is a scratch (not a make even if a ball dropped)', () => {
  const end = without(without(A, 1), 0);
  const seq = frames([].concat(still(A, 5), [moved(moved(A, 0, 4, 96), 1, 3, 4), moved(without(A, 1), 0, 2, 98)], still(end, 5)));
  const e = run(seq)[0];
  assert.equal(e.scratch, true);
  assert.equal(e.make, false);
});

test('a miss: object ball moves but stays on the table', () => {
  const end = moved(moved(A, 0, 22, 30), 1, 8, 20);
  const e = run(frames([].concat(still(A, 5), [moved(A, 0, 23, 50), end], still(end, 5))))[0];
  assert.equal(e.make, false);
  assert.equal(e.target, 1);
  assert.equal(e.uncertain, false);
});

test('a player walking past (occlusion that clears) produces no event; jitter is ignored', () => {
  const jit = A.map((b) => ({ id: b.id, x: b.x + 0.3, y: b.y - 0.3 }));
  const seq = frames([].concat(still(A, 5), [without(without(A, 2), 9), without(A, 9), jit, A, jit], still(A, 5)));
  assert.equal(run(seq).length, 0);
});

test('a ball vanishing far from any pocket is flagged uncertain, not a make', () => {
  const ev = diffLayouts(A, without(A, 9), null);
  assert.equal(ev.make, false);
  assert.deepEqual(ev.lost, [9]);
  assert.equal(ev.uncertain, true);
});

test('fromEvent prefills ball, pocket, layouts and the planned cue-ball end', () => {
  const end = without(moved(A, 0, 15, 22), 1);
  const ev = diffLayouts(A, end, { 1: { id: 1, x: 3, y: 3 } });
  const s = fromEvent(ev, { game: '9', group: 'open' }, 'intermediate', { clipId: 'c1' });
  assert.equal(s.result, 'make');
  assert.equal(s.ballId, 1);
  assert.equal(s.pocketId, 'TL');
  assert.equal(s.pocketType, 'corner');
  assert.equal(s.confirmed, false);
  assert.equal(s.clipId, 'c1');
  assert.equal(s.layout.length, 4);
  assert.equal(s.layoutAfter.length, 3);
  assert.deepEqual(s.actualEnd, { x: 15, y: 22 });
});

import { pickMime, extFor } from '../js/session/recorder.js';
test('recorder picks MP4 when Safari supports it, WebM otherwise', () => {
  assert.equal(pickMime((m) => m === 'video/mp4'), 'video/mp4');
  assert.equal(pickMime((m) => m.startsWith('video/webm')), 'video/webm;codecs=vp9');
  assert.equal(pickMime(() => false), '');
  assert.equal(extFor('video/mp4'), 'mp4');
});
