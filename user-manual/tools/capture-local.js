"use strict";
/* Dark-mode screenshots of the LOCAL 4S-OMS app (fictional dataset in schema its_manual; see tools/manual-env).
   Usage: node user-manual/tools/capture-local.js <plan.json> [--only id1,id2]
   plan: { role, base, outDir, device: "desktop"|"phone", viewport:{width,height}, shots:[ {
       id, url, steps:[{click|fill|select|press|hover|wait|waitFor|eval|scroll, value}],
       clip: "selector" | {x,y,width,height} | null, pad: px, fullPage: bool,
       marks: { key: "selector" | {sel, pad, nth} }, waitMs } ] }
   Every shot is refused unless <html data-theme="dark"> (the technician form, which has no dark theme, is exempt and noted). */
const fs = require("fs");
const path = require("path");
const { chromium, devices } = require("@playwright/test");

const ACCOUNTS = "C:\\Users\\LUJAIN~1\\AppData\\Local\\Temp\\claude\\s\\089800169916\\scratchpad\\manual-accounts.json";
const planFile = path.resolve(process.argv[2]);
const plan = JSON.parse(fs.readFileSync(planFile, "utf8").replace(/^\uFEFF/, ""));
const onlyIdx = process.argv.indexOf("--only");
const only = onlyIdx > -1 ? new Set(process.argv[onlyIdx + 1].split(",")) : null;
const base = plan.base || "http://127.0.0.1:3299";
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new Error("local hosts only");
const outDir = path.resolve(path.dirname(planFile), plan.outDir);
fs.mkdirSync(outDir, { recursive: true });

async function ready(page, ms) {
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(() => document.documentElement.hasAttribute("data-app-ready") || location.pathname.startsWith("/t/") || /login/.test(location.pathname), null, { timeout: 20000 }).catch(() => {});
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(ms || 700);
}

async function runStep(page, s) {
  if (s.click) await page.locator(s.click).first().click(s.force ? { force: true } : {});
  else if (s.fill) await page.locator(s.fill).first().fill(String(s.value));
  else if (s.type) await page.locator(s.type).first().pressSequentially(String(s.value), { delay: 40 });
  else if (s.select) await page.locator(s.select).first().selectOption(s.value);
  else if (s.check) await page.locator(s.check).first().check();
  else if (s.press) await page.keyboard.press(s.press);
  else if (s.hover) await page.locator(s.hover).first().hover();
  else if (s.waitFor) await page.locator(s.waitFor).first().waitFor({ state: s.state || "visible", timeout: 15000 });
  else if (s.eval) await page.evaluate(s.eval);
  else if (s.scroll) await page.locator(s.scroll).first().scrollIntoViewIfNeeded();
  else if (s.upload) await page.locator(s.upload).first().setInputFiles(s.files);
  else if (s.offline !== undefined) await page.context().setOffline(Boolean(s.offline));
  else if (s.scrollTop !== undefined) await page.evaluate((y) => window.scrollTo(0, y), s.scrollTop);
  if (s.wait !== undefined) await page.waitForTimeout(s.wait);
  else await page.waitForTimeout(350);
}

async function rectOf(page, spec) {
  const sel = typeof spec === "string" ? spec : spec.sel;
  const pad = typeof spec === "object" && spec.pad != null ? spec.pad : 3;
  const nth = typeof spec === "object" && spec.nth != null ? spec.nth : 0;
  const loc = page.locator(sel);
  const n = await loc.count();
  if (!n) return null;
  if (typeof spec === "object" && spec.union) {
    let r = null;
    for (let i = 0; i < n; i++) { const b = await loc.nth(i).boundingBox(); if (!b || !b.width) continue; r = r ? { x: Math.min(r.x, b.x), y: Math.min(r.y, b.y), x2: Math.max(r.x2, b.x + b.width), y2: Math.max(r.y2, b.y + b.height) } : { x: b.x, y: b.y, x2: b.x + b.width, y2: b.y + b.height }; }
    return r && { x: r.x - pad, y: r.y - pad, width: r.x2 - r.x + 2 * pad, height: r.y2 - r.y + 2 * pad };
  }
  const b = await loc.nth(nth).boundingBox();
  return b && { x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad, height: b.height + 2 * pad };
}

