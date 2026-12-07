#!/usr/bin/env node
"use strict";
/* Renders the background options on the real local app (fictional preview data), without changing
   any app file: the illustrations and their CSS are injected into the page for the screenshot only.
   Usage: node render.js <baseUrl> <email> <passwordFile> [options] [pages]
   Output: design-exploration/images/BG-<option>-<page>.png */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");

const [base, email, pwFile, optArg = "A,B,C", pageArg = "home,assets,devices-dashcam,operations,sims"] = process.argv.slice(2);
const OUT = path.resolve(__dirname, "..", "images");
const PAGES = {
  home: "/admin/index.html",
  dashboard: "/admin/dashboard.html",
  assets: "/admin/assets.html",
  devices: "/admin/devices.html",
  "devices-dashcam": "/admin/devices.html",
  sims: "/admin/sims.html",
  consumption: "/admin/consumption.html",
  operations: "/admin/operations.html",
  approvals: "/admin/approvals.html",
  integrations: "/admin/integrations.html",
  audit: "/admin/audit.html",
  drivers: "/admin/drivers.html",
  users: "/admin/users.html",
};

(async () => {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true, reducedMotion: "no-preference" });
  const res = await context.request.post(base + "/api/auth/login", { data: { email, password: fs.readFileSync(pwFile, "utf8").trim() } });
  if (!res.ok()) throw new Error("sign-in failed: " + res.status());
  const page = await context.newPage();
  await page.route("**/bg-art/**", (route) => {
    const rel = new URL(route.request().url()).pathname.replace(/^\/bg-art\//, "");
    route.fulfill({ path: path.join(__dirname, "out", rel), contentType: "image/svg+xml" });
  });
  for (const opt of optArg.split(",")) {
    for (const name of pageArg.split(",")) {
      await page.goto(base + PAGES[name], { waitUntil: "networkidle" });
      await page.addStyleTag({ path: path.join(__dirname, "out", opt, "backgrounds.css") });
      if (name === "devices-dashcam") await page.click('.tabs__tab[data-type="dashcam"]');
      await page.waitForTimeout(900);
      await page.screenshot({ path: path.join(OUT, `BG-${opt}-${name}.png`), fullPage: name === "home" });
      console.log("saved", opt, name);
    }
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
