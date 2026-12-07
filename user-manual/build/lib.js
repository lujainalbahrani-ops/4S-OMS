"use strict";
/* Page builders for the 4S-OMS role manuals (Concept 4 cover + Concept 5 Telemetry style).
   A manual definition is plain data; build.js turns it into one HTML file with fixed A4 pages. */
const fs = require("fs");
const path = require("path");

const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,800&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet">`;

/* ---------- small deterministic random for waveforms ---------- */
function rng(seed) { let s = seed % 2147483647 || 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function wave(seed, w = 600, h = 20, spike = true) {
  const r = rng(seed * 97 + 13); let d = `M0 ${h / 2}`;
  const c = 0.3 + r() * 0.4;
  for (let x = 4; x <= w; x += 4) { const near = spike && Math.abs(x / w - c) < 0.05; const amp = near ? h * 0.45 : h * (0.08 + r() * 0.14); d += ` L${x} ${(h / 2 + (r() - 0.5) * 2 * amp).toFixed(1)}`; }
  return `<svg class="wave" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" stroke="#2a2f3b" stroke-width="1" vector-effect="non-scaling-stroke"/><path d="${d}" fill="none" stroke="#7c8cff" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>`;
}

/* ---------- screenshots ---------- */
function loadShot(ctx, id) {
  const png = path.join(ctx.shotsDir, id + ".png");
  const meta = path.join(ctx.shotsDir, id + ".json");
  if (!fs.existsSync(png)) throw new Error(`[${ctx.def.id}] missing screenshot ${id}`);
  const m = fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta, "utf8")) : {};
  if (!m.w) throw new Error(`[${ctx.def.id}] screenshot ${id} has no size metadata`);
  ctx.used.add(id);
  return m;
}

/** Framed screenshot with highlight boxes and numbered markers placed OUTSIDE the UI, in the side gutters.
 *  opts: { shot, marks: [{key, n, side}], title, tag, width (mm, frame), maxH (mm), caption, bar (bool), crop: {x,y,w,h} fractions } */
