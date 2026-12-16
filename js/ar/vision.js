// Lightweight table and ball detection on a small RGBA frame ({width, height, data}).
// Table: the cloth hue (cushion tops are the same cloth) is masked, the largest blob is taken, its outer edge is
// split into 4 sides, each side gets a least-squares line (skipping pocket cut-outs), and the corners are the line
// intersections. Side pockets leave a notch in the long sides, which tells us the table's orientation.
// Balls: non-cloth blobs inside the playing surface whose size matches a ball at that spot.
import { TABLE, R, POCKETS } from '../geometry.js';
import { solveHomography, applyH, invertH, pixelsPerInch } from './homography.js';

export const CUSHION = 2; // inches from playing surface edge to the outer edge of the cloth-covered cushion

export function rgb2hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return { h: h, s: mx === 0 ? 0 : d / mx, v: mx };
}
const hueDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

export function downscale(img, f) {
  const w = Math.floor(img.width / f), h = Math.floor(img.height / f);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) { const k = ((y * f + j) * img.width + (x * f + i)) * 4; r += img.data[k]; g += img.data[k + 1]; b += img.data[k + 2]; }
    const o = (y * w + x) * 4, n = f * f;
    data[o] = r / n; data[o + 1] = g / n; data[o + 2] = b / n; data[o + 3] = 255;
  }
  return { width: w, height: h, data: data };
}

function hsvImage(img) {
  const n = img.width * img.height;
  const H = new Float32Array(n), S = new Float32Array(n), V = new Float32Array(n);
  for (let i = 0; i < n; i++) { const c = rgb2hsv(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]); H[i] = c.h; S[i] = c.s; V[i] = c.v; }
  return { H: H, S: S, V: V, w: img.width, h: img.height };
}

export function clothReference(hsv, seed) {
  const w = hsv.w, h = hsv.h;
  const cx = seed ? Math.round(seed.x) : w >> 1, cy = seed ? Math.round(seed.y) : h >> 1;
  const rad = Math.max(3, Math.round(Math.min(w, h) * 0.08));
  const hs = [], vs = [];
  for (let y = Math.max(0, cy - rad); y < Math.min(h, cy + rad); y++) for (let x = Math.max(0, cx - rad); x < Math.min(w, cx + rad); x++) {
    const i = y * w + x;
    if (hsv.S[i] > 0.25 && hsv.V[i] > 0.15) { hs.push(hsv.H[i]); vs.push(hsv.V[i]); }
  }
  if (hs.length < 5) return null;
  hs.sort(function (a, b) { return a - b; }); vs.sort(function (a, b) { return a - b; });
  return { h: hs[hs.length >> 1], v: vs[vs.length >> 1] };
}

function isCloth(hsv, i, ref, tight) {
  return hueDiff(hsv.H[i], ref.h) < (tight ? 18 : 22) && hsv.S[i] > 0.2 && hsv.V[i] > ref.v * (tight ? 0.4 : 0.3);
}

function flood(w, h, start, pass) {
  const out = new Uint8Array(w * h);
  const stack = [start];
  out[start] = 1;
  while (stack.length) {
    const i = stack.pop();
    const x = i % w, y = (i - x) / w;
    const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (let k = 0; k < 4; k++) { const j = nb[k]; if (j >= 0 && !out[j] && pass(j)) { out[j] = 1; stack.push(j); } }
  }
  return out;
}

function fitLine(pts) {
  let mx = 0, my = 0;
  pts.forEach(function (p) { mx += p.x; my += p.y; });
  mx /= pts.length; my /= pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  pts.forEach(function (p) { const dx = p.x - mx, dy = p.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; });
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { p: { x: mx, y: my }, d: { x: Math.cos(ang), y: Math.sin(ang) } };
}
function lineDist(L, q) { return Math.abs((q.x - L.p.x) * L.d.y - (q.y - L.p.y) * L.d.x); }
function intersect(L1, L2) {
  const den = L1.d.x * L2.d.y - L1.d.y * L2.d.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((L2.p.x - L1.p.x) * L2.d.y - (L2.p.y - L1.p.y) * L2.d.x) / den;
  return { x: L1.p.x + L1.d.x * t, y: L1.p.y + L1.d.y * t };
}

