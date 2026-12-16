// localStorage persistence: settings, current layout, sessions of logged shots.
import { demoLayout } from './layouts.js';

export const KEY = 'poolcoach.v1';

export function defaults() {
  return { settings: { game: '9', group: 'open', skill: 'intermediate' }, layout: { balls: demoLayout('9') }, sessions: [], currentSessionId: null };
}

export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && d.settings && d.layout) return Object.assign(defaults(), d);
  } catch (e) { /* ignore */ }
  return defaults();
}

export function save(d) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); return true; } catch (e) { console.warn('save failed', e); return false; }
}

export function newSession(d) {
  // media: reserved for the camera session-recording slice (video blob ids / timestamps).
  const s = { id: 's' + Date.now().toString(36), startedAt: new Date().toISOString(), game: d.settings.game, shots: [], media: null };
  d.sessions.push(s);
  d.currentSessionId = s.id;
  return s;
}

export function currentSession(d) {
  return d.sessions.find(function (x) { return x.id === d.currentSessionId; }) || newSession(d);
}

export function allShots(d) { return d.sessions.reduce(function (a, s) { return a.concat(s.shots); }, []); }

export function exportJson(d) {
  return JSON.stringify({ app: 'pool-coach', version: 1, exportedAt: new Date().toISOString(), settings: d.settings, sessions: d.sessions }, null, 2);
}

export function importJson(d, text) {
  const j = JSON.parse(text);
  if (!j || j.app !== 'pool-coach' || !Array.isArray(j.sessions)) throw new Error('That file is not a Pool Coach export.');
  let added = 0;
  j.sessions.forEach(function (s) {
    if (!s || !s.id || !Array.isArray(s.shots)) return;
    const existing = d.sessions.find(function (x) { return x.id === s.id; });
    if (existing) {
      const ids = {};
      existing.shots.forEach(function (x) { ids[x.id] = true; });
      s.shots.forEach(function (x) { if (!ids[x.id]) { existing.shots.push(x); added++; } });
    } else { d.sessions.push(s); added += s.shots.length; }
  });
  return added;
}
