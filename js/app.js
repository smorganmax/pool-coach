// Phone view: table setup, recommendation, logging, stats, send-to-glasses.
import { TABLE, R, BALL_D, dist, sub, add, mul, norm, clampToTable, pocketById } from './geometry.js';
import { GAMES, GROUPS, ballInfo, rulesAfterPocket } from './rules.js';
import { recommend, SKILLS, SPEEDS, tipText, zoneName } from './engine.js';
import { encodeState, decodeState } from './codec.js';
import { computeStats, MISS_REASONS } from './stats.js';
import { tableSvg, ballSvg, tipSvg, TABLE_VIEWBOX } from './draw.js';
import { randomLayout, demoLayout } from './layouts.js';
import * as store from './store.js';
import { emit } from './hooks.js';
import * as tuning from './tuning.js';
import qrcode from '../vendor/qrcode.mjs';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (p) => (p === null || p === undefined) ? '\u2013' : Math.round(p * 100) + '%';

let data = store.load();
let rec = null, sel = 0, traySel = null, drag = null, missOpen = false;
const undo = [];
const svg = $('table');
svg.setAttribute('viewBox', TABLE_VIEWBOX);

// A layout shared by link (#g=..&b=..) replaces the current one.
(function loadFromHash() {
  const st = location.hash.length > 3 ? decodeState(location.hash) : null;
  if (st && st.balls.length) {
    data.settings.game = st.rules.game; data.settings.group = st.rules.group; data.settings.skill = SKILLS[st.skill] ? st.skill : data.settings.skill;
    data.layout.balls = st.balls;
    history.replaceState(null, '', location.pathname + location.search);
  }
})();

function state() { return { balls: data.layout.balls, rules: { game: data.settings.game, group: data.settings.group }, skill: data.settings.skill }; }
function selected() { return rec && rec.alternatives[sel] ? rec.alternatives[sel] : null; }
function pushUndo(extra) { undo.push({ balls: JSON.parse(JSON.stringify(data.layout.balls)), group: data.settings.group, extra: extra || null }); if (undo.length > 50) undo.shift(); }

let pending = 0, seq = 0;
function update() {
  store.save(data);
  emit('layout:changed', state());
  $('recBody').classList.add('thinking');
  const ticket = ++pending;
  setTimeout(function () {
    if (ticket !== pending) return;
    const t0 = performance.now();
    rec = recommend(state());
    rec.ms = Math.round(performance.now() - t0);
    seq++;
    sel = 0; missOpen = false;
    $('recBody').classList.remove('thinking');
    render();
  }, 30);
  renderTable();
  renderTray();
}

function view() {
  if (drag) return {};
  const shot = selected();
  return { shot: shot, safety: !shot || (rec && rec.safety && sel === 0 && shot.make < 0.4) ? rec && rec.safety : null, kick: rec && rec.kick, plan: sel === 0 && rec ? rec.plan : null, legal: rec ? rec.legal : [] };
}

function renderTable() { svg.innerHTML = tableSvg(state(), rec ? view() : {}, { uid: 'p', draggable: true }); }

function renderControls() {
  $('game').value = data.settings.game;
  $('group').value = data.settings.group;
  $('skill').value = data.settings.skill;
  $('groupWrap').hidden = data.settings.game !== '8';
}

function renderTray() {
  const on = {};
  data.layout.balls.forEach(function (b) { on[b.id] = true; });
  const missing = GAMES[data.settings.game].balls.filter(function (id) { return !on[id]; });
  if (traySel !== null && on[traySel]) traySel = null;
  $('tray').innerHTML = missing.length ? missing.map(function (id) {
    return '<button class="tray-ball' + (traySel === id ? ' sel' : '') + '" data-id="' + id + '" aria-label="place ' + esc(ballInfo(id).label) + '">' +
      '<svg viewBox="-1.3 -1.3 2.6 2.6">' + ballSvg({ id: id, x: 0, y: 0 }, { uid: 't' }) + '</svg></button>';
  }).join('') + '<span class="tray-hint">' + (traySel !== null ? 'Tap the table to place the ' + esc(ballInfo(traySel).label) : 'Tap a ball, then tap the table') + '</span>'
    : '<span class="tray-hint">All balls placed. Drag to move, drag off the table to remove.</span>';
}

