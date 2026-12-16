// Post-session analysis: miss patterns, predicted vs actual (skill calibration), position error, top weaknesses.
import { POCKETS, pocketById, dist } from './geometry.js';
import { potGeometry, SKILLS } from './engine.js';
import { unpackLayout } from './session/shotlog.js';
import { CUT_BUCKETS, DIST_BUCKETS, MISS_REASONS } from './stats.js';

const pctOf = (m, n) => n ? m / n : null;

function group(shots, keyFn, labels) {
  const g = {};
  shots.forEach(function (s) { const k = keyFn(s); if (k === null || k === undefined) return; (g[k] = g[k] || []).push(s); });
  const keys = labels ? labels.map(function (l) { return l[0]; }).filter(function (k) { return g[k]; }) : Object.keys(g);
  return keys.map(function (k) {
    const arr = g[k];
    const makes = arr.filter(function (s) { return s.result === 'make'; }).length;
    const pred = arr.filter(function (s) { return typeof s.predicted === 'number'; });
    return { key: k, label: labels ? labels.find(function (l) { return l[0] === k; })[1] : k, n: arr.length, makes: makes, pct: pctOf(makes, arr.length),
      expected: pred.length ? pred.reduce(function (a, s) { return a + s.predicted; }, 0) / pred.length : null };
  });
}

function bucketKey(v, buckets) { for (let i = 0; i < buckets.length; i++) if (v >= buckets[i][0] && v < buckets[i][1]) return String(i); return null; }

export const DIMENSIONS = {
  cut: { title: 'Cut angle', key: function (s) { return typeof s.cut === 'number' ? bucketKey(s.cut, CUT_BUCKETS) : null; }, labels: CUT_BUCKETS.map(function (b, i) { return [String(i), b[2]]; }) },
  distance: { title: 'Total distance', key: function (s) { return typeof s.dCG === 'number' ? bucketKey(s.dCG + (s.dOP || 0), DIST_BUCKETS) : null; }, labels: DIST_BUCKETS.map(function (b, i) { return [String(i), b[2]]; }) },
  pocket: { title: 'Pocket', key: function (s) { return s.pocketType || (s.pocketId && pocketById(s.pocketId) ? pocketById(s.pocketId).type : null); }, labels: [['corner', 'Corner pockets'], ['side', 'Side pockets']] },
  spin: { title: 'Spin', key: function (s) { return s.vert || null; }, labels: [['stun', 'Stun'], ['follow', 'Follow'], ['draw', 'Draw']] },
  speed: { title: 'Speed', key: function (s) { return s.speed || null; }, labels: [['soft', 'Soft'], ['medium', 'Medium'], ['firm', 'Firm']] },
};

// Position error: planned cue-ball stop vs where it really stopped (explicit actualEnd, or the next shot's layout).
export function positionErrors(sessions) {
  const out = [];
  sessions.forEach(function (ses) {
    const shots = ses.shots || [];
    shots.forEach(function (s, i) {
      if (s.result !== 'make' || s.reason === 'scratch' || !s.predEnd) return;
      let actual = s.actualEnd;
      if (!actual && shots[i + 1] && shots[i + 1].layout) {
        const cue = unpackLayout(shots[i + 1].layout).find(function (b) { return b.id === 0; });
        if (cue) actual = cue;
      }
      if (actual) out.push({ shotId: s.id, err: dist(s.predEnd, actual), vert: s.vert, speed: s.speed });
    });
  });
  return out;
}

// Log-likelihood of the observed makes/misses under each skill level's aim error, from the logged layouts.
export function calibrate(shots) {
  const usable = shots.filter(function (s) { return s.layout && s.pocketId && s.reason !== 'kick'; });
  const res = {};
  Object.keys(SKILLS).forEach(function (k) {
    let ll = 0, n = 0, sumP = 0;
    usable.forEach(function (s) {
      const balls = unpackLayout(s.layout);
      const cue = balls.find(function (b) { return b.id === 0; }), ob = balls.find(function (b) { return b.id === s.ballId; });
      const pk = pocketById(s.pocketId);
      if (!cue || !ob || !pk) return;
      const g = potGeometry(cue, ob, pk, balls, SKILLS[k].sigma);
      if (!g) return;
      const p = Math.min(0.98, Math.max(0.02, g.make));
      ll += s.result === 'make' ? Math.log(p) : Math.log(1 - p);
      sumP += p; n++;
    });
    res[k] = { ll: ll, n: n, expected: n ? sumP / n : null };
  });
  let best = null;
  Object.keys(res).forEach(function (k) { if (res[k].n >= 10 && (!best || res[k].ll > res[best].ll)) best = k; });
  // reliability table: predicted buckets vs actual
  const bins = [[0, 0.3], [0.3, 0.5], [0.5, 0.7], [0.7, 0.85], [0.85, 1.01]].map(function (b) {
    const arr = shots.filter(function (s) { return typeof s.predicted === 'number' && s.predicted >= b[0] && s.predicted < b[1]; });
    const m = arr.filter(function (s) { return s.result === 'make'; }).length;
    return { label: Math.round(b[0] * 100) + '-' + Math.min(100, Math.round(b[1] * 100)) + '%', n: arr.length, actual: pctOf(m, arr.length),
      predicted: arr.length ? arr.reduce(function (a, s) { return a + s.predicted; }, 0) / arr.length : null };
  });
  return { bySkill: res, bestSkill: best, bins: bins };
}

