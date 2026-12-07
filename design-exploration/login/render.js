"use strict";
/* Renders the login mock-up on the real local login page (no sign-in, nothing saved in the app).
   Usage: node render.js <baseUrl> [photo numbers, e.g. 1,2,3]  ->  design-exploration/images/LOGIN-photo-<n>.png */
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const [base, list = "1,2,3"] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || "msedge" });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true })).newPage();
  await page.route("**/login-photo/**", (r) => r.fulfill({ path: path.join(__dirname, "photos", (process.env.PHOTO_PREFIX || "") + path.basename(new URL(r.request().url()).pathname)), contentType: "image/png" }));
  await page.route("**/login-logo/**", (r) => r.fulfill({ path: path.join(__dirname, "logos", path.basename(new URL(r.request().url()).pathname)) }));
  await page.route("**/login-art/**", (r) => r.fulfill({ path: path.join(__dirname, path.basename(new URL(r.request().url()).pathname)), contentType: "image/svg+xml" }));
  for (const n of list.split(",")) {
    await page.goto(base + "/admin/login.html", { waitUntil: "networkidle" });
    await page.addStyleTag({ content: fs.readFileSync(path.join(__dirname, "login.css"), "utf8") + `\n:root { --login-photo: url("/login-photo/photo-${n}.png"); --login-overlay: url("/login-art/overlay-${n}.svg"); --login-pos: ${n === "2" ? "100% center" : "center"}; }` });
    // Mock-up only: the company logo and the R&D credit (the real page would get these in its HTML).
    await page.evaluate(() => {
      const auth = document.querySelector(".auth");
      const logo = Object.assign(document.createElement("img"), { className: "auth__company", src: "/login-logo/binquraya-dark.jpg", alt: "Bin Quraya" });
      const credit = document.createElement("div"); credit.className = "auth__credit";
      credit.innerHTML = '<img src="/login-logo/rnd.png" alt="R&amp;D"><div><strong>Developed by R&amp;D Team</strong><span>Bin Quraya Research &amp; Development</span></div>';
      auth.prepend(logo); auth.append(credit);
    });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.resolve(__dirname, "..", "images", `LOGIN-${process.env.OUT_PREFIX || "photo"}-${n}.png`) });
    console.log("saved", n);
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
