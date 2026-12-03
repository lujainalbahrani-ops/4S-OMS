"use strict";
/* Page background illustrations (approved 3 Dec 2026: Option C, technical line art).
   Drawn to real proportions (1 m = 24 units for vehicles), one stroke weight everywhere
   (non-scaling strokes), soft lavender / peach fills and glows.
   Usage: node scripts/build-backgrounds.js
   Writes src/public/shared/img/bg/<scene>.svg (with slow ambient motion), <scene>-still.svg (no motion,
   used when the system asks for reduced motion) and src/public/shared/css/backgrounds.css. */
const fs = require("node:fs");
const path = require("node:path");

const o = { line: "#6f5ad6", accent: "#e8705f", soft: "#f2a98a", fill: "#ebe5ff", fill2: "#fde8dd", white: "#fbfaff", op: 0.4, homeOp: 0.6 };
const F = (c) => (c ? ` fill="${c}"` : "");
const g = (x, y, s, inner, extra = "") => `<g transform="translate(${x} ${y}) scale(${s})"${extra}>${inner}</g>`;
/** A vehicle standing on a ground point; flip = facing right; rot follows a sloped road. */
const place = (inner, x, y, s, { flip = false, width = 0, rot = 0, extra = "" } = {}) =>
  `<g transform="translate(${x} ${y}) rotate(${rot}) ${flip ? `translate(${width * s} 0) scale(${-s} ${s})` : `scale(${s})`}"${extra}>${inner}</g>`;
const thin = (d, op = 0.55) => `<path d="${d}" stroke-opacity="${op}"/>`;

// ---------------------------------------------------------------- vehicles (facing left, front at x=0, ground y=0)
function wheel(cx, r = 12) {
  return `<circle cx="${cx}" cy="${-r}" r="${r}"${F(o.white)}/><circle cx="${cx}" cy="${-r}" r="${(r * 0.62).toFixed(1)}"/><circle cx="${cx}" cy="${-r}" r="${(r * 0.22).toFixed(1)}"/>` +
    thin(`M${cx} ${-r - r * 0.62} V${-r - r * 0.24} M${cx} ${-r + r * 0.24} V${-r + r * 0.62} M${cx - r * 0.62} ${-r} H${cx - r * 0.24} M${cx + r * 0.24} ${-r} H${cx + r * 0.62}`, 0.45);
}
/** Cab-over tractor unit (≈ 7.2 m), optionally with a 13.6 m box trailer. */
function semi({ trailer = true } = {}) {
  const tractor =
    // cab, door, window, mirror, steps, roof deflector, exhaust
    `<path d="M3 -22 L6 -84 Q7 -91 14 -91 H56 Q60 -91 60 -87 V-22 Z"${F(o.fill)}/>` +
    `<path d="M14 -24 V-80 Q14 -84 18 -84 H45 V-24"/><path d="M17 -58 V-78 Q17 -81 20 -81 H42 V-58 Z"${F(o.fill2)}/>` +
    thin("M38 -52 H42 M48 -88 V-26 M6 -80 L9 -60") +
    `<path d="M6 -74 L-3 -75"/><rect x="-8" y="-83" width="7" height="19" rx="2"/>` +
    `<path d="M1 -8 H24 V-22 H3 Q1 -22 1 -19 Z"/>` + thin("M2 -16 H10 M8 -6 H18 M8 -1 H18") +
    `<path d="M40 -91 Q50 -104 70 -104 H73 V-96"/>` +
    `<path d="M63 -26 V-100 M67 -26 V-100 M62 -100 H68"/>` +
    // chassis, fuel tank, fender, fifth wheel
    `<path d="M24 -20 H178 M60 -26 H178"/><rect x="68" y="-38" width="34" height="18" rx="8"${F(o.fill2)}/>` + thin("M74 -38 V-20 M96 -38 V-20") +
    `<path d="M18 -14 A16 16 0 0 1 50 -14 M106 -14 A16 16 0 0 1 138 -16 A16 16 0 0 1 170 -14"/><path d="M172 -24 V-4 H178 V-24"/>` +
    (trailer ? "" : `<rect x="112" y="-31" width="48" height="5" rx="2"/>`) +
    wheel(34) + wheel(124) + wheel(154);
  if (!trailer) return tractor;
  let seams = "";
  for (let x = 110; x < 390; x += 36) seams += `M${x} -91 V-37 `;
  return tractor +
    `<rect x="74" y="-96" width="326" height="64" rx="2"${F(o.fill)}/>` +
    `<path d="M74 -91 H400 M74 -37 H400 M392 -96 V-32"/>` + thin(seams, 0.4) +
    `<path d="M200 -32 V-26 H398 V-32 M118 -32 V-8 M113 -8 H123 M182 -18 H302"/>` + thin("M118 -22 H111") +
    `<path d="M302 -26 H388 M388 -26 V-4 H393 V-26 M396 -14 H404 V-26"/><rect x="398" y="-44" width="4" height="8"${F(o.fill2)} stroke="${o.accent}"/>` +
    wheel(318) + wheel(344) + wheel(370);
}
const SEMI_W = 404;
/** Double-cab pickup (≈ 5.3 m). */
function pickup() {
  return `<path d="M3 -9 L1 -18 Q1 -25 8 -26 L42 -30 L56 -42 Q58 -44 62 -44 H84 Q88 -44 89 -40 L91 -31 H125 Q127 -31 127 -29 V-12 Q127 -9 124 -9 H110 A11 11 0 0 0 88 -9 H40 A11 11 0 0 0 18 -9 Z"${F(o.fill)}/>` +
    `<path d="M46 -31 L57 -41 H70 V-31 Z M73 -41 H83 Q85 -41 86 -38 L87 -31 H73 Z"${F(o.fill2)}/>` +
    thin("M44 -30 L43 -12 M71 -31 V-12 M90 -31 V-12 M40 -12 H88 M2 -22 L9 -23 M1 -14 H8 M34 -24 H38 M62 -27 H66") +
    `<path d="M125 -27 V-21" stroke="${o.accent}"/><path d="M47 -31 H43 V-35 H47"/>` +
    wheel(29, 9) + wheel(99, 9);
}
const PICKUP_W = 127;

