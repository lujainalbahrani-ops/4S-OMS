const { chromium } = require("@playwright/test");
const { pathToFileURL } = require("url");
(async () => {
  const b = await chromium.launch({ channel: "msedge" });
  const p = await b.newPage({ viewport: { width: 2400, height: 1200 }, deviceScaleFactor: 1 });
  await p.goto(pathToFileURL(process.argv[2]).href, { waitUntil: "networkidle" });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: process.argv[3], fullPage: true });
  await b.close();
})();