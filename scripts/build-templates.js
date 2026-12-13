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
  "wasl-drivers-import-template.xlsx": [
    {
      name: "WASL drivers",
      columns: [
        { header: "Driver Name", width: 30 },
        { header: "Driver ID Number", width: 18, kind: "text" },
        { header: "Date of Birth", width: 16, kind: "date" },
        { header: "Mobile Number", width: 16, kind: "text" },
      ],
    },
    {
      name: "How to fill",
      notes: [
        "WASL drivers: one row per driver. Keep the header row and the column order as they are.",
        "Driver Name as written on the Iqama.",
        "Driver ID Number: 10 digits starting with 1 or 2, formatted as Text so no digits are lost.",
        "Date of Birth: DD/MM/YYYY (or an Excel date).",
        "Mobile Number: optional, 05XXXXXXXX.",
        "Name each Iqama picture with the driver's ID number (e.g. 2XXXXXXXXX.jpg) and choose the pictures together with this file.",
        "A driver whose ID number is already in the list is updated; the others are added.",
      ],
    },
  ],  "offline-gps-import-template.xlsx": [
    {
      name: "Offline GPS",
      columns: [
        { header: "Asset No.", width: 14, kind: "text" },
        { header: "Project / Department", width: 24 },
        { header: "GPS IMEI", width: 20, kind: "text" },
        { header: "SIM ICCID", width: 24, kind: "text" },
        { header: "SIM No", width: 18, kind: "text" },
        { header: "SIM Type", width: 12, list: ["Public", "M2MLight"] },
        { header: "Configuration Status", width: 20, list: ["Configured", "Pending"] },
        { header: "Last Communication Date", width: 24, kind: "date" },
      ],
    },
    {
      name: "How to fill",
      notes: [
        "Offline GPS report: one row per offline GPS device. Keep the header row as it is; the columns may be in any order.",
        "Asset No. is required. Each asset once per file.",
        "GPS IMEI: 15 digits; SIM ICCID: 18 to 20 digits; SIM No: the SIM number. They are formatted as Text so no digits are lost.",
        "SIM Type: Public or M2MLight. Configuration Status: Configured or Pending.",
        "Last Communication Date (DD/MM/YYYY, a time after the date is accepted) is the Offline since date; it drives the 7 / 14-day ageing.",
        "A device already offline is refreshed, not rejected. A device that was closed and comes back is marked Offline again.",
        "Each row is compared with the system: an unknown asset or a different GPS / SIM is flagged, and the row is still imported.",
        "Devices offline but missing from the new report are offered as probably back online.",
      ],
    },
  ],
  "department-lookup-template.xlsx": [
    {
      name: "Department Lookup",
      columns: [
        { header: "Asset No.", width: 16, kind: "text" },
        { header: "Department", width: 30 },
      ],
    },
    {
      name: "How to fill",
      notes: [
        "Department Lookup: one row per asset with its department / project as it should be.",
        "Only assets that are in both the file and the Assets module are compared. Each difference is shown for you to confirm.",
        "The department must be in the Department / Project list (other spellings known to the system are accepted).",
      ],
    },
  ],
  "driver-lookup-template.xlsx": [
    {
      name: "Driver Lookup",
      columns: [
        { header: "Asset No.", width: 16, kind: "text" },
        { header: "Driver Badge", width: 16, kind: "text" },
      ],
    },
    {
      name: "How to fill",
      notes: [
        "Driver Lookup: one row per asset with the badge of its driver as it should be.",
        "Only assets that are in both the file and the Assets module are compared. Rows with an empty badge are skipped.",
        "The badge must be in the employee list (BQ EMP) and the employee active.",
      ],
    },
  ],  "sim-import-template.xlsx": [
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
  const buf = buildWorkbook(sheets, { mtime: MTIME, sn: false });
  fs.writeFileSync(path.join(OUT_DIR, name), buf);
  console.log(`wrote ${path.relative(process.cwd(), path.join(OUT_DIR, name))} (${buf.length} bytes)`);
}
