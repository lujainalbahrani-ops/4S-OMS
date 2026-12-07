"use strict";
/* Renders every .page of an HTML file to PNG (A4 at 2x), and optionally the whole file to PDF.
   Usage: node user-manual/tools/render-pages.js <file.html> <outDir> [--pdf out.pdf] [--prefix name] */
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { chromium } = require("@playwright/test");

const args = process.argv.slice(2);
const file = path.resolve(args[0]);
const outDir = path.resolve(args[1]);
const pdfIdx = args.indexOf("--pdf");
const pdfOut = pdfIdx > -1 ? path.resolve(args[pdfIdx + 1]) : null;
const preIdx = args.indexOf("--prefix");
const prefix = preIdx > -1 ? args[preIdx + 1] : "page";
fs.mkdirSync(outDir, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 }, deviceScaleFactor: 2 });
  await page.goto(pathToFileURL(file).href, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const pages = page.locator(".page");
  const n = await pages.count();
  for (let i = 0; i < n; i++) {
    const out = path.join(outDir, `${prefix}-${i + 1}.png`);
    await pages.nth(i).screenshot({ path: out });
    console.log("png", out);
  }
  if (pdfOut) {
    await page.emulateMedia({ media: "print" });
    await page.pdf({ path: pdfOut, preferCSSPageSize: true, printBackground: true });
    console.log("pdf", pdfOut);
  }
  await browser.close();
})();
