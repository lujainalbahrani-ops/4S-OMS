"use strict";
/* Generates the capture plan for each desktop role:  node user-manual/tools/plans.js  -> user-manual/tools/plans/<role>.json
   Selectors verified on the local copy (probe-local.js). Shots include only screens and controls the role's own
   interface shows. Approval screenshots are cropped below the tab bar, and the returned-operation card without its
   header badge, so no screenshot names another user type. */
const fs = require("fs");
const path = require("path");

const CAN = {
  admin: { approvals: 1, fmsConfirm: 1, driversManage: 1, operations: 1, assetsManage: 1, assetsImport: 1, devicesManage: 1, simsManage: 1, offlineManage: 1, consumptionImport: 1, cancellation: 1, cancellationManage: 1, wasl: 1, lookup: 1, lookupRun: 1 },
  approver: { approvals: 1, operations: 1, assetsImport: 1, devicesManage: 1, simsManage: 1, offlineManage: 1, cancellation: 1 },
  operator: { fmsConfirm: 1, driversManage: 1, assetsManage: 1 },
  viewer: {},
  tga_agent: { operations: 1, cancellation: 1, wasl: 1, lookup: 1 },
};
const dlg = "dialog[open]";
const closeDlg = [{ press: "Escape", wait: 400 }];
const MAIN_X = 280; // left edge of the page area (sidebar is 263 px wide)