// ---------------------------------------------------------------- devices
/** Vehicle GPS tracker: housing in 3/4 view, label, LEDs, mounting ears, harness and connector, antenna puck. */
function gpsTracker() {
  return `<path d="M2 2 L14 -6 Q16 -7 18 -7 H100 Q106 -7 106 -1 V46 Q106 49 103 51 L96 56" ${F(o.fill2)}/>` +
    `<rect x="0" y="0" width="96" height="56" rx="6"${F(o.fill)}/><path d="M90 1 L101 -6"/>` +
    `<rect x="10" y="10" width="46" height="22" rx="2"/>` + thin("M16 17 H46 M16 24 H38 M64 36 H88 M64 41 H88 M64 46 H88") +
    `<circle cx="74" cy="17" r="2.6" stroke="${o.accent}"/><circle cx="84" cy="17" r="2.6"/>` +
    `<path d="M0 44 H-12 Q-14 44 -14 46 V54 Q-14 56 -12 56 H0"/><circle cx="-7" cy="50" r="2"/>` +
    `<rect x="22" y="56" width="22" height="6" rx="1"/>` +
    `<path d="M30 62 C30 82 6 86 -18 86 H-44 M36 62 C36 88 10 92 -18 92 H-44"/>` +
    `<rect x="-62" y="82" width="18" height="14" rx="2"${F(o.white)}/>` + thin("M-58 86 V92 M-54 86 V92 M-50 86 V92") +
    `<path d="M118 -24 Q118 -38 134 -38 Q150 -38 150 -24 Z"${F(o.fill)}/><path d="M114 -24 H154"/>` + thin("M126 -31 H142") +
    `<path d="M134 -24 C134 -6 120 8 106 18"/>`;
}
/** Windscreen dashcam: adhesive mount, ball joint, slim body, lens barrel with rings, IR dots, status LED, USB lead. */
function dashcam() {
  return `<path d="M-110 -15.6 L150 -32" stroke-opacity=".7"/>` + thin("M-110 -9.6 L150 -26", 0.3) +
    `<path d="M34 -24 H72 L66 -16 H40 Z"${F(o.fill2)}/><circle cx="53" cy="-10" r="4"/><path d="M53 -6 V2"/>` +
    `<rect x="0" y="2" width="92" height="50" rx="11"${F(o.fill)}/>` + thin("M10 46 H82 M64 2 V-1 H78 V2") +
    `<circle cx="30" cy="27" r="18"${F(o.white)}/><circle cx="30" cy="27" r="13"/><circle cx="30" cy="27" r="7"${F(o.fill)}/><circle cx="27" cy="24" r="1.8"/>` +
    thin("M10 12 h0.1 M50 12 h0.1 M10 42 h0.1 M50 42 h0.1", 0.9) +
    `<circle cx="76" cy="16" r="2.6" stroke="${o.accent}"/>` +
    `<path d="M92 30 C110 30 118 10 120 -28"/>`;
}
/** Rear-view mirror (context for the windscreen). */
function mirror() {
  return `<path d="M-20 -26 V-14"/><rect x="-64" y="-14" width="88" height="26" rx="12"${F(o.fill)}/>` + thin("M-56 0 H16");
}
/** ISO SIM card with punch-out outline, and a nano SIM. */
function chipPads(x, y, w = 26, h = 20) {
  const a = x + w * 0.36, b = x + w * 0.64;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3"${F(o.fill2)}/>` +
    thin(`M${a} ${y} V${y + h} M${b} ${y} V${y + h} M${x} ${y + h / 3} H${a} M${x} ${y + (2 * h) / 3} H${a} M${b} ${y + h / 3} H${x + w} M${b} ${y + (2 * h) / 3} H${x + w}`, 0.75);
}
function simCard() {
  return `<rect x="0" y="0" width="128" height="81" rx="6"${F(o.fill)}/>` +
    thin("M14 22 H64 L72 30 V60 H14 Z", 0.7) + thin("M22 30 H52 L58 36 V54 H22 Z", 0.5) + chipPads(26, 34, 24, 17) +
    thin("M86 22 H114 M86 30 H108 M86 60 H114");
}
function nanoSim() {
  return `<path d="M5 0 H30 L38 8 V28 Q38 32 34 32 H4 Q0 32 0 28 V5 Q0 0 5 0 Z"${F(o.fill)}/>` + chipPads(7, 7, 24, 18);
}
/** Lattice telecom mast with three sector antennas and a microwave dish; ground at 0. */
function tower(h = 220) {
  const top = -h, w0 = 30, w1 = 8;
  const at = (t) => ({ y: t * top, w: w0 + (w1 - w0) * t });
  let braces = "";
  for (let i = 0; i < 6; i++) {
    const p = at(i / 6.6), q = at((i + 1) / 6.6);
    braces += `M${-p.w} ${p.y} L${q.w} ${q.y} M${p.w} ${p.y} L${-q.w} ${q.y} M${-q.w} ${q.y} H${q.w} `;
  }
  const t = at(1);
  return `<path d="M${-w0} 0 L${-t.w} ${top} M${w0} 0 L${t.w} ${top} M${-w0 - 10} 0 H${w0 + 10}"/>` + thin(braces, 0.5) +
    `<path d="M${-t.w - 10} ${top + 14} H${t.w + 10}"/>` +
    [-16, 0, 16].map((x) => `<rect x="${x - 3}" y="${top - 18}" width="6" height="30" rx="1.5"${F(o.fill)}/>`).join("") +
    `<circle cx="${t.w + 16}" cy="${top + 40}" r="9"${F(o.fill2)}/><path d="M${t.w} ${top + 40} H${t.w + 7}"/>` +
    [16, 28].map((r) => `<path d="M${-r * 0.8} ${top - 20 - r * 0.55} A${r} ${r} 0 0 1 ${r * 0.8} ${top - 20 - r * 0.55}" stroke="${o.accent}" stroke-opacity=".8"/>`).join("");
}

