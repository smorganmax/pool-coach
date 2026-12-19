// Headless smoke test for table tuning: Tune rails on glasses-ar.html?src=sample (tap-to-mark), save, check AR rebounds shift,
// index.html badge + recommendation change, glasses.html label, reset. Usage: node tools/smoke-tuning.mjs [baseUrl] [shotDir]
import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';
import { serve } from './serve.mjs';

const shotDir = process.argv[3] || '/workspace/pool-coach-shots/tuning';
await mkdir(shotDir, { recursive: true });
let server = null, base = process.argv[2];
if (!base) { server = await serve(8773); base = 'http://localhost:8773/'; }
const failures = [];
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures.push(msg); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
async function open(url, vp) {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.setViewport({ width: vp[0], height: vp[1], deviceScaleFactor: 1 });
  await p.goto(url, { waitUntil: 'networkidle0' });
  return { p, errors };
}

const TO_CLIENT = [
  'window.__toClient = function (pt) {',
  '  const S = window.__poolAR.S, view = document.getElementById("view");',
  '  const H = S.cal.H; const w = H[6] * pt.x + H[7] * pt.y + H[8];',
  '  const sx = (H[0] * pt.x + H[1] * pt.y + H[2]) / w, sy = (H[3] * pt.x + H[4] * pt.y + H[5]) / w;',
  '  const r = view.getBoundingClientRect();',
  '  const dpr = view.width / r.width;',
  '  const bar = document.getElementById("bar"), tb = document.getElementById("tuneBar");',
  '  const vis = tb && !tb.hidden ? tb : bar;',
  '  const barPx = (vis.hidden || S.viewMode === 2) ? 0 : vis.offsetHeight * dpr;',
  '  const bw = view.width, bh = Math.max(50, view.height - barPx);',
  '  const sc = Math.min(bw / S.sw, bh / S.sh);',
  '  const ox = (bw - S.sw * sc) / 2, oy = (bh - S.sh * sc) / 2;',
  '  return { x: r.left + (sx * sc + ox) / dpr, y: r.top + (sy * sc + oy) / dpr };',
  '};'].join('\n');

function shot(rail, start, along, travel, delta) {
  const R = 1.125;
  const contact = rail === 'L' ? { x: R, y: along } : rail === 'R' ? { x: 48.875, y: along } : { x: along, y: R };
  const dIn = { x: contact.x - start.x, y: contact.y - start.y };
  const pr = rail === 'T' ? { x: dIn.x, y: -dIn.y } : { x: -dIn.x, y: dIn.y };
  const n = rail === 'L' ? { x: 1, y: 0 } : rail === 'R' ? { x: -1, y: 0 } : { x: 0, y: 1 };
  const pn = pr.x * n.x + pr.y * n.y;
  const t = rail === 'T' ? { x: Math.sign(pr.x) || 1, y: 0 } : { x: 0, y: Math.sign(pr.y) || 1 };
  const a = Math.atan2(rail === 'T' ? Math.abs(pr.x) : Math.abs(pr.y), pn) + delta * Math.PI / 180;
  const dir = { x: n.x * Math.cos(a) + t.x * Math.sin(a), y: n.y * Math.cos(a) + t.y * Math.sin(a) };
  return [start, contact, { x: contact.x + dir.x * travel, y: contact.y + dir.y * travel }];
}

const ar = await open(base + 'glasses-ar.html?src=sample', [600, 600]);
const p = ar.p;
await p.evaluate(() => localStorage.removeItem('poolcoach.tuning.v1'));
await p.reload({ waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__poolAR && window.__poolAR.S.shot, { timeout: 20000 });
await p.evaluate(TO_CLIENT);
await wait(300);
const arPath = () => p.evaluate(() => { const s = window.__poolAR.S.shot; return JSON.stringify([s && s.cue && s.cue.points, s && s.ob && s.ob.points, (window.__poolAR.S.previews || []).map((x) => x.result && x.result.cue && x.result.cue.points)]); });
const neutralPaths = await arPath();
check(await p.$('#bTune') !== null, 'AR: Tune rails button sits next to Calibrate');
await p.screenshot({ path: shotDir + '/ar-before-tuning.png' });

await p.click('#bTune');
await wait(300);
check(/Tune rails: shot 1/.test(await p.$eval('#status', (e) => e.textContent)), 'AR: Tune rails opens the guided flow');

const shots = [shot('L', { x: 30, y: 75 }, 40, 30, -3.0), shot('R', { x: 20, y: 80 }, 45, 30, -2.6), shot('T', { x: 12, y: 45 }, 32, 28, -3.2)];
for (let i = 0; i < shots.length; i++) {
  for (const pt of shots[i]) { const c = await p.evaluate((q) => window.__toClient(q), pt); await p.mouse.click(c.x, c.y); await wait(150); }
  if (i === 0) await p.screenshot({ path: shotDir + '/ar-tune-first-shot.png' });
}
const tu = await p.evaluate(() => window.__tune.shots.map((s) => s.how));
check(tu.length === 3, 'AR: 3 tap-marked rail shots recorded (' + tu.join(',') + ')');
await p.screenshot({ path: shotDir + '/ar-tune-three-shots.png' });
const status = await p.$eval('#status', (e) => e.textContent);
await p.click('#tSave');
await wait(400);
const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('poolcoach.tuning.v1')));
check(saved && saved.offsetDeg < -2 && saved.offsetDeg > -4 && /short/.test(saved.label), 'AR: saved tuning ' + (saved && saved.label) + ' | ' + status);
const badge = await p.$eval('#tuneBadge', (e) => (e.hidden ? '' : e.textContent));
check(/short/.test(badge), 'AR: tuning badge shows "' + badge + '"');
const tunedPaths = await arPath();
check(tunedPaths !== neutralPaths, 'AR: saved tuning shifts the overlay ball paths off the rails');
await p.screenshot({ path: shotDir + '/ar-after-tuning.png' });
check(ar.errors.length === 0, 'AR: no JS errors ' + JSON.stringify(ar.errors));

