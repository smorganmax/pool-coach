// Glasses view for Meta Ray-Ban Display (600x600). No camera/mic here; the layout arrives in the URL hash.
// Navigation: Neural Band / touchpad / arrow keys move focus between big buttons, Enter (pinch/tap) activates.
import { recommend, SPEEDS } from './engine.js';
import { decodeState, encodeState } from './codec.js';
import { tableSvg, ballSvg, tipSvg, TABLE_VIEWBOX } from './draw.js';
import { ballInfo, rulesAfterPocket } from './rules.js';
import { demoLayout } from './layouts.js';
import { MISS_REASONS } from './stats.js';
import * as tuning from './tuning.js';

const stage = document.getElementById('stage');
const GKEY = 'poolcoach.glasses.v1';
let st = null, rec = null, alt = 0, mode = 'shot', note = '';

function loadLog() { try { return JSON.parse(localStorage.getItem(GKEY)) || { shots: [] }; } catch (e) { return { shots: [] }; } }
function saveLog(l) { try { localStorage.setItem(GKEY, JSON.stringify(l)); } catch (e) { /* storage full */ } }

function fromHash() {
  st = location.hash.length > 3 ? decodeState(location.hash) : null;
  alt = 0; mode = 'shot'; note = '';
  compute();
}
function compute() {
  rec = st && st.balls.some(function (b) { return b.id === 0; }) ? recommend(st, { plan: false }) : null;
  render();
}
function shot() { return rec && rec.alternatives[alt] ? rec.alternatives[alt] : null; }
function sideWord(s) { return s > 0 ? 'RIGHT' : s < 0 ? 'LEFT' : ''; }
function spinWord(o) { const v = o.vert === 'follow' ? 'FOLLOW' : o.vert === 'draw' ? 'DRAW' : 'STUN'; const s = sideWord(o.side); return s ? v + ' + ' + s : v; }
function pocketWords(id) { return { TL: 'TOP LEFT', TR: 'TOP RIGHT', LS: 'LEFT SIDE', RS: 'RIGHT SIDE', BL: 'BOTTOM LEFT', BR: 'BOTTOM RIGHT' }[id]; }

function render() {
  const log = loadLog();
  const made = log.shots.filter(function (s) { return s.result === 'make'; }).length;
  const count = log.shots.length ? '<div class="g-count">' + made + '/' + log.shots.length + ' made on glasses</div>' : '';
  if (!st || !rec) {
    stage.innerHTML = '<div class="g-msg">POOL COACH<small>On your phone: set up the table, then tap <b>Send to glasses</b> and open that link here.</small></div>' +
      '<div class="g-btns four"><button data-nav id="bDemo" class="b-next">DEMO RACK</button></div>' + count;
    focusFirst();
    return;
  }
  if (rec.error || !shot()) {
    const extra = rec.safety ? rec.safety.text : rec.kick ? rec.kick.text : (rec.error || 'No makeable shot.');
    stage.innerHTML = '<div class="g-msg">' + (rec.error ? 'RACK DONE' : 'PLAY SAFE') + '<small>' + extra + '</small></div>' +
      '<div class="g-btns four"><button data-nav id="bDemo" class="b-next">NEW DEMO RACK</button></div>' + count;
    focusFirst();
    return;
  }
  const o = shot();
  if (mode === 'miss') {
    stage.innerHTML = '<div class="g-msg">WHAT HAPPENED?</div><div class="g-btns four">' +
      ['overcut', 'undercut', 'position', 'scratch'].map(function (k) { return '<button data-nav data-reason="' + k + '">' + MISS_REASONS[k].toUpperCase().replace(' ERROR', '') + '</button>'; }).join('') +
      '</div>';
    focusFirst();
    return;
  }
  const sp = SPEEDS.findIndex(function (s) { return s.id === o.speed; });
  stage.innerHTML =
    '<div class="g-head"><svg class="g-ball" viewBox="-1.3 -1.3 2.6 2.6">' + ballSvg({ id: o.ballId, x: 0, y: 0 }, { uid: 'gh' }) + '</svg>' +
    '<div class="g-title">' + pocketWords(o.pocketId) + '<small>' + Math.round(o.make * 100) + '% \u00b7 ' + Math.round(o.cut) + '\u00b0 CUT' + (o.cut >= 4 ? ' ' + o.cutSide.toUpperCase() : '') + (note ? ' \u00b7 ' + note : '') + '</small></div></div>' +
    '<div class="g-mid"><svg class="g-mini table" viewBox="' + TABLE_VIEWBOX + '">' + tableSvg(st, { shot: o }, { uid: 'g', mini: true }) + '</svg>' +
    '<div class="g-info"><div class="g-tipwrap">' + tipSvg(o.tip, 130) + '<div class="g-spin">' + spinWord(o) + '</div></div>' +
    '<div class="g-line">SPEED: ' + SPEEDS[sp].label.toUpperCase() + '<div class="speed">' + [0, 1, 2].map(function (i) { return '<i class="' + (i <= sp ? 'on' : '') + '"></i>'; }).join('') + '</div></div>' +
    '<div class="g-line">CB \u2192 <span>' + (o.scratch ? 'SCRATCH RISK' : (o.next && o.next.ball ? 'shape on ' + o.next.ball : 'safe spot')) + '</span></div>' + count + '</div></div>' +
    tuneLabel() +
    '<div class="g-btns"><button data-nav id="bMake" class="b-make">MAKE</button><button data-nav id="bMiss" class="b-miss">MISS</button>' +
    '<button data-nav id="bNext" class="b-next">' + (rec.alternatives.length > 1 ? 'ALT ' + (alt + 1) + '/' + rec.alternatives.length : 'ALT') + '</button></div>';
  focusFirst();
}

