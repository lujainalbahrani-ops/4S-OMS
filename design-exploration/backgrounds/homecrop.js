"use strict";
/* Home: the top of the page and its end (where the scene is), stacked. Usage: node homecrop.js <option> */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const opt = process.argv[2];
const IMG = path.resolve(__dirname, "..", "images");
(async () => {
  const src = "data:image/png;base64," + fs.readFileSync(path.join(IMG, `BG-${opt}-home.png`)).toString("base64");
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.setContent(`<style>body{margin:0;background:#ecebf3;font:600 14px "Segoe UI";color:#6b6880}div{width:1440px;overflow:hidden}.t{height:520px}.b{height:470px;position:relative}.b img{position:absolute;bottom:0;left:0}.gap{height:10px;text-align:center;line-height:10px;font-size:0}</style><div class="t"><img src="${src}"></div><div class="gap"></div><div class="b"><img src="${src}"></div>`);
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(IMG, `BG-${opt}-home-compact.png`) });
  await browser.close();
})();