function figure(ctx, o) {
  const m = loadShot(ctx, o.shot);
  const gutter = o.marks && o.marks.length ? 9 : 0;
  const avail = o.width || ctx.contentW;
  let W = avail - 2 * gutter;
  const crop = o.crop || { x: 0, y: 0, w: 1, h: 1 };
  const ratio = (m.h * crop.h) / (m.w * crop.w);
  const barH = o.bar === false ? 0 : 6;
  let H = W * ratio;
  if (o.maxH && H > o.maxH) { H = o.maxH; W = H / ratio; }
  const padX = (avail - W) / 2; // centre in the column; markers sit in the extra space
  const marks = (o.marks || []).map((mk, i) => {
    const r = (m.marks || {})[mk.key];
    if (!r) throw new Error(`[${ctx.def.id}] screenshot ${o.shot}: no mark "${mk.key}"`);
    // to crop-relative fractions
    const x = (r.x - crop.x) / crop.w, y = (r.y - crop.y) / crop.h, w = r.w / crop.w, h = r.h / crop.h;
    return { ...mk, n: mk.n || i + 1, x: x * W, y: y * H, w: w * W, h: h * H };
  });
  // marker positions: left or right gutter, de-collided
  const place = (side) => {
    const list = marks.filter((k) => k.side_ === side).sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
    let last = -99;
    for (const k of list) { let y = k.y + k.h / 2; y = Math.max(y, last + 7.2, 3.2); k.my = y; last = y; }
    // pull back up if we ran off the bottom
    let lim = H - 3.2; for (let i = list.length - 1; i >= 0; i--) { if (list[i].my > lim) list[i].my = lim; lim = list[i].my - 7.2; }
  };
  marks.forEach((k) => { k.side_ = k.side || (k.x + k.w / 2 < W * 0.5 ? "L" : "R"); });
  place("L"); place("R");
  const hl = marks.filter((k) => !k.noBox).map((k) => `<div class="hl" style="left:${k.x.toFixed(2)}mm;top:${k.y.toFixed(2)}mm;width:${k.w.toFixed(2)}mm;height:${k.h.toFixed(2)}mm"></div>`).join("");
  let lines = "", dots = "";
  for (const k of marks) {
    const mx = k.side_ === "L" ? -gutter / 2 - padX + padX : W + gutter / 2; // relative to shot origin
    const edge = k.side_ === "L" ? k.x : k.x + k.w;
    const yIn = Math.min(Math.max(k.my, k.y + 0.8), k.y + k.h - 0.8);
    const x0 = k.side_ === "L" ? mx + 3 : mx - 3;
    const pts = Math.abs(yIn - k.my) < 0.3 ? `${x0},${k.my} ${edge},${k.my}` : `${x0},${k.my} ${edge + (k.side_ === "L" ? -2.2 : 2.2)},${k.my} ${edge},${yIn}`;
    lines += `<polyline points="${pts}" fill="none" stroke="#58a6ff" stroke-width=".32" stroke-linejoin="round"/><circle cx="${edge}" cy="${yIn}" r=".7" fill="#58a6ff"/>`;
    dots += `<span class="mk" style="left:${mx.toFixed(2)}mm;top:${k.my.toFixed(2)}mm">${esc(k.n)}</span>`;
  }
  const img = `<img src="screenshots/${esc(o.shot)}.png" alt="${esc(o.alt || o.title || o.shot)}" style="width:${(W / crop.w).toFixed(2)}mm;margin-left:${(-crop.x * W / crop.w).toFixed(2)}mm;margin-top:${(-crop.y * H / crop.h).toFixed(2)}mm;max-width:none">`;
  const bar = barH ? `<div class="bar"><i></i><i></i><i></i><span class="title">${esc(o.title || "4S-OMS")}</span>${o.tag ? `<span class="tag">${esc(o.tag)}</span>` : ""}</div>` : "";
  const ov = `<div style="position:absolute;left:${padX}mm;top:${barH}mm;width:${W}mm;height:${H}mm;z-index:3">${hl}<svg class="leads" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;top:0;width:${W}mm;height:${H}mm;overflow:visible">${lines}</svg>${dots}</div>`;
  const frame = `<div class="frame${barH ? "" : " nobar"}" style="width:${W}mm;margin-left:${padX}mm"> ${bar}<div class="shot" style="height:${H.toFixed(2)}mm">${img}</div></div>`;
  ctx.figN = (ctx.figN || 0) + 1;
  const cap = o.caption === false ? "" : `<div class="figcap" style="padding:0 ${padX}mm"><span><b>Fig ${ctx.chapterNo}.${ctx.figN}</b> · ${esc(o.caption || o.title || "")}</span><span>${esc(o.capRight || "")}</span></div>`;
  return `<div><div class="fig flush" style="width:${avail}mm">${frame}${ov}</div>${cap}</div>`;
}