function renderRec() {
  const box = $('recBody');
  if (!rec) { box.innerHTML = '<p class="muted">Thinking\u2026</p>'; return; }
  if (rec.error) { box.innerHTML = '<p class="warn">' + esc(rec.error) + '</p>'; $('logCard').hidden = true; return; }
  const o = selected();
  let h = '';
  if (o) {
    const sp = SPEEDS.find(function (s) { return s.id === o.speed; }).label;
    h += '<div class="rec-head"><svg class="rec-ball" viewBox="-1.3 -1.3 2.6 2.6">' + ballSvg({ id: o.ballId, x: 0, y: 0 }, { uid: 'r' }) + '</svg>' +
      '<div><div class="rec-title">' + esc(ballInfo(o.ballId).label) + ' \u2192 ' + esc(o.pocketName) + '</div>' +
      '<div class="rec-sub">' + Math.round(o.cut) + '\u00b0 cut' + (o.cut >= 4 ? ' ' + o.cutSide : '') + ' \u00b7 <b>' + pct(o.make) + '</b> to make' +
      (sel === 0 && rec.plan && rec.plan.complete ? ' \u00b7 run-out ' + pct(rec.plan.runoutP) : '') + '</div></div></div>';
    h += '<div class="rec-grid">' + tipSvg(o.tip, 76) + '<div class="rec-facts">' +
      '<div><span>Tip</span>' + esc(tipText(o.vert, o.side)) + '</div>' +
      '<div><span>Speed</span>' + sp + '</div>' +
      '<div><span>Cue ball to</span>' + (o.scratch ? 'scratch risk!' : esc(zoneName(o.cueEnd))) + '</div>' +
      '<div><span>Distances</span>CB\u2192OB ' + Math.round(o.dCG) + '\u2033 \u00b7 OB\u2192pocket ' + Math.round(o.dOP) + '\u2033</div></div></div>';
    h += '<p class="reason">' + esc(o.reason) + '</p>';
  } else {
    h += '<p class="warn">No makeable shot from here.</p>';
  }
  if (rec.safety && (!o || o.make < 0.4)) h += '<div class="safety"><b>Low odds.</b> ' + esc(rec.safety.text) + '</div>';
  if (rec.kick) h += '<div class="safety">' + esc(rec.kick.text) + '</div>';
  if (rec.alternatives.length > 1) {
    h += '<div class="alts"><span class="muted">Options:</span>' + rec.alternatives.map(function (a, i) {
      return '<button class="alt' + (i === sel ? ' sel' : '') + '" data-alt="' + i + '">' + a.ballId + ' \u2192 ' + a.pocketId + ' <b>' + pct(a.make) + '</b></button>';
    }).join('') + '</div>';
  }
  if (rec.plan && rec.plan.steps.length > 1 && sel === 0) {
    h += '<div class="plan"><span class="muted">Run-out plan:</span> ' + rec.plan.steps.map(function (s, i) {
      return '<span class="step">' + (i + 1) + '. ' + s.ballId + '\u2192' + s.pocketId + '</span>';
    }).join(' ') + (rec.plan.complete ? ' <b>(' + pct(rec.plan.runoutP) + ' to run out)</b>' : ' <span class="muted">(no clean finish found)</span>') + '</div>';
  }
  h += '<p class="tiny muted">Checked ' + rec.considered + ' shot options in ' + rec.ms + ' ms. Make % assumes ' + esc(SKILLS[data.settings.skill].label.toLowerCase()) + ' accuracy.</p>';
  box.innerHTML = h;
  $('logCard').hidden = !o;
  renderLog();
}

function renderLog() {
  const o = selected();
  if (!o) return;
  const s = store.currentSession(data);
  const made = s.shots.filter(function (x) { return x.result === 'make'; }).length;
  $('logSummary').textContent = 'This session: ' + made + '/' + s.shots.length + ' made';
  $('missReasons').hidden = !missOpen;
  $('missReasons').innerHTML = Object.keys(MISS_REASONS).map(function (k) { return '<button class="reason-btn" data-reason="' + k + '">' + MISS_REASONS[k] + '</button>'; }).join('');
}

