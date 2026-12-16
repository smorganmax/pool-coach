// Shot recommendation engine.
// For every legal ball x pocket it builds the ghost ball, cut angle and blockers, estimates the make
// percentage, then simulates cue-ball options (stun/follow/draw x soft/medium/firm x left/none/right English)
// and scores each by make% x how good the next shot is from where the cue ball stops.
import { R, BALL_D, TABLE, POCKETS, sub, add, mul, dot, len, norm, dist, deg, rad, clamp, rotate, ghostBall, angleBetween,
  pathBlockers, approachAngle, pocketHalfWindow, makeProbability, inBounds, pocketTarget, cross } from './geometry.js';
import { rollPath } from './sim.js';
import { legalTargets, rulesAfterPocket, isGameBall, opponentRules, ballInfo } from './rules.js';

export const SPEEDS = [
  { id: 'soft', label: 'Soft', roll: 90, potMod: 1.0, throwBase: 4.5 },
  { id: 'medium', label: 'Medium', roll: 200, potMod: 0.98, throwBase: 3 },
  { id: 'firm', label: 'Firm', roll: 380, potMod: 0.92, throwBase: 2 },
];
export const VERTICALS = [
  { id: 'stun', label: 'Stun', v: 0 },
  { id: 'follow', label: 'Follow', v: 0.5 },
  { id: 'draw', label: 'Draw', v: -0.5 },
];
export const SIDES = [
  { id: 'center', label: 'No English', s: 0 },
  { id: 'left', label: 'Left English', s: -0.5 },
  { id: 'right', label: 'Right English', s: 0.5 },
];
// sigma = typical cue-line aim error in degrees (calibrated so a 3ft/3ft straight-in is ~85% for intermediate).
export const SKILLS = {
  beginner: { label: 'Beginner', sigma: 0.15 },
  intermediate: { label: 'Intermediate', sigma: 0.09 },
  advanced: { label: 'Advanced', sigma: 0.06 },
  pro: { label: 'Pro', sigma: 0.045 },
};
export function sigmaFor(skill) { return (SKILLS[skill] || SKILLS.intermediate).sigma; }

export function potGeometry(cue, ob, pocket, balls, sigma) {
  const target = pocketTarget(pocket);
  const ghost = ghostBall(ob, target);
  if (!inBounds(ghost, 0.05)) return null;
  const aim = sub(ghost, cue);
  const dCG = len(aim);
  const obDir = sub(target, ob);
  const dOP = len(obDir);
  const cut = angleBetween(aim, obDir);
  const theta = approachAngle(pocket, ob);
  const halfWindow = pocketHalfWindow(pocket, theta);
  const cueBlock = pathBlockers(cue, ghost, balls, [0, ob.id]);
  const obBlock = pathBlockers(ob, target, balls, [0, ob.id]);
  const blocked = cueBlock.length > 0 || obBlock.length > 0;
  const make = blocked ? 0 : makeProbability({ cutDeg: cut, dCG: dCG, dOP: dOP, halfWindow: halfWindow, sigmaDeg: sigma });
  return { ob: ob, pocket: pocket, target: target, ghost: ghost, cue: cue, dCG: dCG, dOP: dOP, cut: cut, theta: theta,
    halfWindow: halfWindow, cueBlock: cueBlock, obBlock: obBlock, blocked: blocked, make: make,
    cutSide: cross(aim, obDir) > 0 ? 'right' : 'left' };
}

// Rolling cue ball deflection from the aim line (Dr. Dave's formula; ~30 deg near a half-ball hit).
export function rollingDeflection(cutDeg) {
  const t = rad(cutDeg);
  return deg(Math.atan2(Math.sin(t) * Math.cos(t), Math.sin(t) * Math.sin(t) + 0.4));
}

