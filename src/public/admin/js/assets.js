/* Assets list (as in the approved mockup). Requires assets.view (checked by the server).
   GPS / Dashcam / weight-sensor columns fill in once installations are recorded (Sprint 4);
   until then every asset shows "No". */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { q: "", department: "", page: 1, pageSize: 50 };
  var seq = 0;

  function filters() {
    var p = new URLSearchParams();
    if (state.q) p.set("q", state.q);
    if (state.department) p.set("departmentId", state.department);
    return p;
  }

  function yesNo(value) {
    return value ? el("span", { className: "yes", text: "Yes" }) : el("span", { className: "muted", text: "No" });
  }

  function open(a) {
    global.location.href = "/admin/asset.html?id=" + encodeURIComponent(a.id);
  }

  function render(data) {
    var body = ui.clear(document.querySelector("[data-body]"));
    document.querySelector("[data-count]").textContent = data.items.length
      ? ((data.page - 1) * data.pageSize + 1).toLocaleString() + "–" + ((data.page - 1) * data.pageSize + data.items.length).toLocaleString() + " of " + data.total.toLocaleString() + " assets"
      : "0 assets";
    if (!data.items.length) {
      body.appendChild(ui.emptyState("truck", state.q || state.department ? "No assets match your search." : "No assets yet. Run a BQ FLEET sync in Google Sheets Sync.", 7));
      return;
    }
    data.items.forEach(function (a) {
      var tr = el("tr", { className: "table__row--link", tabindex: "0", "data-asset-row": a.assetNo }, [
        el("td", {}, [el("span", { className: "cell-title mono", text: a.assetNo })]),
        el("td", {}, [el("span", { text: a.description || "–" }), a.maker ? el("span", { className: "muted", text: " " + a.maker }) : null]),
        el("td", { text: a.department ? a.department.name : "–" }),
        el("td", {}, [yesNo(a.gpsInstalled)]),
        el("td", {}, [yesNo(a.dashcamInstalled)]),
        el("td", {}, [yesNo(a.weightSensor)]),
        el("td", { className: "row-chevron" }, [ui.icon("chevron-right", "icon--sm")]),
      ]);
      tr.addEventListener("click", function () { open(a); });
      tr.addEventListener("keydown", function (e) { if (e.key === "Enter") open(a); });
      body.appendChild(tr);
    });
  }

  async function load() {
    var mine = ++seq;
    var p = filters();
    p.set("page", String(state.page));
    p.set("pageSize", String(state.pageSize));
    var data = await global.ItsApi.get("/api/admin/assets?" + p.toString());
    if (mine !== seq) return; // a newer search is on its way
    render(data);
    ui.pager(document.querySelector("[data-pager]"), data.page, data.pageSize, data.total, function (n) {
      state.page = n;
      reload();
    });
    var f = filters().toString();
    document.querySelector("[data-export]").setAttribute("href", "/api/admin/assets/export" + (f ? "?" + f : ""));
  }

  function reload() {
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  }

  global.addEventListener("its:ready", async function () {
    var select = document.querySelector("[data-department]");
    try {
      var depts = await global.ItsApi.get("/api/admin/departments");
      depts.filter(function (d) { return d.isActive; }).forEach(function (d) { select.appendChild(el("option", { value: d.id, text: d.name })); });
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
    select.addEventListener("change", function () { state.department = select.value; state.page = 1; reload(); });
    document.querySelector("[data-search]").addEventListener("input", ui.debounce(function (e) {
      state.q = e.target.value.trim();
      state.page = 1;
      reload();
    }, 300));
    ui.clear(document.querySelector("[data-note]")).appendChild(el("div", { className: "inline-alert inline-alert--info" }, [
      ui.icon("info"),
      el("p", { text: "Until installations are recorded (Sprint 4) this list shows every asset from BQ FLEET, and GPS, Dashcam and weight sensor show “No”." }),
    ]));
    reload();
  });
})(window, document);
