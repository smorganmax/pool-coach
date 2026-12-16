// Headless smoke test for the AR page: sample image (auto + tap calibration), manual aim, English, iPhone size,
// and a fake getUserMedia camera fed with the synthetic table. Usage: node tools/smoke-ar.mjs [baseUrl] [shotDir]
import puppeteer from 'puppeteer-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { serve } from './serve.mjs';
import { renderTable, DEFAULT_VIEW } from '../tests/support/synth.mjs';
import { encodeY4M } from './png.mjs';
import { solveHomography, applyH } from '../js/ar/homography.js';
import { CUSHION_CORNERS, POCKET_CORNERS } from '../js/ar/vision.js';

const shotDir = process.argv[3] || '/workspace/pool-coach-shots/ar';
await mkdir(shotDir, { recursive: true });
let server = null, base = process.argv[2];
if (!base) { server = await serve(8770); base = 'http://localhost:8770/'; }
const y4m = '/tmp/pool-coach-table.y4m';
await writeFile(y4m, encodeY4M(renderTable(), 30));
const chrome = process.env.CHROME || '/usr/bin/google-chrome';
const failures = [];
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures.push(msg); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const state = (p) => p.evaluate(() => { const S = window.__poolAR.S; const sh = S.shot; return { src: S.src, cal: !!S.cal, balls: S.balls.length, cue: S.balls.some((b) => b.id === 0), shot: !!sh, contact: sh && sh.contact ? sh.contact.ballId : null, obPocket: sh && sh.ob ? sh.ob.pocket : null, previews: S.previews ? S.previews.filter((x) => x.result && x.result.ob).length : 0, pick: S.pick, status: S.status, aimMode: S.aimMode, cuePts: sh && sh.cue ? sh.cue.points.length : 0, throwDeg: sh ? sh.throwDeg : null }; });

async function open(browser, url, vp) {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.setViewport({ width: vp[0], height: vp[1], deviceScaleFactor: 1 });
  await p.goto(url, { waitUntil: 'networkidle0' });
  return { p, errors };
}

{
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  const { p, errors } = await open(browser, base + 'glasses-ar.html?src=sample', [600, 600]);
  await p.waitForFunction(() => window.__poolAR.S.shot && window.__poolAR.S.shot.contact, { timeout: 20000 });
  let s = await state(p);
  check(s.cal && s.balls >= 6 && s.cue, 'sample: table auto-detected, ' + s.balls + ' balls found incl. cue ball');
  check(s.pick && s.obPocket === s.pick.pocketId, 'sample: auto aim (engine pick ' + (s.pick && s.pick.ballId + '->' + s.pick.pocketId) + ', throw-compensated) drops the ball in the physics sim (' + s.obPocket + ')');
  check(s.previews === 3 && s.cuePts > 2, 'sample: object-ball paths for left/none/right English and cue-ball path drawn');
  await wait(300);
  await p.screenshot({ path: shotDir + '/ar-sample-auto.png' });
  for (let i = 0; i < 6; i++) await p.click('#bLeft');
  await p.click('#bEng'); await p.click('#bEng'); // right English
  await p.click('#bSpin'); await p.click('#bSpin'); // follow
  await wait(400);
  s = await state(p);
  check(s.aimMode === 'manual' && s.shot, 'sample: manual aim (rotated 6 deg) with follow + right English recomputes (' + (s.obPocket || 'no pocket') + ')');
  await p.screenshot({ path: shotDir + '/ar-sample-manual-follow-right.png' });
  // tap calibration on the 4 corner pockets
  const H = solveHomography(CUSHION_CORNERS, DEFAULT_VIEW.corners);
  await p.click('#bCal');
  await wait(200);
  const sc = Math.min(600 / 480, 600 / 640), ox = (600 - 480 * sc) / 2, oy = (600 - 640 * sc) / 2; // bar is out of the way while calibrating
  for (const c of POCKET_CORNERS) { const q = applyH(H, c); await p.mouse.click(q.x * sc + ox, q.y * sc + oy); await wait(80); }
  await wait(500);
  s = await state(p);
  check(s.cal && s.balls >= 5 && s.cue && /Calibrated/.test(s.status), 'sample: tap calibration on the visible corner pockets works (' + s.balls + ' balls) ' + s.status);
  await p.screenshot({ path: shotDir + '/ar-sample-tap-calibrated.png' });
  // keyboard focus navigation (glasses Neural Band / touchpad send arrow keys + Enter)
  await p.focus('#bCam');
  await p.keyboard.press('ArrowRight');
  const f = await p.evaluate(() => document.activeElement.id);
  check(f === 'bSample', 'glasses nav: arrow key moves focus between big buttons');
  check(errors.length === 0, 'sample page: no JS errors ' + JSON.stringify(errors));
  // iPhone size
  const ip = await open(browser, base + 'glasses-ar.html?src=sample', [390, 844]);
  await ip.p.waitForFunction(() => window.__poolAR.S.shot && window.__poolAR.S.shot.contact, { timeout: 20000 });
  await wait(300);
  await ip.p.screenshot({ path: shotDir + '/ar-iphone-sample.png' });
  check(ip.errors.length === 0, 'iPhone viewport: overlay renders, no JS errors');
  // empty state
  const em = await open(browser, base + 'glasses-ar.html', [600, 600]);
  await wait(300);
  await em.p.screenshot({ path: shotDir + '/ar-start.png' });
  await browser.close();
}

{
  // fake camera: Chrome feeds the synthetic table as the getUserMedia stream
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + y4m] });
  const { p, errors } = await open(browser, base + 'glasses-ar.html', [600, 600]);
  await p.click('#bCam');
  await p.waitForFunction(() => { const S = window.__poolAR.S; return S.src === 'camera' && S.shot && S.shot.contact; }, { timeout: 25000 }).catch(() => {});
  const s = await state(p);
  check(s.src === 'camera' && s.cal && s.shot, 'camera: getUserMedia stream -> auto-detect -> overlay (' + s.balls + ' balls, ' + s.status + ')');
  await wait(500);
  await p.screenshot({ path: shotDir + '/ar-fake-camera.png' });
  check(errors.length === 0, 'camera page: no JS errors ' + JSON.stringify(errors));
  await browser.close();
}
if (server) server.close();
console.log(failures.length ? failures.length + ' FAILED' : 'ALL AR SMOKE CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
