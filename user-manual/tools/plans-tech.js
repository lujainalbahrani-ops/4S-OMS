"use strict";
/* Capture plan for the technician phone form (/t/), local copy only:  node user-manual/tools/plans-tech.js
   -> user-manual/tools/plans/technician.json. Uses fictional assets from the demo dataset and the drawn demo photos.
   Order matters: shots that submit an operation come last. */
const fs = require("fs");
const path = require("path");

const URL = "/t/#k={KEY}";
const PHOTOS = ["gps-unit.jpg", "sim-card.jpg", "fitted.jpg"].map((f) => path.resolve(__dirname, "..", "assets", "demo-photos", f));
const tech = { select: "[data-tech]", value: { label: "Ahmed Rafiq" }, wait: 400 };
const asset = (q) => [{ fill: "[data-asset-q]", value: q, wait: 900 }, { click: "[data-asset-results] > :first-child", wait: 900 }];
const cat = (v) => ({ click: `[data-category] [data-value=${v}]`, wait: 500 });
const op = (label) => ({ click: `[data-ops] button:has-text("${label}")`, wait: 900 });
// scroll an element to the top, below whatever sticks to the top of the screen (header, status strip)
const top = (sel) => ({ eval: `document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:"start"}); let h=0;
  for (const s of document.querySelectorAll("body *")) { const cs=getComputedStyle(s); if (cs.position!=="sticky" && cs.position!=="fixed") continue;
    const r=s.getBoundingClientRect(); if (r.top<200 && r.height<300) h=Math.max(h,r.bottom); }
  window.scrollBy(0,-(h+14))`, wait: 400 });
// picker results react to mousedown; on the phone the sticky footer can cover them, so fire the event directly
const pick = (name) => ({ eval: `document.querySelector('[data-pick=${name}] .tresults button').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))`, wait: 900 });
const bottom = { eval: "window.scrollTo(0, 1e6)", wait: 400 };
const reset = [{ eval: "localStorage.removeItem('its.technicianId')", wait: 100 }];

const shots = [
  { id: "t-top", url: URL, waitMs: 1800, steps: [tech, { scrollTop: 0 }], marks: { title: ".tech-head", status: "[data-status]", update: "[data-refresh]", tech: "[data-tech]" } },
  { id: "t-asset-results", url: URL, waitMs: 1500, steps: [tech, { type: "[data-asset-q]", value: "007-12", wait: 1000 }, top("[data-ownership]")],
    marks: { ownership: "[data-ownership]", search: "[data-asset-q]", results: "[data-asset-results]", add: ".tresults__add" } },
  { id: "t-add-asset", url: URL, waitMs: 1500, steps: [tech, { fill: "[data-asset-q]", value: "007-40-512", wait: 900 }, { click: ".tresults__add", wait: 800 },
      { fill: ".taddform input >> nth=0", value: "007-40-512", wait: 200 }, { fill: ".taddform input >> nth=1", value: "Tractor Head", wait: 200 }, { fill: ".taddform input >> nth=2", value: "K4F21", wait: 400 }, top(".taddform")],
    marks: { reason: ".taddform .tseg", number: ".taddform input >> nth=0", chassis: ".taddform input >> nth=2", use: ".taddform .tbtn--primary" } },
  { id: "t-ops", url: URL, waitMs: 1500, steps: [tech, ...asset("002-06-211"), cat("gps"), op("Configuration"), top("[data-category]")],
    marks: { category: "[data-category]", ops: "[data-ops]", block: "[data-dyn]" } },
  { id: "t-new-install", url: URL, waitMs: 1500, steps: [tech, ...asset("002-03-071"), cat("dashcam"), op("New installation"),
      { type: "[data-pick=device] input", value: "35", wait: 1500 }, pick("device"),
      { type: "[data-pick=sim] input", value: "8996", wait: 1500 }, pick("sim"), top("[data-dyn]")],
    marks: { device: "[data-dyn] [data-pick] >> nth=0", sim: "[data-dyn] [data-pick] >> nth=1", ai: "[data-dyn] [data-pick] >> nth=2" } },
  { id: "t-replacement", url: URL, waitMs: 1500, steps: [tech, ...asset("002-06-211"), cat("gps"), op("Device replacement"), top("[data-dyn]")],
    marks: { current: "[data-dyn] .tcard >> nth=0", new: "[data-dyn] [data-pick] >> nth=0", old: "[data-dyn] [data-disp] >> nth=0" } },
  { id: "t-maintenance", url: URL, waitMs: 1500, steps: [tech, ...asset("002-06-211"), cat("gps"), op("Maintenance"), top("[data-ops]")],
    marks: { current: "[data-dyn] .tcard >> nth=0", note: '[data-dyn] .tnote:has-text("Maintenance only")' } },
  { id: "t-pwas", url: URL, waitMs: 1500, steps: [tech, ...asset("002-06-211"), cat("pwas"), op("Install"), top("[data-category]")],
    marks: { model: "[data-pwas-model]" } },
  { id: "t-blocker", url: URL, waitMs: 1500, steps: [tech, ...asset("007-12-345"), cat("gps"), op("New installation"), top("[data-ops]")],
    marks: { warning: "[data-dyn] .twarn" } },
  { id: "t-photos", url: URL, waitMs: 1500, steps: [tech, ...asset("002-06-211"), cat("gps"), op("Maintenance"), { upload: "[data-photo-input]", files: PHOTOS.slice(0, 2), wait: 1500 },
      { fill: "[data-notes]", value: "Loose power connector re-crimped. Unit reporting again.", wait: 300 }, bottom],
    marks: { date: "[data-date]", photos: "[data-photos]", notes: "[data-notes]", submit: "[data-submit]" } },
  { id: "t-errors", url: URL, waitMs: 1500, steps: [...reset, { eval: "location.reload()", wait: 1800 }, { click: "[data-submit]", wait: 700 }, bottom],
    marks: { error: "[data-error]" } },
  // ---- these send operations (fictional, local) ----
  { id: "t-receipt", url: URL, waitMs: 1500, steps: [tech, ...asset("007-12-345"), cat("gps"), op("Configuration"), { upload: "[data-photo-input]", files: PHOTOS.slice(0, 1), wait: 1500 },
      { click: "[data-submit]", wait: 3000 }, { scrollTop: 0 }],
    marks: { ref: "[data-ref]", same: "[data-same-asset]", again: "[data-again]" } },
  { id: "t-offline", url: URL, waitMs: 1500, steps: [tech, { offline: true, wait: 1500 }, ...asset("007-12-345"), cat("dashcam"), op("Maintenance"), { upload: "[data-photo-input]", files: PHOTOS.slice(2, 3), wait: 1500 },
      { click: "[data-submit]", wait: 2500 }, { scrollTop: 0 }],
    marks: { status: "[data-status]", receipt: "[data-receipt]" } },
  { id: "t-outbox", steps: [{ click: "[data-again]", wait: 1200 }, { scrollTop: 0 }], marks: { box: "[data-outbox]", send: "[data-send-now]" }, after: [{ offline: false, wait: 4000 }] },
];

const plan = { role: "technician", device: "phone", base: "http://127.0.0.1:3299", outDir: "../../captures/technician", shots };
fs.mkdirSync(path.join(__dirname, "plans"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "plans", "technician.json"), JSON.stringify(plan, null, 1));
console.log("technician plan written:", shots.length, "shots");
