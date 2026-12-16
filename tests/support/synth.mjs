// Renders a synthetic camera frame of a pool table in perspective, for detection tests and the sample image.
import { TABLE, R, POCKETS } from '../../js/geometry.js';
import { solveHomography, applyH, invertH } from '../../js/ar/homography.js';
import { CUSHION_CORNERS } from '../../js/ar/vision.js';
import { ballInfo } from '../../js/rules.js';

export const DEFAULT_VIEW = { width: 480, height: 640, corners: [{ x: 132, y: 118 }, { x: 348, y: 118 }, { x: 452, y: 590 }, { x: 28, y: 590 }] };
export const DEFAULT_BALLS = [
  { id: 0, x: 22, y: 72 }, { id: 1, x: 34, y: 38 }, { id: 2, x: 12, y: 24 }, { id: 3, x: 40, y: 82 },
  { id: 9, x: 17, y: 52 }, { id: 8, x: 30, y: 14 }, { id: 5, x: 8, y: 88 },
];

function hex(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }

export function renderTable(view, balls, seed) {
  const v = view || DEFAULT_VIEW;
  const H = solveHomography(CUSHION_CORNERS, v.corners);
  const Hinv = invertH(H);
  const w = v.width, h = v.height;
  const data = new Uint8ClampedArray(w * h * 4);
  let s = seed || 7;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const bl = (balls || DEFAULT_BALLS).map((b) => ({ b, info: ballInfo(b.id) }));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = applyH(Hinv, { x: x + 0.5, y: y + 0.5 });
    let col = [58, 50, 46];
    if (t.x > -6 && t.x < TABLE.W + 6 && t.y > -6 && t.y < TABLE.L + 6) col = [112, 70, 36];
    if (t.x > -2 && t.x < TABLE.W + 2 && t.y > -2 && t.y < TABLE.L + 2) col = [22, 104, 64];
    if (t.x >= 0 && t.x <= TABLE.W && t.y >= 0 && t.y <= TABLE.L) { const g = 1 - 0.12 * Math.abs(t.y - 50) / 50; col = [26 * g, 126 * g, 78 * g]; }
    for (const pk of POCKETS) { if (Math.hypot(t.x - pk.x, t.y - pk.y) < (pk.type === 'corner' ? 2.6 : 2.4)) col = [12, 12, 12]; }
    for (const { b, info } of bl) {
      const dx = t.x - b.x, dy = t.y - b.y, d = Math.hypot(dx, dy);
      if (d < R) {
        let c = hex(info.color);
        if (info.stripe && Math.abs(dy) > 0.5) c = [240, 240, 232];
        if (b.id !== 0 && d < 0.42) c = [245, 245, 240];
        const shade = 1 - 0.25 * (d / R);
        col = [c[0] * shade, c[1] * shade, c[2] * shade];
      }
    }
    const n = (rnd() - 0.5) * 10;
    const o = (y * w + x) * 4;
    data[o] = col[0] + n; data[o + 1] = col[1] + n; data[o + 2] = col[2] + n; data[o + 3] = 255;
  }
  return { width: w, height: h, data, H, Hinv };
}
