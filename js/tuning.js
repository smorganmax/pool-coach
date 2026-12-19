// Table tuning: start-of-session no-English rail shots -> rebound offset that biases every rail rebound in the app.
// A calibration shot is { start, contact, end } in table inches (cue-ball centre positions), optionally { rail }.
// Angles are measured from the rail normal: 0 deg = straight back off the rail, 90 deg = along the rail.
// offset > 0: the ball leaves at a bigger angle than predicted = travels farther along the rail = "playing long".
// offset < 0: it comes off steeper than predicted = "playing short".
import { TABLE, R, deg, rad, clamp } from './geometry.js';

export const TUNING_KEY = 'poolcoach.tuning.v1';
export const MAX_OFFSET = 8;        // deg; bigger than this is a bad tap, not a real table
export const NEUTRAL_BAND = 0.5;    // deg; within this the table is called neutral
export const OUTLIER_DEG = 3;       // shots this far from the median are dropped (when 3+ shots)
export const MAX_SHOTS = 8;

export const RAILS = {
  L: { name: 'left rail', axis: 'x', n: { x: 1, y: 0 }, line: R },
  R: { name: 'right rail', axis: 'x', n: { x: -1, y: 0 }, line: TABLE.W - R },
  T: { name: 'top rail', axis: 'y', n: { x: 0, y: 1 }, line: R },
  B: { name: 'bottom rail', axis: 'y', n: { x: 0, y: -1 }, line: TABLE.L - R },
};

export function nearestRail(p) {
  const d = { L: Math.abs(p.x - R), R: Math.abs(TABLE.W - R - p.x), T: Math.abs(p.y - R), B: Math.abs(TABLE.L - R - p.y) };
  return Object.keys(d).sort(function (a, b) { return d[a] - d[b]; })[0];
}

function comps(v, rail) {
  const r = RAILS[rail];
  const n = v.x * r.n.x + v.y * r.n.y;            // along inward normal
  const t = r.axis === 'x' ? v.y : v.x;           // along the rail
  return { n: n, t: t };
}

// Predicted no-English rebound direction for an incoming direction (the engine model: mirror the normal component).
export function predictRebound(dIn, rail) {
  return RAILS[rail].axis === 'x' ? { x: -dIn.x, y: dIn.y } : { x: dIn.x, y: -dIn.y };
}

// Analyse one calibration shot. Returns angles in degrees, or { error }.
export function analyzeShot(shot) {
  if (!shot || !shot.start || !shot.contact || !shot.end) return { error: 'Need start, rail contact and rebound point.' };
  const rail = shot.rail || nearestRail(shot.contact);
  const dIn = { x: shot.contact.x - shot.start.x, y: shot.contact.y - shot.start.y };
  const dOut = { x: shot.end.x - shot.contact.x, y: shot.end.y - shot.contact.y };
  const li = Math.hypot(dIn.x, dIn.y), lo = Math.hypot(dOut.x, dOut.y);
  if (li < 4) return { error: 'Start point is too close to the rail contact.', rail: rail };
  if (lo < 3) return { error: 'Rebound point is too close to the rail contact.', rail: rail };
  const i = comps(dIn, rail), o = comps(dOut, rail);
  if (-i.n / li < 0.08) return { error: 'The ball was not moving into that rail.', rail: rail };
  if (o.n / lo < 0.03) return { error: 'The rebound point is not on the table side of the rail.', rail: rail };
  const inDeg = deg(Math.atan2(Math.abs(i.t), -i.n));
  const predDeg = inDeg; // no-English: angle out = angle in
  const actDeg = deg(Math.atan2(Math.abs(o.t), o.n));
  return { rail: rail, railName: RAILS[rail].name, inDeg: inDeg, predDeg: predDeg, actDeg: actDeg, offset: actDeg - predDeg,
    ratio: Math.abs(i.t) > 0.5 ? Math.abs(o.t / o.n) / Math.abs(i.t / i.n) : null, start: shot.start, contact: shot.contact, end: shot.end };
}