const home = await open(base + 'index.html', [390, 844]);
await home.p.waitForFunction(() => window.__poolCoach && window.__poolCoach.rec, { timeout: 15000 });
await wait(800);
const hb = await home.p.$eval('#tuneBadge', (e) => (e.hidden ? '' : e.textContent));
check(/short/.test(hb), 'index: tuning badge shown "' + hb + '"');
await home.p.screenshot({ path: shotDir + '/index-tuning-badge.png' });

await p.bringToFront();
const gl = await open(base + 'glasses.html', [600, 600]);
await gl.p.evaluate(() => { const b = document.getElementById('bDemo'); if (b) b.click(); });
await wait(1500);
const glTxt = await gl.p.$eval('#stage', (e) => e.innerText);
check(/RAILS: PLAYING/.test(glTxt), 'glasses: shows the tuning label');
await gl.p.screenshot({ path: shotDir + '/glasses-tuning-label.png' });
check(gl.errors.length === 0, 'glasses: no JS errors ' + JSON.stringify(gl.errors));

async function recsFor(layouts) {
  const out = [];
  for (const balls of layouts) {
    await home.p.evaluate((b) => { const d = JSON.parse(localStorage.getItem('poolcoach.v1')) || { settings: { game: '9', group: 'open', skill: 'intermediate' }, layout: {}, sessions: [] }; d.layout.balls = b; localStorage.setItem('poolcoach.v1', JSON.stringify(d)); }, balls);
    await home.p.reload({ waitUntil: 'networkidle0' });
    await home.p.waitForFunction(() => window.__poolCoach && window.__poolCoach.rec, { timeout: 15000 });
    await wait(500);
    out.push(await home.p.evaluate(() => { const r = window.__poolCoach.rec; return JSON.stringify([r.best && [r.best.ballId, r.best.pocketId, r.best.cueEnd, r.best.score], r.kick && r.kick.path, r.safety && [r.safety.cueEnd, r.safety.obEnd], (r.alternatives || []).map((o) => o.cueEnd)]); }));
  }
  return out;
}
const layouts = [
  [{ id: 0, x: 25, y: 75 }, { id: 1, x: 8, y: 40 }, { id: 2, x: 40, y: 30 }, { id: 3, x: 30, y: 55 }],
  [{ id: 0, x: 10, y: 80 }, { id: 1, x: 30, y: 50 }, { id: 2, x: 20, y: 20 }, { id: 9, x: 42, y: 70 }],
  [{ id: 0, x: 40, y: 85 }, { id: 1, x: 12, y: 60 }, { id: 2, x: 35, y: 15 }],
  [{ id: 0, x: 25, y: 70 }, { id: 1, x: 40, y: 40 }, { id: 2, x: 15, y: 30 }, { id: 3, x: 22, y: 12 }],
];
const tunedRecs = await recsFor(layouts);
await home.p.evaluate((s) => localStorage.setItem('poolcoach.tuning.v1', JSON.stringify(s)), saved);
await home.p.reload({ waitUntil: 'networkidle0' });
await wait(500);
await home.p.$eval('#tuneReset', (b) => b.click());
await wait(800);
check(await home.p.$eval('#tuneBadge', (e) => e.hidden), 'index: Reset hides the badge and clears tuning');
check(await home.p.evaluate(() => localStorage.getItem('poolcoach.tuning.v1') === null), 'index: Reset removes the saved tuning');
await home.p.bringToFront(); await home.p.screenshot({ path: shotDir + '/index-after-reset.png' });
const neutralRecs = await recsFor(layouts);
const diff = tunedRecs.filter((r, i) => r !== neutralRecs[i]).length;
check(diff >= 1, 'index: tuning changes recommendations on ' + diff + ' of ' + layouts.length + ' layouts');
check(home.errors.length === 0, 'index: no JS errors ' + JSON.stringify(home.errors));

await p.bringToFront(); await p.goto(base + 'glasses-ar.html?src=sample', { waitUntil: 'networkidle0' });
await p.waitForFunction(() => window.__poolAR && window.__poolAR.S.shot, { timeout: 20000 });
await wait(300);
check((await arPath()) === neutralPaths, 'AR: after reset the overlay paths are back to the untuned model');

await browser.close();
if (server) server.close();
console.log(failures.length ? failures.length + ' FAILED' : 'ALL TUNING SMOKE CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
