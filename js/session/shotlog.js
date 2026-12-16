// Builds logged-shot records (shared by the phone logger, the recorder and the analysis).
import { searchShots } from '../engine.js';
import { pocketById } from '../geometry.js';

export function packLayout(balls) { return balls.map(function (b) { return [b.id, Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10]; }); }
export function unpackLayout(arr) { return (arr || []).map(function (a) { return { id: a[0], x: a[1], y: a[2] }; }); }

export function shotFromOption(o, extra) {
  const pk = pocketById(o.pocketId);
  return Object.assign({
    id: 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    t: new Date().toISOString(),
    ballId: o.ballId, pocketId: o.pocketId, pocketType: pk ? pk.type : null,
    cut: Math.round(o.cut * 10) / 10, dCG: Math.round(o.dCG), dOP: Math.round(o.dOP),
    speed: o.speed, vert: o.vert, side: o.side, predicted: Math.round(o.make * 1000) / 1000,
    predEnd: o.cueEnd && !o.scratch ? { x: Math.round(o.cueEnd.x * 10) / 10, y: Math.round(o.cueEnd.y * 10) / 10 } : null,
  }, extra || {});
}

// Turn an auto-detected shot event into a prefilled (unconfirmed) shot record.
export function fromEvent(ev, rules, skill, extra) {
  const state = { balls: ev.before, rules: rules, skill: skill };
  const r = searchShots(state);
  const opts = r.options || [];
  let o = null;
  if (ev.madeBalls.length) {
    const m = ev.madeBalls[0];
    o = opts.find(function (x) { return x.ballId === m.id && x.pocketId === m.pocket; }) || opts.find(function (x) { return x.ballId === m.id; });
  } else if (ev.target !== undefined) {
    o = opts.find(function (x) { return x.ballId === ev.target; });
  }
  o = o || opts[0];
  if (!o) return null;
  const s = shotFromOption(o, Object.assign({
    result: ev.make ? 'make' : 'miss', reason: ev.scratch ? 'scratch' : null,
    layout: packLayout(ev.before), layoutAfter: packLayout(ev.after),
    actualEnd: ev.cueEnd ? { x: Math.round(ev.cueEnd.x * 10) / 10, y: Math.round(ev.cueEnd.y * 10) / 10 } : null,
    source: 'auto', confirmed: false, uncertain: ev.uncertain, recommended: o === opts[0],
  }, extra || {}));
  if (ev.madeBalls.length && ev.madeBalls[0].pocket !== o.pocketId) { s.pocketId = ev.madeBalls[0].pocket; s.pocketType = pocketById(s.pocketId).type; }
  return s;
}
