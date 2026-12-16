// Drill generator and library. Generated drills place balls with the engine's geometry so the shot matches a weakness
// (cut range, distance, pocket type, spin); difficulty (level 1-5) shrinks the cue-ball target zone and stretches distances.
import { TABLE, R, BALL_D, POCKETS, pocketById, pocketTarget, sub, add, mul, norm, rotate, dist, inBounds, angleBetween } from './geometry.js';
import { potGeometry, searchShots, SKILLS } from './engine.js';
import { seeded } from './layouts.js';

export const ZONE_BY_LEVEL = [0, 14, 11, 8, 6, 4.5];
export const LEVEL_NAMES = ['', 'Starter', 'Club', 'Solid', 'Strong', 'Expert'];

function okBall(p) { return inBounds(p, -0.3) && POCKETS.every(function (pk) { return dist(pk, p) > 4; }); }

// Choose the engine option for a drill's intended ball/pocket/spin (so the target zone matches the drill).
export function planDrillShot(drill) {
  const r = searchShots({ balls: drill.balls, rules: { game: '9', group: 'open' }, skill: 'intermediate' });
  const opts = (r.options || []).filter(function (o) { return o.ballId === drill.ballId && (!drill.pocketId || o.pocketId === drill.pocketId); });
  const want = opts.filter(function (o) { return (!drill.spec.vert || o.vert === drill.spec.vert) && (!drill.spec.speed || o.speed === drill.spec.speed) && o.side === 0; });
  return want[0] || opts[0] || null;
}

export function placeShot(spec, level, rng) {
  const s = spec || {};
  const lv = level || 2;
  const cut = s.cut || [5, 40];
  const dr = s.dist || [36, 72];
  const pockets = POCKETS.filter(function (p) { return !s.pocketType || p.type === s.pocketType; });
  const stretch = (lv - 3) * 4;
  for (let tries = 0; tries < 600; tries++) {
    const pk = pockets[Math.floor(rng() * pockets.length)];
    const cutDeg = cut[0] + rng() * (cut[1] - cut[0]);
    const side = rng() < 0.5 ? -1 : 1;
    const total = Math.max(dr[0], Math.min(dr[1], dr[0] + rng() * (dr[1] - dr[0]) + stretch));
    const dOP = total * (0.25 + 0.35 * rng());
    const dCG = total - dOP;
    const theta = (rng() * 2 - 1) * (pk.type === 'corner' ? 25 : 18);
    const dirIn = rotate({ x: pk.ax, y: pk.ay }, theta);
    const ob = { id: 1, x: pk.x + dirIn.x * dOP, y: pk.y + dirIn.y * dOP };
    if (!okBall(ob)) continue;
    const u = norm(sub(pocketTarget(pk), ob));
    const ghost = sub(ob, mul(u, BALL_D));
    const aim = rotate(u, side * cutDeg);
    const cue = { id: 0, x: ghost.x - aim.x * dCG, y: ghost.y - aim.y * dCG };
    if (!okBall(cue) || dist(cue, ob) < BALL_D * 2) continue;
    const g = potGeometry(cue, ob, pk, [cue, ob], SKILLS.intermediate.sigma);
    if (!g || g.blocked || g.make < 0.03) continue;
    if (g.cut < cut[0] - 1.5 || g.cut > cut[1] + 1.5) continue;
    return { balls: [cue, ob], ballId: 1, pocketId: pk.id, geo: g };
  }
  return null;
}

function hashSpec(spec) { return Object.keys(spec).sort().map(function (k) { return k + '=' + JSON.stringify(spec[k]); }).join('&'); }

function describeSpec(spec) {
  const bits = [];
  if (spec.cut) bits.push(spec.cut[0] + '-' + spec.cut[1] + '\u00b0 cuts');
  if (spec.dist) bits.push(Math.round(spec.dist[0] / 12) + '-' + Math.round(spec.dist[1] / 12) + ' ft total');
  if (spec.pocketType) bits.push('into ' + spec.pocketType + ' pockets');
  if (spec.vert) bits.push('with ' + spec.vert);
  if (spec.speed) bits.push('at ' + spec.speed + ' speed');
  return bits.join(', ') || 'mixed shots';
}

