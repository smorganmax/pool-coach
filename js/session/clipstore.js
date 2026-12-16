// IndexedDB clip store (video blobs are far too big for localStorage). One record per shot clip.
const DB = 'poolcoach-media', STORE = 'clips';
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise(function (res, rej) {
    if (typeof indexedDB === 'undefined') { rej(new Error('IndexedDB is not available in this browser.')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = function () { const s = r.result.createObjectStore(STORE, { keyPath: 'id' }); s.createIndex('session', 'sessionId'); };
    r.onsuccess = function () { res(r.result); };
    r.onerror = function () { rej(r.error); };
  });
  return dbp;
}
function tx(mode, fn) {
  return db().then(function (d) {
    return new Promise(function (res, rej) {
      const t = d.transaction(STORE, mode); const s = t.objectStore(STORE);
      let out; const req = fn(s);
      if (req) req.onsuccess = function () { out = req.result; };
      t.oncomplete = function () { res(out); };
      t.onerror = function () { rej(t.error); }; t.onabort = function () { rej(t.error); };
    });
  });
}
export function putClip(rec) { return tx('readwrite', function (s) { return s.put(rec); }).then(function () { return rec.id; }); }
export function getClip(id) { return tx('readonly', function (s) { return s.get(id); }); }
export function sessionClips(sessionId) { return tx('readonly', function (s) { return s.index('session').getAll(sessionId); }); }
export function deleteClip(id) { return tx('readwrite', function (s) { return s.delete(id); }); }
export function deleteSessionClips(sessionId) {
  return sessionClips(sessionId).then(function (all) { return Promise.all(all.map(function (c) { return deleteClip(c.id); })); });
}
export function usage() {
  if (navigator.storage && navigator.storage.estimate) return navigator.storage.estimate();
  return Promise.resolve(null);
}
