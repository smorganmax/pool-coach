// Synthetic logged sessions (Insights demo mode, analysis tests and the smoke test). Outcomes are drawn from the engine's own
// make model at a chosen skill, with an extra penalty on one weakness so the analysis has something to find.
import { searchShots, SKILLS } from './engine.js';
import { randomLayout, seeded } from './layouts.js';
import { shotFromOption, packLayout } from './session/shotlog.js';
import { potGeometry } from './engine.js';
import { pocketById } from './geometry.js';

export function synthSessions(opts) {
  const o = Object.assign({ seed: 5, sessions: 3, shotsPer: 30, skill: 'advanced', weakCut: [45, 91], weakFactor: 0.35, posError: 12, overcutShare: 0.7 }, opts || {});
  const rng = seeded(o.seed);
  const out = [];
  let tick = Date.UTC(2026, 11, 10, 23, 0, 0);
  for (let si = 0; si < o.sessions; si++) {
    const ses = { id: 'syn' + si, startedAt: new Date(tick).toISOString(), game: '9', shots: [], media: null };
    let guard = 0;
    while (ses.shots.length < o.shotsPer && guard++ < o.shotsPer * 6) {
      const balls = randomLayout('9', rng);
      const r = searchShots({ balls: balls, rules: { game: '9', group: 'open' }, skill: 'intermediate' });
      if (!r.options.length) continue;
      // vary which option the player picks so cut angles spread out
      const pick = r.options[Math.floor(rng() * Math.min(r.options.length, 12))];
      const g = potGeometry(balls.find(function (b) { return b.id === 0; }), balls.find(function (b) { return b.id === pick.ballId; }), pocketById(pick.pocketId), balls, SKILLS[o.skill].sigma);
      let p = g ? g.make : pick.make;
      if (pick.cut >= o.weakCut[0] && pick.cut < o.weakCut[1]) p *= o.weakFactor;
      const make = rng() < p;
      tick += 45000;
      const s = shotFromOption(pick, { t: new Date(tick).toISOString(), result: make ? 'make' : 'miss', layout: packLayout(balls), source: 'manual' });
      if (!make) s.reason = rng() < o.overcutShare ? 'overcut' : (rng() < 0.5 ? 'undercut' : 'position');
      if (make && s.predEnd) { const a = rng() * Math.PI * 2; const e = o.posError * (0.3 + 1.1 * rng()); s.actualEnd = { x: s.predEnd.x + Math.cos(a) * e, y: s.predEnd.y + Math.sin(a) * e }; }
      ses.shots.push(s);
    }
    out.push(ses);
    tick += 86400000;
  }
  return out;
}