function median(a) { const s = a.slice().sort(function (x, y) { return x - y; }); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

export function tuningLabel(off, n) {
  if (!n) return 'Not tuned';
  if (Math.abs(off) < NEUTRAL_BAND) return 'Playing neutral';
  return 'Playing ' + Math.abs(off).toFixed(1) + '\u00b0 ' + (off < 0 ? 'short' : 'long');
}

// Combine calibration shots: median, drop outliers (> OUTLIER_DEG from the median when 3+ shots), average the rest, clamp.
export function computeTuning(shots) {
  const all = (shots || []).map(analyzeShot);
  const good = all.filter(function (a) { return !a.error; });
  const res = { shots: all, used: [], dropped: all.filter(function (a) { return a.error; }), offsetDeg: 0, ratio: null, n: 0, label: 'Not tuned', clamped: false };
  if (!good.length) return res;
  let keep = good;
  if (good.length >= 3) {
    const med = median(good.map(function (a) { return a.offset; }));
    keep = good.filter(function (a) { return Math.abs(a.offset - med) <= OUTLIER_DEG; });
    good.forEach(function (a) { if (keep.indexOf(a) < 0) res.dropped.push(Object.assign({ outlier: true }, a)); });
  }
  let off = keep.reduce(function (s, a) { return s + a.offset; }, 0) / keep.length;
  if (Math.abs(off) > MAX_OFFSET) { off = clamp(off, -MAX_OFFSET, MAX_OFFSET); res.clamped = true; }
  const ratios = keep.filter(function (a) { return a.ratio !== null; }).map(function (a) { return a.ratio; });
  res.used = keep; res.n = keep.length; res.offsetDeg = Math.round(off * 100) / 100;
  res.ratio = ratios.length ? Math.round(ratios.reduce(function (s, x) { return s + x; }, 0) / ratios.length * 1000) / 1000 : null;
  res.label = tuningLabel(res.offsetDeg, res.n);
  return res;
}

// Rotate a rebound direction (leaving the rail) by offsetDeg away from (+) or toward (-) the rail normal.
export function biasReboundDir(d, wall, offsetDeg) {
  if (!offsetDeg) return d;
  const nx = wall === 'x' ? d.x : 0, ny = wall === 'y' ? d.y : 0;
  const tx = wall === 'x' ? 0 : d.x, ty = wall === 'x' ? d.y : 0;
  const nn = Math.hypot(nx, ny), tt = Math.hypot(tx, ty);
  if (tt < 1e-6) return d; // straight in: no side to bias toward
  let a = Math.atan2(tt, nn) + rad(offsetDeg);
  a = clamp(a, rad(2), rad(88));
  const k = Math.hypot(d.x, d.y);
  const cn = Math.cos(a) * k / (nn || 1), ct = Math.sin(a) * k / tt;
  return { x: nx * cn + tx * ct, y: ny * cn + ty * ct };
}

// ---------- active tuning state (module-level so physics can read it without plumbing) ----------
let active = { offsetDeg: 0, label: 'Not tuned', n: 0, savedAt: null, shots: [], tableLabel: null };
const listeners = [];

function storage() { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; } }

export function loadTuning() {
  const ls = storage();
  let j = null;
  try { j = ls && JSON.parse(ls.getItem(TUNING_KEY)); } catch (e) { j = null; }
  if (j && typeof j.offsetDeg === 'number' && isFinite(j.offsetDeg)) {
    active = Object.assign({ shots: [], tableLabel: null }, j, { offsetDeg: clamp(j.offsetDeg, -MAX_OFFSET, MAX_OFFSET) });
  } else active = { offsetDeg: 0, label: 'Not tuned', n: 0, savedAt: null, shots: [], tableLabel: null };
  return active;
}
export function getTuning() { return active; }
export function getOffsetDeg() { return active.offsetDeg || 0; }
export function isTuned() { return !!active.savedAt && active.n > 0; }

export function saveTuning(shots, tableLabel) {
  const c = computeTuning(shots);
  if (!c.n) return null;
  active = { offsetDeg: c.offsetDeg, ratio: c.ratio, label: c.label, n: c.n, clamped: c.clamped,
    shots: c.used.map(function (a) { return { start: a.start, contact: a.contact, end: a.end, rail: a.rail, offset: Math.round(a.offset * 100) / 100 }; }),
    savedAt: new Date().toISOString(), tableLabel: tableLabel || null };
  const ls = storage();
  try { if (ls) ls.setItem(TUNING_KEY, JSON.stringify(active)); } catch (e) { /* private mode */ }
  listeners.forEach(function (f) { f(active); });
  return active;
}

export function resetTuning() {
  active = { offsetDeg: 0, label: 'Not tuned', n: 0, savedAt: null, shots: [], tableLabel: null };
  const ls = storage();
  try { if (ls) ls.removeItem(TUNING_KEY); } catch (e) { /* ignore */ }
  listeners.forEach(function (f) { f(active); });
  return active;
}

export function onTuningChange(f) { listeners.push(f); }
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('storage', function (e) { if (e.key === TUNING_KEY || e.key === null) { loadTuning(); listeners.forEach(function (f) { f(active); }); } });
}
loadTuning();

// Find a no-English rail-shot calibration from a tracked cue-ball path (table inches), for camera auto-capture.
// points: positions in time order. Returns { start, contact, end, rail } or null if the path has no clear single rail hit.
export function railShotFromPath(points) {
  if (!points || points.length < 3) return null;
  let best = -1, bestD = Infinity, rail = null;
  for (let i = 1; i < points.length - 1; i++) {
    const r = nearestRail(points[i]);
    const d = RAILS[r].axis === 'x' ? Math.abs(points[i].x - RAILS[r].line) : Math.abs(points[i].y - RAILS[r].line);
    if (d < bestD) { bestD = d; best = i; rail = r; }
  }
  if (best < 0 || bestD > 3.5) return null;
  const start = points[0], end = points[points.length - 1];
  const c = points[best];
  const contact = RAILS[rail].axis === 'x' ? { x: RAILS[rail].line, y: c.y } : { x: c.x, y: RAILS[rail].line };
  const shot = { start: { x: start.x, y: start.y }, contact: contact, end: { x: end.x, y: end.y }, rail: rail };
  return analyzeShot(shot).error ? null : shot;
}
