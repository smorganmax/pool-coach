// Offline app shell, stale-while-revalidate so updates arrive on the next launch.
const CACHE = 'pool-coach-v4';
const SHELL = [
  './', 'index.html', 'glasses.html', 'manifest.webmanifest', 'css/app.css', 'css/glasses.css',
  'js/app.js', 'js/glasses.js', 'js/engine.js', 'js/geometry.js', 'js/sim.js', 'js/rules.js', 'js/stats.js', 'js/codec.js',
  'js/draw.js', 'js/store.js', 'js/hooks.js', 'js/layouts.js', 'vendor/qrcode.mjs',
  'glasses-ar.html', 'css/ar.css', 'js/ar/ar-app.js', 'js/ar/physics.js', 'js/ar/vision.js', 'js/ar/homography.js', 'samples/table-sample.png',
  'record.html', 'insights.html', 'css/session.css', 'js/record.js', 'js/insights.js', 'js/analysis.js', 'js/drills.js', 'js/demo-sessions.js',
  'js/tuning.js', 'js/session/events.js', 'js/session/shotlog.js', 'js/session/clipstore.js', 'js/session/recorder.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) { return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(req, { ignoreSearch: true }).then(function (hit) {
      const net = fetch(req).then(function (res) { if (res.ok) cache.put(req, res.clone()); return res; }).catch(function () { return hit || cache.match('index.html'); });
      return hit || net;
    });
  }));
});
