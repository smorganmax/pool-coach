// Session recorder (iPhone camera): one clip per shot in IndexedDB, auto-detected shot events with one-tap confirm,
// manual logging fallback, and a timeline with clip replay.
import * as store from './store.js';
import { createShotDetector } from './session/events.js';
import { fromEvent, shotFromOption, packLayout } from './session/shotlog.js';
import { detectTable, detectBalls, homographyFrom, CUSHION_CORNERS, POCKET_CORNERS } from './ar/vision.js';
import { applyH } from './ar/homography.js';
import { searchShots } from './engine.js';
import { pocketById, dist } from './geometry.js';
import { ballInfo, rulesAfterPocket } from './rules.js';
import { MISS_REASONS } from './stats.js';
import * as clips from './session/clipstore.js';
import { SegmentRecorder, pickMime } from './session/recorder.js';

const $ = function (id) { return document.getElementById(id); };
const esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
const video = $('video'), overlay = $('overlay'), octx = overlay.getContext('2d');
const proc = document.createElement('canvas'), pctx = proc.getContext('2d', { willReadFrequently: true });
const PW = 320;
let data = store.load();
const params = new URLSearchParams(location.search);
const viewId = params.get('session');
const S = { ses: null, stream: null, rec: null, det: createShotDetector(), auto: true, corners: null, tableCorners: CUSHION_CORNERS, cal: null, ref: null,
  taps: null, balls: [], lastManual: null, started: 0, rack: 1, timer: null, loop: null };
window.__rec = { events: 0, clips: 0, S: S };

function rules() { return { game: data.settings.game, group: data.settings.group }; }
function fmt(ms) { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function status(t) { $('status').textContent = t; }
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(function () { el.hidden = true; }, 3500); }
function persist() { store.save(data); }

// ---------- camera + recorder ----------
async function start() {
  data = store.load();
  S.ses = store.newSession(data);
  S.ses.kind = 'recorded'; S.ses.racks = [{ n: 1, t: 0 }]; S.ses.media = { mime: null, clips: 0 };
  S.rack = 1; S.started = performance.now();
  persist();
  $('bStart').hidden = true; $('bRack').hidden = false; $('bEnd').hidden = false;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  try {
    S.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    video.srcObject = S.stream; await video.play().catch(function () {});
    $('camHint').hidden = true;
    if (typeof MediaRecorder !== 'undefined') {
      S.rec = new SegmentRecorder(S.stream, { mime: pickMime() });
      S.rec.start();
      S.ses.media.mime = S.rec.mime || 'default';
      $('recDot').hidden = false;
      S.timer = setInterval(function () { $('recTime').textContent = fmt(performance.now() - S.started); }, 500);
      status('Recording. Finding the table...');
    } else status('This browser cannot record video; shots are still detected and logged.');
    S.loop = setInterval(tick, 330);
  } catch (e) {
    status('No camera (' + (e && e.name || e) + '). You can still log shots by hand below.');
  }
  render();
}

async function end() {
  clearInterval(S.loop); clearInterval(S.timer);
  if (S.rec) await S.rec.stop();
  if (S.stream) S.stream.getTracks().forEach(function (t) { t.stop(); });
  S.stream = null; S.rec = null; $('recDot').hidden = true;
  if (S.ses) { S.ses.endedAt = new Date().toISOString(); persist(); }
  const n = S.ses ? S.ses.shots.length : 0;
  status('Session saved: ' + n + ' shots. Open Insights to see your patterns.');
  $('bStart').hidden = false; $('bRack').hidden = true; $('bEnd').hidden = true;
  render();
}

function newRack() {
  if (!S.ses) return;
  S.rack++; S.ses.racks.push({ n: S.rack, t: Math.round(performance.now() - S.started) });
  S.det.reset(); persist(); toast('Rack ' + S.rack + ' started.'); render();
}

function thumb() {
  if (!video.videoWidth) return null;
  const c = document.createElement('canvas'); c.width = 160; c.height = Math.round(160 * video.videoHeight / video.videoWidth);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  try { return c.toDataURL('image/jpeg', 0.6); } catch (e) { return null; }
}

