// Compact URL-hash encoding of a table layout. This is the phone -> glasses bridge,
// because localStorage is per device. Positions are stored in tenths of an inch.
import { TABLE } from './geometry.js';
import { GAMES, GROUPS } from './rules.js';

export function encodeState(s) {
  const b = s.balls.map(function (x) { return x.id + '.' + Math.round(x.x * 10) + '.' + Math.round(x.y * 10); }).join('_');
  return 'g=' + s.rules.game + '&grp=' + s.rules.group + '&sk=' + (s.skill || 'intermediate') + '&b=' + b;
}

export function decodeState(str) {
  const q = new URLSearchParams(String(str || '').replace(/^#/, ''));
  const game = q.get('g');
  if (!GAMES[game]) return null;
  const group = GROUPS[q.get('grp')] ? q.get('grp') : 'open';
  const skill = q.get('sk') || 'intermediate';
  const raw = q.get('b') || '';
  const seen = {};
  const balls = [];
  raw.split('_').forEach(function (t) {
    const p = t.split('.');
    if (p.length !== 3) return;
    const id = Number(p[0]), x = Number(p[1]) / 10, y = Number(p[2]) / 10;
    if (!Number.isInteger(id) || GAMES[game].balls.indexOf(id) < 0 || seen[id]) return;
    if (!(x >= 0 && x <= TABLE.W && y >= 0 && y <= TABLE.L)) return;
    seen[id] = true;
    balls.push({ id: id, x: x, y: y });
  });
  return { rules: { game: game, group: group }, skill: skill, balls: balls };
}
