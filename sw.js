/* Service worker "network-first": online serve sempre la versione fresca
   (niente cache stantia da bumpare a ogni deploy), offline ripiega sulla
   copia in cache dell'ultima visita. Le chiamate a Pantry non passano di
   qui (origin diverso). Alza VERSION solo per svuotare la cache a forza. */
const VERSION = "ripassi-v1";
const SHELL = ["./", "./index.html", "./style.css", "./core.js", "./app.js",
               "./manifest.json", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) {
        const copy = r.clone();
        caches.open(VERSION).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() =>
      caches.match(e.request, { ignoreSearch: true })
        .then(m => m || caches.match("./index.html"))
    )
  );
});
