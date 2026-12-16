// Smoke test for session recording, insights and drills.
// - Insights with synthetic sessions (demo mode and real localStorage data), drill sets with level changes.
// - Record page with a fake camera that plays a synthetic shot (cue ball pots the 1 in the top-left corner):
//   auto-detect -> clip in IndexedDB -> one-tap confirm -> replay; manual miss; end session.
// Usage: node tools/smoke-sessions.mjs [baseUrl] [shotDir]
import puppeteer from 'puppeteer-core';
import { mkdir, writeFile, access } from 'node:fs/promises';
import { serve } from './serve.mjs';
import { renderTable } from '../tests/support/synth.mjs';
import { encodeY4MFrames } from './png.mjs';
import { synthSessions } from '../js/demo-sessions.js';
import { pocketTarget, pocketById, sub, norm, mul, dist, BALL_D } from '../js/geometry.js';

const shotDir = process.argv[3] || '/workspace/pool-coach-shots/sessions';
await mkdir(shotDir, { recursive: true });
let server = null, base = process.argv[2];
if (!base) { server = await serve(8771); base = 'http://localhost:8771/'; }
const chrome = process.env.CHROME || '/usr/bin/google-chrome';
const failures = [];
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures.push(msg); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- synthetic shot video ----
const y4m = '/tmp/pool-coach-shot.y4m';
const FPS = 15;
const A = [{ id: 0, x: 25, y: 72 }, { id: 1, x: 12, y: 22 }, { id: 2, x: 40, y: 30 }, { id: 9, x: 32, y: 52 }, { id: 8, x: 10, y: 84 }];
const tl = pocketTarget(pocketById('TL'));
const u = norm(sub(tl, A[1]));
const ghost = sub(A[1], mul(u, BALL_D));
const tang = norm({ x: -u.y, y: u.x });
const cueEnd = { x: ghost.x + tang.x * 9, y: ghost.y + tang.y * 9 };
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
function layoutAt(t) {
  if (t < 4) return A;
  const rest = A.filter((b) => b.id !== 0 && b.id !== 1);
  if (t < 5.2) return [{ id: 0, ...lerp(A[0], ghost, (t - 4) / 1.2) }, A[1]].concat(rest);
  if (t < 6.4) {
    const k = (t - 5.2) / 1.2;
    const ob = lerp(A[1], { x: 0.5, y: 0.5 }, k);
    const out = [{ id: 0, ...lerp(ghost, cueEnd, Math.min(1, k * 1.4)) }].concat(rest);
    if (dist(ob, { x: 0, y: 0 }) > 3) out.push({ id: 1, ...ob });
    return out;
  }
  return [{ id: 0, ...cueEnd }].concat(rest);
}
const frames = [];
let lastKey = '', lastImg = null;
for (let i = 0; i < FPS * 14; i++) {
  const l = layoutAt(i / FPS);
  const key = JSON.stringify(l);
  if (key !== lastKey) { lastImg = renderTable(undefined, l, 7); lastKey = key; }
  frames.push(lastImg);
}
await writeFile(y4m, encodeY4MFrames(frames, FPS));

async function open(browser, url, vp, init) {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.setViewport({ width: vp[0], height: vp[1], deviceScaleFactor: 2 });
  if (init) await p.evaluateOnNewDocument(init.fn, init.arg);
  await p.goto(url, { waitUntil: 'networkidle0' });
  return { p, errors };
}
async function runSet(p, hits, misses) {
  for (let i = 0; i < hits; i++) { await p.click('#drillBody button[data-a="hit"]'); }
  for (let i = 0; i < misses; i++) { await p.click('#drillBody button[data-a="miss"]'); }
  return p.$eval('#drillBody', (el) => el.innerText);
}