// Returns { corners: [4 image points of the cushion's outer edge, in table order TL, TR, BR, BL], ref, longPair }
export function detectTable(img, opts) {
  const o = opts || {};
  const hsv = hsvImage(img);
  const w = hsv.w, h = hsv.h;
  const ref = clothReference(hsv, o.seed);
  if (!ref) return { error: 'No cloth color found at the center of the frame.' };
  let start = -1, bestD = Infinity;
  const sx = o.seed ? o.seed.x : w / 2, sy = o.seed ? o.seed.y : h / 2;
  for (let i = 0; i < w * h; i++) { if (!isCloth(hsv, i, ref)) continue; const x = i % w, y = (i - x) / w; const d = (x - sx) * (x - sx) + (y - sy) * (y - sy); if (d < bestD) { bestD = d; start = i; } }
  if (start < 0) return { error: 'No cloth found.' };
  const comp = flood(w, h, start, function (j) { return isCloth(hsv, j, ref); });
  let area = 0; for (let i = 0; i < comp.length; i++) area += comp[i];
  if (area < w * h * 0.05) return { error: 'Table too small in the frame.' };
  // outside = non-table pixels reachable from the border (so holes from balls are not edges)
  const outside = new Uint8Array(w * h);
  const stack = [];
  for (let x = 0; x < w; x++) { [x, (h - 1) * w + x].forEach(function (i) { if (!comp[i] && !outside[i]) { outside[i] = 1; stack.push(i); } }); }
  for (let y = 0; y < h; y++) { [y * w, y * w + w - 1].forEach(function (i) { if (!comp[i] && !outside[i]) { outside[i] = 1; stack.push(i); } }); }
  while (stack.length) {
    const i = stack.pop(); const x = i % w, y = (i - x) / w;
    [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1].forEach(function (j) { if (j >= 0 && !comp[j] && !outside[j]) { outside[j] = 1; stack.push(j); } });
  }
  const edge = [];
  for (let i = 0; i < w * h; i++) {
    if (!comp[i]) continue;
    const x = i % w, y = (i - x) / w;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || outside[i - 1] || outside[i + 1] || outside[i - w] || outside[i + w]) edge.push({ x: x + 0.5, y: y + 0.5 });
  }
  // rough corners from extremes
  let tl = edge[0], tr = edge[0], br = edge[0], bl = edge[0];
  edge.forEach(function (p) {
    if (p.x + p.y < tl.x + tl.y) tl = p;
    if (p.x + p.y > br.x + br.y) br = p;
    if (p.x - p.y > tr.x - tr.y) tr = p;
    if (p.x - p.y < bl.x - bl.y) bl = p;
  });
  const rough = [tl, tr, br, bl];
  const lines = [];
  for (let s = 0; s < 4; s++) {
    const a = rough[s], b = rough[(s + 1) % 4];
    const ab = { x: b.x - a.x, y: b.y - a.y }, L2 = ab.x * ab.x + ab.y * ab.y, Ls = Math.sqrt(L2);
    let pts = edge.filter(function (p) {
      const t = ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / L2;
      if (t < 0.12 || t > 0.88 || (t > 0.42 && t < 0.58)) return false;
      return Math.abs((p.x - a.x) * ab.y - (p.y - a.y) * ab.x) / Ls < Ls * 0.06 + 2;
    });
    if (pts.length < 6) return { error: 'Could not find all four table edges.' };
    let L = fitLine(pts);
    pts = pts.filter(function (p) { return lineDist(L, p) < 1.5; });
    if (pts.length >= 6) L = fitLine(pts);
    lines.push({ L: L, a: a, b: b });
  }
  const corners = [];
  for (let s = 0; s < 4; s++) { const c = intersect(lines[(s + 3) % 4].L, lines[s].L); if (!c) return { error: 'Table edges are parallel.' }; corners.push(c); }
  // side-pocket notch depth at the middle of each side tells long from short sides
  const notch = [0, 1, 2, 3].map(function (s) {
    const a = corners[s], b = corners[(s + 1) % 4];
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const c = { x: (corners[0].x + corners[2].x) / 2, y: (corners[0].y + corners[2].y) / 2 };
    const dl = Math.hypot(c.x - m.x, c.y - m.y), ux = (c.x - m.x) / dl, uy = (c.y - m.y) / dl;
    let depth = 0;
    for (let k = 1; k < dl * 0.25; k++) {
      const x = Math.round(m.x + ux * k), y = Math.round(m.y + uy * k);
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      if (comp[y * w + x]) break;
      depth = k;
    }
    return depth;
  });
  const lenOf = function (s) { const a = corners[s], b = corners[(s + 1) % 4]; return Math.hypot(a.x - b.x, a.y - b.y); };
  let longPair = (notch[1] + notch[3]) > (notch[0] + notch[2]) ? 1 : (notch[1] + notch[3]) < (notch[0] + notch[2]) ? 0 : (lenOf(1) + lenOf(3) >= lenOf(0) + lenOf(2) ? 1 : 0);
  // Table model is portrait: sides TL->TR and BR->BL are short. If image sides 0/2 are the long ones, rotate by one.
  const ordered = longPair === 1 ? corners : [corners[1], corners[2], corners[3], corners[0]];
  return { corners: ordered, ref: ref, notch: notch, longPair: longPair, edgeCount: edge.length };
}

// Table coordinates (inches) of the cushion outer corners, matching detectTable's corner order.
export const CUSHION_CORNERS = [{ x: -CUSHION, y: -CUSHION }, { x: TABLE.W + CUSHION, y: -CUSHION }, { x: TABLE.W + CUSHION, y: TABLE.L + CUSHION }, { x: -CUSHION, y: TABLE.L + CUSHION }];
// Corner-pocket centers, for tap calibration.
export const POCKET_CORNERS = [{ x: 0, y: 0 }, { x: TABLE.W, y: 0 }, { x: TABLE.W, y: TABLE.L }, { x: 0, y: TABLE.L }];