function specFor(dim, key) {
  if (dim === 'cut') { const b = CUT_BUCKETS[Number(key)]; return { cut: [Math.max(3, b[0]), Math.min(75, b[1])] }; }
  if (dim === 'distance') { const b = DIST_BUCKETS[Number(key)]; return { dist: [Math.max(20, b[0]), Math.min(110, b[1])] }; }
  if (dim === 'pocket') return { pocketType: key };
  if (dim === 'spin') return { vert: key };
  if (dim === 'speed') return { speed: key };
  return {};
}

export function analyze(sessions, opts) {
  const o = opts || {};
  const shots = sessions.reduce(function (a, s) { return a.concat((s.shots || []).filter(function (x) { return x.confirmed !== false; })); }, []);
  const makes = shots.filter(function (s) { return s.result === 'make'; }).length;
  const pred = shots.filter(function (s) { return typeof s.predicted === 'number'; });
  const expected = pred.length ? pred.reduce(function (a, s) { return a + s.predicted; }, 0) / pred.length : null;
  const overall = pctOf(makes, shots.length);
  const dims = {};
  Object.keys(DIMENSIONS).forEach(function (k) { dims[k] = group(shots, DIMENSIONS[k].key, DIMENSIONS[k].labels); });
  const misses = shots.filter(function (s) { return s.result === 'miss'; });
  const reasons = Object.keys(MISS_REASONS).map(function (k) { const n = misses.filter(function (s) { return s.reason === k; }).length; return { key: k, label: MISS_REASONS[k], n: n, share: pctOf(n, misses.length) }; }).filter(function (r) { return r.n; });
  const pos = positionErrors(sessions);
  const errs = pos.map(function (p) { return p.err; }).sort(function (a, b) { return a - b; });
  const position = { n: errs.length, mean: errs.length ? errs.reduce(function (a, b) { return a + b; }, 0) / errs.length : null, median: errs.length ? errs[errs.length >> 1] : null, inZone: pctOf(errs.filter(function (e) { return e <= 6; }).length, errs.length) };
  const cal = calibrate(shots);

  // weaknesses: buckets where you fall furthest below what's expected (or below your own average), weighted by sample size
  const minN = o.minN || 4;
  const cands = [];
  Object.keys(dims).forEach(function (d) {
    dims[d].forEach(function (b) {
      if (b.n < minN) return;
      const ref = b.expected !== null ? b.expected : overall;
      const gap = ref - b.pct;
      if (gap <= 0.05) return;
      cands.push({ key: d + ':' + b.key, dim: d, score: gap * Math.sqrt(b.n), spec: specFor(d, b.key),
        title: DIMENSIONS[d].title + ': ' + b.label,
        text: 'You made ' + Math.round(b.pct * 100) + '% (' + b.makes + ' of ' + b.n + ') on ' + b.label.toLowerCase() + (d === 'pocket' ? '' : ' shots') +
          ', versus about ' + Math.round(ref * 100) + '% expected.' });
    });
  });
  const aim = reasons.filter(function (r) { return (r.key === 'overcut' || r.key === 'undercut') && r.n >= 3 && r.share >= 0.35; });
  aim.forEach(function (r) {
    cands.push({ key: 'reason:' + r.key, dim: 'reason', score: r.share * Math.sqrt(r.n) * 0.6, spec: { cut: [20, 50], focus: r.key },
      title: r.key === 'overcut' ? 'Overcutting' : 'Undercutting',
      text: r.n + ' of your ' + misses.length + ' misses were ' + r.label.toLowerCase() + 's. ' + (r.key === 'overcut' ? 'You hit the object ball too thin: aim a touch fuller and remember throw pushes it fuller still.' : 'You hit the object ball too full: aim a touch thinner, especially on soft cut shots where throw is biggest.') });
  });
  const scr = reasons.find(function (r) { return r.key === 'scratch'; });
  if (scr && scr.n >= 3) cands.push({ key: 'reason:scratch', dim: 'reason', score: scr.share * Math.sqrt(scr.n) * 0.5, spec: { position: true, vert: 'stun' }, title: 'Scratches', text: scr.n + ' scratches logged. Practice stun and draw to keep the cue ball off the pocket lines.' });
  if (position.n >= minN && position.mean > 9) {
    const worst = group(pos.map(function (p) { return { result: p.err <= 6 ? 'make' : 'miss', vert: p.vert }; }), function (s) { return s.vert; }, DIMENSIONS.spin.labels).sort(function (a, b) { return a.pct - b.pct; })[0];
    cands.push({ key: 'position', dim: 'position', score: Math.min(1.2, (position.mean - 6) / 12) * Math.sqrt(position.n), spec: { position: true, vert: worst ? worst.key : 'draw' },
      title: 'Cue-ball position', text: 'Your cue ball stopped on average ' + Math.round(position.mean) + '" from the planned spot (' + Math.round(position.inZone * 100) + '% within 6"). Worst with ' + (worst ? worst.label.toLowerCase() : 'draw') + '.' });
  }
  cands.sort(function (a, b) { return b.score - a.score; });
  const seen = {};
  const weaknesses = cands.filter(function (c) { if (seen[c.dim]) return false; seen[c.dim] = true; return true; }).slice(0, 3);
  return { n: shots.length, makes: makes, pct: overall, expected: expected, dims: dims, reasons: reasons, position: position, calibration: cal, weaknesses: weaknesses };
}
