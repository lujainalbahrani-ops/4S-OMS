"use strict";
/* Explores the LOCAL app as one role and records exactly what that role's interface shows.
   Usage: node user-manual/tools/survey-local.js <role> [base]
   Writes user-manual/research/survey/<role>.json and <role>/<page>.png (dark mode, viewport 1440x900 @1x). */
const fs = require("fs");
const path = require("path");
const { chromium } = require("@playwright/test");

const ACCOUNTS = "C:\\Users\\LUJAIN~1\\AppData\\Local\\Temp\\claude\\s\\089800169916\\scratchpad\\manual-accounts.json";
const role = process.argv[2];
const base = process.argv[3] || "http://127.0.0.1:3299";
const out = path.resolve(__dirname, "..", "research", "survey");
fs.mkdirSync(path.join(out, role), { recursive: true });

(async () => {
  const acc = JSON.parse(fs.readFileSync(ACCOUNTS, "utf8"));
  const a = (acc.accounts || acc).find((x) => x.role === role);
  const browser = await chromium.launch({ channel: "msedge" });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  await context.addInitScript(() => { try { localStorage.setItem("its-theme", "dark"); } catch (e) { /* ignore */ } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message || e)));
  page.on("response", (r) => { if (r.status() >= 400 && /\/api\//.test(r.url())) errors.push(`${r.status()} ${r.request().method()} ${r.url().replace(base, "")}`); });
  await page.goto(base + "/admin/login.html");
  await page.fill("input[name=email]", a.email);
  await page.fill("input[name=password]", a.password);
  await Promise.all([page.waitForURL((u) => !/login/.test(u.pathname), { timeout: 20000 }), page.click("[data-login-form] button[type=submit]")]);
  await page.waitForFunction(() => document.documentElement.hasAttribute("data-app-ready"), null, { timeout: 20000 });
  const landing = page.url().replace(base, "");
  const nav = await page.$$eval("a.nav__item[data-nav-id]", (els) => els.filter((e) => e.offsetParent !== null).map((e) => ({ id: e.dataset.navId, label: e.textContent.replace(/\s+/g, " ").trim(), href: e.getAttribute("href") })));
  const userMenu = await page.evaluate(() => { const b = document.querySelector(".usermenu__button, [data-usermenu]"); return b ? b.textContent.replace(/\s+/g, " ").trim() : null; });
  const pages = [];
  for (const n of nav) {
    if (!n.href || n.href.startsWith("#")) continue;
    await page.goto(base + n.href);
    await page.waitForFunction(() => document.documentElement.hasAttribute("data-app-ready"), null, { timeout: 20000 }).catch(() => {});
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(800);
    const info = await page.evaluate(() => {
      const vis = (e) => e && e.offsetParent !== null && getComputedStyle(e).visibility !== "hidden";
      const txt = (e) => e.textContent.replace(/\s+/g, " ").trim();
      const main = document.querySelector("main, .content") || document.body;
      return {
        theme: document.documentElement.getAttribute("data-theme"),
        h1: [...main.querySelectorAll("h1")].filter(vis).map(txt),
        lead: [...main.querySelectorAll(".page-head p, .page__lead, header p")].filter(vis).map(txt).slice(0, 3),
        buttons: [...new Set([...main.querySelectorAll("button, a.btn, [role=button]")].filter(vis).map(txt).filter((t) => t && t.length < 60))],
        tabs: [...main.querySelectorAll("[role=tab]")].filter(vis).map(txt),
        headers: [...main.querySelectorAll("table")].filter(vis).map((t) => [...t.querySelectorAll("thead th")].map(txt)),
        inputs: [...main.querySelectorAll("input, select, textarea")].filter(vis).map((i) => ({ tag: i.tagName.toLowerCase(), type: i.type, name: i.name, placeholder: i.placeholder || null, aria: i.getAttribute("aria-label"), options: i.tagName === "SELECT" ? [...i.options].map((o) => o.text).slice(0, 25) : undefined })),
        headings: [...main.querySelectorAll("h2, h3")].filter(vis).map(txt).slice(0, 30),
        denied: /do not have permission/i.test(main.textContent),
        rows: [...main.querySelectorAll("tbody tr")].filter(vis).length,
      };
    });
    await page.screenshot({ path: path.join(out, role, `${n.id}.png`), fullPage: false });
    pages.push({ ...n, ...info });
  }
  fs.writeFileSync(path.join(out, `${role}.json`), JSON.stringify({ role, email: a.email, landing, userMenu, nav, pages, errors }, null, 1));
  console.log(`${role}: landing ${landing}; ${nav.length} nav items; errors ${errors.length}`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