async function cutClip(shot) {
  if (!S.rec) return;
  const seg = await S.rec.cut();
  if (!seg || !seg.blob.size) return;
  const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  try {
    await clips.putClip({ id: id, sessionId: S.ses.id, shotId: shot.id, blob: seg.blob, mime: seg.mime, start: seg.start, end: seg.end, thumb: thumb() });
    shot.clipId = id; shot.clip = { start: Math.round(seg.start), end: Math.round(seg.end) };
    S.ses.media.clips++; window.__rec.clips++;
    persist(); render();
  } catch (e) { toast('Could not save the clip: ' + (e.message || e)); }
}

// ---------- detection ----------
function grab() {
  if (!video.videoWidth) return null;
  const f = PW / video.videoWidth;
  proc.width = PW; proc.height = Math.round(video.videoHeight * f);
  pctx.drawImage(video, 0, 0, proc.width, proc.height);
  return { img: pctx.getImageData(0, 0, proc.width, proc.height), f: f };
}
function tick() {
  const g = grab();
  if (!g) return;
  if (!S.cal && !S.taps) {
    const t = detectTable(g.img);
    if (!t.error) {
      S.corners = t.corners.map(function (c) { return { x: c.x / g.f, y: c.y / g.f }; });
      S.tableCorners = CUSHION_CORNERS; S.ref = t.ref; S.cal = homographyFrom(S.corners, S.tableCorners);
      if (S.cal) status('Table found and locked. ' + (S.auto ? 'Shots are detected automatically; confirm each with one tap.' : 'Log shots by hand.'));
    }
  }
  if (S.cal) {
    const sc = S.corners.map(function (c) { return { x: c.x * g.f, y: c.y * g.f }; });
    const calP = homographyFrom(sc, S.tableCorners);
    if (!S.ref) { const t = detectTable(g.img); S.ref = t.ref || { h: 150, v: 0.45 }; }
    S.balls = detectBalls(g.img, calP, S.ref).map(function (b) { return { id: b.id, x: b.x, y: b.y }; });
    if (S.auto && S.ses) {
      const ev = S.det.push({ t: Math.round(performance.now() - S.started), balls: S.balls });
      if (ev) onEvent(ev);
    }
  }
  drawOverlay();
}

async function onEvent(ev) {
  window.__rec.events++;
  const lm = S.lastManual;
  if (lm && ev.t1 - lm.t < 15000 && !lm.shot.layoutAfter) {
    lm.shot.layoutAfter = packLayout(ev.after);
    if (ev.cueEnd) lm.shot.actualEnd = { x: Math.round(ev.cueEnd.x * 10) / 10, y: Math.round(ev.cueEnd.y * 10) / 10 };
    S.lastManual = null; persist(); render(); return;
  }
  const shot = fromEvent(ev, rules(), data.settings.skill, { game: data.settings.game, rack: S.rack, tRel: ev.t1, tStart: ev.t0 });
  if (!shot) return;
  S.ses.shots.push(shot);
  if (shot.result === 'make') data.settings.group = rulesAfterPocket(rules(), shot.ballId).group;
  persist(); render();
  await cutClip(shot);
}

// manual logging (fallback, or when detection can't see the table)
function manual(result, reason) {
  if (!S.ses) { start(); toast('Session started.'); }
  if (!S.ses) return;
  const before = S.det.settled || (S.balls.length ? S.balls : data.layout.balls);
  const r = searchShots({ balls: before, rules: rules(), skill: data.settings.skill });
  const o = r.options && r.options[0];
  const extra = { result: result, reason: reason || null, game: data.settings.game, rack: S.rack, tRel: Math.round(performance.now() - S.started), layout: packLayout(before), source: 'manual', confirmed: true };
  const shot = o ? shotFromOption(o, extra) : Object.assign({ id: 'x' + Date.now().toString(36), t: new Date().toISOString() }, extra);
  S.ses.shots.push(shot);
  S.lastManual = { shot: shot, t: extra.tRel };
  persist(); render();
  cutClip(shot);
  toast((result === 'make' ? 'Make' : 'Miss') + ' logged.');
}