export function generateDrill(spec, level, seed) {
  const lv = Math.max(1, Math.min(5, level || 2));
  const rng = seeded(seed === undefined ? 1 : seed);
  const placed = placeShot(spec, lv, rng);
  if (!placed) return null;
  const drill = { key: 'gen:' + hashSpec(spec), name: 'Targeted: ' + describeSpec(spec), type: 'shot', spec: spec, level: lv,
    balls: placed.balls, ballId: placed.ballId, pocketId: placed.pocketId, goal: { made: 7, of: 10 } };
  const shot = planDrillShot(drill);
  drill.shot = shot;
  const needZone = lv >= 2 || spec.position;
  drill.zone = shot && needZone && !shot.scratch ? { x: shot.cueEnd.x, y: shot.cueEnd.y, r: ZONE_BY_LEVEL[lv] } : null;
  drill.description = 'Pot the ' + pocketById(placed.pocketId).name + ' shot ' + (shot ? 'with ' + shot.vert + ' at ' + shot.speed + ' speed' : '') +
    (drill.zone ? ' and stop the cue ball inside the green circle (' + Math.round(drill.zone.r * 2) + '" wide)' : '') +
    '. Re-rack the same layout each time (the diagram is to scale). Goal: 7 of 10.';
  return drill;
}

// Difficulty update after a set: clear the goal -> up a level; miss it by 3+ -> down a level.
export function nextLevel(level, made, of, goal) {
  const target = goal ? Math.round(goal.made * of / goal.of) : Math.ceil(of * 0.7);
  if (made >= target) return Math.min(5, level + 1);
  if (made <= target - 3) return Math.max(1, level - 1);
  return level;
}

function straightIn(pkId, obDist, cueDist) {
  const pk = pocketById(pkId);
  const ax = { x: pk.ax, y: pk.ay };
  const ob = { id: 1, x: pk.x + ax.x * obDist, y: pk.y + ax.y * obDist };
  const cue = { id: 0, x: ob.x + ax.x * (cueDist + BALL_D), y: ob.y + ax.y * (cueDist + BALL_D) };
  return [cue, ob];
}

