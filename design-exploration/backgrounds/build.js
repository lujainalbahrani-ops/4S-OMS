"use strict";
/* Background illustration options for 4S-OMS (exploration only — not part of the app).
   Builds one SVG per page section per option into ./out/<option>/, plus a CSS file per option.
   Usage: node build.js */
const fs = require("node:fs");
const path = require("node:path");

const OPTIONS = {
  A: { name: "Lavender Line", line: "#8a76e6", accent: "#a593f2", soft: "#c3b6f7", fill: null, fill2: null, glow: false, op: 0.3, homeOp: 0.5 },
  B: { name: "Violet & Coral Line", line: "#7c66de", accent: "#ef8273", soft: "#f4b393", fill: null, fill2: null, glow: false, op: 0.32, homeOp: 0.52 },
  C: { name: "Soft Illustrated", line: "#7c66de", accent: "#ef8273", soft: "#f4b393", fill: "#e9e2ff", fill2: "#fde6da", glow: true, op: 0.36, homeOp: 0.58 },
};

// ---- motifs (unit drawings; each returns markup drawn in the current group's stroke) ----
const g = (x, y, s, inner, rot = 0, extra = "") => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"${extra}>${inner}</g>`;
const F = (c) => (c ? ` fill="${c}"` : "");

function truck(o) { // facing left, ground at y=110
  return `<rect x="92" y="6" width="176" height="80" rx="4"${F(o.fill)}/>
  <path d="M90 24 H50 Q42 24 38 32 L24 58 Q22 62 22 66 V96 H90 Z"${F(o.fill)}/>
  <path d="M50 32 H78 V56 H36 L44 38 Q46 32 50 32 Z"${F(o.fill2)}/>
  <path d="M16 96 H276 M120 6 V86"/>
  ${[52, 134, 166, 240].map((cx) => `<circle cx="${cx}" cy="98" r="12"${F(o.fill ? "#fff" : null)}/><circle cx="${cx}" cy="98" r="4"/>`).join("")}`;
}
function van(o) { // facing left, ground at y=84
  return `<path d="M8 72 V52 Q8 44 16 42 L44 40 L64 20 Q68 16 74 16 H152 Q160 16 160 24 V72 Z"${F(o.fill)}/>
  <path d="M50 40 L68 24 H96 V40 Z M104 24 H148 V40 H104 Z"${F(o.fill2)}/>
  <path d="M4 72 H164"/>
  ${[40, 130].map((cx) => `<circle cx="${cx}" cy="74" r="10"${F(o.fill ? "#fff" : null)}/><circle cx="${cx}" cy="74" r="3.5"/>`).join("")}`;
}
function pin(o) { // tip at 0,0
  return `<path d="M0 0 C0 0 -22 -24 -22 -40 C-22 -53 -12 -62 0 -62 C12 -62 22 -53 22 -40 C22 -24 0 0 0 0 Z" stroke="${o.accent}"${F(o.fill2)}/><circle cx="0" cy="-40" r="8" stroke="${o.accent}"/>`;
}
function signal(o, radii = [12, 22, 32]) { // arcs above 0,0
  return radii.map((r) => `<path d="M${(-r * 0.72).toFixed(1)} ${(-r * 0.7).toFixed(1)} A${r} ${r} 0 0 1 ${(r * 0.72).toFixed(1)} ${(-r * 0.7).toFixed(1)}" stroke="${o.accent}"/>`).join("");
}
function pulse(o, r0 = 6, r1 = 30, dur = 3.2, delay = 0) { // ambient motion: expanding ring
  return `<circle r="${r0}" stroke="${o.accent}" opacity="0"><animate attributeName="r" values="${r0};${r1}" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/><animate attributeName="opacity" values=".9;0" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/></circle>`;
}
function route(o, d, moving = true) {
  return `<path d="${d}" stroke="${o.soft}" stroke-dasharray="1 11" stroke-width="2.6">${moving ? '<animate attributeName="stroke-dashoffset" values="0;-120" dur="6s" repeatCount="indefinite"/>' : ""}</path>`;
}
function gps(o) { // box at 0,10 80x50
  return `<rect x="0" y="10" width="80" height="50" rx="10"${F(o.fill)}/><circle cx="64" cy="26" r="4" stroke="${o.accent}"/>
  <path d="M14 28 H40 M14 40 H32 M60 10 V-12"/><circle cx="60" cy="-15" r="3"/>
  <path d="M0 44 H-26 Q-40 44 -40 58 V80"/><rect x="-46" y="80" width="12" height="10" rx="2"/>`;
}
function dashcam(o) {
  return `<path d="M24 0 H96 M54 0 V14"/><rect x="0" y="14" width="78" height="46" rx="12"${F(o.fill)}/>
  <circle cx="28" cy="37" r="15"${F(o.fill2)}/><circle cx="28" cy="37" r="6"/><circle cx="62" cy="27" r="3.5" stroke="${o.accent}"/><path d="M50 48 H66"/>`;
}
function sim(o) {
  return `<path d="M6 0 H40 L56 16 V70 Q56 76 50 76 H6 Q0 76 0 70 V6 Q0 0 6 0 Z"${F(o.fill)}/>
  <rect x="12" y="30" width="32" height="28" rx="4"${F(o.fill2)}/><path d="M12 44 H44 M28 30 V58"/>`;
}
function tower(o) {
  return `<path d="M0 0 L-24 120 M0 0 L24 120 M-16 80 H16 M-10 48 H10 M-16 80 L10 48 M16 80 L-10 48 M-30 120 H30"/><circle cx="0" cy="-4" r="4" stroke="${o.accent}"/>
  ${[14, 26].map((r) => `<path d="M${-r * 0.7} ${-4 - r * 0.7} A${r} ${r} 0 0 0 ${-r * 0.7} ${-4 + r * 0.7} M${r * 0.7} ${-4 - r * 0.7} A${r} ${r} 0 0 1 ${r * 0.7} ${-4 + r * 0.7}" stroke="${o.accent}"/>`).join("")}`;
}
function technician(o) { // feet at 0,0, facing right, reaching up with a screwdriver
  return `<circle cx="0" cy="-104" r="12"${F(o.fill2)}/><path d="M-13 -108 Q0 -124 13 -108 Z M10 -108 H22"/>
  <path d="M-16 -86 Q0 -92 16 -86 L18 -40 H-18 Z"${F(o.fill)}/><path d="M0 -88 V-40 M16 -82 L34 -96 L44 -110 M-16 -80 L-24 -52 M-10 -40 L-12 0 M10 -40 L12 0 M-18 0 H-6 M6 0 H18"/>
  <circle cx="46" cy="-113" r="4"/><path d="M48 -116 L58 -128" stroke="${o.accent}"/>
  <rect x="-66" y="-20" width="36" height="20" rx="3"${F(o.fill2)}/><path d="M-56 -20 V-26 H-40 V-20 M-66 -12 H-30"/>`;
}
function clipboard(o) {
  return `<rect x="0" y="6" width="70" height="88" rx="8"${F(o.fill)}/><rect x="20" y="0" width="30" height="12" rx="4"${F(o.fill2 || null)}/>
  ${[0, 1, 2].map((i) => `<path d="M12 ${34 + i * 20} l5 5 l9 -10" stroke="${i < 2 ? o.accent : o.line}"/><path d="M34 ${36 + i * 20} H58"/>`).join("")}`;
}
function flow(o) {
  return `<path d="M14 0 H76 M104 0 H166"/>${[0, 90, 180].map((x, i) => `<circle cx="${x}" cy="0" r="14"${F(i < 2 ? o.fill2 : null)}/>${i < 2 ? `<path d="M${x - 6} 0 l4 4 l8 -8" stroke="${o.accent}"/>` : `<circle cx="${x}" cy="0" r="3"/>`}`).join("")}`;
}
function chart(o) {
  const d = "M10 100 C40 90 60 60 90 70 S140 30 170 40 S200 20 214 14";
  return `${o.fill ? `<path d="${d} V120 H10 Z" fill="${o.fill}" stroke="none"/>` : ""}<path d="M0 0 V120 H222"/><path d="${d}" stroke="${o.accent}"/>
  ${[[90, 70], [170, 40], [214, 14]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" stroke="${o.accent}"/>`).join("")}<path d="M30 120 V112 M80 120 V112 M130 120 V112 M180 120 V112"/>`;
}
function timeline(o) {
  return `<path d="M0 0 V160"/>${[0, 52, 104, 156].map((y, i) => `<circle cx="0" cy="${y}" r="6"${F(o.fill ? "#fff" : null)} stroke="${i === 0 ? o.accent : o.line}"/><path d="M18 ${y - 3} H86 M18 ${y + 7} H58"/>`).join("")}`;
}
function sliders(o) {
  return [0, 28, 56].map((y, i) => `<path d="M0 ${y} H130"/><circle cx="${[40, 92, 62][i]}" cy="${y}" r="8"${F(o.fill ? "#fff" : null)} stroke="${i === 1 ? o.accent : o.line}"/>`).join("");
}
function plug(o) { // a connector between two devices
  return `<path d="M0 0 H40 Q56 0 56 16 V40 Q56 56 72 56 H120"/><rect x="-14" y="-8" width="14" height="16" rx="3"/><rect x="120" y="48" width="14" height="16" rx="3"/><circle cx="56" cy="28" r="3" stroke="${o.accent}"/>`;
}
function bars(o) {
  return [14, 26, 38, 52].map((h, i) => `<rect x="${i * 20}" y="${52 - h}" width="12" height="${h}" rx="3"${F(i < 3 ? o.fill2 : null)} stroke="${i < 3 ? o.accent : o.line}"/>`).join("");
}
function gauge(o) {
  return `<path d="M-44 0 A44 44 0 0 1 44 0"/><path d="M-44 0 A44 44 0 0 1 22 -38" stroke="${o.accent}"/><path d="M0 0 L20 -24"/><circle cx="0" cy="0" r="4"/>`;
}
function wheel(o) {
  return `<circle r="40"${F(o.fill)}/><circle r="30"/><circle r="9"/><path d="M-30 0 H-9 M9 0 H30 M0 9 V30"/>`;
}
function glow(o, cx, cy, r, color) {
  return o.glow ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" stroke="none" filter="url(#blur)" opacity=".55"/>` : "";
}
const ground = (o, y = 852, x0 = 120) => `<path d="M${x0} ${y} H1180" stroke="${o.soft}" stroke-width="1.2" opacity=".8"/>`;

