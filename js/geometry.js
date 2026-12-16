// Pool Coach geometry: table model and pot math.
// Units are inches. Origin is the top-left corner of the playing surface, y grows downward.
// The table is drawn portrait (narrow side on top) so it fits an iPhone screen: x in [0, 50], y in [0, 100].
export const TABLE = { W: 50, L: 100 }; // 9-foot table playing surface
export const BALL_D = 2.25;
export const R = BALL_D / 2;
const S = Math.SQRT1_2;

const RAW_POCKETS = [
  { id: 'TL', name: 'top-left corner', type: 'corner', x: 0, y: 0, ax: S, ay: S },
  { id: 'TR', name: 'top-right corner', type: 'corner', x: 50, y: 0, ax: -S, ay: S },
  { id: 'LS', name: 'left side', type: 'side', x: 0, y: 50, ax: 1, ay: 0 },
  { id: 'RS', name: 'right side', type: 'side', x: 50, y: 50, ax: -1, ay: 0 },
  { id: 'BL', name: 'bottom-left corner', type: 'corner', x: 0, y: 100, ax: S, ay: -S },
  { id: 'BR', name: 'bottom-right corner', type: 'corner', x: 50, y: 100, ax: -S, ay: -S },
];
// Aim point sits a little behind the pocket mouth (deeper for side pockets).
export const POCKETS = RAW_POCKETS.map(function (p) {
  const back = p.type === 'corner' ? 0.6 : 0.9;
  return Object.assign({}, p, { tx: p.x - p.ax * back, ty: p.y - p.ay * back });
});
export function pocketById(id) { return POCKETS.find(function (p) { return p.id === id; }); }
export function pocketTarget(p) { return { x: p.tx, y: p.ty }; }

export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const cross = (a, b) => a.x * b.y - a.y * b.x;
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
export const deg = (r) => r * 180 / Math.PI;
export const rad = (d) => d * Math.PI / 180;
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Rotate in screen space (y down): positive degrees turn clockwise on screen.
export function rotate(v, d) { const c = Math.cos(rad(d)), s = Math.sin(rad(d)); return { x: v.x * c - v.y * s, y: v.x * s + v.y * c }; }

export function angleBetween(u, v) {
  const lu = len(u), lv = len(v);
  if (lu < 1e-9 || lv < 1e-9) return 0;
  return deg(Math.acos(clamp(dot(u, v) / (lu * lv), -1, 1)));
}

export function inBounds(p, tol) {
  const t = tol || 0;
  return p.x >= R - t && p.x <= TABLE.W - R + t && p.y >= R - t && p.y <= TABLE.L - R + t;
}
export function clampToTable(p) { return { x: clamp(p.x, R, TABLE.W - R), y: clamp(p.y, R, TABLE.L - R) }; }

// Ghost ball: where the cue ball's center must be at contact to send the object ball at the target.
export function ghostBall(ob, target) {
  const d = norm(sub(target, ob));
  return { x: ob.x - d.x * BALL_D, y: ob.y - d.y * BALL_D };
}

export function cutAngle(cue, ob, target) {
  const g = ghostBall(ob, target);
  return angleBetween(sub(g, cue), sub(target, ob));
}

export function segPointDist(a, b, p) {
  const ab = sub(b, a), l2 = dot(ab, ab);
  const t = l2 < 1e-12 ? 0 : clamp(dot(sub(p, a), ab) / l2, 0, 1);
  return dist(p, add(a, mul(ab, t)));
}

// Balls whose centers come within clearance of the segment a->b (a moving ball of radius R hits them).
export function pathBlockers(a, b, balls, ignoreIds, clearance) {
  const c = clearance === undefined ? BALL_D - 0.02 : clearance;
  const ign = ignoreIds || [];
  return balls.filter(function (q) { return ign.indexOf(q.id) < 0 && segPointDist(a, b, q) < c; }).map(function (q) { return q.id; });
}

// Angle (deg) between the pocket's opening axis and the object ball's approach line.
export function approachAngle(pocket, ob) {
  return angleBetween({ x: pocket.ax, y: pocket.ay }, sub(ob, pocketTarget(pocket)));
}

// Half-width (inches) of the window the object ball's center can be off-line and still drop.
// Corner pockets stay forgiving until shots run along the rail; side pockets close fast with angle.
export function pocketHalfWindow(pocket, theta) {
  if (pocket.type === 'corner') {
    if (theta >= 58) return 0;
    return Math.max(0.2, 1.35 * (1 - 0.5 * Math.pow(theta / 45, 2)));
  }
  if (theta >= 65) return 0;
  return 1.7 * Math.pow(1 - Math.pow(theta / 65, 2), 0.7);
}

export function erf(x) {
  const s = x < 0 ? -1 : 1; x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}

// Make probability from error propagation:
// an aim error d (deg) on the cue line moves the ghost sideways by dCG*d, which turns the object ball by
// d*(1 + dCG / (2R cos(cut))). The shot drops if that turn stays inside the pocket window seen from the object ball.
// Aim error is Gaussian with sigma that grows with cut angle (thin cuts are harder to judge).
export function makeProbability(o) {
  if (o.cutDeg >= 85 || o.halfWindow <= 0) return 0;
  const alphaOb = deg(Math.atan(o.halfWindow / Math.max(o.dOP, 1)));
  const cosC = Math.cos(rad(o.cutDeg));
  const allowed = alphaOb / (1 + o.dCG / (BALL_D * cosC));
  const sigma = o.sigmaDeg * (1 + 0.8 * Math.sin(rad(o.cutDeg)));
  return Math.min(0.99, erf(allowed / (sigma * Math.SQRT2)));
}
