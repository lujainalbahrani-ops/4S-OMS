#!/usr/bin/env node
"use strict";

/**
 * Render the three style variations as images (local files only, headless Edge via Playwright):
 *   node design-exploration/ui/render-images.js [a b c]
 * Output: design-exploration/images/<variation>-<screen>.png (1440 x 900).
 */
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { chromium } = require("@playwright/test");

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "images");
const NAMES = { a: "A-soft-glass", b: "B-colorful-glass", c: "C-premium-hybrid", c1: "C1-violet-rose", c2: "C2-violet-teal", c3: "C3-violet-blue", o1: "O1-lavender-mist", o2: "O2-violet-bloom", o3: "O3-violet-aqua", o4: "O4-midnight-violet", o5: "O5-velvet", o6: "O6-crimson", o7: "O7-crimson-light", o8: "O8-velvet-light", c3g: "FINAL-violet-blue-glass" };

// An asset with a GPS, a Dashcam and an earlier GPS, so the full profile shows everything.
const RICH = "BQ_SAMPLE.assets.filter(function (a) { return a.gps && a.dashcam && a.dashcam.ai && a.history.length && a.driver; })[0].no";
const SHOTS = [
  { name: "1-dashboard", hash: "dashboard" },
  { name: "2-asset-profile", hash: "assets", act: async (p) => { await p.evaluate(`location.hash = "asset?" + ${RICH}`); await p.waitForTimeout(1300); } },
  { name: "3-approvals", hash: "approvals" },
  { name: "4-assets", hash: "assets" },
  { name: "5-device", hash: "devices", act: async (p) => { await p.click("tbody tr:nth-child(1)"); await p.waitForTimeout(1300); } },
];

(async () => {
  const themes = process.argv.slice(2).length ? process.argv.slice(2) : ["a", "b", "c"];
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
  const problems = [];
  for (const t of themes) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1.5 });
    page.on("pageerror", (e) => problems.push(`${t}: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") problems.push(`${t}: ${m.text()}`); });
    page.on("request", (r) => { if (!/^(file|data|blob):/.test(r.url())) problems.push(`${t}: network ${r.url()}`); });
    const base = pathToFileURL(path.join(__dirname, "render.html")).href + "?theme=" + t;
    for (const s of SHOTS) {
      await page.goto(`${base}#${s.hash}`);
      await page.waitForTimeout(1400);
      if (s.scroll) { await page.evaluate((y) => window.scrollTo(0, y), s.scroll); await page.waitForTimeout(500); }
      if (s.act) await s.act(page);
      await page.screenshot({ path: path.join(OUT, `${NAMES[t]}-${s.name}.png`) });
    }
    await page.close();
    console.log(`${NAMES[t]}: ${SHOTS.length} images`);
  }
  await browser.close();
  if (problems.length) { console.log("PROBLEMS:\n - " + [...new Set(problems)].join("\n - ")); process.exitCode = 1; }
})();