// Cue ball direction and travel fraction after contact.
// stun: along the tangent line; follow: bends forward toward the rolling (30-degree rule) line; draw: bends back past the tangent.
export function cueAfterContact(cue, ghost, ob, cutDeg, vert, k) {
  const a = norm(sub(ghost, cue));
  const o = norm(sub(ob, ghost));
  let t = sub(a, mul(o, dot(a, o)));
  const tp = sub(t, mul(a, dot(t, a))); // component of the tangent perpendicular to the aim line
  const n = len(tp) < 1e-6 ? { x: -a.y, y: a.x } : norm(tp);
  const tangentAngle = 90 - cutDeg;
  const followAngle = rollingDeflection(cutDeg);
  let ang = tangentAngle;
  if (vert === 'follow') ang = tangentAngle - (tangentAngle - followAngle) * k;
  if (vert === 'draw') ang = tangentAngle + (tangentAngle - followAngle) * k;
  const dir = norm(add(mul(a, Math.cos(rad(ang))), mul(n, Math.sin(rad(ang)))));
  const s2 = Math.pow(Math.sin(rad(cutDeg)), 2), c2 = 1 - s2;
  let frac = s2;
  if (vert === 'follow') frac = s2 * 0.9 + c2 * 0.22 * k;
  if (vert === 'draw') frac = s2 * 0.9 + c2 * 0.28 * k;
  return { dir: dir, frac: frac, angleFromAim: ang };
}

export function bestNext(cue, balls, rules, sigma) {
  const legal = legalTargets(balls, rules);
  if (!legal.length) return { p: 1, done: true };
  let best = { p: 0, ball: null, pocket: null };
  for (let i = 0; i < legal.length; i++) {
    for (let j = 0; j < POCKETS.length; j++) {
      const g = potGeometry(cue, legal[i], POCKETS[j], balls, sigma);
      if (g && g.make > best.p) best = { p: g.make, ball: legal[i].id, pocket: POCKETS[j].id, geo: g };
    }
  }
  return best;
}

export function tipFor(vert, side, dCG) {
  let y = 0;
  if (vert === 'follow') y = 0.5;
  if (vert === 'draw') y = -0.55;
  if (vert === 'stun') y = -Math.min(0.35, 0.08 + dCG / 200); // stun needs a touch below center, more with distance
  return { x: side, y: y };
}

export function tipText(vert, side) {
  const v = vert === 'follow' ? 'follow (1 tip above center)' : vert === 'draw' ? 'draw (1+ tip below center)' : 'stun (just below center)';
  const s = side > 0 ? ', right English' : side < 0 ? ', left English' : '';
  return v + s;
}

export function zoneName(p) {
  const h = p.x < 17 ? 'left' : p.x > 33 ? 'right' : 'center';
  const v = p.y < 33 ? 'top' : p.y > 67 ? 'bottom' : 'middle';
  if (h === 'center' && v === 'middle') return 'the middle of the table';
  if (h === 'center') return 'the ' + v + ' center';
  if (v === 'middle') return 'the ' + h + ' side, mid-table';
  return 'the ' + v + '-' + h + ' area';
}

