// AR shot overlay: camera (glasses or phone), photo/video file, or sample image -> table calibration -> ball detection
// -> aim (engine pick or manual) -> physics -> overlay drawn over the picture on a 600x600 canvas.
import { TABLE, R, POCKETS, pocketById, pocketTarget, sub, norm, rotate, dist, deg } from '../geometry.js';
import { recommend } from '../engine.js';
import { simulateShot, compensatedAim, englishPreviews, PHYS } from './physics.js';
import { detectTable, detectBalls, homographyFrom, CUSHION_CORNERS, POCKET_CORNERS } from './vision.js';
import { applyH } from './homography.js';

const $ = (id) => document.getElementById(id);
const view = $('view'), ctx = view.getContext('2d');
const video = $('video');
const proc = document.createElement('canvas');
const pctx = proc.getContext('2d', { willReadFrequently: true });
const PW = 240; // processing width in pixels

const S = {
  src: null, // 'camera' | 'image' | 'video'
  img: null, stream: null,
  sw: 0, sh: 0,
  corners: null, tableCorners: CUSHION_CORNERS, cal: null, ref: null, locked: false,
  calibrating: false, taps: [],
  balls: [], aimMode: 'auto', aimDeg: -90,
  spin: 'auto', eng: 0, speed: 'auto', viewMode: 0, // 0 video+overlay, 1 overlay only, 2 hide controls
  shot: null, previews: null, pick: null, lastDetect: 0, dirty: true, status: '',
};
const SPINS = ['auto', 'stun', 'follow', 'draw'];
const SPEEDS = ['auto', 'soft', 'medium', 'firm'];

function setStatus(t) { S.status = t; $('status').textContent = t; }

// ---------- sources ----------
function useImage(url, label) {
  stopCamera();
  const im = new Image();
  im.onload = function () { S.src = 'image'; S.img = im; S.sw = im.naturalWidth; S.sh = im.naturalHeight; resetCal(); setStatus(label + ' loaded. Finding the table...'); detectNow(true); };
  im.onerror = function () { setStatus('Could not load that image.'); };
  im.src = url;
}
function useVideoFile(url) {
  stopCamera();
  video.srcObject = null; video.src = url; video.loop = true;
  video.onloadedmetadata = function () { S.src = 'video'; S.sw = video.videoWidth; S.sh = video.videoHeight; resetCal(); video.play(); setStatus('Video loaded. Finding the table...'); };
}
async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setStatus('This browser has no camera access.'); return; }
  setStatus('Asking for the camera. It is only used on this device to find the table and balls; nothing is recorded or uploaded.');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    stopCamera();
    S.stream = stream;
    video.src = ''; video.srcObject = stream;
    await video.play().catch(function () {});
    const settle = function () { S.src = 'camera'; S.sw = video.videoWidth; S.sh = video.videoHeight; resetCal(); setStatus('Camera on. Point at the whole table; auto-detect runs, or tap Calibrate.'); };
    if (video.videoWidth) settle(); else video.onloadedmetadata = settle;
    stream.getVideoTracks()[0].addEventListener('ended', function () { stopCamera(); setStatus('Camera stopped. Press Camera to resume.'); });
    $('bCam').textContent = 'Stop cam';
  } catch (e) {
    const msg = {
      NotFoundError: 'No camera available to this page. On the glasses this needs verified Developer Mode (see the setup checklist).',
      NotAllowedError: 'Camera access was not granted. You can allow it in the app or browser permissions.',
      NotReadableError: 'The camera is busy. Close other camera apps or calls and try again.',
      OverconstrainedError: 'The camera could not match the settings. Try again.',
    }[e && e.name] || ('Camera error: ' + (e && e.message));
    setStatus(msg);
  }
}
function stopCamera() {
  if (S.stream) { S.stream.getTracks().forEach(function (t) { t.stop(); }); S.stream = null; }
  if (S.src === 'camera') { S.src = null; video.srcObject = null; }
  $('bCam').textContent = 'Camera';
}
function resetCal() { S.corners = null; S.cal = null; S.locked = false; S.balls = []; S.shot = null; S.dirty = true; }