export function homographyFrom(imageCorners, tableCorners) {
  const H = solveHomography(tableCorners, imageCorners);
  if (!H) return null;
  const Hinv = invertH(H);
  return Hinv ? { H: H, Hinv: Hinv } : null;
}

const PALETTE = [
  { id: 1, h: 50 }, { id: 2, h: 225 }, { id: 3, h: 2 }, { id: 4, h: 280 }, { id: 5, h: 25 }, { id: 6, h: 145 },
];

// Returns balls [{id, x, y, px, py, area, kind}] in table coordinates. Ball ids are a best guess from color.
export function detectBalls(img, cal, ref) {
  const hsv = hsvImage(img);
  const w = hsv.w, h = hsv.h;
  const roi = new Uint8Array(w * h), fg = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = applyH(cal.Hinv, { x: x + 0.5, y: y + 0.5 });
    if (t.x > 0.6 && t.x < TABLE.W - 0.6 && t.y > 0.6 && t.y < TABLE.L - 0.6) {
      const i = y * w + x;
      roi[i] = 1;
      if (!isCloth(hsv, i, ref, true)) fg[i] = 1;
    }
  }
  const seen = new Uint8Array(w * h);
  const blobs = [];
  for (let i = 0; i < w * h; i++) {
    if (!fg[i] || seen[i]) continue;
    const comp = [];
    const st = [i]; seen[i] = 1;
    while (st.length) {
      const k = st.pop(); comp.push(k);
      const x = k % w, y = (k - x) / w;
      [x > 0 ? k - 1 : -1, x < w - 1 ? k + 1 : -1, y > 0 ? k - w : -1, y < h - 1 ? k + w : -1].forEach(function (j) { if (j >= 0 && fg[j] && !seen[j]) { seen[j] = 1; st.push(j); } });
    }
    let sx = 0, sy = 0, sh = 0, ss = 0, sv = 0, white = 0, dark = 0, hx = 0, hy = 0, colored = 0;
    comp.forEach(function (k) {
      const x = k % w, y = (k - x) / w;
      sx += x + 0.5; sy += y + 0.5; ss += hsv.S[k]; sv += hsv.V[k];
      if (hsv.S[k] < 0.25 && hsv.V[k] > 0.65) white++;
      else if (hsv.V[k] < 0.22) dark++;
      else { colored++; hx += Math.cos(hsv.H[k] * Math.PI / 180); hy += Math.sin(hsv.H[k] * Math.PI / 180); }
    });
    const n = comp.length;
    const c = { x: sx / n, y: sy / n };
    const t = applyH(cal.Hinv, c);
    const ppi = pixelsPerInch(cal.H, t);
    const expected = Math.PI * Math.pow(R * ppi, 2);
    if (n < expected * 0.3 || n > expected * 3.2) continue;
    if (POCKETS.some(function (pk) { return Math.hypot(pk.x - t.x, pk.y - t.y) < 3.4; })) continue; // pocket openings, not balls
    let hue = Math.atan2(hy, hx) * 180 / Math.PI; if (hue < 0) hue += 360;
    blobs.push({ x: t.x, y: t.y, px: c.x, py: c.y, area: n, expected: expected, white: white / n, dark: dark / n, colored: colored / n, hue: hue, v: sv / n, s: ss / n, merged: n > expected * 1.7 });
  }
  return classify(blobs);
}

export function classify(blobs) {
  const used = {};
  const out = [];
  // cue ball: the whitest blob
  let cue = null;
  blobs.forEach(function (b) { if (b.white > 0.55 && (!cue || b.white > cue.white)) cue = b; });
  if (cue) { used[0] = true; out.push(Object.assign({ id: 0, kind: 'cue' }, cue)); }
  blobs.forEach(function (b) {
    if (b === cue) return;
    let id;
    if (b.dark > 0.4) id = 8;
    else {
      let best = PALETTE[0], bd = 999;
      PALETTE.forEach(function (p) { const d = hueDiff(b.hue, p.h); if (d < bd) { bd = d; best = p; } });
      id = best.id;
      if (id === 3 && b.v < 0.45) id = 7; // maroon vs red
      if (b.white > 0.22) id += 8; // stripes show a lot of white
    }
    if (used[id]) {
      const alt = id === 8 ? null : (id > 8 ? id - 8 : id + 8);
      if (alt && !used[alt]) id = alt;
      else { id = null; for (let k = 1; k <= 15; k++) if (k !== 8 && !used[k]) { id = k; break; } }
    }
    if (id === null) return;
    used[id] = true;
    out.push(Object.assign({ id: id, kind: id === 8 ? 'eight' : id > 8 ? 'stripe' : 'solid' }, b));
  });
  return out;
}
