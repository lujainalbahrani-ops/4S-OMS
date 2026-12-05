/* Technician form offline mode (3 Dec 2026): what is kept on the phone, and sending.
   Shared by the page (t.js) and the service worker (sw.js), so queued operations are also
   sent in the background when the phone gets signal (where the browser supports it).

   IndexedDB "its-technician":
     meta    key -> value: "key" (the link key), "pack" (lists for offline use), "techId"
     outbox  one entry per operation recorded on this phone, by clientId:
             { clientId, createdAt, status: waiting | attention | sent, capturedOffline,
               fields (form fields as text), photos [{ blob, name }], view (labels for the list),
               form (to load it back into the form), message, errors, reference, summary, sentAt }
   The server stores an operation once per clientId, so sending twice is harmless. */
(function (g) {
  "use strict";

  var DB_NAME = "its-technician";
  var KEEP_SENT_DAYS = 7;
  var KEEP_SENT_MAX = 20;
  var sending = null;

  function open() {
    return new Promise(function (resolve, reject) {
      var r = g.indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function () {
        var db = r.result;
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
        if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "clientId" });
      };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
  }
  /** Run fn(store) in one transaction; resolves with the value fn's request produced. */
  function run(storeName, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(storeName, mode);
        var req = fn(t.objectStore(storeName));
        t.oncomplete = function () { db.close(); resolve(req && "result" in req ? req.result : undefined); };
        t.onerror = function () { db.close(); reject(t.error); };
        t.onabort = function () { db.close(); reject(t.error || new Error("Could not save on this phone")); };
      });
    });
  }

  var api = {
    getMeta: function (k) { return run("meta", "readonly", function (s) { return s.get(k); }); },
    setMeta: function (k, v) { return run("meta", "readwrite", function (s) { return s.put(v, k); }); },
    delMeta: function (k) { return run("meta", "readwrite", function (s) { return s.delete(k); }); },
    all: function () {
      return run("outbox", "readonly", function (s) { return s.getAll(); }).then(function (list) {
        return (list || []).sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
      });
    },
    get: function (id) { return run("outbox", "readonly", function (s) { return s.get(id); }); },
    put: function (entry) { return run("outbox", "readwrite", function (s) { return s.put(entry); }); },
    remove: function (id) { return run("outbox", "readwrite", function (s) { return s.delete(id); }); },

    /** The link was revoked: forget the key and the company lists; queued operations stay. */
    linkRevoked: function () {
      return Promise.all([api.delMeta("key"), api.delMeta("pack")]);
    },

    /**
     * Send one entry. Result: { status: "sent", reference, summary } | { status: "rejected", message, errors }
     * | { status: "network" } (no signal / server not reachable / busy: try later) | { status: "link" } | { status: "off" }.
     */
    sendOne: function (entry, key) {
      var fd = new g.FormData();
      Object.keys(entry.fields || {}).forEach(function (k) {
        var v = entry.fields[k];
        if (v !== undefined && v !== null && v !== "") fd.append(k, v);
      });
      fd.append("clientId", entry.clientId);
      if (entry.capturedOffline) fd.append("capturedOffline", "1");
      (entry.photos || []).forEach(function (p) { fd.append("photos", p.blob, p.name || "photo.jpg"); });
      return g.fetch("/api/technician/operations", {
        method: "POST", body: fd, credentials: "omit", cache: "no-store",
        headers: { Accept: "application/json", "X-Technician-Key": key || "" },
      }).then(function (res) {
        return res.json().catch(function () { return null; }).then(function (data) {
          if (res.status === 401) return { status: "link" };
          if (res.status === 503) return { status: "off" };
          if (res.status === 429 || res.status >= 500) return { status: "network" };
          if (res.ok && data && data.success) return { status: "sent", reference: data.data.reference, summary: data.data.summary, recorded: Boolean(data.data.recorded) };
          // The useful reason is in the field errors ("The SIM you chose is no longer available…").
          var reasons = data && Array.isArray(data.errors) ? data.errors.map(function (x) { return x.message; }).filter(Boolean) : [];
          return { status: "rejected", message: reasons.join(" ") || (data && data.message) || "The server did not accept this operation.", errors: data && data.errors };
        });
      }, function () { return { status: "network" }; });
    },

    /**
     * Send every waiting entry, oldest first. Stops at the first network problem. Entries the
     * server refuses are kept as "attention" with its message, for the technician to fix or delete.
     */
    sendAll: function () {
      if (sending) return sending;
      sending = (async function () {
        var out = { sent: 0, attention: 0, stopped: null };
        try {
          var key = await api.getMeta("key");
          if (!key) return Object.assign(out, { stopped: "link" });
          var list = (await api.all()).filter(function (e) { return e.status === "waiting"; });
          for (var i = 0; i < list.length; i++) {
            var e = list[i];
            e.capturedOffline = true; // it was not sent when it was recorded
            var r = await api.sendOne(e, key);
            if (r.status === "network" || r.status === "off") { out.stopped = r.status; break; }
            if (r.status === "link") { await api.linkRevoked(); out.stopped = "link"; break; }
            var fresh = await api.get(e.clientId);
            if (!fresh || fresh.status !== "waiting") continue; // deleted or being fixed meanwhile
            if (r.status === "sent") {
              Object.assign(fresh, { status: "sent", reference: r.reference, summary: r.summary, sentAt: new Date().toISOString(), photos: [], form: null, message: null, errors: null, capturedOffline: true });
              out.sent += 1;
            } else {
              Object.assign(fresh, { status: "attention", message: r.message, errors: r.errors || null, capturedOffline: true });
              out.attention += 1;
            }
            await api.put(fresh);
          }
          await api.tidy();
        } finally {
          sending = null;
        }
        return out;
      })();
      return sending;
    },

    /** Keep the last sent receipts for a week (at most 20); photos are dropped once sent. */
    tidy: async function () {
      var cutoff = new Date(Date.now() - KEEP_SENT_DAYS * 86400000).toISOString();
      var sent = (await api.all()).filter(function (e) { return e.status === "sent"; }).reverse();
      for (var i = 0; i < sent.length; i++) {
        if (i >= KEEP_SENT_MAX || (sent[i].sentAt || "") < cutoff) await api.remove(sent[i].clientId);
      }
    },
  };

  g.ItsOutbox = api;
})(typeof self !== "undefined" ? self : window);
