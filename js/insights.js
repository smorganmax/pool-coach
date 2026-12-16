// Insights: post-session analysis + adaptive drills.
import * as store from './store.js';
import { analyze, DIMENSIONS } from './analysis.js';
import { LIBRARY, buildLibraryDrill, drillsForWeaknesses, generateDrill, nextLevel, LEVEL_NAMES } from './drills.js';
import { SKILLS } from './engine.js';
import { tableSvg, TABLE_VIEWBOX } from './draw.js';
import { synthSessions } from './demo-sessions.js';

const $ = function (id) { return document.getElementById(id); };
const esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
const pct = function (v) { return v === null || v === undefined ? '-' : Math.round(v * 100) + '%'; };
const demo = /[?&]demo=1/.test(location.search);
let data = store.load();
data.drills = data.drills || {};
const sessions = demo ? synthSessions() : data.sessions;
let A = null, gen = [];
window.__insights = { ready: false };

function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(function () { el.hidden = true; }, 3500); }
function levelOf(key) { return (data.drills[key] && data.drills[key].level) || null; }

function render() {
  A = analyze(sessions);
  $('banner').innerHTML = demo ? '<div class="demo-banner">Demo data (90 made-up shots). Nothing here is saved to your log. <a href="insights.html" style="color:#ffd34d">Show my data</a></div>' :
    A.n < 15 ? '<div class="demo-banner">' + (A.n ? 'Only ' + A.n + ' shots logged so far.' : 'No shots logged yet.') + ' Patterns get reliable after about 30-50 shots. <a href="insights.html?demo=1" style="color:#ffd34d">Preview with demo data</a></div>' : '';
  const cal = A.calibration;
  const fit = cal.bestSkill;
  $('summary').innerHTML = '<h2>Your game</h2><div class="kpis">' +
    '<div class="kpi"><b>' + A.n + '</b><span>shots logged</span></div>' +
    '<div class="kpi"><b>' + pct(A.pct) + '</b><span>made</span></div>' +
    '<div class="kpi"><b>' + pct(A.expected) + '</b><span>predicted by the engine</span></div>' +
    '<div class="kpi"><b>' + (A.position.n ? Math.round(A.position.mean) + '"' : '-') + '</b><span>avg cue-ball position error' + (A.position.n ? ' (' + pct(A.position.inZone) + ' within 6")' : '') + '</span></div>' +
    '<div class="kpi"><b>' + (fit ? SKILLS[fit].label : '-') + '</b><span>skill your results fit best' + (fit && fit !== data.settings.skill && !demo ? ' <button id="useSkill" class="small">Use it</button>' : '') + '</span></div></div>';
  if ($('useSkill')) $('useSkill').onclick = function () { data.settings.skill = fit; store.save(data); toast('Skill set to ' + SKILLS[fit].label + '. Recommendations now use your real aim.'); render(); };

  $('weak').innerHTML = A.weaknesses.length ? '<h2 style="margin:14px 2px 0">Top ' + A.weaknesses.length + ' things to work on</h2>' + A.weaknesses.map(function (w, i) {
    return '<div class="card weak"><h3><span class="rank">' + (i + 1) + '</span>' + esc(w.title) + '</h3><p>' + esc(w.text) + '</p><button class="primary small" data-gen="' + i + '">Practice this</button></div>';
  }).join('') : (A.n ? '<div class="card">No clear weak spots yet. Keep logging; patterns need a few shots in each category.</div>' : '');

  const levels = {}; Object.keys(data.drills).forEach(function (k) { levels[k] = data.drills[k].level; });
  gen = drillsForWeaknesses(A.weaknesses, levels, 11);
  $('genDrills').innerHTML = gen.length ? gen.map(function (d, i) { return card(d, 'g' + i, 'For: ' + d.why); }).join('') : '<p class="muted">Drills appear here once Insights finds a weakness.</p>';
  $('libDrills').innerHTML = LIBRARY.map(function (def) { const d = buildLibraryDrill(def.key, levelOf('lib:' + def.key) || 1); return d ? card(d, 'l:' + def.key, def.type === 'run' ? 'Run-out' : 'Single shot') : ''; }).join('');

  $('breakdown').innerHTML = '<h2>Make % by category</h2><p class="legend">Bar = your make %, <u></u> = what the engine predicted for those shots. Red = more than 10 points under.</p>' +
    Object.keys(DIMENSIONS).map(function (k) {
      return '<h3 style="font-size:14px;margin:10px 0 4px">' + DIMENSIONS[k].title + '</h3><div class="bars">' + A.dims[k].map(function (b) {
        const low = b.expected !== null && b.pct < b.expected - 0.1;
        return '<div class="bar-row"><span>' + esc(b.label) + '</span><div class="bar"><i class="' + (low ? 'low' : '') + '" style="width:' + Math.round(b.pct * 100) + '%"></i>' +
          (b.expected !== null ? '<u style="left:' + Math.round(b.expected * 100) + '%"></u>' : '') + '</div><span>' + pct(b.pct) + ' <small class="muted">(' + b.n + ')</small></span></div>';
      }).join('') + '</div>';
    }).join('') +
    '<h3 style="font-size:14px;margin:10px 0 4px">Miss reasons</h3><div class="bars">' + A.reasons.map(function (r) {
      return '<div class="bar-row"><span>' + esc(r.label) + '</span><div class="bar"><i class="low" style="width:' + Math.round(r.share * 100) + '%"></i></div><span>' + r.n + ' <small class="muted">(' + pct(r.share) + ')</small></span></div>';
    }).join('') + '</div>';

  $('calib').innerHTML = '<h2>Predicted vs actual</h2><p class="legend">How well the engine\'s make % matches your results. If you make more than predicted, raise your skill setting; if less, lower it.</p>' +
    '<table class="cal"><tr><th>Engine said</th><th>Shots</th><th>Predicted</th><th>You made</th></tr>' + cal.bins.map(function (b) {
      return '<tr><td>' + b.label + '</td><td>' + b.n + '</td><td>' + pct(b.predicted) + '</td><td>' + pct(b.actual) + '</td></tr>';
    }).join('') + '</table>';

  $('sessions').innerHTML = '<h2>Sessions</h2><ul class="ses-list">' + sessions.slice().reverse().map(function (s) {
    const m = s.shots.filter(function (x) { return x.result === 'make'; }).length;
    return '<li>' + new Date(s.startedAt).toLocaleDateString() + ' ' + new Date(s.startedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ': ' + s.shots.length + ' shots, ' + pct(s.shots.length ? m / s.shots.length : null) +
      (s.kind === 'recorded' && !demo ? ' <a href="record.html?session=' + s.id + '" style="color:#ffd34d">timeline &amp; clips</a>' : '') + '</li>';
  }).join('') + '</ul>';
  window.__insights = { ready: true, n: A.n, weaknesses: A.weaknesses.map(function (w) { return w.key; }), gen: gen.length };
}

function mini(d) {
  let z = d.zone ? '<circle class="drill-zone" cx="' + d.zone.x + '" cy="' + d.zone.y + '" r="' + d.zone.r + '"/>' : '';
  return '<svg class="table" viewBox="' + TABLE_VIEWBOX + '">' + tableSvg({ balls: d.balls }, { shot: d.shot }, { mini: true, uid: 'm' + Math.random().toString(36).slice(2, 6) }) + z + '</svg>';
}
function card(d, ref, sub) {
  const best = data.drills[d.key] && data.drills[d.key].sets.length ? Math.max.apply(null, data.drills[d.key].sets.map(function (s) { return s.made; })) : null;
  return '<button class="drill-card" data-drill="' + ref + '">' + mini(d) + '<span><b>' + esc(d.name) + '</b><span class="tag">L' + d.level + ' ' + LEVEL_NAMES[d.level] + '</span><span class="tag">goal ' + (d.type === 'run' ? d.goal.made + '/' + d.goal.of + ' racks' : d.goal.made + '/' + d.goal.of) + '</span><br><small>' + esc(sub) + (best !== null ? ' \u00b7 best ' + best : '') + '</small></span></button>';
}

// ---------- drill session ----------
let cur = null;
function openDrill(ref, level) {
  let d;
  if (ref[0] === 'g') {
    const base = gen[Number(ref.slice(1))];
    d = level ? generateDrill(base.spec, level, 11 + Math.floor(Math.random() * 1000)) : base;
    if (d) d.why = base.why;
  } else d = buildLibraryDrill(ref.slice(2), level || levelOf('lib:' + ref.slice(2)) || 1, Math.floor(Math.random() * 1000));
  if (!d) { toast('Could not build that drill.'); return; }
  cur = { ref: ref, d: d, attempts: [] };
  drawDrill();
  if (!$('drillDlg').open) $('drillDlg').showModal();
}
function successes() { return cur.attempts.filter(function (a) { return a.ok; }).length; }
function drawDrill() {
  const d = cur.d, of = d.goal.of, done = cur.attempts.length >= of;
  const zone = d.zone ? '<circle class="drill-zone" cx="' + d.zone.x.toFixed(2) + '" cy="' + d.zone.y.toFixed(2) + '" r="' + d.zone.r + '"/>' : '';
  let buttons;
  if (done) {
    const made = successes(), nl = nextLevel(d.level, made, of, d.goal);
    buttons = '<p><b>' + made + ' / ' + of + '</b> ' + (made >= d.goal.made ? 'Goal reached!' : 'Goal was ' + d.goal.made + '.') + ' ' +
      (nl > d.level ? 'Moving up to level ' + nl + '.' : nl < d.level ? 'Dropping to level ' + nl + ' to build it back up.' : 'Staying at level ' + nl + '.') + '</p>' +
      '<div class="row"><button class="primary" id="dAgain">Next set (L' + nl + ')</button><button id="dClose">Done</button></div>';
  } else if (d.type === 'run') {
    const n = d.balls.length - 1;
    buttons = '<p>Rack ' + (cur.attempts.length + 1) + ' of ' + of + ': how many balls did you run? (target ' + d.runTarget + ')</p><div class="row">' +
      Array.from({ length: n + 1 }, function (_, i) { return '<button class="small ' + (i >= d.runTarget ? 'make' : '') + '" data-run="' + i + '">' + i + '</button>'; }).join('') + '</div>';
  } else {
    buttons = '<p>Attempt ' + (cur.attempts.length + 1) + ' of ' + of + '</p><div class="row">' +
      (d.zone ? '<button class="make" data-a="hit">Made + in zone</button><button data-a="made">Made, missed zone</button>' : '<button class="make" data-a="hit">Made</button>') +
      '<button class="miss" data-a="miss">Missed</button>' + (cur.attempts.length ? '<button class="small ghost-btn" data-a="undo">Undo</button>' : '') + '</div>';
  }
  $('drillBody').innerHTML = '<div class="drill-view"><svg class="table" viewBox="' + TABLE_VIEWBOX + '">' + tableSvg({ balls: d.balls }, { shot: d.shot }, { uid: 'dv' }) + zone + '</svg>' +
    '<div><h2 style="margin:0 0 4px">' + esc(d.name) + '</h2><span class="tag">Level ' + d.level + ' \u00b7 ' + LEVEL_NAMES[d.level] + '</span>' + (d.why ? '<span class="tag">targets: ' + esc(d.why) + '</span>' : '') +
    '<p>' + esc(d.description) + '</p>' + (d.shot ? '<p class="muted">Suggested: ' + d.shot.vert + ', ' + d.shot.speed + ' speed, ' + Math.round(d.shot.cut) + '\u00b0 cut, ' + Math.round((d.shot.dCG + d.shot.dOP) / 12 * 10) / 10 + ' ft total.</p>' : '') +
    '<div class="dots">' + Array.from({ length: of }, function (_, i) { const a = cur.attempts[i]; return '<i class="' + (a ? (a.ok ? 'ok' : 'no') : '') + '"></i>'; }).join('') + '</div>' +
    buttons + (done ? '' : '<div class="row"><button class="small ghost-btn" id="dClose">Close</button></div>') + '</div></div>';
}
function finishSet() {
  const d = cur.d, made = successes(), of = d.goal.of;
  const nl = nextLevel(d.level, made, of, d.goal);
  if (!demo) {
    const rec = data.drills[d.key] = data.drills[d.key] || { level: d.level, sets: [] };
    rec.sets.push({ at: new Date().toISOString(), level: d.level, made: made, of: of, attempts: cur.attempts.map(function (a) { return a.v; }) });
    rec.level = nl;
    store.save(data);
  }
}
$('drillBody').addEventListener('click', function (e) {
  const b = e.target.closest('button'); if (!b || !cur) return;
  if (b.id === 'dClose') { $('drillDlg').close(); cur = null; render(); return; }
  if (b.id === 'dAgain') { const nl = nextLevel(cur.d.level, successes(), cur.d.goal.of, cur.d.goal); openDrill(cur.ref, nl); return; }
  if (b.dataset.a === 'undo') cur.attempts.pop();
  else if (b.dataset.a) cur.attempts.push({ v: b.dataset.a, ok: b.dataset.a === 'hit' });
  else if (b.dataset.run !== undefined) { const n = Number(b.dataset.run); cur.attempts.push({ v: n, ok: n >= cur.d.runTarget }); }
  if (cur.attempts.length >= cur.d.goal.of && b.dataset.a !== 'undo') finishSet();
  drawDrill();
});
document.addEventListener('click', function (e) {
  const g = e.target.closest('[data-gen]'); if (g) { openDrill('g' + g.dataset.gen); return; }
  const c = e.target.closest('[data-drill]'); if (c) openDrill(c.dataset.drill);
});
render();
