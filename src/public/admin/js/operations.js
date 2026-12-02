/* Operations (CR-15; mockup "Operations"). Requires operations.view.
   Filters drive the KPIs, the two charts and the technician summary; the list below also
   filters by status and search, and a click on a summary number lists exactly those. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var CAT_TONE = { gps: "neutral", dashcam: "brand", weight_sensor: "warning", pwas: "success" };
  var STATUS = { pending: ["Pending approval", "warning"], approved: ["Approved", "success"], rejected: ["Rejected", "danger"] };
  var f = { technician: "", departmentId: "", category: "", operation: "", from: "", to: "", status: "", q: "", drill: null, preset: "month" };
  var seq = 0;
  var typeColumns = [];

  // ---- dates (local calendar days)
  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function addDays(s, n) { var d = new Date(s + "T00:00:00"); d.setDate(d.getDate() + n); return iso(d); }
  function preset(p) {
    var today = iso(new Date());
    var from = today;
    var to = today;
    if (p === "week") from = addDays(today, -((new Date().getDay() + 1) % 7)); // week starts on Saturday
    else if (p === "month") from = today.slice(0, 8) + "01";
    else if (p === "last") { to = addDays(today.slice(0, 8) + "01", -1); from = to.slice(0, 8) + "01"; }
    f.from = from; f.to = to; f.preset = p;
    document.querySelector('[data-f="from"]').value = from;
    document.querySelector('[data-f="to"]').value = to;
    document.querySelectorAll("[data-preset]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-preset") === p)); });
  }
  function periodText() {
    if (f.from && f.to) return f.from === f.to ? ui.formatDate(f.from) : ui.formatDate(f.from) + " – " + ui.formatDate(f.to);
    if (f.from) return "from " + ui.formatDate(f.from);
    if (f.to) return "until " + ui.formatDate(f.to);
    return "All dates";
  }

  function params(forExport) {
    var p = new URLSearchParams();
    ["technician", "departmentId", "category", "operation", "from", "to", "status", "q"].forEach(function (k) { if (f[k]) p.set(k, f[k]); });
    if (f.drill) {
      if (f.drill.technician) p.set("drillTechnician", f.drill.technician);
      if (f.drill.operation) p.set("drillOperation", f.drill.operation);
      if (f.drill.status && !f.status) p.set("status", f.drill.status);
    }
    return forExport ? "/api/admin/operations/export?" + p.toString() : "/api/admin/operations?" + p.toString();
  }

  // ---- rendering
  function renderKpis(d) {
    var box = ui.clear(document.querySelector("[data-kpis]"));
    var k = d.kpis;
    var days = f.from && f.to && f.from <= f.to ? Math.round((new Date(f.to + "T00:00:00") - new Date(f.from + "T00:00:00")) / 86400000) + 1 : 0;
    var pct = function (n) { return k.total ? Math.round((n / k.total) * 100) + "% of operations" : "—"; };
    box.appendChild(ui.stat("history", k.total.toLocaleString(), "Operations · " + (days ? days + " day" + (days === 1 ? "" : "s") + (k.total ? " · " + (k.total / days).toFixed(1) + " per day" : "") : periodText())));
    box.appendChild(ui.stat("circle-check", k.approved.toLocaleString(), "Approved · " + pct(k.approved), "green"));
    box.appendChild(ui.stat("clock", k.pending.toLocaleString(), "Pending approval · waiting in Approvals", k.pending ? "amber" : null));
    box.appendChild(ui.stat("circle-x", k.rejected.toLocaleString(), "Rejected · " + pct(k.rejected), k.rejected ? "red" : null));
  }

  function renderDayChart(d) {
    var box = ui.clear(document.querySelector("[data-day-chart]"));
    var note = document.querySelector("[data-day-note]");
    var keys = Object.keys(d.perDay).sort();
    var from = f.from || keys[0];
    var to = f.to || keys[keys.length - 1];
    if (!from || !to || from > to) {
      note.textContent = "";
      box.appendChild(el("p", { className: "muted", text: "No operations in this period." }));
      return;
    }
    var days = [];
    for (var s = from; s <= to && days.length < 400; s = addDays(s, 1)) days.push(s);
    var buckets;
    if (days.length > 62) {
      var weeks = {};
      days.forEach(function (day) {
        var start = addDays(day, -((new Date(day + "T00:00:00").getDay() + 1) % 7));
        weeks[start] = (weeks[start] || 0) + (d.perDay[day] || 0);
      });
      buckets = Object.keys(weeks).sort().map(function (w) { return { label: ui.formatDate(w).slice(0, 6), tip: "Week of " + ui.formatDate(w), n: weeks[w] }; });
      note.textContent = "grouped by week";
    } else {
      buckets = days.map(function (day) { return { label: ui.formatDate(day).slice(0, 6), tip: ui.formatDate(day) + (new Date(day + "T00:00:00").getDay() === 5 ? " (Friday)" : ""), n: d.perDay[day] || 0 }; });
      note.textContent = days.length + " day" + (days.length === 1 ? "" : "s");
    }
    var max = Math.max.apply(null, [1].concat(buckets.map(function (b) { return b.n; })));
    var step = Math.max(1, Math.ceil(buckets.length / 12));
    box.appendChild(el("div", { className: "day-chart", role: "img", "aria-label": "Operations per day" }, buckets.map(function (b, i) {
      var bar = el("div", { className: "day-chart__bar" }, b.n && buckets.length <= 31 ? [el("span", { text: String(b.n) })] : []);
      bar.style.height = (b.n / max) * 100 + "%";
      if (b.n) bar.style.minHeight = "2px";
      return el("div", { className: "day-chart__col", title: b.tip + ": " + b.n + " operation" + (b.n === 1 ? "" : "s") }, [bar, el("div", { className: "day-chart__label", text: i % step === 0 ? b.label : "" })]);
    })));
  }

  function renderTechChart(d) {
    var box = ui.clear(document.querySelector("[data-tech-chart]"));
    if (!d.technicians.length) {
      box.appendChild(el("p", { className: "muted", text: "No operations in this period." }));
      return;
    }
    var max = Math.max.apply(null, [1].concat(d.technicians.map(function (t) { return t.total; })));
    d.technicians.forEach(function (t) {
      var seg = function (n, kind, label) {
        if (!n) return null;
        var s = el("i", { className: "tech-chart__seg tech-chart__seg--" + kind, title: label + ": " + n });
        s.style.width = (n / max) * 100 + "%";
        return s;
      };
      var row = el("button", { type: "button", className: "tech-chart__row", title: "List " + t.technician + "’s operations" }, [
        el("span", { className: "tech-chart__name", text: t.technician }),
        el("span", { className: "tech-chart__track" }, [seg(t.approved, "approved", "Approved"), seg(t.pending, "pending", "Pending"), seg(t.rejected, "rejected", "Rejected")]),
        el("strong", { className: "num", text: String(t.total) }),
      ]);
      row.addEventListener("click", function () { drill({ technician: t.technician, label: t.technician + " · Total" }); });
      box.appendChild(row);
    });
  }

  function renderSummary(d) {
    document.querySelector("[data-period]").textContent = periodText();
    var cols = typeColumns.map(function (c) { return { key: c.key, label: c.label, op: c.key }; })
      .concat([{ key: "total", label: "Total" }, { key: "approved", label: "Approved", st: "approved" }, { key: "rejected", label: "Rejected", st: "rejected" }, { key: "pending", label: "Pending", st: "pending" }]);
    ui.clear(document.querySelector("[data-sum-head]")).appendChild(el("tr", {}, [el("th", { text: "Technician" })].concat(cols.map(function (c) { return el("th", { className: "num", text: c.label }); }))));
    var body = ui.clear(document.querySelector("[data-sum-body]"));
    if (!d.technicians.length) {
      body.appendChild(ui.emptyState("history", "No operations in this period.", cols.length + 1));
      return;
    }
    var row = function (t, isTotal) {
      return el("tr", { className: isTotal ? "table__total" : null }, [el("td", { text: isTotal ? "Total" : t.technician })].concat(cols.map(function (c) {
        var v = t[c.key];
        if (!v) return el("td", { className: "num num--zero", text: "0" });
        var b = el("button", { type: "button", className: "cell-click", title: "List these " + v + " operation" + (v === 1 ? "" : "s"), text: String(v) });
        b.addEventListener("click", function () {
          drill({ technician: isTotal ? "" : t.technician, operation: c.op || "", status: c.st || "", label: (isTotal ? "All technicians" : t.technician) + " · " + c.label });
        });
        return el("td", { className: "num" }, [b]);
      })));
    };
    d.technicians.forEach(function (t) { body.appendChild(row(t, false)); });
    if (d.technicians.length > 1) body.appendChild(row(d.total, true));
  }

  function renderList(d) {
    var box = ui.clear(document.querySelector("[data-drill]"));
    if (f.drill) {
      var x = el("button", { type: "button", title: "Show all operations again", text: "×" });
      x.addEventListener("click", function () { f.drill = null; reload(); });
      box.appendChild(el("span", { className: "drill" }, ["Showing: ", el("strong", { text: f.drill.label }), x]));
    }
    document.querySelector("[data-count]").textContent = d.listTotal.toLocaleString() + " operation" + (d.listTotal === 1 ? "" : "s");
    var body = ui.clear(document.querySelector("[data-body]"));
    if (!d.items.length) body.appendChild(ui.emptyState("search", "No operations match the filters.", 9));
    var canOpen = global.ItsSession.can("operations.approve");
    d.items.forEach(function (o) {
      var st = STATUS[o.status];
      body.appendChild(el("tr", { "data-op-row": o.reference }, [
        el("td", { className: "mono" }, [canOpen ? el("a", { className: "link", href: "/admin/approvals.html?tx=" + encodeURIComponent(o.id), text: o.reference }) : o.reference]),
        el("td", { className: "mono" }, [o.assetId ? el("a", { className: "link", href: "/admin/asset.html?id=" + encodeURIComponent(o.assetId), text: o.assetNo }) : o.assetNo]),
        el("td", { text: o.department || "—" }),
        el("td", {}, [ui.badge(o.categoryLabel, CAT_TONE[o.category])]),
        el("td", { text: o.operationLabel }),
        el("td", { text: o.technician }),
        el("td", { className: "nowrap", text: ui.formatDateTime(o.performedAt) }),
        el("td", { text: o.reviewer || "—" }),
        el("td", {}, [ui.badge(st[0], st[1]), o.returned ? el("span", { className: "cell-sub", text: "returned by an Operator" }) : null]),
      ]));
    });
    var more = document.querySelector("[data-more]");
    more.hidden = d.listTotal <= d.items.length;
    more.textContent = "Showing the latest " + d.items.length + " of " + d.listTotal.toLocaleString() + " — the Excel report contains all of them.";
  }

  function drill(dr) {
    f.drill = dr;
    f.status = "";
    document.querySelectorAll("[data-st]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-st") === "")); });
    reload();
    document.querySelector("[data-list-card]").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function fillTechnicians(names) {
    var sel = document.querySelector('[data-f="technician"]');
    if (sel.options.length > 1) return;
    names.forEach(function (n) { sel.appendChild(el("option", { value: n, text: n })); });
    if (f.technician) sel.value = f.technician;
  }

  async function load() {
    var mine = ++seq;
    var bad = f.from && f.to && f.from > f.to;
    var err = document.querySelector("[data-error]");
    err.hidden = !bad;
    err.textContent = bad ? "“From” is after “To” — no operations can match." : "";
    document.querySelector("[data-export]").setAttribute("href", params(true));
    var d = await global.ItsApi.get(params(false));
    if (mine !== seq) return;
    typeColumns = d.typeColumns;
    fillTechnicians(d.technicianNames);
    renderKpis(d);
    renderDayChart(d);
    renderTechChart(d);
    renderSummary(d);
    renderList(d);
  }
  function reload() { load().catch(function (e) { ui.toast(ui.errorText(e), "danger"); }); }

  global.addEventListener("its:ready", async function () {
    try {
      var deps = await global.ItsApi.get("/api/admin/departments");
      var sel = document.querySelector('[data-f="departmentId"]');
      deps.forEach(function (dep) { sel.appendChild(el("option", { value: dep.id, text: dep.name })); });
    } catch (e) { /* department filter stays empty */ }
    document.querySelectorAll("select[data-f]").forEach(function (s) {
      s.addEventListener("change", function () { f[s.getAttribute("data-f")] = s.value; f.drill = null; reload(); });
    });
    document.querySelectorAll('input[data-f]').forEach(function (i) {
      i.addEventListener("change", function () {
        f[i.getAttribute("data-f")] = i.value;
        f.preset = "";
        f.drill = null;
        document.querySelectorAll("[data-preset]").forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
        reload();
      });
    });
    document.querySelectorAll("[data-preset]").forEach(function (b) {
      b.addEventListener("click", function () { preset(b.getAttribute("data-preset")); f.drill = null; reload(); });
    });
    document.querySelectorAll("[data-st]").forEach(function (b) {
      b.addEventListener("click", function () {
        f.status = b.getAttribute("data-st");
        document.querySelectorAll("[data-st]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        reload();
      });
    });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) { f.q = e.target.value.trim(); reload(); }, 300));
    document.querySelector("[data-clear]").addEventListener("click", function () {
      f = { technician: "", departmentId: "", category: "", operation: "", from: "", to: "", status: "", q: "", drill: null, preset: "month" };
      document.querySelectorAll("select[data-f]").forEach(function (s) { s.value = ""; });
      document.querySelector("[data-search]").value = "";
      document.querySelectorAll("[data-st]").forEach(function (x) { x.setAttribute("aria-pressed", String(x.getAttribute("data-st") === "")); });
      preset("month");
      reload();
    });
    preset("month");
    reload();
  });
})(window, document);
