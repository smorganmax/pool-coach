// SVG rendering shared by the phone view and the glasses view.
import { TABLE, R, POCKETS, pocketById } from './geometry.js';
import { ballInfo } from './rules.js';

const f = (n) => Math.round(n * 100) / 100;

export function ballSvg(b, opts) {
  const o = opts || {};
  const info = ballInfo(b.id);
  const uid = (o.uid || 'x') + '-' + b.id;
  let s = '<g class="ball' + (o.cls ? ' ' + o.cls : '') + '" data-id="' + b.id + '" transform="translate(' + f(b.x) + ' ' + f(b.y) + ')">';
  if (o.ring) s += '<circle r="' + (R + 0.6) + '" class="ring"/>';
  if (info.stripe) {
    s += '<clipPath id="clip-' + uid + '"><circle r="' + R + '"/></clipPath>';
    s += '<circle r="' + R + '" fill="#f4f4ef"/>';
    s += '<rect x="' + (-R) + '" y="-0.62" width="' + (2 * R) + '" height="1.24" fill="' + info.color + '" clip-path="url(#clip-' + uid + ')"/>';
  } else {
    s += '<circle r="' + R + '" fill="' + info.color + '"/>';
  }
  s += '<circle r="' + R + '" fill="none" stroke="rgba(0,0,0,.5)" stroke-width="0.1"/>';
  if (b.id !== 0) s += '<circle r="0.56" fill="#fff"/><text y="0.31" text-anchor="middle" font-size="0.8" font-weight="700" fill="#111">' + b.id + '</text>';
  s += '<circle cx="-0.38" cy="-0.42" r="0.26" fill="rgba(255,255,255,.55)"/>';
  if (o.badge) s += '<g transform="translate(1.25 -1.25)"><circle r="0.75" class="badge"/><text y="0.3" text-anchor="middle" font-size="0.85" font-weight="800" fill="#111">' + o.badge + '</text></g>';
  return s + '</g>';
}

function poly(points, cls) {
  return '<polyline class="' + cls + '" points="' + points.map(function (p) { return f(p.x) + ',' + f(p.y); }).join(' ') + '"/>';
}
function line(a, b, cls) { return '<line class="' + cls + '" x1="' + f(a.x) + '" y1="' + f(a.y) + '" x2="' + f(b.x) + '" y2="' + f(b.y) + '"/>'; }

export const TABLE_VIEWBOX = '-4.5 -4.5 59 109';

// view: { shot, safety, kick, plan, legal }
export function tableSvg(state, view, opts) {
  const o = opts || {};
  const v = view || {};
  let s = '';
  s += '<rect x="-4.5" y="-4.5" width="59" height="109" rx="2.6" class="rail"/>';
  s += '<rect x="0" y="0" width="' + TABLE.W + '" height="' + TABLE.L + '" class="cloth"/>';
  if (!o.mini) {
    for (let i = 1; i < 4; i++) { s += '<circle class="diamond" cx="' + i * 12.5 + '" cy="-2.3" r="0.35"/><circle class="diamond" cx="' + i * 12.5 + '" cy="102.3" r="0.35"/>'; }
    for (let i = 1; i < 8; i++) { if (i === 4) continue; s += '<circle class="diamond" cx="-2.3" cy="' + i * 12.5 + '" r="0.35"/><circle class="diamond" cx="52.3" cy="' + i * 12.5 + '" r="0.35"/>'; }
    s += '<line class="headstring" x1="0" y1="75" x2="50" y2="75"/><circle class="spot" cx="25" cy="25" r="0.35"/><circle class="spot" cx="25" cy="75" r="0.35"/>';
  }
  POCKETS.forEach(function (p) { s += '<circle class="pocket" data-pocket="' + p.id + '" cx="' + p.x + '" cy="' + p.y + '" r="' + (p.type === 'corner' ? 2.5 : 2.2) + '"/>'; });
  const shot = v.shot;
  if (shot) {
    const g = shot.geo;
    const pk = pocketById(shot.pocketId);
    s += '<circle class="pocket-target" cx="' + pk.x + '" cy="' + pk.y + '" r="3.2"/>';
    s += line(g.ob, g.target, 'obline');
    s += line(g.cue, g.ghost, 'aimline');
    if (shot.cuePath && shot.cuePath.length > 1) s += poly(shot.cuePath, 'cuepath');
    s += '<circle class="ghost" cx="' + f(g.ghost.x) + '" cy="' + f(g.ghost.y) + '" r="' + R + '"/>';
    if (shot.cueEnd && !shot.scratch) s += '<circle class="cueend" cx="' + f(shot.cueEnd.x) + '" cy="' + f(shot.cueEnd.y) + '" r="' + (R + 0.2) + '"/>' +
      '<circle class="cueend-zone" cx="' + f(shot.cueEnd.x) + '" cy="' + f(shot.cueEnd.y) + '" r="4.5"/>';
  }
  if (v.safety) {
    s += poly(v.safety.obPath, 'safepath-ob') + poly(v.safety.cuePath, 'safepath');
    s += '<circle class="ghost safe" cx="' + f(v.safety.ghost.x) + '" cy="' + f(v.safety.ghost.y) + '" r="' + R + '"/>';
    s += '<circle class="cueend safe" cx="' + f(v.safety.cueEnd.x) + '" cy="' + f(v.safety.cueEnd.y) + '" r="' + (R + 0.2) + '"/>';
  }
  if (v.kick) { s += poly(v.kick.path, 'kickpath') + '<circle class="kickpoint" cx="' + f(v.kick.railPoint.x) + '" cy="' + f(v.kick.railPoint.y) + '" r="0.8"/>'; }
  const badges = {};
  if (v.plan && v.plan.steps && !o.mini) v.plan.steps.forEach(function (st, i) { badges[st.ballId] = i + 1; });
  const legal = v.legal || [];
  const balls = state.balls.slice().sort(function (a, b) { return (a.id === 0) - (b.id === 0); });
  balls.forEach(function (b) {
    s += ballSvg(b, { uid: o.uid, badge: badges[b.id], ring: shot ? shot.ballId === b.id : legal.indexOf(b.id) >= 0 && !o.mini, cls: o.draggable ? 'draggable' : '' });
  });
  return s;
}

// Cue-ball face with the tip contact point. tip.x: -1 left .. +1 right, tip.y: -1 bottom (draw) .. +1 top (follow).
export function tipSvg(tip, size) {
  const sz = size || 64;
  const x = 50 + tip.x * 30, y = 50 - tip.y * 30;
  return '<svg class="tip" viewBox="0 0 100 100" width="' + sz + '" height="' + sz + '" role="img" aria-label="cue tip position">' +
    '<circle cx="50" cy="50" r="46" fill="#f4f4ef" stroke="#999" stroke-width="2"/>' +
    '<line x1="50" y1="8" x2="50" y2="92" stroke="#bbb" stroke-width="1.5"/><line x1="8" y1="50" x2="92" y2="50" stroke="#bbb" stroke-width="1.5"/>' +
    '<circle cx="50" cy="50" r="30" fill="none" stroke="#ccc" stroke-width="1.5" stroke-dasharray="4 4"/>' +
    '<circle cx="' + f(x) + '" cy="' + f(y) + '" r="10" fill="#e0262b" stroke="#600" stroke-width="2"/></svg>';
}