/** Phone screenshot inside a handset frame, with markers to its left/right. */
function phone(ctx, o) {
  const m = loadShot(ctx, o.shot);
  const W = o.width || 58; const H = W * (m.h / m.w);
  const marks = (o.marks || []).map((mk, i) => { const r = m.marks[mk.key]; if (!r) throw new Error(`phone ${o.shot}: no mark ${mk.key}`); return { ...mk, n: mk.n || i + 1, x: r.x * W, y: r.y * H, w: r.w * W, h: r.h * H }; });
  let last = -99; marks.sort((a, b) => a.y - b.y).forEach((k) => { k.my = Math.max(k.y + k.h / 2, last + 7.2); last = k.my; });
  const side = o.side || "R";
  let lines = "", dots = "", hl = "";
  for (const k of marks) {
    const mx = side === "L" ? -9 : W + 9; const edge = side === "L" ? k.x : k.x + k.w; const yIn = Math.min(Math.max(k.my, k.y + .8), k.y + k.h - .8);
    lines += `<polyline points="${side === "L" ? mx + 3 : mx - 3},${k.my} ${edge + (side === "L" ? -2 : 2)},${k.my} ${edge},${yIn}" fill="none" stroke="#58a6ff" stroke-width=".32"/><circle cx="${edge}" cy="${yIn}" r=".7" fill="#58a6ff"/>`;
    dots += `<span class="mk" style="position:absolute;left:${mx}mm;top:${k.my}mm">${k.n}</span>`;
    if (!k.noBox) hl += `<div class="hl" style="left:${k.x}mm;top:${k.y}mm;width:${k.w}mm;height:${k.h}mm"></div>`;
  }
  ctx.figN = (ctx.figN || 0) + 1;
  return `<div style="display:flex;flex-direction:column;align-items:center"><div class="phone" style="width:${W + 5.2}mm"><div class="shot" style="height:${H}mm"><img src="screenshots/${esc(o.shot)}.png" alt="${esc(o.caption || o.shot)}"></div>
    <div style="position:absolute;left:2.6mm;top:2.6mm;width:${W}mm;height:${H}mm;z-index:6">${hl}<svg class="leads" viewBox="0 0 ${W} ${H}" style="position:absolute;left:0;top:0;width:${W}mm;height:${H}mm;overflow:visible">${lines}</svg>${dots}</div></div>
    ${o.caption === false ? "" : `<div class="figcap" style="padding:0;margin-top:3mm;justify-content:center"><span><b>Fig ${ctx.chapterNo}.${ctx.figN}</b> · ${esc(o.caption || "")}</span></div>`}</div>`;
}