// ---------- overlay ----------
function contentRect() {
  const W = video.clientWidth, H = video.clientHeight, vw = video.videoWidth || 16, vh = video.videoHeight || 9;
  const k = Math.min(W / vw, H / vh);
  return { x: (W - vw * k) / 2, y: (H - vh * k) / 2, k: k, W: W, H: H };
}
function drawOverlay() {
  const r = contentRect(), dpr = window.devicePixelRatio || 1;
  if (overlay.width !== Math.round(r.W * dpr)) { overlay.width = Math.round(r.W * dpr); overlay.height = Math.round(r.H * dpr); }
  octx.setTransform(dpr, 0, 0, dpr, 0, 0); octx.clearRect(0, 0, r.W, r.H);
  const P = function (p) { return { x: r.x + p.x * r.k, y: r.y + p.y * r.k }; };
  if (S.taps) {
    octx.fillStyle = '#ffd34d';
    S.taps.forEach(function (t) { const q = P(t); octx.beginPath(); octx.arc(q.x, q.y, 7, 0, 7); octx.fill(); });
  }
  if (!S.cal) return;
  const T = function (p) { return P(applyH(S.cal.H, p)); };
  octx.strokeStyle = 'rgba(255,211,77,.9)'; octx.lineWidth = 2; octx.beginPath();
  [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 100 }, { x: 0, y: 100 }].forEach(function (c, i) { const q = T(c); if (i) octx.lineTo(q.x, q.y); else octx.moveTo(q.x, q.y); });
  octx.closePath(); octx.stroke();
  octx.font = 'bold 12px system-ui'; octx.textAlign = 'center'; octx.textBaseline = 'middle';
  S.balls.forEach(function (b) {
    const q = T(b); const info = ballInfo(b.id);
    octx.strokeStyle = b.id === 0 ? '#fff' : info.color; octx.lineWidth = 2.5;
    octx.beginPath(); octx.arc(q.x, q.y, 9, 0, 7); octx.stroke();
    if (b.id) { octx.fillStyle = '#fff'; octx.fillText(String(b.id), q.x, q.y - 16); }
  });
  if (S.det.moving) { octx.fillStyle = 'rgba(255,80,80,.9)'; octx.fillText('balls moving...', r.W / 2, r.H - 14); }
}
overlay.addEventListener('pointerdown', function (e) {
  if (!S.taps) return;
  const b = overlay.getBoundingClientRect(), r = contentRect();
  S.taps.push({ x: (e.clientX - b.left - r.x) / r.k, y: (e.clientY - b.top - r.y) / r.k });
  const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
  if (S.taps.length < 4) status('Tap the ' + names[S.taps.length] + ' corner pocket.');
  else {
    S.corners = S.taps; S.taps = null; S.tableCorners = POCKET_CORNERS; S.cal = homographyFrom(S.corners, S.tableCorners);
    S.det.reset(); $('bCal').classList.remove('on');
    status(S.cal ? 'Calibrated and locked.' : 'Those taps did not make a table shape. Try Calibrate again.');
  }
  drawOverlay();
});

