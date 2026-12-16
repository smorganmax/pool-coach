// Random and demo table layouts.
import { TABLE, R, BALL_D, POCKETS, dist } from './geometry.js';
import { GAMES } from './rules.js';

export function seeded(seed) {
  let s = seed >>> 0;
  return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

export function randomLayout(game, rng) {
  const rand = rng || Math.random;
  const ids = GAMES[game].balls;
  const balls = [];
  ids.forEach(function (id) {
    for (let tries = 0; tries < 500; tries++) {
      const p = { id: id, x: R + 1 + rand() * (TABLE.W - 2 * R - 2), y: R + 1 + rand() * (TABLE.L - 2 * R - 2) };
      if (balls.some(function (b) { return dist(b, p) < BALL_D + 0.6; })) continue;
      if (POCKETS.some(function (pk) { return dist(pk, p) < 5; })) continue;
      balls.push(p);
      break;
    }
  });
  return balls;
}

export function demoLayout(game) {
  if (game === '9') return [
    { id: 0, x: 25, y: 66 }, { id: 1, x: 39, y: 80 }, { id: 2, x: 11, y: 28 }, { id: 3, x: 33, y: 47 },
    { id: 4, x: 8, y: 70 }, { id: 5, x: 40, y: 18 }, { id: 6, x: 20, y: 88 }, { id: 7, x: 30, y: 9 },
    { id: 8, x: 14, y: 50 }, { id: 9, x: 26, y: 31 },
  ];
  return randomLayout(game, seeded(game === '8' ? 8 : 10));
}