function simulateOption(geo, balls, rules, sigma, speed, vert, side) {
  const avail = speed.roll - geo.dCG;
  if (avail <= 2) return null;
  const c2 = Math.pow(Math.cos(rad(geo.cut)), 2);
  const obReach = avail * c2 * 0.9;
  if (obReach < geo.dOP + 2) return null;
  let k = 1;
  if (vert.id === 'draw') { k = clamp(1 - geo.dCG / (speed.roll * 0.3), 0, 1); if (k < 0.3) return null; }
  let make = geo.make * speed.potMod * (side.s ? 0.88 : 1) * (vert.id === 'draw' ? 1 - 0.08 * k : 1) * (obReach < geo.dOP * 1.6 ? 0.92 : 1);
  const after = cueAfterContact(geo.cue, geo.ghost, geo.ob, geo.cut, vert.id, k);
  const others = balls.filter(function (b) { return b.id !== 0 && b.id !== geo.ob.id; });
  const ballsAfter = balls.filter(function (b) { return b.id !== geo.ob.id; });
  const rAfter = rulesAfterPocket(rules, geo.ob.id);
  const gameBall = isGameBall(geo.ob.id, balls, rules);
  const base = avail * after.frac;
  const scales = [1, 0.75, 1.25];
  let sum = 0, scratchMain = false, scratchAny = false, kiss = false, main = null, nextMain = null;
  for (let i = 0; i < scales.length; i++) {
    const path = rollPath(geo.ghost, after.dir, base * scales[i], others, { side: side.s });
    const scratch = !!path.pocketed;
    const kissed = path.events.some(function (e) { return e.type === 'ball'; });
    let np = 0, nx = null;
    if (!scratch && !gameBall) {
      const cueEnd = { id: 0, x: path.end.x, y: path.end.y };
      const bs = ballsAfter.map(function (b) { return b.id === 0 ? cueEnd : b; });
      nx = bestNext(cueEnd, bs, rAfter, sigma);
      np = nx.p * (kissed ? 0.7 : 1);
    }
    if (i === 0) { main = path; nextMain = nx; scratchMain = scratch; kiss = kissed; }
    if (scratch) scratchAny = true;
    sum += np;
  }
  const avgNext = sum / scales.length;
  let score;
  if (gameBall) score = make * (scratchMain ? 0 : scratchAny ? 0.6 : 1);
  else score = make * (0.2 + 0.8 * avgNext) * (scratchMain ? 0.05 : scratchAny ? 0.6 : 1);
  const throwDeg = speed.throwBase * Math.sin(rad(2 * Math.min(geo.cut, 45))) * (vert.id === 'stun' ? 1 : 0.6);
  return {
    ballId: geo.ob.id, pocketId: geo.pocket.id, pocketName: geo.pocket.name, geo: geo,
    cut: geo.cut, cutSide: geo.cutSide, dCG: geo.dCG, dOP: geo.dOP,
    speed: speed.id, vert: vert.id, side: side.s, sideId: side.id, k: k,
    tip: tipFor(vert.id, side.s, geo.dCG), make: make, nextP: avgNext, next: nextMain, score: score,
    cuePath: main.points, cueEnd: main.end, scratch: scratchMain, scratchRisk: scratchAny, kiss: kiss,
    rails: main.rails, gameBall: gameBall, throwDeg: throwDeg,
  };
}

// Core search: returns every simulated option sorted by score (no safety, no run-out plan).
export function searchShots(state) {
  const sigma = sigmaFor(state.skill);
  const balls = state.balls;
  const cue = balls.find(function (b) { return b.id === 0; });
  if (!cue) return { error: 'Place the cue ball on the table.', options: [] };
  const legal = legalTargets(balls, state.rules);
  if (!legal.length) return { error: 'No object balls on the table.', options: [] };
  const options = [];
  const pots = [];
  for (let i = 0; i < legal.length; i++) {
    for (let j = 0; j < POCKETS.length; j++) {
      const g = potGeometry(cue, legal[i], POCKETS[j], balls, sigma);
      if (!g) continue;
      pots.push(g);
      if (g.make < 0.02) continue;
      for (let a = 0; a < SPEEDS.length; a++) for (let b = 0; b < VERTICALS.length; b++) for (let c = 0; c < SIDES.length; c++) {
        const o = simulateOption(g, balls, state.rules, sigma, SPEEDS[a], VERTICALS[b], SIDES[c]);
        if (o) options.push(o);
      }
    }
  }
  options.sort(function (x, y) { return y.score - x.score || y.make - x.make; });
  return { options: options, pots: pots, legal: legal.map(function (b) { return b.id; }) };
}

export function describeShot(o, state) {
  const parts = [];
  parts.push('Shoot the ' + ballInfo(o.ballId).label + ' into the ' + o.pocketName + ': a ' + Math.round(o.cut) + '\u00b0 cut' +
    (o.cut < 4 ? ' (straight in)' : ' to the ' + o.cutSide) + ', about ' + Math.round(o.make * 100) + '% to make.');
  const sp = SPEEDS.find(function (s) { return s.id === o.speed; }).label.toLowerCase();
  let pos = 'Hit it ' + sp + ' with ' + tipText(o.vert, o.side) + ' so the cue ball ends up in ' + zoneName(o.cueEnd);
  if (o.gameBall) pos += '. This is the game ball, so just make it and avoid the scratch.';
  else if (o.next && o.next.ball !== null && o.next.ball !== undefined) {
    pos += ', leaving the ' + ballInfo(o.next.ball).label + ' into the ' + POCKETS.find(function (p) { return p.id === o.next.pocket; }).name +
      ' (~' + Math.round(o.next.p * 100) + '%).';
  } else pos += '.';
  parts.push(pos);
  if (o.rails) parts.push('The cue ball uses ' + o.rails + ' rail' + (o.rails > 1 ? 's' : '') + (o.side ? '; the English changes the rebound angle off the cushion.' : '.'));
  if (o.scratchRisk) parts.push('Watch the scratch: speed errors could send the cue ball into a pocket.');
  if (o.kiss) parts.push('The cue ball may brush another ball on the way.');
  if (o.throwDeg >= 1 && o.cut >= 8) parts.push('Throw will push the object ball about ' + o.throwDeg.toFixed(1) + '\u00b0 thicker, so aim a hair thinner.');
  return parts.join(' ');
}