// ---------------------------------------------------------------- people and tools
/** Field technician (≈ 1.78 m, 180 units): hard hat, hi-vis vest with reflective bands, work trousers,
    safety boots, right arm raised to the installation point, tablet in the left hand. Feet at 0, facing right. */
function technician() {
  return `<path d="M-12 -165 Q-12 -184 3 -184 Q18 -184 18 -167 L23 -165 H-15 Z"${F(o.fill2)}/>` + thin("M3 -184 V-167 M-6 -180 Q3 -183 12 -180") +
    `<path d="M-9 -165 Q-11 -154 -4 -149 Q2 -146 8 -148 Q14 -152 15 -158 L16 -165"/>` + thin("M-1 -160 q-3 2 0 5 M10 -158 h3") +
    `<path d="M-3 -149 V-143 M8 -148 V-143"/>` +
    `<path d="M-19 -139 Q-15 -145 -4 -143 H9 Q21 -143 25 -137 L23 -96 H-21 Z"${F(o.fill)}/>` +
    `<path d="M-20 -119 H24 M-20 -113 H24" stroke="${o.accent}"/>` + thin("M3 -143 V-96 M-9 -142 L-6 -125 M15 -142 L12 -125") +
    `<path d="M-21 -96 H23"/><rect x="18" y="-100" width="11" height="15" rx="2"${F(o.fill2)}/>` +
    // raised right arm with a driver
    `<path d="M21 -134 L40 -151 L47 -180 M27 -140 L47 -158 L55 -181"/><circle cx="51" cy="-185" r="5"${F(o.fill2)}/><path d="M53 -190 L58 -201" stroke="${o.accent}"/>` +
    // left arm with tablet
    `<path d="M-19 -135 L-25 -110 L-12 -97 M-12 -136 L-17 -112 L-6 -101"/>` +
    `<g transform="rotate(-12 -20 -92)"><rect x="-34" y="-108" width="20" height="28" rx="2.5"${F(o.white)}/>` + thin("M-30 -102 H-18 M-30 -97 H-20 M-30 -92 H-18") + `</g>` +
    // legs, knee bands, boots
    `<path d="M-20 -96 L-18 -50 L-19 -7 M-1 -92 L-4 -50 L-6 -7 M4 -92 L8 -50 L10 -7 M22 -96 L23 -50 L24 -7"/>` +
    `<path d="M-18 -42 H-5 M8 -42 H23" stroke="${o.accent}" stroke-opacity=".8"/>` +
    `<path d="M-19 -7 H-6 L-4 0 H-24 Q-24 -5 -19 -7 Z M10 -7 H24 Q31 -5 31 0 H8 Z"${F(o.fill2)}/>`;
}
/** Rugged tablet with an approval checklist. */
function tablet() {
  let rows = "";
  [0, 1, 2, 3].forEach((i) => {
    const y = 34 + i * 22;
    rows += `<rect x="14" y="${y - 7}" width="12" height="12" rx="2"/>` + (i < 3 ? `<path d="M16.5 ${y - 1} l3 3 l5 -6" stroke="${o.accent}"/>` : "") + thin(`M34 ${y - 2} H${i % 2 ? 78 : 92} M34 ${y + 3} H64`);
  });
  return `<rect x="0" y="0" width="112" height="132" rx="10"${F(o.fill)}/><rect x="7" y="12" width="98" height="106" rx="3"${F(o.white)}/>` +
    thin("M14 20 H60") + rows + `<circle cx="56" cy="125" r="2.5"/>`;
}
/** Approval flow: submitted → reviewed → approved, with arrowheads. */
function flow() {
  const node = (x, done) => `<circle cx="${x}" cy="0" r="11"${F(done ? o.fill2 : o.white)}/>` + (done ? `<path d="M${x - 5} 0 l3.5 3.5 l6.5 -7" stroke="${o.accent}"/>` : `<circle cx="${x}" cy="0" r="3"/>`);
  return `<path d="M13 0 H80 M74 -4 L80 0 L74 4 M106 0 H173 M167 -4 L173 0 L167 4"/>` + node(0, true) + node(93, true) + node(186, false);
}
/** Harness connector face (2 × 5 pins) for the configuration scene. */
function connector() {
  let pins = "";
  for (let r = 0; r < 2; r++) for (let c = 0; c < 5; c++) pins += `<rect x="${10 + c * 14}" y="${10 + r * 14}" width="8" height="8" rx="1.5"/>`;
  return `<rect x="0" y="0" width="88" height="42" rx="5"${F(o.fill)}/>` + pins + `<path d="M30 -6 H58 V0 M88 21 H120 C140 21 140 60 170 60"/>`;
}
/** Settings panel: toggles and a slider, drawn as a small screen. */
function panel() {
  const tog = (y, on) => `<rect x="76" y="${y - 7}" width="24" height="14" rx="7"${F(on ? o.fill2 : o.white)} stroke="${on ? o.accent : o.line}"/><circle cx="${on ? 93 : 83}" cy="${y}" r="4.5"/>` + thin(`M14 ${y} H60`);
  return `<rect x="0" y="0" width="114" height="110" rx="8"${F(o.white)}/>` + tog(22, true) + tog(46, false) + tog(70, true) +
    `<path d="M14 94 H100"/><circle cx="62" cy="94" r="5"${F(o.fill2)} stroke="${o.accent}"/>`;
}
/** Telemetry chart with gridlines, area and points. */
function chart() {
  const d = "M0 96 C24 92 40 66 66 72 S110 40 136 46 S176 24 200 18";
  return `<path d="M0 0 V120 H214"/>` + thin("M0 30 H214 M0 60 H214 M0 90 H214", 0.3) +
    `<path d="${d} V120 H0 Z" fill="${o.fill}" stroke="none"/><path d="${d}" stroke="${o.accent}"/>` +
    [[66, 72], [136, 46], [200, 18]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5"${F(o.white)} stroke="${o.accent}"/>`).join("") +
    [24, 58, 92, 126, 160].map((x, i) => `<rect x="${x}" y="${120 - [18, 26, 22, 34, 30][i]}" width="10" height="${[18, 26, 22, 34, 30][i]}" rx="1.5" stroke-opacity=".5"/>`).join("");
}
function timeline() {
  return `<path d="M0 0 V168"/>` + [0, 56, 112, 168].map((y, i) => `<circle cx="0" cy="${y}" r="5.5"${F(i ? o.white : o.fill2)} stroke="${i ? o.line : o.accent}"/>` + thin(`M16 ${y - 3} H92 M16 ${y + 6} H62`)).join("");
}
function steering() {
  return `<circle r="46"${F(o.fill)}/><circle r="38"${F(o.white)}/>` +
    `<path d="M-38 4 Q-20 10 -14 18 M38 4 Q20 10 14 18 M-8 22 L-6 38 M8 22 L6 38"/><rect x="-16" y="-12" width="32" height="34" rx="10"${F(o.fill)}/><circle r="4" cy="4"/>`;
}
function usageMeter() {
  let ticks = "";
  for (let i = 0; i <= 10; i++) { const a = Math.PI * (1 - i / 10); ticks += `M${(Math.cos(a) * 46).toFixed(1)} ${(-Math.sin(a) * 46).toFixed(1)} L${(Math.cos(a) * (i % 5 ? 41 : 37)).toFixed(1)} ${(-Math.sin(a) * (i % 5 ? 41 : 37)).toFixed(1)} `; }
  return `<path d="M-54 0 A54 54 0 0 1 54 0"/>` + thin(ticks, 0.6) + `<path d="M-54 0 A54 54 0 0 1 32 -43.5" stroke="${o.accent}"/><path d="M0 0 L26 -28"/><circle r="4"${F(o.white)}/>`;
}
function signalBars() {
  return [16, 28, 40, 54].map((h, i) => `<rect x="${i * 18}" y="${54 - h}" width="11" height="${h}" rx="2"${F(i < 3 ? o.fill2 : o.white)} stroke="${i < 3 ? o.accent : o.line}"/>`).join("");
}

// ---------------------------------------------------------------- tracking marks
function pin() {
  return `<path d="M0 0 C-3 -6 -17 -20 -17 -33 A17 17 0 0 1 17 -33 C17 -20 3 -6 0 0 Z"${F(o.white)} stroke="${o.accent}"/><circle cx="0" cy="-33" r="6"${F(o.fill2)} stroke="${o.accent}"/>` +
    `<ellipse cx="0" cy="2" rx="9" ry="2.5" stroke="${o.accent}" stroke-opacity=".5"/>`;
}
function signal(radii = [10, 18, 26]) {
  return radii.map((r) => `<path d="M${(-r * 0.7).toFixed(1)} ${(-r * 0.7).toFixed(1)} A${r} ${r} 0 0 1 ${(r * 0.7).toFixed(1)} ${(-r * 0.7).toFixed(1)}" stroke="${o.accent}"/>`).join("");
}
function pulse(r0 = 5, r1 = 26, dur = 3.4, delay = 0) {
  return `<circle r="${r0}" stroke="${o.accent}" opacity="0"><animate attributeName="r" values="${r0};${r1}" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/><animate attributeName="opacity" values=".8;0" dur="${dur}s" begin="${delay}s" repeatCount="indefinite"/></circle>`;
}
const route = (d) => `<path d="${d}" stroke="${o.soft}" stroke-dasharray="1 9" stroke-width="2.2"><animate attributeName="stroke-dashoffset" values="0;-100" dur="6s" repeatCount="indefinite"/></path>`;
const glow = (cx, cy, r, color) => o.noGlow ? "" : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" stroke="none" filter="url(#blur)" opacity=".6"/>`;
const ground = (y = 852, x0 = 140) => `<path d="M${x0} ${y} H1190" stroke="${o.soft}" stroke-opacity=".7"/>` + thin(`M${x0 + 120} ${y + 10} H1150`, 0.25);

// ---------------------------------------------------------------- scenes (1200 x 900)
const G = 852;
const SCENES = {
  assets: () => glow(900, 800, 230, o.fill2) + glow(560, 840, 160, o.fill) + ground() +
    place(semi(), 770, G, 1.0) + place(pickup(), 610, G, 1.0) + place(semi(), 330, G, 0.5, { extra: ' opacity=".5"' }) +
    route("M675 800 C 740 720 880 680 1000 712") + g(1000, 716, 1, pin()) + g(1000, 683, 1, pulse()),
  gps: () => glow(900, 700, 230, o.fill) + glow(620, 820, 160, o.fill2) + ground() +
    g(840, 640, 1.55, gpsTracker()) + g(1000, 610, 1.3, signal()) + g(1000, 600, 1, pulse(6, 40, 3.6)) +
    place(pickup(), 430, G, 1.2, { extra: ' opacity=".8"' }) + route("M520 800 C 600 760 620 700 700 690") + g(520, 802, 0.85, pin()),
  dashcam: () => glow(900, 720, 240, o.fill2) + glow(1060, 600, 150, o.fill) +
    g(700, 668, 1.75, dashcam()) + g(560, 672, 1.25, mirror()) +
    place(semi({ trailer: false }), 980, G, 1.1, { extra: ' opacity=".75"' }) + ground(G, 460),
  sims: () => glow(920, 720, 230, o.fill) + glow(620, 760, 150, o.fill2) + ground() +
    g(860, 610, 1.5, simCard(), ' transform-origin="0 0"') + g(1030, 700, 1.6, nanoSim()) +
    g(620, G, 0.95, tower()) + route("M650 640 C 720 600 790 610 850 640"),
  consumption: () => glow(900, 760, 210, o.fill2) + glow(640, 800, 140, o.fill) + ground() +
    g(990, 640, 1.3, simCard()) + g(800, 790, 1.35, signalBars()) + g(640, G, 1.4, usageMeter()),
  operations: () => glow(960, 760, 240, o.fill2) + glow(560, 760, 160, o.fill) + ground() +
    place(semi({ trailer: false }), 880, G, 1.7) + g(862, G, 0.4, technician()) +
    g(600, 690, 1.1, tablet()) + g(330, 830, 1, flow()),
  config: () => glow(900, 720, 230, o.fill) + glow(600, 780, 150, o.fill2) + ground() +
    g(940, 640, 1.35, gpsTracker()) + g(660, 680, 1.2, connector()) + g(470, 690, 1.05, panel()),
  reports: () => glow(900, 720, 230, o.fill) + glow(560, 820, 140, o.fill2) + ground() +
    g(780, 640, 1.45, chart()) + g(1140, 620, 1, timeline()) + route("M420 836 C 520 800 580 836 670 816") + g(670, 818, 0.75, pin()) +
    place(pickup(), 450, G, 0.6, { extra: ' opacity=".65"' }),
  drivers: () => glow(900, 780, 210, o.fill2) + ground() +
    place(pickup(), 720, G, 1.6) + g(1090, 720, 1.15, steering()) + place(semi(), 450, G, 0.5, { extra: ' opacity=".55"' }),
  wasl: () => glow(900, 780, 230, o.fill2) + ground() +
    place(semi(), 760, G, 1.0) + g(570, 660, 1.0, tablet()),
  people: () => glow(940, 780, 210, o.fill) + ground() +
    g(1010, G, 0.8, technician()) + route("M560 846 C 660 800 720 820 830 800") + g(830, 804, 0.8, pin()),
};

// Home: a level road with the fleet moving along a tracked route, and a depot with a technician at a parked cab.
const R = 846, VS = 0.95; // road line and one vehicle scale for every vehicle (true proportions)
function home() {
  const person = VS * (1.75 * 24) / 180; // a 1.75 m person at the same scale as the vehicles
  return glow(300, 860, 260, o.fill2) + glow(980, 780, 280, o.fill) +
    `<path d="M-20 ${R - 14} H1240 M-20 ${R + 18} H1240"/>` + thin(`M-20 ${R + 30} H1240`, 0.25) +
    `<path d="M-20 ${R + 2} H1240" stroke="${o.soft}" stroke-dasharray="18 16"><animate attributeName="stroke-dashoffset" values="0;68" dur="2.6s" repeatCount="indefinite"/></path>` +
    place(semi(), 70, R, VS, { flip: true, width: SEMI_W }) +
    place(pickup(), 540, R, VS, { flip: true, width: PICKUP_W }) +
    place(semi({ trailer: false }), 880, R, VS) + g(866, R, person, technician()) +
    g(1130, R - 14, 0.62, tower()) +
    g(250, R - 128, 0.9, pin()) + g(250, R - 158, 1, pulse(5, 30, 3.4)) +
    g(600, R - 68, 0.8, pin()) + g(600, R - 94, 1, pulse(5, 28, 3.4, 1.2)) +
    route(`M250 ${R - 170} C 360 ${R - 270} 520 ${R - 230} 600 ${R - 108}`) +
    route(`M600 ${R - 108} C 720 ${R - 260} 860 ${R - 300} 980 ${R - 250}`) +
    g(980, R - 236, 0.9, pin()) + g(980, R - 266, 1, pulse(5, 34, 3.6, 0.6)) +
    g(430, R - 236, 0.85, signal());
}
function homeHero() { // white line art inside the dark home banner
  const w = { ...o };
  Object.assign(o, { line: "#ffffff", fill: null, fill2: null, white: null, soft: "#ffffff", accent: "#ff9f91" });
  const art = `<g stroke="#fff">` + place(semi(), 380, 214, 0.62) + place(pickup(), 680, 214, 0.75) +
    route("M470 120 C 560 50 680 60 760 100") + g(470, 128, 0.6, pin()) + g(760, 104, 0.65, pin()) + g(760, 82, 0.6, pulse(5, 26, 3.2)) +
    `<path d="M300 222 H900" stroke-opacity=".5"/>` + `</g>`;
  Object.assign(o, w);
  return art;
}

const svg = (body, op, view = "0 0 1200 900", par = "xMaxYMax meet") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}" preserveAspectRatio="${par}">
<defs><filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="60"/></filter></defs>
<g opacity="${op}" fill="none" stroke="${o.line}" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`
  // one stroke weight at every drawing scale
  .replace(/<(path|rect|circle|ellipse|line)(?![^>]*vector-effect)/g, '<$1 vector-effect="non-scaling-stroke"');

const PAGE_SCENE = {
  assets: "assets", drivers: "drivers", employees: "drivers", wasl: "wasl",
  devices: "gps", offline: "gps",
  sims: "sims", cancellation: "sims", consumption: "consumption",
  operations: "operations", approvals: "operations", fms: "operations", technicians: "operations",
  integrations: "config", legacy: "config", lookup: "config",
  dashboard: "reports", audit: "reports", users: "people", departments: "people",
};
const ROOT = path.resolve(__dirname, "..");
const dir = path.join(ROOT, "src", "public", "shared", "img", "bg");
fs.mkdirSync(dir, { recursive: true });
const still = (markup) => markup.replace(/<animate\b[^>]*\/>/g, "");
function write(name, markup) {
  fs.writeFileSync(path.join(dir, `${name}.svg`), markup + "\n");
  fs.writeFileSync(path.join(dir, `${name}-still.svg`), still(markup) + "\n");
}
// Dark theme (the default): brighter lavender lines, deep violet fills, no glow (pale glows read as grey fog on dark).
const LIGHT = { ...o };
const DARK = { line: "#ab9bff", accent: "#ff9f91", soft: "#e7a3c4", fill: "#231c46", fill2: "#2c1f3d", white: "#15131f", op: 0.5, homeOp: 0.62, noGlow: true };
for (const [suffix, palette] of [["", LIGHT], ["-dark", DARK]]) {
  Object.assign(o, LIGHT, palette);
  for (const [name, fn] of Object.entries(SCENES)) write(name + suffix, svg(fn(), o.op));
  write("home" + suffix, svg(home(), o.homeOp, "0 0 1200 900", "xMidYMax slice"));
}
Object.assign(o, LIGHT, { noGlow: false });
write("home-hero", svg(homeHero(), 0.36, "0 0 900 260", "xMaxYMid meet")); // the banner is dark in both themes

const art = (scene, s = "") => `url("/shared/img/bg/${scene}${s}.svg")`;
// t: "" or "-dark" (theme); m: "" or "-still" (reduced motion)
const rules = (t, m) => {
  const pre = t ? 'html[data-theme="dark"] ' : "";
  return [
    `${pre}body[data-page="home"] { --page-art: ${art("home" + t, m)}; --hero-art: ${art("home-hero", m)}; }`,
    // The Dashboard banner shares the Home banner's line art (it is dark in both themes).
    ...(t ? [] : [`body[data-page="dashboard"] { --hero-art: ${art("home-hero", m)}; }`]),
    ...Object.entries(PAGE_SCENE).map(([p, scene]) => `${pre}body[data-page="${p}"] { --page-art: ${art(scene + t, m)}; }`),
    `${pre}body[data-page="devices"]:has(.tabs__tab[data-type="dashcam"][aria-selected="true"]), ${pre}body[data-page="devices"]:has(.tabs__tab[data-type="ai_camera"][aria-selected="true"]) { --page-art: ${art("dashcam" + t, m)}; }`,
  ];
};
const css = [
  "/* Page background illustrations — GENERATED by scripts/build-backgrounds.js; edit the script, not this file.",
  "   Faint technical line art in the empty lower part of each page, matched to the page's purpose. It sits behind",
  "   the content (fixed to the window) and fades out towards the top, so tables and text stay clean. */",
  ".main { position: relative; isolation: isolate; }",
  '.main::before { content: ""; position: fixed; top: 0; right: 0; bottom: 0; left: var(--sidebar-width); z-index: -1; pointer-events: none; background: var(--page-art, none) right bottom / 100% 100% no-repeat; -webkit-mask-image: linear-gradient(to top, #000 0, #000 34%, transparent 72%); mask-image: linear-gradient(to top, #000 0, #000 34%, transparent 72%); }',
  '@media (min-width: 901px) { html[data-sidebar="collapsed"] .main::before { left: 76px; } }',
  "@media (max-width: 900px) { .main::before { left: 0; } }",
  "/* Home: a wider scene at the end of the page (not fixed), and line art inside the welcome banner. */",
  'body[data-page="home"] .main::before { position: absolute; top: auto; left: 0; height: 620px; -webkit-mask-image: none; mask-image: none; }',
  'body[data-page="home"] .content { padding-bottom: 300px; }',
  'body[data-page="home"] .hero::before, body[data-page="dashboard"] .page-header::before { content: ""; position: absolute; inset: 0; pointer-events: none; background: var(--hero-art) right center / auto 100% no-repeat; }',
  ...rules("", ""),
  "/* Dark theme (the default): drawings made for dark pages. */",
  ...rules("-dark", ""),
  "/* Reduced motion: the same drawings without the moving route dots and pulses. */",
  "@media (prefers-reduced-motion: reduce) {",
  ...rules("", "-still").map((r) => "  " + r),
  ...rules("-dark", "-still").map((r) => "  " + r),
  "}",
].join("\n");
fs.writeFileSync(path.join(ROOT, "src", "public", "shared", "css", "backgrounds.css"), css + "\n");
console.log("backgrounds built:", Object.keys(SCENES).length + 2, "scenes");