// Game rules needed for shot selection: which balls are legal targets and when the game is won.
export const GAMES = {
  '8': { id: '8', label: '8-Ball', balls: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] },
  '9': { id: '9', label: '9-Ball', balls: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
  '10': { id: '10', label: '10-Ball', balls: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
};
export const GROUPS = { open: 'Open table', solids: 'Solids (1-7)', stripes: 'Stripes (9-15)' };

const COLORS = ['#f4f4ef', '#f2c200', '#1f4fd1', '#d42020', '#6a2c91', '#f26b00', '#0f7a3a', '#7a1f1f', '#111111'];
export function ballInfo(id) {
  if (id === 0) return { id: 0, label: 'cue ball', short: 'CB', color: COLORS[0], stripe: false };
  if (id === 8) return { id: 8, label: '8 ball', short: '8', color: COLORS[8], stripe: false };
  const base = id > 8 ? id - 8 : id;
  return { id: id, label: id + ' ball', short: String(id), color: COLORS[base], stripe: id > 8 };
}

export function legalTargets(balls, rules) {
  const obs = balls.filter(function (b) { return b.id !== 0; });
  if (!obs.length) return [];
  if (rules.game === '8') {
    const solids = obs.filter(function (b) { return b.id >= 1 && b.id <= 7; });
    const stripes = obs.filter(function (b) { return b.id >= 9; });
    const eight = obs.filter(function (b) { return b.id === 8; });
    if (rules.group === 'solids') return solids.length ? solids : eight;
    if (rules.group === 'stripes') return stripes.length ? stripes : eight;
    const any = solids.concat(stripes);
    return any.length ? any : eight;
  }
  let low = obs[0];
  obs.forEach(function (b) { if (b.id < low.id) low = b; });
  return [low];
}

export function rulesAfterPocket(rules, id) {
  if (rules.game === '8' && rules.group === 'open' && id !== 8) {
    return Object.assign({}, rules, { group: id < 8 ? 'solids' : 'stripes' });
  }
  return rules;
}

export function opponentRules(rules) {
  if (rules.game !== '8') return rules;
  const g = rules.group === 'solids' ? 'stripes' : rules.group === 'stripes' ? 'solids' : 'open';
  return Object.assign({}, rules, { group: g });
}

// True when legally pocketing ball id ends the rack (8 in 8-ball, the money ball in rotation, or last ball).
export function isGameBall(id, balls, rules) {
  if (rules.game === '8') return id === 8;
  const remaining = balls.filter(function (b) { return b.id !== 0 && b.id !== id; });
  return id === Number(rules.game) || remaining.length === 0;
}