// ---- page scenes (1200 x 900 canvas, illustrations kept to the lower and right edges) ----
const SCENES = {
  assets: (o) => glow(o, 900, 800, 220, o.fill2) + ground(o) +
    g(780, 720, 1.2, truck(o)) + g(540, 768, 1.0, van(o)) + g(330, 791.5, 0.55, truck(o), 0, ' opacity=".6"') +
    route(o, "M610 776 C 700 690 860 640 1010 650") + g(1010, 652, 0.85, pin(o)) + g(1010, 618, 1, pulse(o)),
  gps: (o) => glow(o, 900, 700, 220, o.fill) + ground(o) +
    g(860, 690, 1.8, gps(o)) + g(968, 660, 1.6, signal(o)) +
    route(o, "M420 846 C 560 820 600 740 700 744 S 900 840 1080 610") +
    g(700, 744, 0.8, pin(o)) + g(1080, 612, 0.9, pin(o)) + g(1080, 576, 1, pulse(o, 6, 30, 3.2, 1)) + g(968, 640, 1, pulse(o, 8, 46, 3.6)),
  dashcam: (o) => glow(o, 900, 740, 220, o.fill2) + ground(o) +
    g(980, 600, 2.3, `<path d="M90 24 H50 Q42 24 38 32 L24 58 Q22 62 22 66 V96 H110"${F(o.fill)}/><path d="M50 32 H78 V56 H36 L44 38 Q46 32 50 32 Z"${F(o.fill2)}/><circle cx="52" cy="98" r="12"/><circle cx="52" cy="98" r="4"/>`) +
    g(1088, 682, 0.55, dashcam(o)) + g(560, 740, 1.6, dashcam(o)) + g(700, 790, 0.8, signal(o)),
  sims: (o) => glow(o, 920, 720, 220, o.fill) + ground(o) +
    g(820, 640, 1.6, sim(o), -14) + g(920, 620, 1.6, sim(o)) + g(1030, 636, 1.6, sim(o), 14) +
    g(600, 730, 1, tower(o)) + route(o, "M630 700 C 700 640 760 640 820 660"),
  consumption: (o) => glow(o, 900, 760, 200, o.fill2) + ground(o) +
    g(1000, 650, 1.5, sim(o), 8) + g(760, 770, 1.6, bars(o)) + g(620, 850, 1.3, gauge(o)) + g(1050, 640, 0.9, signal(o)),
  operations: (o) => glow(o, 940, 760, 230, o.fill2) + ground(o) +
    g(930, 720, 1.2, truck(o)) + g(880, 852, 1.1, technician(o)) + g(620, 700, 1.3, clipboard(o)) + g(360, 820, 1.1, flow(o)),
  config: (o) => glow(o, 900, 720, 220, o.fill) + ground(o) +
    g(980, 660, 1.4, gps(o)) + g(700, 640, 1.1, plug(o)) + g(560, 700, 1.1, dashcam(o)) + g(760, 800, 1.2, sliders(o)),
  reports: (o) => glow(o, 900, 720, 220, o.fill) + ground(o) +
    g(820, 620, 1.4, chart(o)) + g(1130, 610, 1, timeline(o)) + route(o, "M420 840 C 520 800 560 840 660 820") + g(660, 822, 0.7, pin(o)) + g(480, 810, 0.5, van(o), 0, ' opacity=".7"'),
  drivers: (o) => glow(o, 900, 760, 200, o.fill2) + ground(o) +
    g(760, 743, 1.3, van(o)) + g(1090, 720, 1.2, wheel(o)) + g(540, 786, 0.6, truck(o), 0, ' opacity=".6"'),
  wasl: (o) => glow(o, 900, 760, 220, o.fill2) + ground(o) +
    g(780, 720, 1.2, truck(o)) + g(580, 690, 1.2, clipboard(o)),
  people: (o) => glow(o, 900, 760, 200, o.fill) + ground(o) +
    g(1000, 852, 1.2, technician(o)) + route(o, "M520 846 C 640 800 700 820 820 800") + g(820, 802, 0.7, pin(o)),
};

