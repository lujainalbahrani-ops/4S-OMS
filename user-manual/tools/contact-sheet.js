"use strict";
/* QA contact sheet of one capture folder:  node user-manual/tools/contact-sheet.js <folder> [cols]
   -> user-manual/captures/_sheets/<folder>.png  (each tile labelled with its shot id and the marks drawn as boxes) */
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium } = require("@playwright/test");
const folder = process.argv[2];
const cols = Number(process.argv[3] || 4);
const dir = path.resolve(__dirname, "..", "captures", folder);
const out = path.resolve(__dirname, "..", "captures", "_sheets");
fs.mkdirSync(out, { recursive: true });
const ids = fs.readdirSync(dir).filter((f) => f.endsWith(".png")).map((f) => f.slice(0, -4)).sort();
const tiles = ids.map((id) => {
  const m = fs.existsSync(path.join(dir, id + ".json")) ? JSON.parse(fs.readFileSync(path.join(dir, id + ".json"), "utf8")) : { marks: {} };
  const boxes = Object.entries(m.marks || {}).map(([k, r]) => `<i style="left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%"><b>${k}</b></i>`).join("");
  return `<figure><div class="im"><img src="${pathToFileURL(path.join(dir, id + ".png")).href}">${boxes}</div><figcaption>${id} · ${m.w || "?"}×${m.h || "?"}</figcaption></figure>`;
}).join("");
const html = `<html><body style="margin:0;background:#333;font:14px Arial;color:#fff"><div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:10px;padding:10px">${tiles}</div>
<style>figure{margin:0}.im{position:relative}.im img{width:100%;display:block}.im i{position:absolute;outline:2px solid #ff0;box-sizing:border-box}.im i b{position:absolute;top:-16px;left:0;background:#ff0;color:#000;font:bold 11px Arial;padding:0 3px}figcaption{padding:3px 0}</style></body></html>`;
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  const p = await b.newPage({ viewport: { width: 2000, height: 1000 } });
  const tmp = path.join(out, `${folder}.html`);
  fs.writeFileSync(tmp, html);
  await p.goto(pathToFileURL(tmp).href, { waitUntil: "load" });
  await p.screenshot({ path: path.join(out, `${folder}.png`), fullPage: true });
  await b.close();
  fs.unlinkSync(tmp);
  console.log(`${folder}: ${ids.length} shots -> captures/_sheets/${folder}.png`);
})();