// ---------- geometry between source pixels and the 600x600 canvas ----------
// The picture is fitted (contain) into the area above the button bar, so nothing important hides under it.
let DPR = 1, barPx = 0;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  const st = $('stage');
  view.width = Math.round(st.clientWidth * DPR); view.height = Math.round(st.clientHeight * DPR);
  const bar = $('bar');
  barPx = S.viewMode === 2 || bar.classList.contains('calib') ? 0 : bar.offsetHeight * DPR;
  $('legend').style.bottom = (barPx / DPR + 8) + 'px';
}
function fit() {
  const bw = view.width, bh = Math.max(50, view.height - barPx);
  const sc = Math.min(bw / S.sw, bh / S.sh);
  return { sc: sc, ox: (bw - S.sw * sc) / 2, oy: (bh - S.sh * sc) / 2 };
}
window.addEventListener('resize', resize);
function toCanvas(p) { const f = fit(); return { x: p.x * f.sc + f.ox, y: p.y * f.sc + f.oy }; }
function toSource(cx, cy) { const f = fit(); return { x: (cx - f.ox) / f.sc, y: (cy - f.oy) / f.sc }; }
function tableToCanvas(p) { return toCanvas(applyH(S.cal.H, p)); }

// ---------- detection ----------
function frameSource() { return S.src === 'image' ? S.img : (S.src ? video : null); }
function grab() {
  const src = frameSource();
  if (!src || !S.sw) return null;
  const f = PW / S.sw;
  proc.width = PW; proc.height = Math.round(S.sh * f);
  pctx.drawImage(src, 0, 0, proc.width, proc.height);
  return { img: pctx.getImageData(0, 0, proc.width, proc.height), f: f };
}
function detectNow(force) {
  const g = grab();
  if (!g) return;
  if (!S.locked && !S.calibrating) {
    const t = detectTable(g.img);
    if (t.error) { if (force) setStatus(t.error + ' Tap Calibrate to mark the 4 corner pockets.'); }
    else {
      S.corners = t.corners.map(function (c) { return { x: c.x / g.f, y: c.y / g.f }; });
      S.tableCorners = CUSHION_CORNERS; S.ref = t.ref;
      S.cal = homographyFrom(S.corners, S.tableCorners);
      if (S.src === 'image') S.locked = true;
      setStatus('Table found' + (S.src === 'image' ? '.' : ' (auto). Tap Calibrate to lock or fix it.'));
    }
  }
  if (S.cal) {
    const sc = S.corners.map(function (c) { return { x: c.x * g.f, y: c.y * g.f }; });
    const calP = homographyFrom(sc, S.tableCorners);
    if (!S.ref) { const t = detectTable(g.img); S.ref = t.ref || { h: 150, v: 0.45 }; }
    const found = detectBalls(g.img, calP, S.ref).map(function (b) { return { id: b.id, x: b.x, y: b.y }; });
    S.balls = smooth(S.balls, found);
    S.dirty = true;
  }
}
function smooth(prev, next) {
  return next.map(function (b) {
    const p = prev.find(function (q) { return q.id === b.id && dist(q, b) < 3; });
    return p ? { id: b.id, x: p.x * 0.5 + b.x * 0.5, y: p.y * 0.5 + b.y * 0.5 } : b;
  });
}

// ---------- shot ----------
function computeShot() {
  S.dirty = false;
  S.shot = null; S.previews = null; S.pick = null;
  const cue = S.balls.find(function (b) { return b.id === 0; });
  if (!S.cal || !cue || S.balls.length < 2) return;
  const rec = recommend({ balls: S.balls, rules: { game: '8', group: 'open' }, skill: 'intermediate' }, { plan: false });
  const best = rec.best;
  const spin = S.spin === 'auto' ? (best ? best.vert : 'stun') : S.spin;
  const speedId = S.speed === 'auto' ? (best ? best.speed : 'medium') : S.speed;
  const speed = PHYS.speeds[speedId];
  const tip = { x: S.eng, y: spin === 'follow' ? 0.6 : spin === 'draw' ? -0.6 : 0 };
  const stun = spin === 'stun';
  let aim;
  if (S.aimMode === 'auto' && best) {
    const comp = compensatedAim(S.balls, best.ballId, pocketTarget(pocketById(best.pocketId)), speed, tip, stun);
    aim = comp.aim;
    S.pick = { ballId: best.ballId, pocketId: best.pocketId, pocketName: best.pocketName, make: best.make, correction: comp.correctionDeg };
    S.aimDeg = deg(Math.atan2(aim.y, aim.x));
  } else {
    aim = { x: Math.cos(S.aimDeg * Math.PI / 180), y: Math.sin(S.aimDeg * Math.PI / 180) };
  }
  S.shot = simulateShot({ balls: S.balls, aim: aim, speed: speed, tip: tip, stun: stun });
  S.shot.spin = spin; S.shot.speedId = speedId;
  S.previews = englishPreviews({ balls: S.balls, aim: aim, speed: speed, tip: tip, stun: stun });
}