// Homepage: one expressive scene (road, fleet moving along a tracked route, pins, a technician at work).
function home(o) {
  return glow(o, 260, 860, 260, o.fill2) + glow(o, 1000, 760, 280, o.fill) +
    `<path d="M-20 900 C 320 836 560 864 820 796 S 1120 708 1240 690"/><path d="M-20 866 C 300 806 540 832 800 766 S 1110 682 1240 664"/>` +
    `<path d="M-20 883 C 310 821 550 848 810 781 S 1115 695 1240 677" stroke="${o.soft}" stroke-dasharray="14 14"><animate attributeName="stroke-dashoffset" values="0;-56" dur="2.4s" repeatCount="indefinite"/></path>` +
    g(170, 734, 0.95, truck(o)) + g(560, 726, 0.7, truck(o)) + g(840, 700, 0.55, van(o)) +
    g(250, 700, 0.75, pin(o)) + g(250, 670, 0.8, pulse(o, 6, 34, 3.4)) + g(640, 690, 0.6, pin(o)) + g(640, 666, 0.7, pulse(o, 6, 34, 3.4, 1.2)) +
    route(o, "M250 650 C 380 560 520 600 640 640") + route(o, "M640 640 C 760 560 900 540 1010 520") +
    g(1010, 524, 0.9, pin(o)) + g(1010, 488, 1, pulse(o, 6, 40, 3.6, 0.6)) +
    g(1010, 640, 0.7, tower(o)) + g(1110, 736, 1.0, technician(o)) +
    g(395, 576, 0.9, signal(o));
}
function homeHero(o) { // white line art inside the dark home banner (right side)
  const w = { ...o, line: "#ffffff", fill: null, fill2: null, accent: o.accent === "#a593f2" ? "#cfc4ff" : "#ff9f91", soft: "#ffffff" };
  return `<g stroke="#fff">` + g(470, 150, 0.6, truck(w)) + g(690, 168, 0.45, van(w)) +
    route(w, "M520 110 C 600 40 700 60 760 90") + g(520, 112, 0.5, pin(w)) + g(760, 92, 0.55, pin(w)) + g(760, 70, 0.6, pulse(w, 6, 30, 3.2)) +
    `<path d="M380 236 C 520 220 640 232 900 210" stroke-dasharray="10 12" opacity=".7"/></g>`;
}