/* ---------- blocks ---------- */
function steps(list, opts = {}) {
  return `<div class="steps">${list.map((s, i) => {
    const t = typeof s === "string" ? { t: s } : s;
    const k = t.m != null ? `<span class="k m">${esc(t.m)}</span>` : `<span class="k">${String(t.n || i + 1).padStart(2, "0")}</span>`;
    return `<div class="st">${k}<span>${t.t}${t.sub ? `<span class="sub">${t.sub}</span>` : ""}</span></div>`;
  }).join("")}</div>`;
}
const card = (kind, title, html) => `<div class="card ${kind}"><h4>${esc(title)}</h4>${html.startsWith("<") ? html : `<p>${html}</p>`}</div>`;
const fields = (rows, opts = {}) => `<table class="ft${opts.wide ? " wide" : ""}"><tr>${(opts.head || ["Field", "What to enter"]).map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i === 0 && /\*$/.test(c) ? ' class="req"' : ""}>${i === 0 ? String(c).replace(/\s*\*$/, "") : c}</td>`).join("")}</tr>`).join("")}</table>`;
const dots = (items) => `<ul class="dots">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;
const chip = (label, tone = "grey") => `<span class="chip ${tone}">${esc(label)}</span>`;
const ui = (s) => `<span class="ui">${esc(s)}</span>`;

/** Horizontal process chain drawn as SVG. nodes: [{t, s, tone}] tone: blue|violet|green|amber|red|grey */
function chain(nodes, o = {}) {
  const W = 600, n = nodes.length, gap = o.gap || 26, bw = (W - gap * (n - 1)) / n, bh = o.h || 64;
  const col = { blue: "#58a6ff", violet: "#7c8cff", green: "#3ddc97", amber: "#ffb547", red: "#ff3b3f", grey: "#8b91a1" };
  let s = "";
  nodes.forEach((nd, i) => {
    const x = i * (bw + gap), c = col[nd.tone || "violet"];
    s += `<rect x="${x}" y="2" width="${bw}" height="${bh}" rx="7" fill="rgba(21,24,33,.95)" stroke="${c}" stroke-width="1.3"/>`;
    s += `<rect x="${x}" y="2" width="4" height="${bh}" rx="2" fill="${c}"/>`;
    s += `<text x="${x + 12}" y="${nd.s ? 26 : 38}" font-size="12" font-weight="600" fill="#fff" font-family="Chakra Petch">${esc(nd.t)}</text>`;
    if (nd.s) String(nd.s).split("\n").forEach((ln, j) => { s += `<text x="${x + 12}" y="${43 + j * 12}" font-size="9" fill="#a9aebd">${esc(ln)}</text>`; });
    if (i < n - 1) { const ax = x + bw + 4, ay = 2 + bh / 2; s += `<line x1="${ax}" y1="${ay}" x2="${ax + gap - 10}" y2="${ay}" stroke="#58a6ff" stroke-width="1.4"/><path d="M${ax + gap - 10} ${ay - 4} L${ax + gap - 4} ${ay} L${ax + gap - 10} ${ay + 4} Z" fill="#58a6ff"/>`; }
  });
  return `<div class="diagram"${o.style ? ` style="${o.style}"` : ""}>${o.title ? `<h4>${esc(o.title)}</h4>` : ""}<svg viewBox="0 0 ${W} ${bh + 4}">${s}</svg>${o.note ? `<p style="font-size:8pt;color:var(--muted);margin-top:2.4mm">${o.note}</p>` : ""}</div>`;
}

/* ---------- opener art (SVG line work in the telemetry style) ---------- */
const ART = {
  truck() {
    const ink = "#cfd5ea", sig = "#58a6ff";
    const wheel = (x) => `<circle cx="${x}" cy="252" r="27" fill="#0e1014" stroke="${ink}" stroke-width="1.6"/><circle cx="${x}" cy="252" r="15" fill="none" stroke="${ink}" stroke-width=".9" opacity=".7"/><circle cx="${x}" cy="252" r="4" fill="${ink}"/>`;
    let s = `<defs><filter id="gl"><feGaussianBlur stdDeviation="2.4" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
    s += `<g filter="url(#gl)">`;
    s += `<line x1="0" y1="279" x2="700" y2="279" stroke="#3a4050" stroke-width="1"/>`;
    s += `<rect x="196" y="58" width="486" height="160" fill="rgba(124,140,255,.05)" stroke="${ink}" stroke-width="1.5"/>`;
    for (let x = 236; x < 682; x += 40) s += `<line x1="${x}" y1="58" x2="${x}" y2="218" stroke="#2f3546" stroke-width=".8"/>`;
    s += `<rect x="196" y="218" width="486" height="10" fill="none" stroke="${ink}" stroke-width="1.1"/><rect x="330" y="228" width="8" height="40" fill="none" stroke="${ink}"/>`;
    s += `<rect x="40" y="214" width="196" height="14" fill="none" stroke="${ink}" stroke-width="1.3"/>`;
    s += `<path d="M44 214 L44 92 Q46 70 64 64 L170 60 Q182 60 182 74 L182 214 Z" fill="rgba(88,166,255,.06)" stroke="${ink}" stroke-width="1.7"/>`;
    s += `<path d="M52 136 L56 92 Q58 80 70 77 L124 75 L124 136 Z" fill="rgba(124,140,255,.12)" stroke="${ink}" stroke-width="1.1"/>`;
    s += `<line x1="130" y1="74" x2="130" y2="206" stroke="${ink}" stroke-width=".9"/><rect x="30" y="196" width="26" height="22" rx="2" fill="none" stroke="${ink}" stroke-width="1.3"/>`;
    s += wheel(96) + wheel(212) + wheel(560) + wheel(616) + wheel(668) + `</g>`;
    const pts = [[112, 128, "GPS"], [104, 98, "SIM"], [84, 84, "DASHCAM"], [70, 108, "AI CAM"], [212, 232, "WEIGHT"], [616, 232, "PWAS"]];
    pts.forEach(([x, y, l], i) => {
      s += `<circle cx="${x}" cy="${y}" r="9" fill="none" stroke="${sig}" stroke-width="1" opacity=".5"/><circle cx="${x}" cy="${y}" r="3.4" fill="${sig}"/>`;
      const lx = i < 4 ? 250 + i * 0 : x + 30, ly = i < 4 ? 16 + i * 0 : 300;
      void lx; void ly;
    });
    // labels
    const lab = [[84, 84, 300, 72, "DASHCAM"], [104, 98, 300, 92, "SIM CARD"], [70, 108, 300, 112, "AI CAMERA"], [112, 128, 300, 132, "GPS UNIT"]];
    lab.forEach(([x, y, lx, ly, t]) => { s += `<polyline points="${x},${y} ${150},${ly} ${lx - 6},${ly}" fill="none" stroke="${sig}" stroke-width=".8" opacity=".85"/><text x="${lx}" y="${ly + 3.5}" font-size="10" font-family="JetBrains Mono" fill="#fff">${t}</text>`; });
    s += `<polyline points="212,232 250,300 300,300" fill="none" stroke="${sig}" stroke-width=".8"/><text x="306" y="303.5" font-size="10" font-family="JetBrains Mono" fill="#fff">WEIGHT SENSOR</text>`;
    s += `<polyline points="616,232 600,300 560,300" fill="none" stroke="${sig}" stroke-width=".8"/><text x="476" y="303.5" font-size="10" font-family="JetBrains Mono" fill="#fff">PWAS</text>`;
    return `<svg viewBox="0 0 700 320" style="width:100%;height:100%">${s}</svg>`;
  },
  route(seed = 3) {
    const r = rng(seed * 31 + 7); let s = `<defs><filter id="g2"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
    for (let i = 0; i < 26; i++) { const y = 20 + i * 22 + r() * 8; s += `<path d="M0 ${y} C 180 ${y + (r() - .5) * 60}, 420 ${y + (r() - .5) * 60}, 700 ${y + (r() - .5) * 30}" fill="none" stroke="#1f2533" stroke-width="1"/>`; }
    for (let i = 0; i < 16; i++) { const x = 20 + i * 44 + r() * 10; s += `<path d="M${x} 0 C ${x + (r() - .5) * 50} 200, ${x + (r() - .5) * 50} 400, ${x + (r() - .5) * 30} 600" fill="none" stroke="#1a1f2b" stroke-width="1"/>`; }
    const P = [[70, 470], [170, 380], [240, 400], [330, 300], [420, 320], [500, 210], [610, 140]];
    s += `<g filter="url(#g2)"><polyline points="${P.map((p) => p.join(",")).join(" ")}" fill="none" stroke="#7c8cff" stroke-width="3" stroke-linejoin="round"/></g>`;
    P.forEach(([x, y], i) => { s += `<circle cx="${x}" cy="${y}" r="${i === P.length - 1 ? 7 : 4}" fill="${i === P.length - 1 ? "#ff3b3f" : "#58a6ff"}"/>`; });
    const [ex, ey] = P[P.length - 1]; for (let k = 1; k <= 3; k++) s += `<circle cx="${ex}" cy="${ey}" r="${k * 18}" fill="none" stroke="#ff3b3f" stroke-width="1" opacity="${0.6 - k * 0.15}"/>`;
    return `<svg viewBox="0 0 700 600" preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%">${s}</svg>`;
  },
  sim() {
    let s = `<defs><filter id="g3"><feGaussianBlur stdDeviation="2.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
    for (let i = 0; i < 60; i++) s += `<line x1="0" y1="${i * 10}" x2="700" y2="${i * 10}" stroke="#141822" stroke-width="1"/>`;
    s += `<g filter="url(#g3)" transform="translate(190 90) rotate(-8)"><path d="M0 0 H250 L320 70 V400 H0 Z" fill="rgba(124,140,255,.07)" stroke="#cfd5ea" stroke-width="2"/>`;
    s += `<rect x="60" y="130" width="200" height="150" rx="14" fill="rgba(88,166,255,.10)" stroke="#58a6ff" stroke-width="2"/>`;
    s += `<path d="M60 180 H130 V130 M260 180 H190 V130 M60 230 H130 V280 M260 230 H190 V280 M130 180 H190 V230 H130 Z" fill="none" stroke="#58a6ff" stroke-width="1.6"/></g>`;
    for (let i = 0; i < 7; i++) s += `<text x="520" y="${120 + i * 26}" font-size="12" font-family="JetBrains Mono" fill="${i === 3 ? "#ff3b3f" : "#5d6372"}">${["ICCID 8900 0000 •••• 0412", "MSISDN 9668 •••• 1173", "PROFILE M2M", "STATUS ACTIVE", "CATEGORY GPS", "PROVIDER OK", "DATA 214 MB / WK"][i]}</text>`;
    return `<svg viewBox="0 0 700 600" preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%">${s}</svg>`;
  },
  flow() {
    let s = `<defs><filter id="g4"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
    for (let i = 0; i < 40; i++) s += `<line x1="${i * 18}" y1="0" x2="${i * 18}" y2="600" stroke="#131720"/>`;
    const N = [[110, 300, "SUBMITTED"], [300, 180, "REVIEW"], [300, 420, "PHOTOS"], [500, 300, "DECISION"], [640, 300, ""]];
    s += `<g filter="url(#g4)" fill="none" stroke-width="2"><path d="M110 300 C 200 300, 220 180, 300 180" stroke="#7c8cff"/><path d="M110 300 C 200 300, 220 420, 300 420" stroke="#7c8cff"/><path d="M300 180 C 400 180, 420 300, 500 300" stroke="#58a6ff"/><path d="M300 420 C 400 420, 420 300, 500 300" stroke="#58a6ff"/><path d="M500 300 H640" stroke="#3ddc97"/></g>`;
    N.slice(0, 4).forEach(([x, y, t]) => { s += `<circle cx="${x}" cy="${y}" r="26" fill="#0e1014" stroke="#cfd5ea" stroke-width="1.6"/><circle cx="${x}" cy="${y}" r="5" fill="#58a6ff"/><text x="${x}" y="${y + 48}" text-anchor="middle" font-size="12" font-family="JetBrains Mono" fill="#fff">${t}</text>`; });
    s += `<path d="M640 286 L664 300 L640 314 Z" fill="#3ddc97"/>`;
    return `<svg viewBox="0 0 700 600" preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%">${s}</svg>`;
  },
  radar() {
    let s = `<defs><radialGradient id="rg" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="rgba(88,166,255,.35)"/><stop offset="1" stop-color="rgba(88,166,255,0)"/></radialGradient></defs>`;
    const cx = 350, cy = 300;
    for (let k = 1; k <= 6; k++) s += `<circle cx="${cx}" cy="${cy}" r="${k * 46}" fill="none" stroke="#232a3a" stroke-width="1"/>`;
    s += `<line x1="${cx - 290}" y1="${cy}" x2="${cx + 290}" y2="${cy}" stroke="#232a3a"/><line x1="${cx}" y1="${cy - 290}" x2="${cx}" y2="${cy + 290}" stroke="#232a3a"/>`;
    s += `<path d="M${cx} ${cy} L${cx + 270} ${cy - 110} A 292 292 0 0 0 ${cx + 200} ${cy - 210} Z" fill="url(#rg)"/>`;
    const r = rng(11); for (let i = 0; i < 26; i++) { const a = r() * 6.28, d = 40 + r() * 230; const off = i % 7 === 0; s += `<circle cx="${cx + Math.cos(a) * d}" cy="${cy + Math.sin(a) * d}" r="${off ? 5 : 3}" fill="${off ? "#ff3b3f" : "#58a6ff"}" opacity="${off ? 1 : .8}"/>`; }
    return `<svg viewBox="0 0 700 600" preserveAspectRatio="xMidYMid slice" style="width:100%;height:100%">${s}</svg>`;
  },
};

