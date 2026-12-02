"use strict";

/**
 * Build the Excel import templates served from /admin/templates/ (header rows
 * and instructions only, never data). Run: npm run templates:build
 *
 * Identifier columns are formatted as Text so Excel cannot turn long numbers
 * into scientific notation and lose digits; list columns get drop-downs.
 */

const fs = require("node:fs");
const path = require("node:path");
const { buildWorkbook } = require("../src/utils/xlsxWriter");

const OUT_DIR = path.join(__dirname, "..", "src", "public", "admin", "templates");
// Fixed zip dates keep the files identical between builds.
const MTIME = new Date("2026-12-02T00:00:00Z");

const TEMPLATES = {
  "sim-import-template.xlsx": [
    {
      name: "ALL SIMS",
      columns: [
        { header: "IMSI", width: 20, kind: "text" },
        { header: "MSISDN", width: 20, kind: "text" },
        { header: "ICCID", width: 24, kind: "text" },
        { header: "SIM TYPE", width: 18, list: ["M2MLight", "Public", "Private individual"] },
        { header: "Package", width: 18, list: ["10 MB - GPS", "10 GB - Dashcam"] },
        { header: "SIM Status", width: 13, list: ["ACTIVE", "INACTIVE"] },
        { header: "Activation Date", width: 16, kind: "date" },
      ],
    },
    {
      name: "How to fill",
      notes: [
        "SIM import: one row per SIM card. Keep the header row as it is; the columns may be in any order.",
        "The SIM card identifier column is required: 18 to 20 digits. It is formatted as Text; paste values only so no digits are lost.",
        "MSISDN: the SIM number. 15 digits starting 966; a 12-digit number starting 8 gets the 966 country code added.",
        "IMSI: 15 digits. Leave it empty until the operator gives it; a later file fills it in.",
        "SIM TYPE: M2MLight (usable for installations), Public, or Private individual (must be converted to M2MLight before use).",
        "Package: 10 MB - GPS for GPS SIMs, 10 GB - Dashcam for Dashcam SIMs.",
        "SIM Status: ACTIVE or INACTIVE.",
        "Activation Date: optional, even for ACTIVE SIMs; it cannot be in the future.",
        "SIMs already in the system are matched by their identifier and updated. An empty cell never erases a value already saved. SIMs not in the file are left as they are.",
      ],
    },
  ],
  "gps-import-template.xlsx": [
    {
      name: "GPS",
      columns: [
        { header: "IMEI", width: 20, kind: "text" },
        { header: "Reconfiguration Status", width: 24, list: ["Done", "Pending"] },
      ],
    },
    {
      name: "How to fill",
      notes: [
        "GPS import: one row per GPS unit. Keep the header row as it is.",
        "IMEI: 15 digits, formatted as Text. IMEIs with a wrong check digit (a typo) are rejected.",
        "Reconfiguration Status: Done (configured) or Pending (requires configuration). Empty means Pending.",
        "New GPS units start as Available stock. The installation sheet links installed units to their assets later.",
        "GPS units already in the system (same IMEI) get the configuration status from the file; their inventory status is not changed.",
      ],
    },
  ],
  "dashcam-import-template.xlsx": [
    {
      name: "Dashcam",
      columns: [
        { header: "D_IMEI", width: 20, kind: "text" },
        { header: "D_Serial", width: 20, kind: "text" },
        { header: "Configuration Status", width: 22, list: ["Done", "Pending"] },
      ],
    },
    {
      name: "How to fill",
      notes: [
        "Dashcam import: one row per Dashcam. Keep the header row as it is.",
        "D_IMEI: 15 digits, formatted as Text. IMEIs with a wrong check digit (a typo) are rejected.",
        "D_Serial: the serial number on the Dashcam. If the same serial is on more than one D_IMEI, the Dashcams are imported without a serial and flagged Serial to review.",
        "Configuration Status: Done (configured) or Pending (requires configuration). Empty means Pending.",
        "New Dashcams start as Available stock. The installation sheet links installed Dashcams to their assets later.",
        "Dashcams already in the system (same D_IMEI) get the serial and configuration status from the file; an empty cell never erases a saved serial.",
      ],
    },
  ],
  "ai-camera-import-template.xlsx": [
    {
      name: "AI camera",
      columns: [{ header: "A.I Camera No.", width: 22, kind: "text" }],
    },
    {
      name: "How to fill",
      notes: [
        "AI camera import: one row per AI camera. Keep the header row as it is.",
        "A.I Camera No.: the number on the camera (letters and digits). A number listed twice is imported once.",
        "New AI cameras start as Available stock. The installation sheet links installed cameras to their assets later.",
      ],
    },
  ],
  "pwas-import-template.xlsx": [
    {
      name: "PWAS",
      columns: [
        { header: "Asset Number", width: 18, kind: "text" },
        { header: "Model", width: 16, list: ["HQ-YX924", "ENSCO681"] },
      ],
    },
    {
      name: "How to fill",
      notes: [
        "PWAS import: one row per asset with a PWAS installed. Keep the header row as it is.",
        "Asset Number: the asset door number as written in BQ FLEET (for example 123-45-678). Numbers BQ FLEET does not have yet are imported as written and shown as Not in BQ FLEET.",
        "Model: the PWAS model, for example HQ-YX924 or ENSCO681. Another model can be typed in.",
        "If an asset appears more than once, its last row is used.",
        "An asset that already has a PWAS with the same model is left unchanged; a different model replaces it, and the old one moves to Removed.",
        "The import never removes a PWAS. Removals are made on the PWAS page (Mark as removed) or from the technician app.",
      ],
    },
  ],
};

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [name, sheets] of Object.entries(TEMPLATES)) {
  const buf = buildWorkbook(sheets, { mtime: MTIME });
  fs.writeFileSync(path.join(OUT_DIR, name), buf);
  console.log(`wrote ${path.relative(process.cwd(), path.join(OUT_DIR, name))} (${buf.length} bytes)`);
}