// Classic drills, described in our own words. build(level) returns the layout and the zone rule.
export const LIBRARY = [
  { key: 'stop-ladder', name: 'Stop-shot ladder', type: 'shot', goal: { made: 7, of: 10 },
    description: 'Straight-in shot into a corner. Pot it and park the cue ball where the object ball was. Each level moves the cue ball further back, so you have to hit a little lower and firmer to kill the spin.',
    build: function (lv) { const b = straightIn('BL', 14, 10 + lv * 7); return { balls: b, ballId: 1, pocketId: 'BL', zone: { x: b[1].x - Math.SQRT1_2 * BALL_D, y: b[1].y + Math.SQRT1_2 * BALL_D, r: 7 - lv } }; } },
  { key: 'spot-shot', name: 'Spot shot', type: 'shot', goal: { made: 7, of: 10 },
    description: 'Object ball on the foot spot, cue ball behind the head string, pot it in a top corner. The classic test of a straight stroke on a long, moderate cut. Higher levels add a landing zone.',
    build: function (lv) { return { balls: [{ id: 0, x: 38 - lv, y: 76 }, { id: 1, x: 25, y: 25 }], ballId: 1, pocketId: 'TL', zone: null, zoneLevel: 3 }; } },
  { key: 'cut-ladder', name: 'Cut-angle ladder', type: 'shot', goal: { made: 7, of: 10 },
    description: 'Object ball about a diamond off the corner pocket. The cue ball moves around it for a steeper cut at each level (15 to 60 degrees), so you learn how thin each angle really is.',
    build: function (lv) {
      const pk = pocketById('BR'); const ax = { x: pk.ax, y: pk.ay };
      const ob = { id: 1, x: pk.x + ax.x * 16, y: pk.y + ax.y * 16 };
      const ghost = sub(ob, mul(norm(sub(pocketTarget(pk), ob)), BALL_D));
      const aim = rotate(norm(sub(pocketTarget(pk), ob)), -[0, 15, 25, 35, 45, 58][lv]);
      return { balls: [{ id: 0, x: ghost.x - aim.x * 30, y: ghost.y - aim.y * 30 }, ob], ballId: 1, pocketId: 'BR', zone: null };
    } },
  { key: 'side-cuts', name: 'Side-pocket cuts', type: 'shot', goal: { made: 7, of: 10 },
    description: 'Cut shots into the side pocket from either side of the pocket line. Side pockets close up fast at an angle, so this trains speed control as much as aim.',
    build: function (lv, rng) { const p = placeShot({ pocketType: 'side', cut: [10 + lv * 4, 20 + lv * 6], dist: [30, 60] }, lv, rng); return p ? { balls: p.balls, ballId: 1, pocketId: p.pocketId, zone: null } : null; } },
  { key: 'draw-zone', name: 'Draw to the zone', type: 'shot', goal: { made: 7, of: 10 },
    description: 'A nearly straight shot where you pot the ball and draw the cue ball back into the circle. The circle shrinks and the shot gets longer as you level up.',
    build: function (lv) { const b = straightIn('TR', 18, 14 + lv * 5); return { balls: b, ballId: 1, pocketId: 'TR', zone: { x: b[0].x + 2, y: b[0].y + 4, r: ZONE_BY_LEVEL[lv] } }; } },
  { key: 'follow-zone', name: 'Follow to the zone', type: 'shot', goal: { made: 7, of: 10 },
    description: 'Pot a short cut shot and follow forward off the rail into the circle. It teaches how far follow carries after contact and how the cushion changes the line.',
    build: function (lv, rng) { const p = placeShot({ cut: [15, 30], dist: [30, 50], vert: 'follow' }, lv, rng); if (!p) return null; const d = { balls: p.balls, ballId: 1, pocketId: p.pocketId, spec: { vert: 'follow' } }; const sh = planDrillShot(d); return { balls: p.balls, ballId: 1, pocketId: p.pocketId, zone: sh ? { x: sh.cueEnd.x, y: sh.cueEnd.y, r: ZONE_BY_LEVEL[lv] } : null }; } },
  { key: 'long-straight', name: 'Long straight-in', type: 'shot', goal: { made: 6, of: 10 },
    description: 'A straight-in shot the full length of the table. Any wobble in your stroke shows up, so it is a quick check of your alignment.',
    build: function (lv) {
      const pk = pocketById('TL'); const ob = { id: 1, x: 6, y: 10 + lv * 2.5 };
      const d = norm(sub(ob, pocketTarget(pk))); const k = 48 + lv * 6;
      return { balls: [{ id: 0, x: ob.x + d.x * k, y: ob.y + d.y * k }, ob], ballId: 1, pocketId: 'TL', zone: null };
    } },
  { key: 'line-up', name: 'Line-up run', type: 'run', goal: { made: 3, of: 5 },
    description: 'Balls spaced along the long string down the middle of the table, cue ball in hand. Pot them in any order without touching another ball. One attempt is one rack; count how many you run.',
    build: function (lv) { const n = 5 + Math.min(4, lv); const balls = [{ id: 0, x: 25, y: 92 }]; for (let i = 0; i < n; i++) balls.push({ id: i + 1, x: 25, y: 14 + i * (66 / (n - 1)) }); return { balls: balls, runTarget: Math.min(n, 3 + lv) }; } },
  { key: 'l-drill', name: 'L-drill', type: 'run', goal: { made: 3, of: 5 },
    description: 'Balls laid out in an L: a row a diamond off the top rail and a column a diamond off the left rail. Run them in order of your choice; it forces you to think two balls ahead.',
    build: function (lv) { const balls = [{ id: 0, x: 30, y: 60 }]; let id = 1; [9, 17, 25, 33, 41].forEach(function (x) { balls.push({ id: id++, x: x, y: 12.5 }); }); [25, 37.5, 50, 62.5].forEach(function (y) { balls.push({ id: id++, x: 12.5, y: y }); }); return { balls: balls, runTarget: Math.min(9, 3 + lv) }; } },
  { key: 'circle', name: 'Circle drill', type: 'run', goal: { made: 3, of: 5 },
    description: 'Balls in a ring around the middle of the table with the cue ball inside. Pot them all without the cue ball touching another ball. Small, controlled position play.',
    build: function (lv) { const n = 6 + Math.min(3, lv - 1); const balls = [{ id: 0, x: 25, y: 50 }]; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; balls.push({ id: i + 1, x: 25 + Math.cos(a) * 11, y: 50 + Math.sin(a) * 15 }); } return { balls: balls, runTarget: Math.min(n, 2 + lv) }; } },
];

export function buildLibraryDrill(key, level, seed) {
  const lv = Math.max(1, Math.min(5, level || 1));
  const def = LIBRARY.find(function (d) { return d.key === key; });
  if (!def) return null;
  const b = def.build(lv, seeded(seed === undefined ? 3 : seed));
  if (!b) return null;
  const drill = Object.assign({ key: 'lib:' + key, name: def.name, type: def.type, description: def.description, goal: def.goal, level: lv, spec: b.spec || {} }, b);
  if (def.type === 'shot') {
    drill.shot = planDrillShot(drill);
    if (b.zoneLevel && lv >= b.zoneLevel && drill.shot) drill.zone = { x: drill.shot.cueEnd.x, y: drill.shot.cueEnd.y, r: ZONE_BY_LEVEL[lv] };
  }
  return drill;
}

// Drills aimed at the analysis' top weaknesses.
export function drillsForWeaknesses(weaknesses, levels, seed) {
  return (weaknesses || []).map(function (w, i) {
    const spec = Object.assign({}, w.spec);
    delete spec.focus;
    if (spec.position && !spec.cut) spec.cut = [10, 35];
    const key = 'gen:' + hashSpec(spec);
    const d = generateDrill(spec, (levels && levels[key]) || 2, (seed || 11) + i * 7);
    if (d) d.why = w.title;
    return d;
  }).filter(Boolean);
}