export function suggestSafety(state) {
  const sigma = sigmaFor(state.skill);
  const balls = state.balls;
  const cue = balls.find(function (b) { return b.id === 0; });
  if (!cue) return null;
  const legal = legalTargets(balls, state.rules);
  const opp = opponentRules(state.rules);
  let best = null;
  const offsets = [-70, -50, -30, -15, 0, 15, 30, 50, 70];
  for (let i = 0; i < legal.length; i++) {
    const ob = legal[i];
    const aim0 = norm(sub(ob, cue));
    for (let j = 0; j < offsets.length; j++) {
      const oDir = rotate(aim0, offsets[j]);
      const ghost = { x: ob.x - oDir.x * BALL_D, y: ob.y - oDir.y * BALL_D };
      if (!inBounds(ghost, 0.05)) continue;
      if (pathBlockers(cue, ghost, balls, [0, ob.id]).length) continue;
      const cut = angleBetween(sub(ghost, cue), oDir);
      if (cut >= 80) continue;
      for (let s = 0; s < 2; s++) for (let v = 0; v < VERTICALS.length; v++) {
        const speed = SPEEDS[s], vert = VERTICALS[v];
        const avail = speed.roll - dist(cue, ghost);
        if (avail <= 2) continue;
        let k = 1;
        if (vert.id === 'draw') { k = clamp(1 - dist(cue, ghost) / (speed.roll * 0.3), 0, 1); if (k < 0.3) continue; }
        const c2 = Math.pow(Math.cos(rad(cut)), 2);
        const others = balls.filter(function (b) { return b.id !== 0 && b.id !== ob.id; });
        const obPath = rollPath(ob, oDir, avail * c2 * 0.9, others.concat([]), {});
        if (obPath.pocketed) continue;
        const after = cueAfterContact(cue, ghost, ob, cut, vert.id, k);
        const obEnd = { id: ob.id, x: obPath.end.x, y: obPath.end.y };
        const cuePath = rollPath(ghost, after.dir, avail * after.frac, others.concat([obEnd]), {});
        let oppP;
        const rail = obPath.rails > 0 || cuePath.rails > 0;
        if (cuePath.pocketed || !rail) oppP = 0.95; // scratch or no-rail foul gives ball in hand
        else {
          const cueEnd = { id: 0, x: cuePath.end.x, y: cuePath.end.y };
          const bs = balls.map(function (b) { return b.id === 0 ? cueEnd : b.id === ob.id ? obEnd : b; });
          oppP = bestNext(cueEnd, bs, opp, sigma).p;
        }
        if (!best || oppP < best.oppP) {
          best = { ballId: ob.id, ghost: ghost, cut: cut, oDir: oDir, speed: speed.id, vert: vert.id, oppP: oppP,
            cuePath: cuePath.points, obPath: obPath.points, cueEnd: cuePath.end, obEnd: obPath.end,
            hitSide: offsets[j] === 0 ? 'full' : (offsets[j] > 0 ? 'left' : 'right') };
        }
      }
    }
  }
  if (best) {
    const hit = best.hitSide === 'full' ? 'full in the face' : 'on its ' + best.hitSide + ' side (' + (best.cut > 40 ? 'thin' : 'about half-ball') + ')';
    best.text = 'Safety: hit the ' + ballInfo(best.ballId).label + ' ' + hit + ' with ' + best.speed + ' speed and ' + best.vert +
      '. The cue ball should stop in ' + zoneName(best.cueEnd) + ', leaving your opponent about ' + Math.round(best.oppP * 100) +
      '% on their best shot. Make sure a ball reaches a rail after contact.';
  }
  return best;
}


