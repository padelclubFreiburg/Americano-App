// Americano Turnier-App -- minimal service worker: caches the HTML shell so a reload
// survives a dropped connection (spec §1, acceptance criterion #17a).
var CACHE = 'americano-v1';
var SHELL = ['./', './index.html'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  // ignoreSearch: index.html and index.html?view=display must resolve to the same cached shell
  // so the display window also survives an offline reload.
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(e.request).then(function (resp) {
        caches.open(CACHE).then(function (c) { c.put(e.request, resp.clone()); });
        return resp;
      }).catch(function () { return cached; });
      return cached || network;
    })
  );
});