// ---------- drawing ----------
function poly(points, color, width, dash) {
  if (!points || points.length < 2) return;
  ctx.beginPath();
  points.forEach(function (p, i) { const q = tableToCanvas(p); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); });
  ctx.strokeStyle = color; ctx.lineWidth = width * DPR; ctx.setLineDash((dash || []).map(function (d) { return d * DPR; })); ctx.stroke(); ctx.setLineDash([]);
}
function circle(c, r, stroke, fill, width, dash) {
  ctx.beginPath();
  for (let i = 0; i <= 28; i++) { const a = i / 28 * Math.PI * 2; const q = tableToCanvas({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r }); if (i) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y); }
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = (width || 2) * DPR; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]); }
}
function draw() {
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, view.width, view.height);
  const src = frameSource();
  if (src && S.sw && S.viewMode !== 1) { const f = fit(); try { ctx.drawImage(src, f.ox, f.oy, S.sw * f.sc, S.sh * f.sc); } catch (e) { /* not ready */ } }
  if (S.calibrating) {
    S.taps.forEach(function (t, i) { const q = toCanvas(t); ctx.fillStyle = '#ffd34d'; ctx.beginPath(); ctx.arc(q.x, q.y, 8 * DPR, 0, 7); ctx.fill(); ctx.fillStyle = '#000'; ctx.font = 'bold ' + 12 * DPR + 'px sans-serif'; ctx.fillText(String(i + 1), q.x - 4 * DPR, q.y + 4 * DPR); });
  }
  if (S.cal) {
    const outer = S.tableCorners.concat([S.tableCorners[0]]);
    poly(outer, 'rgba(120,255,160,.55)', 2);
    poly([{ x: 0, y: 0 }, { x: TABLE.W, y: 0 }, { x: TABLE.W, y: TABLE.L }, { x: 0, y: TABLE.L }, { x: 0, y: 0 }], 'rgba(120,255,160,.3)', 1, [4, 4]);
    S.balls.forEach(function (b) {
      circle(b, R + 0.3, b.id === 0 ? '#ffffff' : 'rgba(255,255,255,.6)', null, 1.5);
      const q = tableToCanvas({ x: b.x + R + 0.6, y: b.y - R - 0.6 });
      ctx.fillStyle = '#fff'; ctx.font = 'bold ' + 13 * DPR + 'px sans-serif'; ctx.fillText(b.id === 0 ? 'CB' : String(b.id), q.x, q.y);
    });
  }
  const sh = S.shot;
  if (S.cal && sh) {
    if (S.previews) {
      const cols = { '-0.5': '#ff5fd2', '0': '#ffd34d', '0.5': '#5fd7ff' };
      S.previews.forEach(function (p) {
        const r = p.result;
        if (!r || !r.ob) return;
        poly(r.ob.points, cols[String(p.side)], p.side === S.eng ? 5 : 2.5, p.side === S.eng ? [] : [8, 6]);
        if (p.side !== S.eng && r.cue) poly(r.cue.points, cols[String(p.side)], 1.5, [3, 6]);
      });
    }
    poly(sh.preContact || (sh.cue && sh.cue.points), '#ffffff', 2.5, [10, 6]);
    if (sh.contact) {
      circle(sh.contact.ghost, R, '#ffffff', 'rgba(255,255,255,.18)', 2, [5, 4]);
      const cp = tableToCanvas(sh.contact.point);
      ctx.fillStyle = '#ff3b3b'; ctx.beginPath(); ctx.arc(cp.x, cp.y, 5 * DPR, 0, 7); ctx.fill();
      if (sh.cue) poly(sh.cue.points, '#8fd6ff', 4);
      if (sh.cue && !sh.cue.pocket) circle(sh.cue.end, R, '#8fd6ff', 'rgba(143,214,255,.3)', 2);
      if (sh.ob && sh.ob.pocket) { const pk = pocketById(sh.ob.pocket); circle(pk, 3.2, '#ffd34d', null, 3); }
    }
  }
  hud();
}
function hud() {
  const sh = S.shot;
  let h = '';
  if (!S.src) h = 'POOL COACH AR<small>Press Camera, or try the Sample. Overlay is drawn on the picture.</small>';
  else if (!S.cal) h = 'FIND THE TABLE<small>Show the whole table, or tap Calibrate</small>';
  else if (!sh) h = 'LOOKING FOR BALLS<small>' + S.balls.length + ' found' + (S.balls.some(function (b) { return b.id === 0; }) ? '' : ', no cue ball yet') + '</small>';
  else {
    const hit = sh.contact ? (sh.contact.ballId === 0 ? '' : sh.contact.ballId + ' ball') : 'no ball hit';
    const res = sh.ob ? (sh.ob.pocket ? 'DROPS ' + sh.ob.pocket : (sh.ob.rails ? sh.ob.rails + '-rail, no pocket' : 'misses')) : '';
    h = (S.aimMode === 'auto' && S.pick ? S.pick.ballId + ' \u2192 ' + S.pick.pocketId + ' ' + Math.round(S.pick.make * 100) + '%' : 'AIM ' + hit) + (res ? ' \u00b7 ' + res : '') +
      '<small>' + sh.spin.toUpperCase() + ' \u00b7 ' + (S.eng > 0 ? 'RIGHT' : S.eng < 0 ? 'LEFT' : 'NO') + ' ENGLISH \u00b7 ' + sh.speedId.toUpperCase() +
      (sh.throwDeg ? ' \u00b7 throw ' + sh.throwDeg.toFixed(1) + '\u00b0' : '') + (sh.cue && sh.cue.pocket ? ' \u00b7 SCRATCH' : '') + '</small>';
  }
  $('hud').innerHTML = h;
  $('legend').hidden = !(S.cal && S.shot && S.previews);
}