/* ---------- pages ---------- */
function cover(def) {
  const c = def.cover;
  return `<section class="page" id="cover">
  <div class="mast"><h1>4S-OMS</h1><div class="issue"><b>${esc(c.issueTitle)}</b>${esc(c.issueLine)}<br>December 2026</div></div>
  <div class="tag">Bin Quraya Operations &amp; Maintenance System</div>
  <img class="cover-logo" src="assets/img/binquraya-dark.jpg" alt="Bin Quraya">
  <div class="story"><div><h2>${c.headline || "Every installation, tracked end to end."}</h2><p class="dek">${c.dek}</p></div>
    <ul class="lines">${c.lines.map(([t, d]) => `<li><b>${esc(t)}</b>${esc(d)}</li>`).join("")}</ul></div>
</section>`;
}

function frameBits(ctx, page, pno) {
  const head = `<div class="osd-head"><span><span class="ch">${esc(page.chTag || ctx.chTag || "")}</span>${page.crumb || ctx.crumb ? " · " + esc(page.crumb || ctx.crumb) : ""}</span><span class="right"><span>${esc(ctx.def.osdName)}</span><span class="rec">REC</span></span></div>`;
  const foot = `<div class="osd-foot"><span>4S-OMS · ${esc(ctx.def.footName)}</span>${wave(pno, 600, 20, true)}<span class="pg">${String(pno).padStart(2, "0")}</span></div>`;
  return `<span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>${head}${foot}`;
}

