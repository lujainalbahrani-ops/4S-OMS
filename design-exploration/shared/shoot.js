#!/usr/bin/env node
"use strict";

/**
 * Design exploration: open a concept's three screens in a real browser (headless Microsoft Edge
 * via Playwright, already installed for the e2e tests), report console / page errors and save a
 * screenshot of each screen. Local files only; nothing is fetched from the network.
 *
 *   node design-exploration/shared/shoot.js concept-01 [concept-02 ...]
 *
 * Screens are reached by hash: #dashboard, #assets, #workflow. Screenshots go to
 * design-exploration/<concept>/screenshots/<screen>.png (1440 x 900, plus a full-page copy).
 */
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const { chromium } = require("@playwright/test");

const ROOT = path.resolve(__dirname, "..");
const SCREENS = ["dashboard", "assets", "workflow"];

async function shoot(browser, concept) {
  const file = path.join(ROOT, concept, "index.html");
  if (!fs.existsSync(file)) return { concept, errors: [`${concept}/index.html not found`] };
  const outDir = path.join(ROOT, concept, "screenshots");
  fs.mkdirSync(outDir, { recursive: true });
  const errors = [];
  const external = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on("console", (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("request", (r) => { if (!/^(file|data|blob):/.test(r.url())) external.push(r.url()); });
  for (const s of SCREENS) {
    await page.goto(`${pathToFileURL(file).href}#${s}`);
    await page.evaluate((h) => { if (location.hash !== `#${h}`) location.hash = h; window.dispatchEvent(new HashChangeEvent("hashchange")); }, s);
    await page.waitForTimeout(1600); // let entrance motion settle
    await page.screenshot({ path: path.join(outDir, `${s}.png`) });
    await page.screenshot({ path: path.join(outDir, `${s}-full.png`), fullPage: true });
  }
  await page.close();
  if (external.length) errors.push(`network requests outside local files: ${[...new Set(external)].join(", ")}`);
  return { concept, errors };
}

(async () => {
  const concepts = process.argv.slice(2);
  if (!concepts.length) {
    console.error("Usage: node design-exploration/shared/shoot.js concept-01 [concept-02 ...]");
    process.exit(2);
  }
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
  let bad = 0;
  for (const c of concepts) {
    const r = await shoot(browser, c);
    if (r.errors.length) bad += 1;
    console.log(`${c}: ${r.errors.length ? "PROBLEMS\n  - " + r.errors.join("\n  - ") : "OK (3 screens, no errors)"}`);
  }
  await browser.close();
  process.exitCode = bad ? 1 : 0;
})();
