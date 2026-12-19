import test from 'node:test';
import assert from 'node:assert/strict';

const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };

const T = await import('../js/tuning.js');
const sim = await import('../js/sim.js');
const arp = await import('../js/ar/physics.js');
const { recommend } = await import('../js/engine.js');
const { deg } = await import('../js/geometry.js');

// Build a calibration shot whose actual rebound is delta degrees off the mirror prediction.
function railShot(rail, start, contactAlong, travel, delta) {
  const R = 1.125;
  const lines = { L: { x: R }, R: { x: 48.875 }, T: { y: R }, B: { y: 98.875 } };
  const contact = rail === 'L' || rail === 'R' ? { x: lines[rail].x, y: contactAlong } : { x: contactAlong, y: lines[rail].y };
  const dIn = { x: contact.x - start.x, y: contact.y - start.y };
  const pred = T.predictRebound(dIn, rail);
  const n = T.RAILS[rail].n;
  const pn = pred.x * n.x + pred.y * n.y;
  const t = rail === 'L' || rail === 'R' ? { x: 0, y: Math.sign(pred.y) || 1 } : { x: Math.sign(pred.x) || 1, y: 0 };
  const a = Math.atan2(rail === 'L' || rail === 'R' ? Math.abs(pred.y) : Math.abs(pred.x), pn) + delta * Math.PI / 180;
  const dir = { x: n.x * Math.cos(a) + t.x * Math.sin(a), y: n.y * Math.cos(a) + t.y * Math.sin(a) };
  return { start, contact, end: { x: contact.x + dir.x * travel, y: contact.y + dir.y * travel }, rail };
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) < (tol || 1e-6), (msg || '') + ' ' + a + ' vs ' + b);

test('neutral shot: actual = predicted mirror rebound gives ~0 offset', () => {
  const a = T.analyzeShot(railShot('L', { x: 25, y: 70 }, 40, 30, 0));
  assert.ok(!a.error, a.error);
  near(a.offset, 0);
  assert.equal(T.computeTuning([railShot('L', { x: 25, y: 70 }, 40, 30, 0)]).label, 'Playing neutral');
});

test('short and long rails are measured with the right sign on every rail', () => {
  const cases = [['L', { x: 25, y: 70 }, 40], ['R', { x: 25, y: 70 }, 40], ['T', { x: 15, y: 40 }, 30], ['B', { x: 35, y: 60 }, 20]];
  for (const [rail, start, along] of cases) {
    const s = T.analyzeShot(railShot(rail, start, along, 25, -2.8));
    const l = T.analyzeShot(railShot(rail, start, along, 25, 1.9));
    near(s.offset, -2.8, 1e-6, rail + ' short');
    near(l.offset, 1.9, 1e-6, rail + ' long');
    assert.equal(s.rail, rail);
  }
  assert.equal(T.computeTuning([railShot('L', { x: 25, y: 70 }, 40, 25, -2.8)]).label, 'Playing 2.8\u00b0 short');
  assert.equal(T.computeTuning([railShot('T', { x: 15, y: 40 }, 30, 25, 1.9)]).label, 'Playing 1.9\u00b0 long');
});

test('rail is inferred from the contact point when not given', () => {
  const s = railShot('R', { x: 25, y: 70 }, 40, 25, 1);
  delete s.rail;
  assert.equal(T.analyzeShot(s).rail, 'R');
});

test('multi-shot averaging drops a wild outlier and clamps to physical bounds', () => {
  const mk = (d) => railShot('L', { x: 25, y: 70 }, 40, 25, d);
  const c = T.computeTuning([mk(-2.5), mk(-3.0), mk(-2.7), mk(14)]);
  assert.equal(c.n, 3);
  assert.equal(c.dropped.filter((d) => d.outlier).length, 1);
  near(c.offsetDeg, -2.73, 0.02);
  const big = T.computeTuning([mk(-20), mk(-22)]);
  assert.equal(big.offsetDeg, -T.MAX_OFFSET);
  assert.equal(big.clamped, true);
  const bad = T.computeTuning([mk(-2), { start: { x: 1, y: 40 }, contact: { x: 1.125, y: 41 }, end: { x: 20, y: 20 } }]);
  assert.equal(bad.n, 1);
  assert.equal(bad.dropped.length, 1);
});

test('persistence: save, reload, reset', () => {
  T.resetTuning();
  assert.equal(T.getOffsetDeg(), 0);
  const saved = T.saveTuning([railShot('L', { x: 25, y: 70 }, 40, 25, -2.8), railShot('R', { x: 25, y: 70 }, 40, 25, -2.6)], 'Home table');
  assert.ok(saved.savedAt && saved.tableLabel === 'Home table' && saved.shots.length === 2);
  assert.ok(JSON.parse(mem[T.TUNING_KEY]).offsetDeg < -2.5);
  T.loadTuning();
  assert.ok(T.isTuned() && Math.abs(T.getOffsetDeg() + 2.7) < 0.01);
  assert.equal(T.getTuning().label, 'Playing 2.7\u00b0 short');
  T.resetTuning();
  assert.equal(T.getOffsetDeg(), 0);
  assert.equal(T.isTuned(), false);
  assert.equal(mem[T.TUNING_KEY], undefined);
});

