"use strict";
/* Puts four page renders of one option into a 2 x 2 sheet. Usage: node sheet.js <option> <page1,page2,page3,page4> */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const [opt, list] = process.argv.slice(2);
const IMG = path.resolve(__dirname, "..", "images");
(async () => {
  const pages = list.split(",");
  const tiles = pages.map((p) => `<figure><img src="data:image/png;base64,${fs.readFileSync(path.join(IMG, `BG-${opt}-${p}.png`)).toString("base64")}"><figcaption>${p.replace("-", " · ")}</figcaption></figure>`).join("");
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
  const page = await browser.newPage({ viewport: { width: 1460, height: 960 } });
  await page.setContent(`<style>body{margin:0;padding:10px;background:#ecebf3;font:600 15px "Segoe UI";display:grid;grid-template-columns:1fr 1fr;gap:10px}figure{margin:0}img{width:100%;display:block;border-radius:8px;box-shadow:0 2px 10px rgba(40,30,90,.12)}figcaption{padding:6px 4px 0;color:#4c505e;text-transform:capitalize}</style>${tiles}`);
  await page.screenshot({ path: path.join(IMG, `BG-${opt}-sheet.png`), fullPage: true });
  await browser.close();
})();