// One-rail kick when there is no direct line to any legal ball: mirror the ball across each cushion.
export function suggestKick(state) {
  const balls = state.balls;
  const cue = balls.find(function (b) { return b.id === 0; });
  if (!cue) return null;
  const legal = legalTargets(balls, state.rules);
  const rails = [
    { name: 'left', m: function (p) { return { x: 2 * R - p.x, y: p.y }; } },
    { name: 'right', m: function (p) { return { x: 2 * (TABLE.W - R) - p.x, y: p.y }; } },
    { name: 'top', m: function (p) { return { x: p.x, y: 2 * R - p.y }; } },
    { name: 'bottom', m: function (p) { return { x: p.x, y: 2 * (TABLE.L - R) - p.y }; } },
  ];
  let best = null;
  legal.forEach(function (ob) {
    rails.forEach(function (rl) {
      const mp = rl.m(ob);
      const d = sub(mp, cue);
      let t;
      if (rl.name === 'left') t = (R - cue.x) / d.x;
      else if (rl.name === 'right') t = (TABLE.W - R - cue.x) / d.x;
      else if (rl.name === 'top') t = (R - cue.y) / d.y;
      else t = (TABLE.L - R - cue.y) / d.y;
      if (!(t > 0 && t < 1)) return;
      const hit = add(cue, mul(d, t));
      if (!inBounds(hit, 0.01)) return;
      if (POCKETS.some(function (p) { return dist(p, hit) < 3; })) return;
      const ign = [0, ob.id];
      if (pathBlockers(cue, hit, balls, ign).length || pathBlockers(hit, ob, balls, ign, BALL_D * 0.9).length) return;
      const length = dist(cue, hit) + dist(hit, ob);
      if (!best || length < best.length) best = { ballId: ob.id, rail: rl.name, railPoint: hit, path: [{ x: cue.x, y: cue.y }, hit, { x: ob.x, y: ob.y }], length: length };
    });
  });
  if (best) best.text = 'Kick: there is no direct line. Go one rail off the ' + best.rail + ' cushion (aim at the marked spot, no English, medium speed) to hit the ' +
    ballInfo(best.ballId).label + ' and avoid the foul.';
  return best;
}

// Greedy run-out plan: take the best shot, move the cue ball to its predicted stop, remove the ball, repeat.
export function planRunout(state, maxSteps) {
  const steps = [];
  let s = { balls: state.balls.slice(), rules: state.rules, skill: state.skill };
  let pAll = 1;
  for (let i = 0; i < (maxSteps || 15); i++) {
    const r = searchShots(s);
    if (!r.options.length) break;
    const o = r.options[0];
    pAll *= o.make;
    steps.push({ ballId: o.ballId, pocketId: o.pocketId, make: o.make, speed: o.speed, vert: o.vert, side: o.side, cueEnd: o.cueEnd, gameBall: o.gameBall });
    if (o.gameBall || o.scratch) break;
    const cueEnd = { id: 0, x: o.cueEnd.x, y: o.cueEnd.y };
    s = { balls: s.balls.filter(function (b) { return b.id !== o.ballId; }).map(function (b) { return b.id === 0 ? cueEnd : b; }),
      rules: rulesAfterPocket(s.rules, o.ballId), skill: s.skill };
  }
  const complete = steps.length > 0 && steps[steps.length - 1].gameBall;
  return { steps: steps, runoutP: complete ? pAll : 0, complete: complete };
}

export function recommend(state, opts) {
  const o = opts || {};
  const r = searchShots(state);
  if (r.error) return { error: r.error, alternatives: [], safety: null, plan: null };
  const seen = {};
  const alternatives = [];
  for (let i = 0; i < r.options.length && alternatives.length < 5; i++) {
    const key = r.options[i].ballId + '-' + r.options[i].pocketId;
    if (seen[key]) continue;
    seen[key] = true;
    const opt = r.options[i];
    opt.reason = describeShot(opt, state);
    alternatives.push(opt);
  }
  const best = alternatives[0] || null;
  const safety = (!best || best.make < 0.4) ? suggestSafety(state) : null;
  const kick = (!best || best.make < 0.4) && !safety ? suggestKick(state) : null;
  const plan = o.plan === false || !best ? null : planRunout(state, 15);
  return { best: best, alternatives: alternatives, safety: safety, kick: kick, plan: plan, legal: r.legal, considered: r.options.length };
}
