// Tiny event bus. Later slices plug in here without touching the core loop:
//  - 'shot:logged'      -> camera session recorder can tag a video timestamp (slice: session recording)
//  - 'session:started'  -> recorder starts / analysis resets
//  - 'layout:changed'   -> AR overlay / glasses relay can push the new layout
// Post-session miss analysis and drill generation will read store.allShots() (see js/store.js).
const listeners = {};
export function on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); return function () { off(evt, fn); }; }
export function off(evt, fn) { listeners[evt] = (listeners[evt] || []).filter(function (f) { return f !== fn; }); }
export function emit(evt, payload) { (listeners[evt] || []).forEach(function (fn) { try { fn(payload); } catch (e) { console.error(e); } }); }