function focusFirst() { const b = stage.querySelector('[data-nav]'); if (b) b.focus(); }

function logResult(result, reason) {
  const o = shot();
  const log = loadLog();
  log.shots.push({ t: new Date().toISOString(), ballId: o.ballId, pocketId: o.pocketId, cut: Math.round(o.cut), vert: o.vert, side: o.side, speed: o.speed, predicted: Math.round(o.make * 100) / 100, result: result, reason: reason || null });
  if (log.shots.length > 2000) log.shots = log.shots.slice(-2000);
  saveLog(log);
  if (result === 'make') {
    st.balls = st.balls.filter(function (b) { return b.id !== o.ballId; }).map(function (b) { return b.id === 0 && !o.scratch ? { id: 0, x: o.cueEnd.x, y: o.cueEnd.y } : b; });
    st.rules = rulesAfterPocket(st.rules, o.ballId);
    note = '';
  } else {
    note = 'RE-SEND LAYOUT';
  }
  history.replaceState(null, '', '#' + encodeState(st));
  alt = 0; mode = 'shot';
  compute();
}

stage.addEventListener('click', function (e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'bDemo') { st = { rules: { game: '9', group: 'open' }, skill: 'intermediate', balls: demoLayout('9') }; history.replaceState(null, '', '#' + encodeState(st)); alt = 0; compute(); return; }
  if (b.id === 'bMake') return logResult('make');
  if (b.id === 'bMiss') { mode = 'miss'; render(); return; }
  if (b.id === 'bNext') { alt = rec.alternatives.length ? (alt + 1) % rec.alternatives.length : 0; render(); return; }
  if (b.dataset.reason) return logResult('miss', b.dataset.reason);
});

document.addEventListener('keydown', function (e) {
  const nav = Array.prototype.slice.call(stage.querySelectorAll('[data-nav]'));
  if (!nav.length) return;
  let i = nav.indexOf(document.activeElement);
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { i = (i + 1) % nav.length; nav[i].focus(); e.preventDefault(); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { i = (i - 1 + nav.length) % nav.length; nav[i].focus(); e.preventDefault(); }
  else if (e.key === 'Escape' && mode === 'miss') { mode = 'shot'; render(); }
});

window.addEventListener('hashchange', fromHash);
fromHash();
window.__poolGlasses = { get rec() { return rec; } };

// table tuning: recompute when it changes; show a small label when tuned
function tuneLabel() { return tuning.isTuned() ? '<div class="g-tune">RAILS: ' + tuning.getTuning().label.toUpperCase() + '</div>' : ''; }
tuning.onTuningChange(function () { if (st) rec = recommend(st); render(); });
