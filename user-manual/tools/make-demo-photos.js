"use strict";
/* Draws three fictional "field photos" (no real device, SIM or vehicle) used when the technician-form
   screenshots need photos attached:  node user-manual/tools/make-demo-photos.js  -> user-manual/assets/demo-photos/ */
const fs = require("fs");
const path = require("path");
const { chromium } = require("@playwright/test");
const OUT = path.resolve(__dirname, "..", "assets", "demo-photos");
fs.mkdirSync(OUT, { recursive: true });
const tiles = {
  "gps-unit": `<div style="width:900px;height:700px;background:radial-gradient(circle at 30% 30%,#4b5563,#111827);display:grid;place-items:center">
     <div style="width:520px;height:300px;border-radius:26px;background:linear-gradient(160deg,#1f2937,#0b0f14);box-shadow:0 30px 60px #0009;display:grid;place-items:center">
     <div style="background:#f3f4f6;color:#111;padding:18px 26px;border-radius:8px;font:600 24px monospace;line-height:1.5">GPS TRACKER · DEMO<br>IMEI 350000000000001<br>S/N DEMO-0001</div></div></div>`,
  "sim-card": `<div style="width:900px;height:700px;background:linear-gradient(135deg,#94a3b8,#475569);display:grid;place-items:center">
     <div style="width:560px;height:350px;border-radius:22px;background:#f8fafc;box-shadow:0 30px 60px #0007;position:relative;font:600 26px monospace;color:#0f172a">
     <div style="position:absolute;left:46px;top:60px;width:120px;height:90px;border-radius:14px;background:linear-gradient(135deg,#fcd34d,#b45309)"></div>
     <div style="position:absolute;left:46px;bottom:56px">ICCID 8996600000000000001<br>M2M · DEMO</div></div></div>`,
  fitted: `<div style="width:900px;height:700px;background:linear-gradient(180deg,#1e293b,#0f172a);position:relative;overflow:hidden">
     <div style="position:absolute;left:0;right:0;bottom:0;height:260px;background:#334155"></div>
     <div style="position:absolute;left:250px;top:230px;width:400px;height:200px;border-radius:18px;background:#0b1220;border:6px solid #64748b"></div>
     <div style="position:absolute;left:390px;top:300px;width:120px;height:60px;border-radius:10px;background:#22c55e;box-shadow:0 0 30px #22c55e"></div>
     <div style="position:absolute;left:40px;top:40px;color:#cbd5e1;font:600 28px Arial">Cab · behind dashboard (demo)</div></div>`,
};
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  const p = await b.newPage({ viewport: { width: 900, height: 700 } });
  for (const [n, html] of Object.entries(tiles)) {
    await p.setContent(`<body style="margin:0">${html}</body>`);
    await p.screenshot({ path: path.join(OUT, `${n}.jpg`), type: "jpeg", quality: 85 });
  }
  await b.close();
  console.log("demo photos ->", OUT);
})();
