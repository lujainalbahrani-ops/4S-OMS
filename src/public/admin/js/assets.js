/* Assets list. Requires assets.view (checked by the server). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var DOC_LABEL = { registration: "Registration", mvpi: "MVPI", operation_card: "Operation card" };
  var state = { q: "", department: "", presence: "present", expiry: "", page: 1, pageSize: 50 };
  var seq = 0;

  function query() {
    var p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    if (state.department === "none") p.set("noDepartment", "true");
    else if (state.department) p.set("departmentId", state.department);
    p.set("presence", state.presence);
    if (state.expiry) p.set("expiry", state.expiry);
    p.set("page", String(state.page));
    p.set("pageSize", String(state.pageSize));
    return p.toString();
  }

  function renderStats(s) {
    var box = ui.clear(document.querySelector("[data-stats]"));
    box.appendChild(ui.stat("truck", s.in_bq_fleet, "Assets in BQ FLEET"));
    box.appendChild(ui.stat("building-2", s.without_department, "Without a department", "slate"));
    box.appendChild(ui.stat("clock", s.expiring_soon, "Documents expiring in 30 days", "amber"));
    box.appendChild(ui.stat("circle-x", s.with_expired, "Assets with an expired document"));
    box.appendChild(ui.stat("refresh-cw", s.last_sync ? ui.relativeTime(s.last_sync) : "Never", "Last BQ FLEET sync", "green"));
  }

  function open(a) {
    global.location.href = "/admin/asset.html?id=" + encodeURIComponent(a.id);
  }

  function render(data) {
    var body = ui.clear(document.querySelector("[data-body]"));
    document.querySelector("[data-count]").textContent = data.total.toLocaleString() + " assets";
    if (!data.items.length) {
      var filtered = state.q || state.department || state.expiry || state.presence !== "present";
      body.appendChild(ui.emptyState("truck", filtered ? "No asset matches these filters." : "No assets yet. Connect Google and run a BQ FLEET sync in Google Sheets Sync.", 6));
      return;
    }
    data.items.forEach(function (a) {
      var tr = el("tr", { className: "table__row--link", tabindex: "0", "data-asset-row": a.assetNo }, [
        el("td", {}, [
          el("span", { className: "cell-title mono", text: a.assetNo }),
          a.inBqFleet ? null : el("span", { className: "cell-sub" }, [ui.badge("Not in BQ FLEET", "warning")]),
        ]),
        el("td", {}, [
          el("span", { className: "cell-title", text: [a.maker, a.description].filter(Boolean).join(" · ") || "–" }),
          el("span", { className: "cell-sub", text: [a.use, a.modelYear].filter(Boolean).join(" · ") }),
        ]),
        el("td", {}, [a.plateNoAr ? el("span", { className: "plate", dir: "rtl", lang: "ar", text: a.plateNoAr }) : el("span", { className: "muted", text: "–" })]),
        el("td", {}, [a.department ? el("span", { text: a.department.name }) : ui.badge("Not set", "neutral")]),
        el("td", {}, [a.driver ? el("div", { className: "person" }, [ui.avatar(a.driver.fullName, true), el("span", {}, [el("span", { className: "person__name", text: a.driver.fullName }), el("span", { className: "cell-sub mono", text: a.driver.badge })])]) : el("span", { className: "muted", text: "No driver" })]),
        el("td", {}, [a.nextExpiry ? ui.expiryChip(a.nextExpiry.date, DOC_LABEL[a.nextExpiry.type]) : el("span", { className: "muted", text: "–" })]),
      ]);
      tr.addEventListener("click", function () { open(a); });
      tr.addEventListener("keydown", function (e) { if (e.key === "Enter") open(a); });
      body.appendChild(tr);
    });
  }

  async function load() {
    var mine = ++seq;
    var data = await global.ItsApi.get("/api/admin/assets?" + query());
    if (mine !== seq) return; // a newer search is on its way
    renderStats(data.stats);
    render(data);
    ui.pager(document.querySelector("[data-pager]"), data.page, data.pageSize, data.total, function (p) {
      state.page = p;
      reload();
    });
  }

  function reload() {
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  }

  function bindSegmented(attr, key) {
    document.querySelectorAll("[" + attr + "]").forEach(function (b) {
      b.addEventListener("click", function () {
        state[key] = b.getAttribute(attr);
        state.page = 1;
        document.querySelectorAll("[" + attr + "]").forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        reload();
      });
    });
  }

  global.addEventListener("its:ready", async function () {
    var select = document.querySelector("[data-department]");
    try {
      var depts = await global.ItsApi.get("/api/admin/departments");
      depts.forEach(function (d) { select.appendChild(el("option", { value: d.id, text: d.name + (d.isActive ? "" : " (inactive)") })); });
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
    select.addEventListener("change", function () { state.department = select.value; state.page = 1; reload(); });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      reload();
    }, 300));
    bindSegmented("data-presence", "presence");
    bindSegmented("data-expiry", "expiry");
    reload();
  });
})(window, document);
