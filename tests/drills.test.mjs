import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDrill, nextLevel, LIBRARY, buildLibraryDrill, drillsForWeaknesses, ZONE_BY_LEVEL } from '../js/drills.js';
import { pocketById, inBounds, dist, BALL_D } from '../js/geometry.js';
import { analyze } from '../js/analysis.js';
import { synthSessions } from './support/synth-sessions.mjs';

test('generated drill matches the spec: cut range, distance, pocket type, spin, target zone', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const d = generateDrill({ cut: [30, 45], dist: [48, 72], pocketType: 'corner', vert: 'draw' }, 3, seed);
    assert.ok(d, 'seed ' + seed);
    assert.ok(d.shot, 'has a planned shot');
    assert.ok(d.shot.cut >= 28.5 && d.shot.cut <= 46.5, 'cut ' + d.shot.cut);
    const total = d.shot.dCG + d.shot.dOP;
    assert.ok(total >= 44 && total <= 76, 'dist ' + total);
    assert.equal(pocketById(d.pocketId).type, 'corner');
    d.balls.forEach((b) => assert.ok(inBounds(b, 0)));
    assert.ok(d.zone && Math.abs(d.zone.r - ZONE_BY_LEVEL[3]) < 1e-9);
    assert.deepEqual(d.goal, { made: 7, of: 10 });
  }
});

test('generation is deterministic per seed and differs across seeds', () => {
  const a = generateDrill({ cut: [15, 30] }, 2, 4), b = generateDrill({ cut: [15, 30] }, 2, 4), c = generateDrill({ cut: [15, 30] }, 2, 5);
  assert.deepEqual(a.balls, b.balls);
  assert.notDeepEqual(a.balls, c.balls);
});

test('side-pocket drills land in side pockets; level 1 has no zone', () => {
  const d = generateDrill({ pocketType: 'side', cut: [10, 30] }, 1, 2);
  assert.equal(pocketById(d.pocketId).type, 'side');
  assert.equal(d.zone, null);
});

test('difficulty adjusts from results', () => {
  const g = { made: 7, of: 10 };
  assert.equal(nextLevel(2, 7, 10, g), 3);
  assert.equal(nextLevel(2, 5, 10, g), 2);
  assert.equal(nextLevel(2, 3, 10, g), 1);
  assert.equal(nextLevel(5, 10, 10, g), 5);
  assert.equal(nextLevel(1, 0, 10, g), 1);
});

test('every library drill builds a legal layout at every level', () => {
  assert.ok(LIBRARY.length >= 8);
  LIBRARY.forEach((def) => {
    for (let lv = 1; lv <= 5; lv++) {
      const d = buildLibraryDrill(def.key, lv);
      assert.ok(d, def.key + ' L' + lv);
      assert.ok(d.description.length > 40);
      d.balls.forEach((b, i) => {
        assert.ok(inBounds(b, 0), def.key + ' ball ' + b.id + ' out of bounds');
        d.balls.slice(i + 1).forEach((q) => assert.ok(dist(b, q) >= BALL_D - 1e-6, def.key + ' overlap ' + b.id + '/' + q.id));
      });
      if (d.type === 'shot') assert.ok(d.shot, def.key + ' L' + lv + ' has no makeable shot');
      else assert.ok(d.runTarget >= 3);
    }
  });
});

test('drills are generated for the analysis weaknesses', () => {
  const a = analyze(synthSessions());
  const ds = drillsForWeaknesses(a.weaknesses, {}, 3);
  assert.equal(ds.length, a.weaknesses.length);
  ds.forEach((d) => { assert.ok(d.why); assert.ok(d.shot); });
});