// ---------- pending confirmations + timeline ----------
function shotLabel(s) {
  const pk = pocketById(s.pocketId);
  return (s.result === 'make' ? 'Made ' : 'Missed ') + (s.ballId ? ballInfo(s.ballId).label : 'ball') + (pk ? ' \u2192 ' + pk.name : '') +
    (s.reason ? ' (' + MISS_REASONS[s.reason] + ')' : '');
}
function viewSession() { return viewId ? data.sessions.find(function (x) { return x.id === viewId; }) : S.ses; }
function render() {
  const ses = viewSession();
  const shots = ses ? ses.shots : [];
  const pend = S.ses ? shots.filter(function (s) { return s.confirmed === false; }) : [];
  $('pending').innerHTML = pend.map(function (s) {
    return '<div class="card pending" data-id="' + s.id + '"><div class="pend-head"><b>Detected:</b> ' + esc(shotLabel(s)) + (s.uncertain ? ' <span class="warn">check this</span>' : '') + '</div>' +
      '<div class="row"><button class="primary" data-act="ok">&#10003; Correct</button>' +
      (s.result === 'make' ? '<button class="miss" data-act="miss">It was a miss</button>' : '<button class="make" data-act="make">It was a make</button>') +
      Object.keys(MISS_REASONS).filter(function (k) { return k !== 'kick'; }).map(function (k) { return '<button class="small" data-act="r:' + k + '">' + MISS_REASONS[k] + '</button>'; }).join('') +
      '<button class="small ghost-btn" data-act="del">Not a shot</button></div></div>';
  }).join('');
  $('tlMeta').textContent = ses ? shots.length + ' shots' + (ses.racks ? ', ' + ses.racks.length + ' rack' + (ses.racks.length > 1 ? 's' : '') : '') : '';
  let lastRack = null;
  $('timeline').innerHTML = shots.map(function (s, i) {
    let head = '';
    if (s.rack && s.rack !== lastRack) { head = '<li class="rack">Rack ' + s.rack + '</li>'; lastRack = s.rack; }
    return head + '<li class="' + s.result + (s.confirmed === false ? ' unconf' : '') + '"><span class="tl-n">#' + (i + 1) + '</span><span class="tl-t">' + (typeof s.tRel === 'number' ? fmt(s.tRel) : '') + '</span>' +
      '<span class="tl-l">' + esc(shotLabel(s)) + ' <small>' + (s.source || 'manual') + (s.confirmed === false ? ', unconfirmed' : '') + '</small></span>' +
      (s.clipId ? '<button class="small" data-replay="' + s.clipId + '" data-shot="' + s.id + '">&#9654; Replay</button>' : '<span class="small muted">no clip</span>') + '</li>';
  }).reverse().join('') || '<li class="muted">No shots yet.</li>';
  clips.usage().then(function (u) { if (u && u.usage !== undefined) $('storage').textContent = 'Clip storage on this device: ' + (u.usage / 1048576).toFixed(1) + ' MB used of ~' + Math.round(u.quota / 1048576) + ' MB.'; }).catch(function () {});
}
$('pending').addEventListener('click', function (e) {
  const b = e.target.closest('button'); if (!b) return;
  const id = b.closest('.pending').dataset.id; const s = S.ses.shots.find(function (x) { return x.id === id; });
  const act = b.dataset.act;
  if (act === 'del') { S.ses.shots = S.ses.shots.filter(function (x) { return x !== s; }); if (s.clipId) clips.deleteClip(s.clipId); }
  else {
    if (act === 'make') { s.result = 'make'; s.reason = null; }
    if (act === 'miss') { s.result = 'miss'; }
    if (act.indexOf('r:') === 0) { s.result = 'miss'; s.reason = act.slice(2); }
    s.confirmed = true;
  }
  persist(); render();
});
$('timeline').addEventListener('click', async function (e) {
  const b = e.target.closest('button[data-replay]'); if (!b) return;
  const c = await clips.getClip(b.dataset.replay);
  if (!c) { toast('Clip not found on this device.'); return; }
  const rv = $('rv');
  if (rv.src) URL.revokeObjectURL(rv.src);
  rv.src = URL.createObjectURL(c.blob);
  $('rvInfo').textContent = 'Clip ' + fmt(c.start) + ' - ' + fmt(c.end) + ' (' + (c.blob.size / 1048576).toFixed(1) + ' MB, ' + c.mime + ')';
  $('replay').showModal();
  rv.play().catch(function () {});
});
$('rvClose').onclick = function () { $('rv').pause(); $('replay').close(); };

// ---------- buttons ----------
$('bStart').onclick = start;
$('bEnd').onclick = end;
$('bRack').onclick = newRack;
$('bAuto').onclick = function () { S.auto = !S.auto; this.classList.toggle('on', S.auto); this.textContent = 'Auto-detect: ' + (S.auto ? 'On' : 'Off'); S.det.reset(); };
$('bCal').onclick = function () {
  if (S.taps) { S.taps = null; this.classList.remove('on'); status('Calibration cancelled.'); return; }
  S.taps = []; S.cal = null; this.classList.add('on'); status('Tap the top-left corner pocket on the video (top = far end).');
};
$('mMake').onclick = function () { manual('make'); };
$('mMiss').onclick = function () { const r = $('mReasons'); r.hidden = !r.hidden; };
$('mReasons').innerHTML = Object.keys(MISS_REASONS).map(function (k) { return '<button class="small" data-r="' + k + '">' + MISS_REASONS[k] + '</button>'; }).join('');
$('mReasons').addEventListener('click', function (e) { const b = e.target.closest('button'); if (!b) return; $('mReasons').hidden = true; manual('miss', b.dataset.r); });
window.addEventListener('resize', drawOverlay);
window.addEventListener('pagehide', function () { if (S.ses) persist(); });

if (viewId) {
  const ses = viewSession();
  document.querySelector('.cam').hidden = true; document.querySelectorAll('.row').forEach(function (r) { r.hidden = true; });
  status(ses ? 'Session from ' + new Date(ses.startedAt).toLocaleString() + '. Tap Replay on any shot.' : 'Session not found.');
}
render();
