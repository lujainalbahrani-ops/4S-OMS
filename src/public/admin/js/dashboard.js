/* Dashboard (CR-12; mockup "Dashboard"). Requires dashboard.view. Tiles open their screen when the
   user may open it. Asset figures follow the department / project filter; stock and Public SIMs
   are company-wide. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { departmentId: "", period: "month" };
  var seq = 0;
  var fmt = function (n) { return Number(n || 0).toLocaleString(); };

  function can(p) { return global.ItsSession.can(p); }

  /** Welcome line in the banner (the Dashboard is the first page for everyone except System Administrators). */
  function greeting(name) {
    var h = new Date().getHours();
    var part = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
    var first = String(name || "").trim().split(/\s+/)[0];
    return first ? part + ", " + first : part;
  }

  /** A tile; a link when the user may open the screen behind it. */
  function tile(label, value, sub, opts) {
    var o = opts || {};
    var link = o.href && (!o.permission || can(o.permission));
    var head = el("div", { className: "dash-tile__head" }, [
      el("span", { className: "dash-tile__label", text: label }),
      o.icon ? el("span", { className: "dash-tile__icon" + (o.tone ? " dash-tile__icon--" + o.tone : "") }, [ui.icon(o.icon)]) : null,
    ]);
    var children = [head];
    if (o.mini) children.push(el("div", { className: "dash-mini" }, o.mini.map(function (m) { return el("div", { className: m[2] ? "is-" + m[2] : "" }, [el("b", { text: fmt(m[0]) }), m[1]]); })));
    else children.push(el("span", { className: "dash-tile__value" + (o.tone ? " dash-tile__value--" + o.tone : ""), text: value }));
    if (sub) children.push(el("span", { className: "dash-tile__sub", text: sub }));
    return el(link ? "a" : "div", { className: "dash-tile" + (o.muted ? " dash-tile--muted" : ""), href: link ? o.href : null, "data-tile": o.id || null }, children);
  }

  /** Appends the given nodes, skipping tiles this user does not get (null), so "null" is never printed. */
  function appendAll(node) {
    Array.prototype.slice.call(arguments, 1).forEach(function (child) { if (child) node.appendChild(child); });
  }

  function hbar(label, segments, max, value) {
    var track = el("span", { className: "hbar__track" }, segments.map(function (s) {
      var f = el("i", { className: "hbar__fill hbar__fill--" + s[1], title: s[2] + ": " + fmt(s[0]) });
      f.style.width = (max ? (s[0] / max) * 100 : 0) + "%";
      return f;
    }));
    return el("div", { className: "hbar" }, [el("span", { className: "hbar__label", title: label, text: label }), track, el("span", { className: "hbar__value", text: value })]);
  }

  function render(d) {
    var dept = state.departmentId ? document.querySelector("[data-dept]").selectedOptions[0].textContent : "all departments / projects";
    var i = d.installed;
    ui.clear(document.querySelector("[data-installed]")).append(
      // One GPS per asset, so "Installed GPS" is also the number of assets in the Assets module.
      tile("Installed GPS", fmt(i.gps), dept, { href: "/admin/assets.html", permission: "assets.view", id: "gps", icon: "map-pin" }),
      tile("Installed Dashcams", fmt(i.dashcam), i.gps ? Math.round((i.dashcam / i.gps) * 100) + "% of GPS assets" : "", { href: "/admin/devices.html", permission: "inventory.view", id: "dashcam", icon: "camera" }),
      tile("Installed AI cameras", fmt(i.aiCameras), "with Dashcams", { id: "ai", icon: "sparkles" }),
      tile("Installed weight sensors", fmt(i.weightSensors), i.gps ? Math.round((i.weightSensors / i.gps) * 100) + "% of GPS assets" : "", { id: "weight", icon: "gauge" }),
      tile("Installed PWAS", fmt(i.pwas), i.gps ? Math.round((i.pwas / i.gps) * 100) + "% of GPS assets" : "", { href: "/admin/devices.html", permission: "inventory.view", id: "pwas", icon: "radio" })
    );
    var p = d.pending;
    ui.clear(document.querySelector("[data-pending]")).append(
      tile("Operations waiting for approval", fmt(p.approvals + p.returned), p.returned ? p.returned + " returned by Operators" : "technician submissions", { href: "/admin/approvals.html", permission: "operations.approve", tone: p.approvals + p.returned ? "warn" : null, id: "approvals", icon: "clipboard-check" }),
      tile("FMS updates waiting", fmt(p.fmsWaiting), p.fmsOldest ? "oldest " + ui.relativeTime(p.fmsOldest).toLowerCase() : "the FMS is up to date", { href: "/admin/fms.html", permission: "fms.confirm", tone: p.fmsWaiting ? "warn" : null, id: "fms", icon: "refresh-cw" }),
      tile("Duplicate drivers", fmt(p.duplicateDrivers), "drivers on more than one asset", { href: "/admin/drivers.html", permission: "assets.view", tone: p.duplicateDrivers ? "warn" : null, id: "duplicates", icon: "steering-wheel" }),
      d.wasl
        ? tile("New WASL forms to create", fmt(d.wasl.newForms), "GPS installed / replaced on 007- trucks", { href: "/admin/wasl.html?tab=new", permission: "wasl.manage", tone: d.wasl.newForms ? "warn" : null, id: "wasl", icon: "file-check" })
        : tile("New WASL forms to create", "—", "WASL & TGA users only", { muted: true, icon: "file-check" })
    );
    var a = d.attention;
    var u = a.usage;
    var oc = d.wasl && d.wasl.operationCards;
    appendAll(ui.clear(document.querySelector("[data-attention]")),
      oc ? tile("Operation cards · 007- trucks", null, oc.total ? "trucks 20 years or older do not need one" : "No 007- trucks in this department.", {
        href: "/admin/wasl.html?tab=exp", permission: "wasl.manage", id: "operation-cards", icon: "id-card",
        mini: [[oc.total, "total", null], [oc.valid, "valid", null], [oc.expiring, "expiring ≤ 30 days", oc.expiring ? "warn" : null], [oc.expired, "expired", oc.expired ? "bad" : null]],
      }) : null,
      u ? tile("SIM consumption · " + u.month, null, "usage till " + ui.formatDate(u.usageTill) + (u.installedOnly ? " · installed SIMs in this department" : ""), {
        href: "/admin/consumption.html", permission: "inventory.view", id: "usage", icon: "card-sim",
        mini: [[u.over100, "≥ 100 %", u.over100 ? "bad" : null], [u.over80, "≥ 80 %", u.over80 ? "warn" : null], [u.installedZero, "installed · 0 %", null]],
      }) : tile("SIM consumption", "—", "no weekly file imported yet", { href: "/admin/consumption.html", permission: "inventory.view", muted: true, icon: "card-sim" }),
      tile("Devices requiring configuration", null, a.configuration.installedOnly ? "installed in this department" : "installed and in stock", {
        href: "/admin/devices.html", permission: "inventory.view", id: "configuration", icon: "settings",
        mini: [[a.configuration.gps, "GPS", a.configuration.gps ? "warn" : null], [a.configuration.dashcam, "Dashcam", a.configuration.dashcam ? "warn" : null]],
      }),
      tile("Assets without a driver", fmt(a.withoutDriver), "GPS assets with no driver assigned", { href: "/admin/drivers.html?tab=nodriver" + (state.departmentId ? "&departmentId=" + encodeURIComponent(state.departmentId) : ""), permission: "assets.view", tone: a.withoutDriver ? "warn" : null, id: "nodriver", icon: "user" }),
      tile("Offline GPS devices", null, "from the offline report", {
        href: "/admin/offline.html" + (state.departmentId ? "?departmentId=" + encodeURIComponent(state.departmentId) : ""), permission: "inventory.view", id: "offline", icon: "satellite-dish",
        // Offline, more than 7 days (8 to 14 days, orange), more than 14 days (red).
        mini: [[a.offline.total, "offline", null], [a.offline.d8to14, "> 7 days", "orange"], [a.offline.over14, "> 14 days", "red"]],
      })
    );

    // Offline GPS devices per department, split by age; a bar opens the section filtered.
    var off = ui.clear(document.querySelector("[data-offline]"));
    if (!d.offlineByDept.length) off.appendChild(el("p", { className: "muted", text: "No GPS device is offline." }));
    var maxO = Math.max.apply(null, [1].concat(d.offlineByDept.map(function (x) { return x.total; })));
    d.offlineByDept.forEach(function (x) {
      var row = hbar(x.name, [[x.over14, "bad", "> 14 days"], [x.d8to14, "orange", "8–14 days"], [x.upto7, "soft", "≤ 7 days"]], maxO, fmt(x.total));
      if (can("inventory.view")) {
        var link = el("a", { className: "hbar-link", href: "/admin/offline.html" + (x.id ? "?departmentId=" + encodeURIComponent(x.id) : ""), title: "Open Offline GPS for " + x.name });
        while (row.firstChild) link.appendChild(row.firstChild);
        link.className = "hbar hbar-link";
        off.appendChild(link);
      } else off.appendChild(row);
    });

    // Asset types: GPS only vs GPS + Dashcam.
    var types = ui.clear(document.querySelector("[data-types]"));
    var maxT = Math.max.apply(null, [1].concat(d.types.map(function (t) { return t.total; })));
    if (!d.types.length) types.appendChild(el("p", { className: "muted", text: "No asset with a GPS." }));
    d.types.forEach(function (t) {
      types.appendChild(hbar(t.type, [[t.total - t.withDashcam, "gps", "GPS only"], [t.withDashcam, "dashcam", "GPS + Dashcam"]], maxT, fmt(t.total)));
    });

    var depts = ui.clear(document.querySelector("[data-depts]"));
    if (state.departmentId) {
      depts.appendChild(el("p", { className: "muted", text: "Showing " + dept + " only. Choose “All departments / projects” to compare departments." }));
    } else {
      var maxD = Math.max.apply(null, [1].concat(d.departments.map(function (x) { return x.gps; })));
      d.departments.forEach(function (x) {
        var stack = el("span", { className: "hbar__track hbar__track--stack" }, [["gps", x.gps, "GPS"], ["dashcam", x.dashcam, "Dashcam"]].map(function (s) {
          var f = el("i", { className: "hbar__fill hbar__fill--" + s[0], title: s[2] + ": " + fmt(s[1]) });
          f.style.width = (s[1] / maxD) * 100 + "%";
          return el("span", {}, [f]);
        }));
        var label = x.id ? el("button", { type: "button", className: "cell-click hbar__label", text: x.name, title: "Show " + x.name }) : el("span", { className: "hbar__label", text: x.name });
        if (x.id) label.addEventListener("click", function () { document.querySelector("[data-dept]").value = x.id; state.departmentId = x.id; reload(); });
        depts.appendChild(el("div", { className: "hbar" }, [label, stack, el("span", { className: "hbar__value", text: fmt(x.gps) + " / " + fmt(x.dashcam) })]));
      });
    }

    document.querySelector("[data-stock-note]").textContent = "all departments · low below " + d.stock.threshold;
    var stockBox = ui.clear(document.querySelector("[data-stock]"));
    d.stock.items.forEach(function (s) {
      stockBox.appendChild(el("div", { className: "stock-row" }, [el("span", { text: s.label }), el("span", {}, [el("b", { className: s.low ? "usage--over" : "", text: fmt(s.available) }), s.low ? ui.badge("Low · below " + d.stock.threshold, "danger") : ui.badge("OK", "success")])]));
    });

    var pub = d.publicSims;
    var rows = [["Still installed — need replacing", pub.stillInstalled, "bad"], ["Removed — waiting for a batch", pub.waiting, "warn"], ["In a draft or exported batch", pub.inPreparation, "info"], ["Sent to IOT", pub.sent, "gps"], ["Cancellation confirmed", pub.confirmed, "ok"]];
    var maxP = Math.max.apply(null, [1].concat(rows.map(function (r) { return r[1]; })));
    var pubBox = ui.clear(document.querySelector("[data-public]"));
    rows.forEach(function (r) { pubBox.appendChild(hbar(r[0], [[r[1], r[2], r[0]]], maxP, fmt(r[1]))); });
    pubBox.appendChild(el("p", { className: "field__hint", text: fmt(rows.reduce(function (s, r) { return s + r[1]; }, 0)) + " Public SIMs in total" }));

    var rank = ui.clear(document.querySelector("[data-ranking]"));
    if (!d.ranking.length) rank.appendChild(el("p", { className: "muted", text: "No approved operations in this period." }));
    var maxR = d.ranking.length ? d.ranking[0].n : 1;
    d.ranking.forEach(function (r, k) {
      var f = el("i", { className: "hbar__fill hbar__fill--dashcam" });
      f.style.width = (r.n / maxR) * 100 + "%";
      rank.appendChild(el("div", { className: "rank-row" }, [el("span", { className: "rank-row__n" + (k === 0 ? " rank-row__n--first" : ""), text: String(k + 1) }), el("span", { className: "hbar__label", text: r.name }), el("span", { className: "hbar__track" }, [f]), el("b", { className: "num", text: fmt(r.n) })]));
    });
  }

  async function load() {
    var mine = ++seq;
    var q = new URLSearchParams({ period: state.period });
    if (state.departmentId) q.set("departmentId", state.departmentId);
    var d = await global.ItsApi.get("/api/admin/dashboard?" + q.toString());
    if (mine !== seq) return;
    render(d);
  }
  function reload() { load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); }); }

  global.addEventListener("its:ready", async function (e) {
    var welcome = document.querySelector("[data-greeting]");
    if (welcome) welcome.textContent = greeting(e.detail && e.detail.displayName);
    var sel = document.querySelector("[data-dept]");
    try {
      (await global.ItsApi.get("/api/admin/departments")).filter(function (x) { return x.isActive !== false; }).forEach(function (x) { sel.appendChild(el("option", { value: x.id, text: x.name })); });
    } catch (e) { /* the filter stays on All */ }
    sel.addEventListener("change", function () { state.departmentId = sel.value; reload(); });
    document.querySelectorAll("[data-period]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.period = b.getAttribute("data-period");
        document.querySelectorAll("[data-period]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        reload();
      });
    });
    reload();
  });
})(window, document);
