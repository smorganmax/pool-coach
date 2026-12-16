// Headless browser smoke test: loads the phone view at iPhone size and the glasses view at 600x600,
// fails on any JS error, checks a recommendation is drawn, exercises logging, and saves screenshots.
// Usage: node tools/smoke.mjs [baseUrl] [shotDir]   (needs puppeteer-core + Chrome; set CHROME=/path/to/chrome)
import puppeteer from 'puppeteer-core';
import { mkdir } from 'node:fs/promises';
import { serve } from './serve.mjs';

const shotDir = process.argv[3] || '/workspace/pool-coach-shots';
await mkdir(shotDir, { recursive: true });
let server = null;
let base = process.argv[2];
if (!base) { server = await serve(8765); base = 'http://localhost:8765/'; }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const failures = [];
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failures.push(msg); };

async function page(vp, mobile) {
  const p = await browser.newPage();
  const errors = [];
  await p.evaluateOnNewDocument(() => { try { localStorage.clear(); } catch (e) {} });
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.setViewport({ width: vp[0], height: vp[1], deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
  if (mobile) await p.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
  return { p, errors };
}

// Phone view
{
  const { p, errors } = await page([390, 844], true);
  await p.goto(base + 'index.html', { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => window.__poolCoach && window.__poolCoach.rec && window.__poolCoach.rec.best, { timeout: 15000 });
  const info = await p.evaluate(() => ({ title: document.querySelector('.rec-title') && document.querySelector('.rec-title').textContent, aim: !!document.querySelector('#table .aimline'), ghost: !!document.querySelector('#table .ghost'), path: !!document.querySelector('#table .cuepath'), balls: document.querySelectorAll('#table .ball').length, ms: window.__poolCoach.rec.ms }));
  check(!!info.title, 'phone: recommendation shown (' + info.title + ', ' + info.ms + ' ms)');
  check(info.aim && info.ghost && info.path, 'phone: aim line, ghost ball and cue path drawn');
  check(info.balls === 10, 'phone: 9-ball demo rack has 10 balls (' + info.balls + ')');
  await p.screenshot({ path: shotDir + '/phone-recommendation.png', fullPage: true });
  // manifest + apple touch icon
  const pwa = await p.evaluate(async () => { const m = await (await fetch('manifest.webmanifest')).json(); const r = await fetch('icons/apple-touch-icon.png'); return { display: m.display, icons: m.icons.length, touch: r.ok }; });
  check(pwa.display === 'standalone' && pwa.icons >= 2 && pwa.touch, 'phone: manifest standalone with icons, apple-touch-icon served');
  // Drag the cue ball with a pointer and check it moved and the shot was recomputed
  const box = await (await p.$('#table .ball[data-id="0"]')).boundingBox();
  const seqD = await p.evaluate(() => window.__poolCoach.seq);
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 + 40, { steps: 8 });
  await p.mouse.up();
  await p.waitForFunction((s) => window.__poolCoach.seq > s, { timeout: 15000 }, seqD);
  const cue = await p.evaluate(() => window.__poolCoach.data.layout.balls.find((b) => b.id === 0));
  check(Math.abs(cue.x - 25) > 3, 'phone: dragging the cue ball moves it and re-plans (x ' + cue.x.toFixed(1) + ')');
  // Log a make: ball should come off the table
  const seqA = await p.evaluate(() => window.__poolCoach.seq);
  await p.click('#btnMake');
  await p.waitForFunction(() => window.__poolCoach.data.layout.balls.length === 9, { timeout: 5000 });
  await p.waitForFunction((s) => window.__poolCoach.seq > s && window.__poolCoach.rec.best, { timeout: 15000 }, seqA);
  await p.screenshot({ path: shotDir + '/phone-after-make.png', fullPage: true });
  await p.click('#btnMiss');
  await p.click('[data-reason="overcut"]');
  const shots = await p.evaluate(() => window.__poolCoach.data.sessions.reduce((a, s) => a + s.shots.length, 0));
  check(shots === 2, 'phone: make + miss logged to localStorage session (' + shots + ')');
  await p.evaluate(() => document.getElementById('toast').hidden = true);
  await p.click('#btnStats');
  await new Promise((r) => setTimeout(r, 300));
  const stat = await p.evaluate(() => document.querySelector('.big-stat b').textContent);
  check(stat === '50%', 'phone: stats show 50% (' + stat + ')');
  await p.screenshot({ path: shotDir + '/phone-stats.png' });
  await p.click('#btnCloseStats');
  // 8-ball full rack
  const seq0 = await p.evaluate(() => window.__poolCoach.seq);
  await p.select('#game', '8');
  await p.waitForFunction((s) => window.__poolCoach.seq > s && window.__poolCoach.rec.best, { timeout: 20000 }, seq0);
  const ms8 = await p.evaluate(() => window.__poolCoach.rec.ms);
  check(true, 'phone: 8-ball 16-ball rack recommendation in ' + ms8 + ' ms');
  await p.screenshot({ path: shotDir + '/phone-8ball.png', fullPage: true });
  await p.click('#btnGlasses');
  await new Promise((r) => setTimeout(r, 300));
  const g = await p.evaluate(() => ({ url: document.getElementById('glassesUrl').value, qr: !!document.querySelector('#glassesQr svg') }));
  check(g.url.includes('glasses.html#g=8') && g.qr, 'phone: send-to-glasses link + QR (' + g.url.length + ' chars)');
  await p.screenshot({ path: shotDir + '/phone-send-to-glasses.png' });
  check(errors.length === 0, 'phone: no JS errors ' + JSON.stringify(errors));
  globalThis.glassesUrl = g.url.replace(/^https?:\/\/[^/]+\/(pool-coach\/)?/, base);
  await p.close();
}

// Glasses view
{
  const { p, errors } = await page([600, 600], false);
  await p.goto(globalThis.glassesUrl, { waitUntil: 'networkidle0' });
  await p.waitForFunction(() => window.__poolGlasses && window.__poolGlasses.rec, { timeout: 15000 });
  const info = await p.evaluate(() => ({ title: document.querySelector('.g-title') && document.querySelector('.g-title').textContent, focus: document.activeElement && document.activeElement.id, over: document.documentElement.scrollHeight <= 600 }));
  check(!!info.title, 'glasses: shot shown (' + info.title + ')');
  check(info.focus === 'bMake', 'glasses: MAKE button focused for Neural Band / touchpad');
  check(info.over, 'glasses: fits in 600x600 without scrolling');
  await p.screenshot({ path: shotDir + '/glasses-shot.png' });
  await p.keyboard.press('ArrowRight');
  const f2 = await p.evaluate(() => document.activeElement.id);
  check(f2 === 'bMiss', 'glasses: arrow key moves focus to MISS');
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('Enter');
  await new Promise((r) => setTimeout(r, 1500));
  const after = await p.evaluate(() => location.hash);
  const balls = (after.match(/_/g) || []).length + 1;
  check(balls === 15, 'glasses: MAKE removed the ball and advanced to the next shot (' + balls + ' balls left)');
  await p.screenshot({ path: shotDir + '/glasses-after-make.png' });
  await p.goto(base + 'glasses.html', { waitUntil: 'networkidle0' });
  await p.screenshot({ path: shotDir + '/glasses-empty.png' });
  check(errors.length === 0, 'glasses: no JS errors ' + JSON.stringify(errors));
  await p.close();
}
await browser.close();
if (server) server.close();
console.log(failures.length ? failures.length + ' FAILED' : 'ALL SMOKE CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
