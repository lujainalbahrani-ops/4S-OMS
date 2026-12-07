"use strict";
/* Builds one or all role manuals:  node user-manual/build/build.js [admin|approver|operator|viewer|tga|technician ...] [--pdf]
   Output per manual: user-manual/manuals/<folder>/  (HTML source, css/, assets/, screenshots/, PDF). */
const fs = require("fs");
const path = require("path");
const L = require("./lib");

const ROOT = path.resolve(__dirname, "..");
const ALL = ["admin", "approver", "operator", "viewer", "tga", "technician"];
const args = process.argv.slice(2);
const wantPdf = args.includes("--pdf");
const ids = args.filter((a) => !a.startsWith("--"));
const list = ids.length ? ids : ALL;

function copyDir(src, dst, filter) {
  fs.mkdirSync(dst, { recursive: true });
  for (const f of fs.readdirSync(src)) {
    const s = path.join(src, f), d = path.join(dst, f);
    if (fs.statSync(s).isDirectory()) copyDir(s, d, filter); else if (!filter || filter(f)) fs.copyFileSync(s, d);
  }
}

function build(id) {
  const def = require(`./manuals/${id}.js`)(L);
  const outDir = path.join(ROOT, "manuals", def.folder);
  const shotsSrc = path.join(ROOT, "captures", def.shots || id);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  copyDir(path.join(ROOT, "design-system"), path.join(outDir, "css"), (f) => f.endsWith(".css"));
  copyDir(path.join(ROOT, "assets", "img"), path.join(outDir, "assets", "img"));
  copyDir(shotsSrc, path.join(outDir, "screenshots"), (f) => f.endsWith(".png"));

  const ctx = { def, shotsDir: shotsSrc, contentW: 180, used: new Set(), chapterCount: def.chapters.length };

  // ---- pass 1: page numbers ----
  // Contents pages break by row height (a chapter row is taller than a section row, and the first page has the title);
  // a chapter heading never ends a page on its own.
  const W_CH = 1.7, CAP_FIRST = 39, CAP_NEXT = 46;
  const tocBreaks = [0]; let used = 0, idx = 0;
  const cap = () => (tocBreaks.length === 1 ? CAP_FIRST : CAP_NEXT);
  def.chapters.forEach((c) => {
    const n = c.pages.filter((p) => p.toc).length;
    if (used + W_CH + Math.min(n, 2) > cap()) { tocBreaks.push(idx); used = 0; }
    used += W_CH; idx += 1;
    for (let j = 0; j < n; j++) { if (used + 1 > cap()) { tocBreaks.push(idx); used = 0; } used += 1; idx += 1; }
  });
  tocBreaks.push(idx);
  const tocCount = tocBreaks.length - 1;
  let pno = 1 + tocCount + (def.front ? def.front.length : 0); // cover = page 1
  def.chapters.forEach((ch, i) => {
    ch.no = i + 1; pno += 1; ch.page = pno; ch.entries = [];
    ch.pages.forEach((p) => { pno += 1; p.no = pno; if (p.toc) ch.entries.push({ t: p.toc, p: pno }); });
  });
  const total = pno + 1;

  // ---- pass 2: render ----
  const out = [L.cover(def)];
  const rows = L.tocPages(ctx, def.chapters);
  for (let t = 0; t < tocCount; t++) {
    const slice = rows.slice(tocBreaks[t], tocBreaks[t + 1]).join("");
    out.push(L.content({ ...ctx, chTag: "CONTENTS", crumb: def.footName }, { kicker: t ? "" : def.tocKicker || "Contents", title: t ? "" : "In this manual", body: `<div class="toc">${slice}</div>` }, 2 + t));
  }
  let p = 1 + tocCount;
  (def.front || []).forEach((fp) => { p += 1; ctx.chapterNo = 0; ctx.figN = 0; out.push(L.content({ ...ctx, chTag: fp.chTag || "INTRO", crumb: fp.crumb || "" }, fp, p)); });
  def.chapters.forEach((ch) => {
    ctx.chapterNo = ch.no; ctx.figN = 0;
    out.push(L.opener(ctx, ch, ch.page, ch.entries));
    ch.pages.forEach((pg) => {
      const c2 = Object.assign(ctx, { chTag: `CH ${String(ch.no).padStart(2, "0")}`, crumb: pg.crumb || ch.crumb || ch.title });
      out.push(L.content(c2, pg, pg.no));
    });
  });
  out.push(`<section class="page back"><div class="bgimg"></div>
    <div style="position:absolute;left:15mm;right:15mm;bottom:28mm"><img src="assets/img/binquraya-dark.jpg" alt="Bin Quraya" style="height:14mm;mix-blend-mode:screen">
      <div style="font:700 30pt/1 'Chakra Petch';margin-top:8mm">4S-OMS</div>
      <div style="font:500 11pt 'Inter';color:var(--soft);margin-top:2mm">${L.esc(def.backLine)}</div>
      <div style="font:500 7.4pt 'JetBrains Mono';color:var(--muted);margin-top:8mm;text-transform:uppercase">Bin Quraya Operations &amp; Maintenance System · Edition 1 · December 2026 · ${total} pages</div></div></section>`);

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${L.esc(def.title)}</title>${L.FONTS}<link rel="stylesheet" href="css/manual.css"></head><body>\n${out.join("\n")}\n</body></html>`;
  const htmlFile = path.join(outDir, def.fileBase + ".html");
  fs.writeFileSync(htmlFile, html, "utf8");
  const unused = fs.readdirSync(shotsSrc).filter((f) => f.endsWith(".png") && !ctx.used.has(f.replace(/\.png$/, "")));
  // the manual's screenshots folder keeps only the pictures this manual shows
  for (const f of unused) fs.rmSync(path.join(outDir, "screenshots", f), { force: true });
  console.log(`${id}: ${total} pages -> ${path.relative(ROOT, htmlFile)}  (screenshots used ${ctx.used.size}, unused ${unused.length})`);
  return { id, outDir, htmlFile, pdfFile: path.join(outDir, def.fileBase + ".pdf") };
}

async function render(jobs) {
  const { chromium } = require("@playwright/test");
  const { pathToFileURL } = require("url");
  const browser = await chromium.launch({ channel: "msedge" });
  for (const j of jobs) {
    const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
    await page.goto(pathToFileURL(j.htmlFile).href, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const problems = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll(".page").forEach((pg, i) => {
        const b = pg.querySelector(".body");
        if (b && b.scrollHeight > b.clientHeight + 2) out.push(`page ${i + 1}: content overflows by ${b.scrollHeight - b.clientHeight}px`);
        pg.querySelectorAll("img").forEach((im) => { if (!im.complete || !im.naturalWidth) out.push(`page ${i + 1}: image missing ${im.getAttribute("src")}`); });
        if (b) b.querySelectorAll(".cols > div, .card, table").forEach((el) => { if (el.scrollWidth > el.clientWidth + 2) out.push(`page ${i + 1}: wide element ${el.className || el.tagName}`); });
      });
      return out;
    });
    problems.forEach((p) => console.log(`  ! ${j.id} ${p}`));
    await page.pdf({ path: j.pdfFile, preferCSSPageSize: true, printBackground: true });
    console.log(`  pdf -> ${path.relative(ROOT, j.pdfFile)}`);
    await page.close();
  }
  await browser.close();
}

const jobs = list.map(build);
if (wantPdf) render(jobs).catch((e) => { console.error(e); process.exit(1); });
