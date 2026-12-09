/* Technician form service worker (offline mode, 3 Dec 2026). Scope: /t/.
   - Keeps the form's own files on the phone so it opens without signal (served from the phone
     at once, refreshed in the background when there is signal: the next opening gets updates).
   - Never touches /api/: lists and sending are handled by the page and outbox.js.
   - Background Sync "its-outbox": sends the operations waiting on the phone when the signal
     comes back, even if the form is closed (browsers that support it, e.g. Chrome on Android). */
/* global ItsOutbox, importScripts */
"use strict";

importScripts("/t/outbox.js");

var CACHE = "its-technician-v4";
var SHELL = [
  "/t/", "/t/t.js", "/t/outbox.js", "/t/t.css", "/t/manifest.webmanifest", "/t/icon.svg", "/t/icon-192.png", "/t/apple-touch-icon.png",
  "/shared/css/tokens.css", "/shared/css/base.css", "/shared/img/icons.svg", "/shared/img/favicon.svg",
];

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) { return Promise.all(keys.filter(function (k) { return k.indexOf("its-technician-") === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); })); })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/api/") === 0) return;
  var isPage = req.mode === "navigate" && url.pathname.indexOf("/t/") === 0;
  if (!isPage && url.pathname.indexOf("/t/") !== 0 && url.pathname.indexOf("/shared/") !== 0) return;
  // The page is cached under "/t/" whatever its query or hash.
  var cacheKey = isPage ? "/t/" : req;
  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(cacheKey).then(function (hit) {
        var fresh = fetch(req).then(function (res) {
          if (res && res.ok && res.type === "basic") cache.put(cacheKey, res.clone());
          return res;
        });
        if (hit) {
          event.waitUntil(fresh.catch(function () { /* no signal: the cached copy is used */ }));
          return hit;
        }
        return fresh;
      });
    })
  );
});

function tellPages(result) {
  return self.clients.matchAll({ type: "window" }).then(function (list) {
    list.forEach(function (c) { c.postMessage({ type: "outbox-changed", result: result }); });
  });
}

self.addEventListener("sync", function (event) {
  if (event.tag !== "its-outbox") return;
  event.waitUntil(ItsOutbox.sendAll().then(function (r) {
    return tellPages(r).then(function () {
      // Still no signal: let the browser try again later.
      if (r.stopped === "network") throw new Error("still offline");
    });
  }));
});

self.addEventListener("message", function (event) {
  if (event.data && event.data.type === "send-outbox") event.waitUntil(ItsOutbox.sendAll().then(tellPages));
});