(async () => {
  const acc = JSON.parse(fs.readFileSync(ACCOUNTS, "utf8"));
  const browser = await chromium.launch({ channel: "msedge" });
  const phone = plan.device === "phone";
  const ctxOpts = phone ? { ...devices["Pixel 7"], deviceScaleFactor: 3 } : { viewport: plan.viewport || { width: 1440, height: 900 }, deviceScaleFactor: 2 };
  const context = await browser.newContext({ ...ctxOpts, colorScheme: "dark", locale: "en-GB", timezoneId: "Asia/Riyadh" });
  await context.addInitScript(() => { try { localStorage.setItem("its-theme", "dark"); } catch (e) { /* ignore */ } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message || e)));
  page.on("response", (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });

  const report = [];
  const shoot = async (s) => {
    if (only && !only.has(s.id)) return;
    try {
      let url = s.url;
      if (phone && url && url.includes("{KEY}")) url = url.replace("{KEY}", (acc.technician && acc.technician.key) || acc.technicianKey || "");
      if (!phone) await page.setViewportSize({ width: (plan.viewport || {}).width || 1440, height: s.vh || (plan.viewport || {}).height || 900 });
      if (url) { await page.goto(base + url); if (phone) await page.reload(); await ready(page, s.waitMs); }
      for (const st of s.steps || []) await runStep(page, st);
      if (s.settle !== false) await page.waitForTimeout(s.settleMs || 450);
      const theme = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
      if (!phone && theme !== "dark") throw new Error(`theme is "${theme}", not dark - refused`);
      let clip = null;
      if (typeof s.clip === "string" || (s.clip && s.clip.sel)) { const cs = typeof s.clip === "string" ? s.clip : s.clip.sel; clip = await rectOf(page, { sel: cs, pad: s.pad != null ? s.pad : 0, union: Boolean(s.clipUnion) }); if (!clip) throw new Error("clip not found " + cs); }
      else if (s.clip) clip = s.clip;
      const vp = page.viewportSize();
      if (s.fullPage) { const h = await page.evaluate(() => document.documentElement.scrollHeight); clip = { x: 0, y: 0, width: vp.width, height: h }; }
      if (!clip) clip = { x: 0, y: 0, width: vp.width, height: vp.height };
      clip = { x: Math.max(0, Math.round(clip.x)), y: Math.max(0, Math.round(clip.y)), width: Math.round(clip.width), height: Math.round(clip.height) };
      const marks = {};
      for (const [k, spec] of Object.entries(s.marks || {})) {
        const r = await rectOf(page, spec);
        if (!r) { report.push({ id: s.id, warn: `mark ${k} not found` }); continue; }
        marks[k] = { x: (r.x - clip.x) / clip.width, y: (r.y - clip.y) / clip.height, w: r.width / clip.width, h: r.height / clip.height };
      }
      const file = path.join(outDir, s.id + ".png");
      await page.screenshot({ path: file, clip, fullPage: Boolean(s.fullPage), animations: "disabled" });
      fs.writeFileSync(path.join(outDir, s.id + ".json"), JSON.stringify({ id: s.id, role: plan.role || "technician", url: s.url, theme: theme || "light (the technician form has no dark theme)", w: clip.width, h: clip.height, marks }, null, 1));
      report.push({ id: s.id, ok: true, marks: Object.keys(marks).length });
    } catch (e) {
      report.push({ id: s.id, error: String(e.message || e).split("\n")[0] });
    }
    if (s.after) for (const st of s.after) await runStep(page, st).catch(() => {});
  };
  for (const s of plan.preShots || []) await shoot(s);
  if (!phone) {
    const a = (acc.accounts || acc).find ? (acc.accounts || acc).find((x) => x.role === plan.role || x.email === plan.email) : null;
    if (!a) throw new Error("no account for role " + plan.role);
    await page.goto(base + "/admin/login.html");
    await page.fill("input[name=email]", a.email);
    await page.fill("input[name=password]", a.password);
    await Promise.all([page.waitForURL((u) => !/login/.test(u.pathname), { timeout: 20000 }), page.click("[data-login-form] button[type=submit]")]);
    await ready(page);
  }
  for (const s of plan.shots) await shoot(s);
  fs.writeFileSync(path.join(outDir, "_capture-report.json"), JSON.stringify({ errors, report }, null, 1));
  console.log(report.map((r) => `${r.id}: ${r.ok ? "ok (" + r.marks + " marks)" : r.error || r.warn}`).join("\n"));
  if (errors.length) console.log("PAGE ERRORS:\n" + errors.slice(0, 15).join("\n"));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