// ---------- input ----------
view.addEventListener('pointerdown', function (e) {
  if (!S.sw) return;
  const r = view.getBoundingClientRect();
  const cx = (e.clientX - r.left) * view.width / r.width, cy = (e.clientY - r.top) * view.height / r.height;
  const p = toSource(cx, cy);
  if (S.calibrating) {
    S.taps.push(p);
    const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
    if (S.taps.length < 4) setStatus('Tap the ' + names[S.taps.length] + ' corner pocket.');
    else {
      S.corners = S.taps.slice(); S.tableCorners = POCKET_CORNERS; S.cal = homographyFrom(S.corners, S.tableCorners);
      S.calibrating = false; S.locked = true; $('bCal').classList.remove('on'); $('bar').classList.remove('calib'); resize();
      setStatus(S.cal ? 'Calibrated and locked.' : 'Those taps did not make a table shape. Try again.');
      if (!S.cal) S.corners = null;
      detectNow(true);
    }
    return;
  }
  if (S.cal) {
    // tap on the table: aim from the cue ball toward that point
    const cue = S.balls.find(function (b) { return b.id === 0; });
    if (!cue) return;
    const t = applyH(S.cal.Hinv, p);
    S.aimMode = 'manual'; $('bAim').textContent = 'Aim: Manual';
    S.aimDeg = deg(Math.atan2(t.y - cue.y, t.x - cue.x));
    S.dirty = true;
  }
});
function nudge(d) { S.aimMode = 'manual'; $('bAim').textContent = 'Aim: Manual'; S.aimDeg += d; S.dirty = true; }
$('bar').addEventListener('click', function (e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'bCam') { if (S.stream) { stopCamera(); setStatus('Camera stopped.'); } else startCamera(); }
  if (b.id === 'bSample') useImage('samples/table-sample.png', 'Sample table');
  if (b.id === 'bFile') $('file').click();
  if (b.id === 'bCal') {
    if (!S.sw) { setStatus('Start the camera or load a picture first.'); return; }
    S.calibrating = !S.calibrating; S.taps = [];
    b.classList.toggle('on', S.calibrating);
    $('bar').classList.toggle('calib', S.calibrating); // get the bar out of the way of the bottom pockets
    resize();
    setStatus(S.calibrating ? 'Tap the top-left corner pocket (as you see it).' : 'Calibration cancelled.');
    if (!S.calibrating && !S.cal) S.locked = false;
  }
  if (b.id === 'bAim') { S.aimMode = S.aimMode === 'auto' ? 'manual' : 'auto'; b.textContent = 'Aim: ' + (S.aimMode === 'auto' ? 'Auto' : 'Manual'); S.dirty = true; }
  if (b.id === 'bLeft') nudge(-1);
  if (b.id === 'bRight') nudge(1);
  if (b.id === 'bSpin') { S.spin = SPINS[(SPINS.indexOf(S.spin) + 1) % SPINS.length]; b.textContent = 'Spin: ' + S.spin[0].toUpperCase() + S.spin.slice(1); S.dirty = true; }
  if (b.id === 'bEng') { S.eng = S.eng === 0 ? -0.5 : S.eng < 0 ? 0.5 : 0; b.textContent = 'Eng: ' + (S.eng > 0 ? 'Right' : S.eng < 0 ? 'Left' : 'None'); S.dirty = true; }
  if (b.id === 'bSpeed') { S.speed = SPEEDS[(SPEEDS.indexOf(S.speed) + 1) % SPEEDS.length]; b.textContent = 'Speed: ' + S.speed[0].toUpperCase() + S.speed.slice(1); S.dirty = true; }
  if (b.id === 'bView') {
    S.viewMode = (S.viewMode + 1) % 3;
    b.textContent = ['View', 'Lines only', 'Hide bar'][S.viewMode];
    if (S.viewMode === 2) { $('bar').style.opacity = '0.15'; } else { $('bar').style.opacity = ''; }
    resize();
  }
});
$('file').addEventListener('change', function () {
  const f = this.files[0];
  if (!f) return;
  const url = URL.createObjectURL(f);
  if (f.type.indexOf('video') === 0) useVideoFile(url); else useImage(url, 'Photo');
  this.value = '';
});
document.addEventListener('keydown', function (e) {
  const nav = Array.prototype.slice.call(document.querySelectorAll('[data-nav]'));
  let i = nav.indexOf(document.activeElement);
  if (S.viewMode === 2) { S.viewMode = 0; $('bar').style.opacity = ''; $('bView').textContent = 'View'; resize(); }
  if (e.key === 'ArrowRight') { nav[(i + 1) % nav.length].focus(); e.preventDefault(); }
  else if (e.key === 'ArrowLeft') { nav[(i - 1 + nav.length) % nav.length].focus(); e.preventDefault(); }
  else if (e.key === 'ArrowDown') { nav[Math.min(nav.length - 1, i + 5)].focus(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { nav[Math.max(0, i - 5)].focus(); e.preventDefault(); }
  else if (e.key === 'a') nudge(-0.25);
  else if (e.key === 'd') nudge(0.25);
});
document.addEventListener('visibilitychange', function () { if (document.hidden && S.stream) { stopCamera(); setStatus('Camera stopped while hidden. Press Camera to resume.'); } });
window.addEventListener('pagehide', stopCamera);

// ---------- loop ----------
function loop(t) {
  if (S.src && S.src !== 'image' && t - S.lastDetect > 350 && video.readyState >= 2) { S.lastDetect = t; detectNow(false); }
  if (S.dirty) computeShot();
  draw();
  requestAnimationFrame(loop);
}
resize();
requestAnimationFrame(loop);
$('bCam').focus();
if (/[?&]src=sample/.test(location.search)) useImage('samples/table-sample.png', 'Sample table');
else setStatus('Camera asks for camera permission. On the glasses this needs verified Developer Mode.');
window.__poolAR = { S: S };