function opener(ctx, ch, pno, entries) {
  const vis = ch.art ? `<div class="art">${ART[ch.art](ch.no)}</div>` : `<div class="bgimg" style="background-image:url('assets/img/depot-technician.jpg');background-position:${ch.pos || "30% 40%"};background-size:${ch.zoom || "cover"}"></div>`;
  const list = entries.slice(0, 9).map((e) => `<div><span>${esc(e.t)}</span><span>${String(e.p).padStart(2, "0")}</span></div>`).join("");
  return `<section class="page opener">${vis}
  <div class="feed"><span class="br tl"></span><span class="br tr"></span><span class="br bl"></span><span class="br bR"></span>
    <div class="osd" style="left:4mm;top:4mm"><span class="rec">REC</span><span>CH${String(ch.no).padStart(2, "0")} · ${esc(ch.osd || ch.title)}</span></div>
    <div class="osd" style="right:4mm;top:4mm"><span>${esc(ctx.def.osdName)}</span><span>GPS FIX 3D</span></div>
    <div class="osd" style="left:4mm;bottom:4mm"><span>2026-12-06 · 4S-OMS</span></div>
    <div class="osd" style="right:4mm;bottom:4mm"><span>CHAPTER ${ch.no} OF ${ctx.chapterCount}</span></div></div>
  <div class="num">${String(ch.no).padStart(2, "0")}</div>
  <div class="ttl"><div class="k">Chapter ${ch.no}</div><h1>${esc(ch.title)}</h1><p>${ch.intro}</p></div>
  ${list ? `<div class="inch"><h4>In this chapter</h4>${list}</div>` : ""}
  <div class="osd-foot" style="z-index:3"><span>4S-OMS · ${esc(ctx.def.footName)}</span>${wave(pno, 600, 20, true)}<span class="pg">${String(pno).padStart(2, "0")}</span></div>
</section>`;
}

