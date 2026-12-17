/* Compra a Tiempo · sw.js · v4 · red primero, caché de respaldo.
   Etapa 2: avisos tipo alerta en la pantalla del teléfono (Web Push).
   El aviso llega como mensaje aunque la app esté cerrada, si la persona
   activó los avisos y el envío diario de Supabase está encendido. */
var CACHE = "compra-a-tiempo-v5";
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
/* Aviso tipo alerta: llega como mensaje en la pantalla del teléfono. */
self.addEventListener("push", function (e) {
  var datos = {};
  try { datos = e.data ? e.data.json() : {}; }
  catch (err) { datos = { body: e.data ? e.data.text() : "" }; }
  var titulo = datos.title || "🛍️ Compra a Tiempo";
  var opciones = {
    body: datos.body || "Tienes una fecha cerca. Compra a tiempo, sin prisas.",
    icon: datos.icon || "compra-claro-icon-192.png",
    badge: datos.badge || "compra-claro-icon-192.png",
    tag: datos.tag || "compra-a-tiempo",
    data: { url: datos.url || "./#/fechas" }
  };
  e.waitUntil(self.registration.showNotification(titulo, opciones));
});
/* Al tocar la alerta se abre la app en la fecha o lista del aviso. */
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var destino = (e.notification.data && e.notification.data.url) || "./#/fechas";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (clientes) {
      for (var i = 0; i < clientes.length; i++) {
        var cliente = clientes[i];
        if ("focus" in cliente) {
          if ("navigate" in cliente) { try { cliente.navigate(destino); } catch (err) { /* ok */ } }
          return cliente.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(destino);
    })
  );
});