const IPHONE = [390, 844];
{
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  // 1) demo mode
  const d = await open(browser, base + 'insights.html?demo=1', IPHONE);
  await d.p.waitForFunction(() => window.__insights && window.__insights.ready, { timeout: 20000 });
  let ins = await d.p.evaluate(() => window.__insights);
  check(ins.n === 90 && ins.weaknesses.length >= 2 && ins.gen === ins.weaknesses.length, 'insights demo: 90 shots analyzed, top weaknesses ' + ins.weaknesses.join(', ') + ', ' + ins.gen + ' targeted drills');
  const weakTxt = await d.p.$eval('#weak', (el) => el.innerText);
  check(/45-60|60/.test(weakTxt), 'insights demo: planted thin-cut weakness is named in plain language');
  await d.p.screenshot({ path: shotDir + '/insights-demo-top.png' });
  await d.p.screenshot({ path: shotDir + '/insights-demo-full.png', fullPage: true });
  await d.p.click('[data-gen="0"]');
  await wait(300);
  await d.p.screenshot({ path: shotDir + '/drill-targeted-start.png' });
  let txt = await runSet(d.p, 7, 3);
  check(/7 \/ 10/.test(txt) && /Goal reached/.test(txt) && /Moving up to level 3/.test(txt), 'drill: 7/10 reaches the goal and moves up a level');
  await d.p.screenshot({ path: shotDir + '/drill-targeted-result.png' });
  await d.p.click('#dAgain'); await wait(200);
  txt = await runSet(d.p, 2, 8);
  check(/Dropping to level 2/.test(txt), 'drill: 2/10 at level 3 drops back to level 2');
  check(d.errors.length === 0, 'insights demo: no JS errors ' + JSON.stringify(d.errors));

  // 2) real data: synthetic sessions in localStorage, library drill progress saved
  const data = { settings: { game: '9', group: 'open', skill: 'intermediate' }, layout: { balls: [{ id: 0, x: 25, y: 75 }, { id: 1, x: 25, y: 25 }] }, sessions: synthSessions(), currentSessionId: null };
  const r = await open(browser, base + 'insights.html', IPHONE, { fn: (s) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('poolcoach.v1', s); sessionStorage.setItem('seeded', '1'); } }, arg: JSON.stringify(data) });
  await r.p.waitForFunction(() => window.__insights && window.__insights.ready, { timeout: 20000 });
  ins = await r.p.evaluate(() => window.__insights);
  check(ins.n === 90, 'insights: reads logged sessions from local storage');
  await r.p.click('[data-drill="l:stop-ladder"]'); await wait(200);
  await r.p.screenshot({ path: shotDir + '/drill-library-stop-ladder.png' });
  await runSet(r.p, 8, 2);
  const saved = await r.p.evaluate(() => JSON.parse(localStorage.getItem('poolcoach.v1')).drills);
  check(saved && saved['lib:stop-ladder'] && saved['lib:stop-ladder'].level === 2 && saved['lib:stop-ladder'].sets[0].made === 8, 'drill: library set saved with level-up (' + JSON.stringify(saved && saved['lib:stop-ladder'] && { level: saved['lib:stop-ladder'].level }) + ')');
  await r.p.click('#dClose'); await wait(200);
  await r.p.click('[data-drill="l:l-drill"]'); await wait(200);
  await r.p.click('#drillBody button[data-run="6"]');
  await r.p.screenshot({ path: shotDir + '/drill-library-l-drill.png' });
  check(r.errors.length === 0, 'insights real data: no JS errors ' + JSON.stringify(r.errors));
  // home page header links
  const h = await open(browser, base + 'index.html', IPHONE);
  const links = await h.p.$$eval('.top-actions a', (as) => as.map((a) => a.getAttribute('href')));
  check(links.includes('record.html') && links.includes('insights.html'), 'home: Record and Insights links in the header');
  await h.p.screenshot({ path: shotDir + '/home-header.png' });
  await browser.close();
}