function content(ctx, page, pno) {
  const head = `${page.kicker ? `<div class="kicker">${esc(page.kicker)}</div>` : ""}${page.title ? `<h2 class="t">${esc(page.title)}</h2>` : ""}${page.lede ? `<p class="lede">${page.lede}</p>` : ""}`;
  const html = (typeof page.body === "function" ? page.body(ctx) : page.body) || "";
  return `<section class="page${page.cls ? " " + page.cls : ""}" data-p="${pno}">${frameBits(ctx, page, pno)}<div class="body">${head}${html}</div></section>`;
}

function tocPages(ctx, chapters) {
  const rows = [];
  for (const ch of chapters) { rows.push(`<div class="ch"><span class="n">${String(ch.no).padStart(2, "0")}</span><span class="t">${esc(ch.title)}</span><span class="p">${String(ch.page).padStart(2, "0")}</span></div>`); for (const e of ch.entries) rows.push(`<div class="sec"><span></span><span class="t">${esc(e.t)}</span><span class="p">${String(e.p).padStart(2, "0")}</span></div>`); }
  return rows;
}

/** Mark keys recorded for a screenshot (lets a page adapt when a control is not on screen). */
function marksOf(ctx, id) { try { return Object.keys(JSON.parse(fs.readFileSync(path.join(ctx.shotsDir, id + ".json"), "utf8")).marks || {}); } catch (e) { return []; } }
module.exports = { marksOf, esc, FONTS, wave, figure, phone, steps, card, fields, dots, chip, ui, chain, ART, cover, opener, content, tocPages, frameBits };