function logShot(result, reason) {
  const o = selected();
  if (!o) return;
  const s = store.currentSession(data);
  const shot = {
    id: 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), t: new Date().toISOString(), game: data.settings.game,
    ballId: o.ballId, pocketId: o.pocketId, cut: Math.round(o.cut * 10) / 10, dCG: Math.round(o.dCG), dOP: Math.round(o.dOP),
    speed: o.speed, vert: o.vert, side: o.side, predicted: Math.round(o.make * 1000) / 1000, recommended: sel === 0,
    pocketType: pocketById(o.pocketId).type, predEnd: o.cueEnd && !o.scratch ? { x: Math.round(o.cueEnd.x * 10) / 10, y: Math.round(o.cueEnd.y * 10) / 10 } : null, source: 'manual',
    result: result, reason: reason || null, layout: data.layout.balls.map(function (b) { return [b.id, Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10]; }),
  };
  pushUndo({ sessionId: s.id, shotId: shot.id });
  s.shots.push(shot);
  emit('shot:logged', shot);
  if (result === 'make') {
    // Apply the result: ball goes down, cue ball moves to the predicted spot (drag it to where it really stopped).
    data.layout.balls = data.layout.balls.filter(function (b) { return b.id !== o.ballId; }).map(function (b) {
      return b.id === 0 ? (o.scratch ? b : { id: 0, x: o.cueEnd.x, y: o.cueEnd.y }) : b;
    });
    data.settings.group = rulesAfterPocket({ game: data.settings.game, group: data.settings.group }, o.ballId).group;
    toast('Make logged. Cue ball moved to the predicted spot; drag it if it stopped elsewhere.');
  } else {
    toast('Miss logged (' + MISS_REASONS[reason] + '). Move the balls to where they ended up.');
  }
  renderControls();
  update();
}

function toast(msg) {
  const t = $('toast');
  t.innerHTML = esc(msg) + ' <button id="toastUndo">Undo</button>';
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(function () { t.hidden = true; }, 5000);
}

function doUndo() {
  const u = undo.pop();
  if (!u) return;
  data.layout.balls = u.balls;
  data.settings.group = u.group;
  if (u.extra && u.extra.shotId) {
    const s = data.sessions.find(function (x) { return x.id === u.extra.sessionId; });
    if (s) s.shots = s.shots.filter(function (x) { return x.id !== u.extra.shotId; });
  }
  $('toast').hidden = true;
  renderControls();
  update();
}

// ---------- pointer handling on the table ----------
function toSvg(e) {
  const p = svg.createSVGPoint();
  p.x = e.clientX; p.y = e.clientY;
  const m = svg.getScreenCTM();
  const q = p.matrixTransform(m.inverse());
  return { x: q.x, y: q.y };
}
function separate(ball) {
  for (let it = 0; it < 20; it++) {
    let moved = false;
    data.layout.balls.forEach(function (o) {
      if (o.id === ball.id) return;
      const d = dist(o, ball);
      if (d < BALL_D) {
        const n = d < 1e-6 ? { x: 1, y: 0 } : norm(sub(ball, o));
        const p = clampToTable(add(o, mul(n, BALL_D + 0.01)));
        ball.x = p.x; ball.y = p.y; moved = true;
      }
    });
    if (!moved) break;
  }
}
svg.addEventListener('pointerdown', function (e) {
  const pt = toSvg(e);
  const g = e.target.closest ? e.target.closest('.ball') : null;
  if (g) {
    const id = Number(g.dataset.id);
    const b = data.layout.balls.find(function (x) { return x.id === id; });
    drag = { id: id, dx: b.x - pt.x, dy: b.y - pt.y, start: pt, moved: false };
    svg.setPointerCapture(e.pointerId);
    e.preventDefault();
    return;
  }
  if (traySel !== null && pt.x > -1 && pt.x < TABLE.W + 1 && pt.y > -1 && pt.y < TABLE.L + 1) {
    pushUndo();
    const p = clampToTable(pt);
    const b = { id: traySel, x: p.x, y: p.y };
    data.layout.balls.push(b);
    separate(b);
    const on = {};
    data.layout.balls.forEach(function (x) { on[x.id] = true; });
    const next = GAMES[data.settings.game].balls.find(function (id) { return !on[id]; });
    traySel = next === undefined ? null : next;
    update();
  }
});
svg.addEventListener('pointermove', function (e) {
  if (!drag) return;
  const pt = toSvg(e);
  if (!drag.moved && dist(pt, drag.start) < 0.6) return;
  if (!drag.moved) { pushUndo(); drag.moved = true; }
  const b = data.layout.balls.find(function (x) { return x.id === drag.id; });
  b.x = pt.x + drag.dx; b.y = pt.y + drag.dy;
  renderTable();
});
function endDrag() {
  if (!drag) return;
  const d = drag;
  drag = null;
  if (!d.moved) { renderTable(); return; }
  const b = data.layout.balls.find(function (x) { return x.id === d.id; });
  if (b.x < -2.5 || b.x > TABLE.W + 2.5 || b.y < -2.5 || b.y > TABLE.L + 2.5) {
    data.layout.balls = data.layout.balls.filter(function (x) { return x.id !== d.id; });
  } else {
    const p = clampToTable(b); b.x = p.x; b.y = p.y; separate(b);
  }
  update();
}
svg.addEventListener('pointerup', endDrag);
svg.addEventListener('pointercancel', endDrag);