{
  // 3) record page with the moving fake camera
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + y4m, '--autoplay-policy=no-user-gesture-required'] });
  const { p, errors } = await open(browser, base + 'record.html', IPHONE);
  await p.screenshot({ path: shotDir + '/record-start.png' });
  await p.click('#bStart');
  await p.waitForFunction(() => window.__rec.S.cal, { timeout: 15000 }).catch(() => {});
  await wait(1500);
  await p.screenshot({ path: shotDir + '/record-table-locked.png' });
  await p.waitForFunction(() => window.__rec.events >= 1 && window.__rec.clips >= 1, { timeout: 45000 }).catch(() => {});
  const st = await p.evaluate(() => ({ events: window.__rec.events, clips: window.__rec.clips, mime: window.__rec.S.ses && window.__rec.S.ses.media.mime, shots: window.__rec.S.ses.shots.map((s) => ({ r: s.result, b: s.ballId, p: s.pocketId, c: s.confirmed, clip: !!s.clipId, after: s.layoutAfter && s.layoutAfter.length, end: s.actualEnd })) }));
  console.log('record state', JSON.stringify(st));
  const s0 = st.shots[0] || {};
  check(st.events >= 1 && s0.r === 'make' && s0.b === 1 && s0.p === 'TL', 'record: auto-detected the shot as a make of the 1 in the top-left corner');
  check(s0.clip && st.clips >= 1, 'record: shot clip saved to IndexedDB (' + st.mime + ')');
  check(s0.c === false && (await p.$('#pending .pending')) !== null, 'record: prefilled shot waits for one-tap confirm');
  await p.screenshot({ path: shotDir + '/record-detected-confirm.png' });
  await p.click('#pending button[data-act="ok"]'); await wait(200);
  const conf = await p.evaluate(() => window.__rec.S.ses.shots[0].confirmed);
  check(conf === true, 'record: one tap confirms the shot');
  await p.click('#timeline button[data-replay]');
  await p.waitForFunction(() => { const v = document.getElementById('rv'); return v.readyState >= 1; }, { timeout: 10000 }).catch(() => {});
  await wait(800);
  const rv = await p.evaluate(() => { const v = document.getElementById('rv'); return { rs: v.readyState, info: document.getElementById('rvInfo').textContent, open: document.getElementById('replay').open }; });
  check(rv.open && rv.rs >= 1, 'record: replay plays the clip from IndexedDB (' + rv.info + ')');
  await p.screenshot({ path: shotDir + '/record-replay.png' });
  await p.click('#rvClose');
  await p.click('#mMiss'); await p.click('#mReasons button[data-r="undercut"]'); await wait(300);
  await p.click('#bRack'); await wait(200);
  await p.screenshot({ path: shotDir + '/record-timeline.png', fullPage: true });
  await p.click('#bEnd'); await wait(800);
  const saved = await p.evaluate(() => { const d = JSON.parse(localStorage.getItem('poolcoach.v1')); const s = d.sessions[d.sessions.length - 1]; return { kind: s.kind, n: s.shots.length, racks: s.racks.length, id: s.id, reasons: s.shots.map((x) => x.reason) }; });
  check(saved.kind === 'recorded' && saved.n >= 2 && saved.racks === 2 && saved.reasons.includes('undercut'), 'record: session saved with auto + manual shots and racks (' + JSON.stringify(saved) + ')');
  check(errors.length === 0, 'record page: no JS errors ' + JSON.stringify(errors));
  const v = await p.goto(base + 'record.html?session=' + saved.id, { waitUntil: 'networkidle0' });
  await wait(300);
  const n = await p.$$eval('#timeline button[data-replay]', (b) => b.length);
  check(n >= 1, 'record: past-session timeline view lists clips (' + n + ')');
  await p.screenshot({ path: shotDir + '/record-past-session.png' });
  await browser.close();
}
if (server) server.close();
console.log(failures.length ? failures.length + ' FAILED' : 'ALL SESSION SMOKE CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