function plan(role) {
  const c = CAN[role];
  const S = [];
  const add = (s) => S.push(s);
  const openAsset = [{ fill: "[data-search]", value: "007-12-345", wait: 900 }, { click: "tr[data-asset-row] >> nth=0", wait: 1600 }];

  // ---- getting started / workspace ----
  add({ id: "change-password", url: "/admin/login.html?change=1&next=%2Fadmin%2Fdashboard.html", clip: "[data-change-form]", pad: 24,
    marks: { current: "[data-change-form] input >> nth=0", new: "[data-change-form] input >> nth=1", repeat: "[data-change-form] input >> nth=2", save: "[data-change-form] button[type=submit]" } });
  add({ id: "shell", url: "/admin/dashboard.html", marks: { sidebar: { sel: "[data-nav]", pad: 0 }, crumb: "[data-topbar-title]", head: { sel: ".page-header, main h1", pad: 6 }, theme: "[data-theme-button]", bell: "[data-bell]", user: "[data-user-menu]", collapse: "[data-nav-toggle]" } });
  add({ id: "sidebar", url: "/admin/dashboard.html", clip: "aside", marks: {} });
  add({ id: "usermenu", url: "/admin/dashboard.html", steps: [{ click: "[data-user-menu]" }], clip: "#usermenu-panel", pad: 14,
    marks: { identity: ".usermenu__head", theme: "[data-theme-toggle]", change: "#usermenu-panel a.usermenu__item", signout: "#usermenu-panel [data-sign-out]" }, after: closeDlg });
  add({ id: "bell", url: "/admin/fms.html", steps: [{ click: "[data-bell]", wait: 1200 }], clip: { x: 836, y: 4, width: 410, height: 640 },
    marks: { bell: "[data-bell]", markall: ".bell__head button", item: "[data-notification] >> nth=0" }, after: closeDlg });

  // ---- dashboard ----
  add({ id: "dash-top", url: "/admin/dashboard.html", clip: { x: 0, y: 0, width: 1440, height: 528 }, marks: { filter: "[data-dept]", installed: "[data-installed]" } });
  add({ id: "dash-pending", url: "/admin/dashboard.html", clip: c.wasl ? "[data-pending]" : "[data-tile=approvals], [data-tile=fms], [data-tile=duplicates]", clipUnion: !c.wasl, pad: 14, marks: {} });
  add({ id: "dash-attention", url: "/admin/dashboard.html", vh: 1100, clip: "[data-attention]", pad: 14, marks: {} });
  add({ id: "dash-cards", url: "/admin/dashboard.html", vh: 2100, clip: { x: MAIN_X, y: 985, width: 1145, height: 1050 },
    marks: { offline: "[data-offline]", stock: "[data-stock]", ranking: "[data-ranking]", period: "[data-period=month]" } });

  if (c.approvals) {
    const pick = (tx) => [{ click: `.queue__item[data-tx="${tx}"]`, wait: 1300 }];
    add({ id: "appr-queue", url: "/admin/approvals.html", vh: 1180, steps: pick("TX-2026-000087"), clip: { x: MAIN_X, y: 286, width: 1145, height: 880 },
      marks: { search: "[data-search]", queue: "[data-queue]", detail: "[data-detail] dl.kv-list", photos: "[data-detail] .photo-grid", reject: "[data-reject]", approve: "[data-approve]" } });
    add({ id: "appr-detail", url: "/admin/approvals.html", vh: 1400, steps: pick("TX-2026-000089"), clip: "[data-detail]", marks: { reject: "[data-reject]", approve: "[data-approve]" } });
    add({ id: "appr-approve", url: "/admin/approvals.html", vh: 1180, steps: [...pick("TX-2026-000087"), { click: "[data-approve]", wait: 800 }], clip: dlg, marks: {}, after: closeDlg });
    add({ id: "appr-reject", url: "/admin/approvals.html", vh: 1180, steps: [...pick("TX-2026-000087"), { click: "[data-reject]", wait: 700 }, { fill: `${dlg} textarea`, value: "Photo of the SIM label is missing" }], clip: dlg, marks: { reason: `${dlg} textarea` }, after: closeDlg });
    add({ id: "appr-approved", url: "/admin/approvals.html", vh: 1300, steps: [{ click: "[data-status=approved]", wait: 1200 }, { click: ".queue__item >> nth=0", wait: 1300 }], clip: { x: MAIN_X, y: 286, width: 1145, height: 900 }, marks: { decided: "[data-detail] .inline-alert >> nth=0" } });
    add({ id: "appr-returned", url: "/admin/approvals.html", vh: 1000, steps: [{ click: "[data-status=returned]", wait: 1300 }], clip: ".return-card .card__body, .return-card .dialog__actions", clipUnion: true, pad: 0,
      marks: { card: ".return-card .compare", keep: "[data-keep] >> nth=0", reverse: "[data-reverse] >> nth=0" } });
    add({ id: "appr-bq", url: "/admin/approvals.html", vh: 1000, steps: [{ click: "[data-status=bq]", wait: 1300 }], clip: "[data-panel=bq]", pad: 0, marks: { choose: "[data-panel=bq] button >> nth=0" } });
  }
  // ---- FMS ----
  add({ id: "fms-list", url: "/admin/fms.html", marks: { stats: "[data-stats]", status: { sel: "[data-status]", union: true }, row: "[data-fms-row] >> nth=0", details: "[data-fms] >> nth=0" } });
  add({ id: "fms-detail", url: "/admin/fms.html", vh: 1200, steps: [{ click: '[data-fms="FMS-000070"]', wait: 900 }], clip: dlg,
    marks: c.fmsConfirm ? { check: `${dlg} input[type=checkbox]`, confirm: `${dlg} .btn--primary` } : {}, after: closeDlg });
  // ---- drivers ----
  add({ id: "drivers", url: "/admin/drivers.html", marks: { tabs: { sel: ".tabs__tab", union: true }, inspect: "[data-inspect] >> nth=0" } });
  add({ id: "drivers-inspect", url: "/admin/drivers.html", steps: [{ click: '[data-inspect="41037"]', wait: 900 }], clip: dlg, marks: c.driversManage ? { cancel: "[data-cancel-assignment] >> nth=0" } : {}, after: closeDlg });
  add({ id: "drivers-none", url: "/admin/drivers.html", steps: [{ click: "[data-tab=nodriver]", wait: 900 }], marks: {} });
  if (c.operations) {
    add({ id: "ops-top", url: "/admin/operations.html", marks: { filters: { sel: "[data-f], [data-preset], [data-clear]", union: true }, kpis: "[data-kpis]", export: "[data-export]" } });
    add({ id: "ops-list", url: "/admin/operations.html", vh: 2000, clip: { x: MAIN_X, y: 885, width: 1170, height: 1000 }, marks: { summary: "[data-sum-body]", status: { sel: "[data-st]", union: true } } });
  }
  // ---- assets ----
  add({ id: "assets", url: "/admin/assets.html", marks: { search: "[data-search]", dept: "[data-department]", seg: { sel: "[data-dc]", union: true }, export: "[data-export]", ...(c.assetsImport ? { import: "[data-import]" } : {}), row: "tr[data-asset-row] >> nth=0" } });
  if (c.assetsImport) add({ id: "assets-import", url: "/admin/assets.html", steps: [{ click: "[data-import]", wait: 800 }], clip: dlg, marks: {}, after: closeDlg });
  add({ id: "asset-profile", url: "/admin/assets.html", steps: openAsset,
    marks: { head: ".profile-head", fleet: "section.card:has([data-document])", dept: "section.card:has-text('Department / project') >> nth=0", driver: "section.card:has-text('Badge') >> nth=0" } });
  if (c.assetsManage) {
    add({ id: "asset-dept", url: "/admin/assets.html", steps: [...openAsset, { click: "[data-change-department]", wait: 800 }], clip: dlg, marks: {}, after: closeDlg });
    add({ id: "asset-driver", url: "/admin/assets.html", steps: [...openAsset, { click: "[data-assign-driver]", wait: 800 }, { type: `${dlg} input`, value: "Sul", wait: 1200 }], clip: dlg, marks: { search: `${dlg} input >> nth=0` }, after: closeDlg });
  }
  add({ id: "asset-profile-lower", url: "/admin/assets.html", vh: 2000, steps: openAsset, clip: { x: MAIN_X, y: 850, width: 1145, height: 1060 }, marks: { device: "[data-device-card=gps]", history: "[data-asset-op] >> nth=0" } });
  // ---- devices ----
  add({ id: "devices", url: "/admin/devices.html#gps", marks: { tabs: { sel: ".tabs__tab", union: true }, filters: "[data-device-filters]", search: "[data-search]", export: "[data-export-menu]", ...(c.devicesManage ? { add: "[data-add]", update: "[data-update-device] >> nth=0" } : {}) } });
  if (c.devicesManage) {
    add({ id: "device-add", url: "/admin/devices.html#gps", steps: [{ click: "[data-add]", wait: 800 }], clip: dlg, marks: {}, after: closeDlg });
    add({ id: "device-update", url: "/admin/devices.html#gps", steps: [{ click: "[data-update-device] >> nth=0", wait: 800 }], clip: dlg, marks: {}, after: closeDlg });
  }
  add({ id: "devices-dashcam", url: "/admin/devices.html#dashcam", waitMs: 1400, clip: { x: MAIN_X, y: 150, width: 1145, height: 560 }, marks: {} });
  add({ id: "devices-pwas", url: "/admin/devices.html#pwas", waitMs: 1400, clip: { x: MAIN_X, y: 150, width: 1145, height: 560 }, marks: {} });
  // ---- SIM cards ----
  add({ id: "sims", url: "/admin/sims.html", marks: { tabs: { sel: ".tabs__tab", union: true }, status: "[data-status-group]", search: "[data-search]", export: "[data-export-menu]", ...(c.simsManage ? { add: "[data-add]" } : {}) } });
  if (c.simsManage) {
    add({ id: "sim-add", url: "/admin/sims.html", vh: 1100, steps: [{ click: "[data-add]", wait: 800 }], clip: dlg, marks: {}, after: closeDlg });
    add({ id: "sim-update", url: "/admin/sims.html", vh: 1100, steps: [{ click: "[data-update-status] >> nth=0", wait: 800 }], clip: dlg, marks: {}, after: closeDlg });
  }
  // ---- offline ----
  add({ id: "offline", url: "/admin/offline.html", vh: 1040, marks: { stats: "[data-stats]", tabs: { sel: ".tabs__tab", union: true }, filters: { sel: "[data-search], [data-dept], [data-simtype]", union: true }, row: "tr[data-offline-row] >> nth=0", ...(c.offlineManage ? { import: "[data-import]" } : {}) } });
  if (c.offlineManage) add({ id: "offline-update", url: "/admin/offline.html", vh: 1100, steps: [{ click: '[data-update="007-02-087"]', wait: 800 }], clip: dlg, marks: {}, after: closeDlg });
  // ---- consumption ----
  const nov = [{ select: "[data-month]", value: { index: 1 }, wait: 1500 }];
  add({ id: "cons-analysis", url: "/admin/consumption.html", vh: 1000, steps: nov, marks: { month: "[data-month]", kpis: "[data-kpis]", warn: { sel: "[data-warn]", union: true }, ...(c.consumptionImport ? { import: "[data-import]" } : {}) } });
  add({ id: "cons-charts", url: "/admin/consumption.html", vh: 2400, steps: nov, clip: "section.card:has([data-week-chart]), section.card:has([data-bands])", clipUnion: true, pad: 0, marks: {} });
  add({ id: "cons-imports", url: "/admin/consumption.html", steps: [{ click: "[data-tab=imports]", wait: 900 }], clip: { x: MAIN_X, y: 150, width: 1145, height: 620 }, marks: {} });
  if (c.consumptionImport) add({ id: "cons-import", url: "/admin/consumption.html", steps: [{ click: "[data-import]", wait: 800 }], clip: dlg, marks: {}, after: closeDlg });
  if (c.cancellation) {
    add({ id: "cancellation", url: "/admin/cancellation.html", marks: { stats: "[data-stats]", ...(c.cancellationManage ? { new: "[data-new]" } : {}), row: "[data-batch-row] >> nth=0", open: "[data-open-batch] >> nth=0" } });
    add({ id: "cancellation-batch", url: "/admin/cancellation.html", vh: 1100, steps: [{ click: '[data-open-batch="CB-2026-005"]', wait: 1000 }], clip: dlg, marks: {}, after: closeDlg });
  }
  if (c.wasl) {
    const tab = (t) => [{ click: `[data-tab=${t}]`, wait: 1000 }];
    add({ id: "wasl-new", url: "/admin/wasl.html", marks: { tabs: { sel: ".tabs__tab", union: true }, create: "[data-wasl] >> nth=0" } });
    add({ id: "wasl-form", url: "/admin/wasl.html", vh: 1500, steps: [{ click: '[data-wasl="007-11-240"]', wait: 1200 }], clip: dlg, marks: {}, after: closeDlg });
    add({ id: "wasl-log", url: "/admin/wasl.html", steps: tab("log"), clip: { x: MAIN_X, y: 220, width: 1145, height: 560 }, marks: {} });
    add({ id: "wasl-expiring", url: "/admin/wasl.html", steps: tab("exp"), clip: { x: MAIN_X, y: 220, width: 1145, height: 520 }, marks: {} });
    add({ id: "wasl-drivers", url: "/admin/wasl.html", steps: tab("drv"), marks: {} });
  }
  if (c.lookup) {
    add({ id: "lookup", url: "/admin/lookup.html", vh: 1000, marks: { tabs: { sel: ".tabs__tab", union: true }, template: "[data-template]", ...(c.lookupRun ? { import: "[data-import]" } : {}), tiles: "[data-run-body] > *:first-child" } });
    add({ id: "lookup-driver", url: "/admin/lookup.html", vh: 1000, steps: [{ click: "[data-kind=driver]", wait: 1000 }], marks: {} });
  }
  return { role, base: "http://127.0.0.1:3299", outDir: `../../captures/${role === "tga_agent" ? "tga" : role}`, viewport: { width: 1440, height: 900 },
    preShots: [{ id: "login", url: "/admin/login.html", clip: "[data-login-form]", pad: 28, marks: { email: "input[name=email]", password: "input[name=password]", remember: { sel: "input[name=remember]", pad: 3 }, submit: "[data-login-form] button[type=submit]" } }], shots: S };
}

const dir = path.join(__dirname, "plans");
fs.mkdirSync(dir, { recursive: true });
for (const r of Object.keys(CAN)) fs.writeFileSync(path.join(dir, `${r}.json`), JSON.stringify(plan(r), null, 1));
console.log("plans written:", Object.keys(CAN).join(", "));
