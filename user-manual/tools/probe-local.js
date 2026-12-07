"use strict";
/* Lists the visible elements carrying data-* attributes (plus dialogs) on a LOCAL page, to choose screenshot marks.
   node user-manual/tools/probe-local.js <role> <url> [stepsJSON] [filterRegex] */
const fs = require("fs");
const { chromium } = require("@playwright/test");
const ACC = "C:\\Users\\Lujain Al-Bahrani\\AppData\\Local\\Temp\\claude\\s\\089800169916\\scratchpad\\manual-accounts.json";
const [role, url, stepsJson, filt] = process.argv.slice(2);
const base = "http://127.0.0.1:3299";
(async () => {
  const acc = JSON.parse(fs.readFileSync(ACC, "utf8"));
  const a = acc.accounts.find((x) => x.role === role);
  const b = await chromium.launch({ channel: "msedge" });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  const p = await ctx.newPage();
  await p.goto(base + "/admin/login.html");
  await p.fill("input[name=email]", a.email);
  await p.fill("input[name=password]", a.password);
  await Promise.all([p.waitForURL((u) => !/login/.test(u.pathname)), p.click("[data-login-form] button[type=submit]")]);
  await p.goto(base + url);
  await p.waitForFunction(() => document.documentElement.hasAttribute("data-app-ready"), null, { timeout: 15000 }).catch(() => {});
  await p.waitForLoadState("networkidle").catch(() => {});
  await p.waitForTimeout(800);
  for (const s of JSON.parse(process.env.PROBE_STEPS || stepsJson || "[]")) {
    if (s.click) await p.locator(s.click).first().click();
    if (s.fill) await p.locator(s.fill).first().fill(s.value);
    await p.waitForTimeout(s.wait || 700);
  }
  if (process.env.PROBE_ROOT) {
    const rows = await p.evaluate(([sel, depth]) => {
      const out = [];
      const walk = (el, d) => {
        for (const c of el.children) {
          const r = c.getBoundingClientRect();
          if (r.width && r.height) {
            const cls = typeof c.className === "string" ? c.className.split(/\s+/).filter(Boolean).slice(0, 3).join(".") : "";
            const attrs = [...c.attributes].filter((x) => x.name.startsWith("data-")).map((x) => x.name + (x.value ? "=" + x.value.slice(0, 18) : "")).join(" ");
            out.push(`${"  ".repeat(d)}${c.tagName.toLowerCase()}${cls ? "." + cls : ""}${attrs ? " [" + attrs + "]" : ""} @${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} "${(c.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40)}"`);
          }
          if (d < depth) walk(c, d + 1);
        }
      };
      const root = document.querySelector(sel);
      if (root) walk(root, 0);
      return out;
    }, [process.env.PROBE_ROOT, Number(process.env.PROBE_DEPTH || 3)]);
    console.log(rows.join("\n"));
    await b.close();
    return;
  }
  const out = await p.evaluate((f) => {
    const re = f ? new RegExp(f, "i") : null;
    const rows = [];
    for (const el of document.querySelectorAll("main *, dialog[open] *, dialog[open], .topbar *, aside *")) {
      const attrs = [...el.attributes].filter((x) => x.name.startsWith("data-") || x.name === "role").map((x) => x.value ? `${x.name}=${x.value.slice(0, 24)}` : x.name);
      const cls = typeof el.className === "string" ? el.className.split(/\s+/).filter(Boolean).slice(0, 3).join(".") : "";
      if (!attrs.length && !(el.tagName === "DIALOG" || /^(H1|H2|H3|TABLE|FORM)$/.test(el.tagName))) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const txt = (el.innerText || el.value || "").replace(/\s+/g, " ").trim().slice(0, 50);
      const line = `${el.tagName.toLowerCase()}${cls ? "." + cls : ""} [${attrs.join(" ")}] @${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} "${txt}"`;
      if (!re || re.test(line)) rows.push(line);
    }
    return rows;
  }, filt || "");
  const seen = new Set();
  for (const l of out) { const k = l.replace(/@.*/, "") + l.replace(/^.*"(.*)"$/, "$1").slice(0, 12); if (seen.has(k)) continue; seen.add(k); console.log(l); }
  await b.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