// ---------- controls ----------
$('tray').addEventListener('click', function (e) {
  const b = e.target.closest('.tray-ball');
  if (!b) return;
  const id = Number(b.dataset.id);
  traySel = traySel === id ? null : id;
  renderTray();
});
$('game').addEventListener('change', function () {
  pushUndo();
  data.settings.game = this.value;
  if (this.value !== '8') data.settings.group = 'open';
  data.layout.balls = demoLayout(this.value);
  renderControls(); update();
});
$('group').addEventListener('change', function () { data.settings.group = this.value; update(); });
$('skill').addEventListener('change', function () { data.settings.skill = this.value; update(); });
$('btnRandom').addEventListener('click', function () { pushUndo(); data.layout.balls = randomLayout(data.settings.game); if (data.settings.game === '8') data.settings.group = 'open'; renderControls(); update(); });
$('btnClear').addEventListener('click', function () { pushUndo(); data.layout.balls = []; traySel = 0; update(); });
$('btnUndo').addEventListener('click', doUndo);
$('recBody').addEventListener('click', function (e) {
  const a = e.target.closest('[data-alt]');
  if (a) { sel = Number(a.dataset.alt); missOpen = false; render(); }
});
$('btnMake').addEventListener('click', function () { logShot('make'); });
$('btnMiss').addEventListener('click', function () { missOpen = !missOpen; renderLog(); });
$('missReasons').addEventListener('click', function (e) { const b = e.target.closest('[data-reason]'); if (b) logShot('miss', b.dataset.reason); });
$('toast').addEventListener('click', function (e) { if (e.target.id === 'toastUndo') doUndo(); });

