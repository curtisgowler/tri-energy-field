/* Tri-Energy SMS field app service worker. Bump VERSION on every release: phones pick it up next time they open with signal. */
var VERSION = 'field-1.0.0';
var SHELL = 'te-shell-' + VERSION;
var FILES = ['./', 'index.html', 'app.css', 'app.js', 'config.js', 'manifest.webmanifest', 'icons/tri-180.png', 'icons/tri-192.png', 'icons/tri-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); })); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('te-shell-') === 0 && k !== SHELL; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('message', function (e) { if (e.data === 'skip') self.skipWaiting(); });

self.addEventListener('fetch', function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;          // website calls go straight out
  if (/\/embed\/[^/]+\.html$/.test(u.pathname)) {                                     // saved tool screens
    e.respondWith(caches.open('te-embeds').then(function (c) { return c.match(u.pathname.replace(/^.*\/embed\//, 'embed/'), { ignoreSearch: true }) || c.match(e.request, { ignoreSearch: true }); })
      .then(function (r) { return r || new Response('<p style="font:16px sans-serif;padding:20px">Not saved on this phone yet. Open the app once with signal.</p>', { headers: { 'Content-Type': 'text/html' } }); }));
    return;
  }
  e.respondWith(caches.open(SHELL).then(function (c) {                                // app shell: phone copy first
    return c.match(e.request, { ignoreSearch: true }).then(function (hit) {
      return hit || fetch(e.request).catch(function () { return e.request.mode === 'navigate' ? c.match('index.html') : Response.error(); });
    });
  }));
});

// Android background send: wake an open app window to send the Outbox.
self.addEventListener('sync', function (e) {
  if (e.tag !== 'te-outbox') return;
  e.waitUntil(self.clients.matchAll({ includeUncontrolled: true }).then(function (cs) { cs.forEach(function (c) { c.postMessage('flush'); }); }));
});
