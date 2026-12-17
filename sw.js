/* Compra a Tiempo · sw.js · v1 · red primero, caché de respaldo */
var CACHE = "compra-a-tiempo-v3";
var ARCHIVOS = ["./", "index.html", "styles.css", "app.js", "config.js", "manifest.webmanifest", "compra-claro-icon-192.png", "compra-claro-icon-512.png"];
self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARCHIVOS); }).catch(function () { /* sin caché no se rompe */ }));
  self.skipWaiting();
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }));
  self.clients.claim();
});
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; /* solo archivos propios */
  e.respondWith(
    fetch(e.request).then(function (res) {
      if (res && res.ok) { var copia = res.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copia); }); }
      return res;
    }).catch(function () { return caches.match(e.request); })
  );
});