// ---------- stats ----------
function bars(rows) {
  return '<table class="stats"><tbody>' + rows.map(function (r) {
    return '<tr><td>' + esc(r.label) + '</td><td class="bar"><i style="width:' + (r.pct ? Math.round(r.pct * 100) : 0) + '%"></i></td><td>' + (r.n ? pct(r.pct) + ' <span class="muted">(' + r.makes + '/' + r.n + ')</span>' : '<span class="muted">\u2013</span>') + '</td></tr>';
  }).join('') + '</tbody></table>';
}
function renderStats() {
  const scope = $('statsScope').value;
  const shots = scope === 'session' ? store.currentSession(data).shots : store.allShots(data);
  const s = computeStats(shots);
  let h = '<div class="big-stat"><b>' + pct(s.pct) + '</b> made <span class="muted">(' + s.makes + '/' + s.total + ')</span></div>';
  if (s.expectedPct !== null) h += '<p class="muted">Expected for these shots at your skill setting: ' + pct(s.expectedPct) + '.</p>';
  h += '<h3>By cut angle</h3>' + bars(s.byCut) + '<h3>By total distance</h3>' + bars(s.byDistance) + '<h3>By spin</h3>' + bars(s.bySpin);
  const mr = Object.keys(s.missReasons);
  h += '<h3>Misses</h3>' + (mr.length ? '<ul class="misses">' + mr.map(function (k) { return '<li>' + esc(MISS_REASONS[k] || k) + ': <b>' + s.missReasons[k] + '</b></li>'; }).join('') + '</ul>' : '<p class="muted">No misses logged yet.</p>');
  const recent = shots.slice(-12).reverse();
  h += '<h3>Recent shots</h3>' + (recent.length ? '<ul class="recent">' + recent.map(function (x) {
    return '<li class="' + x.result + '">' + (x.result === 'make' ? '\u2713' : '\u2717') + ' ' + x.ballId + ' \u2192 ' + x.pocketId + ' \u00b7 ' + Math.round(x.cut) + '\u00b0 \u00b7 ' + x.vert + ' ' + x.speed + (x.reason ? ' \u00b7 ' + esc(MISS_REASONS[x.reason] || x.reason) : '') + '</li>';
  }).join('') + '</ul>' : '<p class="muted">Log a few shots to see stats.</p>');
  h += '<p class="tiny muted">' + data.sessions.length + ' session(s) stored on this phone. Drill suggestions from your misses are coming in a later version.</p>';
  $('statsBody').innerHTML = h;
}
$('btnStats').addEventListener('click', function () { renderStats(); $('statsDlg').showModal(); });
$('statsScope').addEventListener('change', renderStats);
$('btnNewSession').addEventListener('click', function () { store.newSession(data); store.save(data); emit('session:started', store.currentSession(data)); renderStats(); renderLog(); });
$('btnExport').addEventListener('click', function () {
  const blob = new Blob([store.exportJson(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'pool-coach-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
});
$('fileImport').addEventListener('change', function () {
  const file = this.files[0];
  if (!file) return;
  file.text().then(function (txt) {
    try { const n = store.importJson(data, txt); store.save(data); alert('Imported ' + n + ' shot(s).'); renderStats(); }
    catch (err) { alert(err.message); }
  });
  this.value = '';
});
$('btnCloseStats').addEventListener('click', function () { $('statsDlg').close(); });

// ---------- send to glasses ----------
function glassesUrl() { return new URL('glasses.html', location.href).href.split('#')[0] + '#' + encodeState(state()); }
$('btnGlasses').addEventListener('click', function () {
  const url = glassesUrl();
  $('glassesUrl').value = url;
  $('glassesOpen').href = url;
  try {
    const qr = qrcode(0, 'L');
    // Glasses only recognize Meta's install-link format, not a plain URL (see docs/GLASSES_SETUP.md).
    qr.addData('fb-viewapp://web_app_deep_link?appName=' + encodeURIComponent('Pool Coach') + '&appUrl=' + encodeURIComponent(url));
    qr.make();
    $('glassesQr').innerHTML = qr.createSvgTag({ cellSize: 3, margin: 2, scalable: true });
  } catch (e) { $('glassesQr').textContent = 'Link too long for a QR code.'; }
  $('glassesDlg').showModal();
});
$('glassesCopy').addEventListener('click', function () {
  const url = $('glassesUrl').value;
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { $('glassesCopy').textContent = 'Copied!'; }, function () { $('glassesUrl').select(); document.execCommand('copy'); $('glassesCopy').textContent = 'Copied!'; });
  setTimeout(function () { $('glassesCopy').textContent = 'Copy link'; }, 2000);
});
$('glassesShare').addEventListener('click', function () { if (navigator.share) navigator.share({ title: 'Pool Coach shot', url: $('glassesUrl').value }).catch(function () {}); });
$('glassesClose').addEventListener('click', function () { $('glassesDlg').close(); });
$('glassesShare').hidden = !navigator.share;

function render() { renderControls(); renderTable(); renderTray(); renderRec(); }

renderControls();
update();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(function () {});
window.__poolCoach = { get rec() { return rec; }, get data() { return data; }, get seq() { return seq; } }; // for tests

// table tuning badge
function renderTuneBadge() {
  const el = $('tuneBadge');
  if (!el) return;
  el.hidden = !tuning.isTuned();
  if (!el.hidden) $('tuneText').textContent = 'Table tuning: ' + tuning.getTuning().label + ' (' + tuning.getTuning().n + ' rail shot' + (tuning.getTuning().n > 1 ? 's' : '') + ')';
}
if ($('tuneReset')) $('tuneReset').addEventListener('click', function () { tuning.resetTuning(); });
tuning.onTuningChange(function () { renderTuneBadge(); update(); });
window.addEventListener('pageshow', function () { tuning.loadTuning(); renderTuneBadge(); });
renderTuneBadge();