const svg = (o, body, op, view = "0 0 1200 900", align = "xMaxYMax") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" preserveAspectRatio="${align} meet">
<defs><filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="60"/></filter></defs>
<g opacity="${op}" fill="none" stroke="${o.line}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;

// Which scene each page uses.
const PAGE_SCENE = {
  assets: "assets", drivers: "drivers", employees: "drivers", wasl: "wasl",
  devices: "gps", offline: "gps",
  sims: "sims", cancellation: "sims", consumption: "consumption",
  operations: "operations", approvals: "operations", fms: "operations", technicians: "operations",
  integrations: "config", legacy: "config", lookup: "config",
  dashboard: "reports", audit: "reports", users: "people", departments: "people",
};

for (const [key, o] of Object.entries(OPTIONS)) {
  const dir = path.join(__dirname, "out", key);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, fn] of Object.entries(SCENES)) fs.writeFileSync(path.join(dir, `${name}.svg`), svg(o, fn(o), o.op));
  fs.writeFileSync(path.join(dir, "home.svg"), svg(o, home(o), o.homeOp, "0 0 1200 900", "xMidYMax").replace(" meet\"", " slice\""));
  fs.writeFileSync(path.join(dir, "home-hero.svg"), svg(o, homeHero(o), 0.34, "0 0 900 260", "xMaxYMid"));
  const css = [
    "/* Background illustrations (exploration) — option " + key + " · " + o.name + " */",
    ".main { position: relative; isolation: isolate; }",
    ".main::before { content: \"\"; position: fixed; top: 0; right: 0; bottom: 0; left: var(--sidebar-width); z-index: -1; pointer-events: none; background: var(--page-art, none) right bottom / 100% 100% no-repeat; -webkit-mask-image: linear-gradient(to top, #000 0, #000 34%, transparent 72%); mask-image: linear-gradient(to top, #000 0, #000 34%, transparent 72%); }",
    `body[data-page="home"] { --page-art: url("/bg-art/${key}/home.svg"); }`,
    "/* Home: the scene sits at the end of the page, under the modules, instead of staying fixed. */",
    `body[data-page="home"] .main::before { position: absolute; top: auto; left: 0; height: 620px; background-size: 100% 100%; -webkit-mask-image: none; mask-image: none; }`,
    `body[data-page="home"] .content { padding-bottom: 300px; }`,
    ...Object.entries(PAGE_SCENE).map(([page, scene]) => `body[data-page="${page}"] { --page-art: url("/bg-art/${key}/${scene}.svg"); }`),
    `body[data-page="devices"]:has(.tabs__tab[data-type="dashcam"][aria-selected="true"]), body[data-page="devices"]:has(.tabs__tab[data-type="ai_camera"][aria-selected="true"]) { --page-art: url("/bg-art/${key}/dashcam.svg"); }`,
    `body[data-page="home"] .hero::before { content: ""; position: absolute; inset: 0; pointer-events: none; background: url("/bg-art/${key}/home-hero.svg") right center / auto 100% no-repeat; }`,
  ].join("\n");
  fs.writeFileSync(path.join(dir, "backgrounds.css"), css + "\n");
}
console.log("built", Object.keys(OPTIONS).join(", "));