function angleFromNormal(d, wall) { return deg(Math.atan2(wall === 'x' ? Math.abs(d.y) : Math.abs(d.x), wall === 'x' ? Math.abs(d.x) : Math.abs(d.y))); }

test('engine rail rebound shifts by the saved tuning offset', () => {
  T.resetTuning();
  const dIn = { x: -0.6, y: -0.8 };
  const base = sim.rebound(dIn, 'x', 0);
  const baseSide = sim.rebound(dIn, 'x', 0.5);
  T.saveTuning([railShot('L', { x: 25, y: 70 }, 40, 25, 3)]);
  near(angleFromNormal(sim.rebound(dIn, 'x', 0), 'x') - angleFromNormal(base, 'x'), 3);
  near(angleFromNormal(sim.rebound(dIn, 'x', 0.5), 'x') - angleFromNormal(baseSide, 'x'), 3, 0.01);
  T.resetTuning();
  const path0 = sim.rollPath({ x: 25, y: 70 }, { x: -0.6, y: -0.8 }, 90, [], {});
  T.saveTuning([railShot('L', { x: 25, y: 70 }, 40, 25, 3)]);
  const path1 = sim.rollPath({ x: 25, y: 70 }, { x: -0.6, y: -0.8 }, 90, [], {});
  assert.ok(Math.hypot(path0.end.x - path1.end.x, path0.end.y - path1.end.y) > 1, 'roll path end moves');
  T.resetTuning();
  assert.deepEqual(sim.rollPath({ x: 25, y: 70 }, { x: -0.6, y: -0.8 }, 90, [], {}).end, path0.end);
});

test('AR cushion rebound shifts by the saved tuning offset', () => {
  T.resetTuning();
  const v = { x: -60, y: -80 }, n = { x: 1, y: 0 };
  const base = arp.cushionBounce(v, { x: 0, y: 0 }, 0, n).v;
  T.saveTuning([railShot('L', { x: 25, y: 70 }, 40, 25, -3)]);
  const tuned = arp.cushionBounce(v, { x: 0, y: 0 }, 0, n).v;
  near(angleFromNormal(tuned, 'x') - angleFromNormal(base, 'x'), -3);
  near(Math.hypot(tuned.x, tuned.y), Math.hypot(base.x, base.y), 1e-6, 'speed kept');
  T.resetTuning();
  assert.deepEqual(arp.cushionBounce(v, { x: 0, y: 0 }, 0, n).v, base);
});

test('recommendations: a saved tuning changes rail-based position play / kicks', () => {
  let changed = 0, checked = 0;
  const layouts = [
    [{ id: 0, x: 25, y: 75 }, { id: 1, x: 8, y: 40 }, { id: 2, x: 40, y: 30 }, { id: 3, x: 30, y: 55 }],
    [{ id: 0, x: 10, y: 80 }, { id: 1, x: 30, y: 50 }, { id: 2, x: 20, y: 20 }, { id: 9, x: 42, y: 70 }],
    [{ id: 0, x: 40, y: 85 }, { id: 1, x: 12, y: 60 }, { id: 2, x: 35, y: 15 }],
  ];
  const sig = (r) => JSON.stringify([r.best && [r.best.ballId, r.best.pocketId, r.best.cueEnd, r.best.vert, r.best.speed], r.kick && r.kick.path, (r.options || []).slice(0, 5).map((o) => [o.cueEnd, o.score.toFixed(3)])]);
  for (const balls of layouts) {
    T.resetTuning();
    const a = sig(recommend({ balls, rules: { game: '9', group: 'open' }, skill: 'intermediate' }));
    T.saveTuning([railShot('L', { x: 25, y: 70 }, 40, 25, -6)]);
    const b = sig(recommend({ balls, rules: { game: '9', group: 'open' }, skill: 'intermediate' }));
    checked++;
    if (a !== b) changed++;
  }
  T.resetTuning();
  assert.ok(changed >= 1, 'tuning changed ' + changed + ' of ' + checked + ' recommendations');
});

test('camera auto-capture: rail shot recovered from a tracked cue path', () => {
  const pts = [{ x: 25, y: 70 }, { x: 18, y: 58 }, { x: 10, y: 47 }, { x: 1.4, y: 40 }, { x: 9, y: 30 }, { x: 18, y: 20 }];
  const s = T.railShotFromPath(pts);
  assert.ok(s && s.rail === 'L');
  assert.ok(Math.abs(T.analyzeShot(s).offset) < 3);
  assert.equal(T.railShotFromPath([{ x: 25, y: 70 }, { x: 25, y: 60 }, { x: 25, y: 50 }]), null);
});
