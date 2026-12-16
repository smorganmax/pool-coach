// Pure stats over logged shots (unit-tested).
export const CUT_BUCKETS = [[0, 15, '0-15\u00b0'], [15, 30, '15-30\u00b0'], [30, 45, '30-45\u00b0'], [45, 60, '45-60\u00b0'], [60, 91, '60\u00b0+']];
export const DIST_BUCKETS = [[0, 36, 'Short (<3 ft)'], [36, 72, 'Medium (3-6 ft)'], [72, 1e9, 'Long (6 ft+)']];
export const MISS_REASONS = { overcut: 'Overcut', undercut: 'Undercut', position: 'Position error', kick: 'Kick / wrong ball', scratch: 'Scratch' };

function bucketize(shots, key, buckets) {
  return buckets.map(function (b) {
    const s = shots.filter(function (x) { const v = key(x); return v >= b[0] && v < b[1]; });
    const m = s.filter(function (x) { return x.result === 'make'; }).length;
    return { label: b[2], n: s.length, makes: m, pct: s.length ? m / s.length : null };
  });
}

export function computeStats(shots) {
  const all = shots || [];
  const makes = all.filter(function (s) { return s.result === 'make'; }).length;
  const spins = {};
  all.forEach(function (s) {
    const k = (s.vert || 'stun') + (s.side > 0 ? ' + right' : s.side < 0 ? ' + left' : '');
    spins[k] = spins[k] || { label: k, n: 0, makes: 0 };
    spins[k].n++;
    if (s.result === 'make') spins[k].makes++;
  });
  const missReasons = {};
  all.forEach(function (s) { if (s.result === 'miss') { const r = s.reason || 'unspecified'; missReasons[r] = (missReasons[r] || 0) + 1; } });
  const predicted = all.filter(function (s) { return typeof s.predicted === 'number'; });
  const expected = predicted.reduce(function (a, s) { return a + s.predicted; }, 0);
  return {
    total: all.length, makes: makes, pct: all.length ? makes / all.length : null,
    expectedPct: predicted.length ? expected / predicted.length : null,
    byCut: bucketize(all, function (s) { return s.cut || 0; }, CUT_BUCKETS),
    byDistance: bucketize(all, function (s) { return (s.dCG || 0) + (s.dOP || 0); }, DIST_BUCKETS),
    bySpin: Object.keys(spins).map(function (k) { const v = spins[k]; v.pct = v.makes / v.n; return v; }),
    missReasons: missReasons,
  };
}
