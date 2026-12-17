"use strict";

const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const { buildWorkbook } = require("../utils/xlsxWriter");
const audit = require("../services/audit.service");
const legacy = require("../services/legacy.service");

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The old workbook is about 10 MB.
const excel = express.raw({ type: ["application/octet-stream", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], limit: "20mb" });
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function fileBody(req) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw AppError.validation([{ field: "file", message: "Choose the old Installations Tracking workbook (.xlsx)" }]);
  return req.body;
}
function fileName(req) {
  try {
    return decodeURIComponent(req.get("x-file-name") || "").replace(/[\\/\r\n]/g, "_").slice(0, 200) || "Legacy workbook.xlsx";
  } catch {
    return "Legacy workbook.xlsx";
  }
}
/** The chosen sections and consumption blocks travel in a header (the body is the file); nginx's default header buffer is 8 KB. */
function options(req) {
  const raw = req.get("x-import-options") || "";
  if (raw.length > 8000) throw AppError.validation([{ field: "options", message: "Too many choices" }]);
  try {
    return JSON.parse(decodeURIComponent(raw) || "{}");
  } catch {
    throw AppError.validation([{ field: "options", message: "The import choices could not be read" }]);
  }
}
function sendXlsx(res, buf, name) {
  res.setHeader("Content-Type", XLSX);
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(buf);
}
const stamp = () => new Date().toISOString().slice(0, 10);

/**
 * /api/admin/legacy: Legacy data (Sprint 8). Importing is System Administrator only
 * (legacy.import); the list of SIMs cancelled before 4S-OMS is read with cancellation.view.
 */
function createLegacyRouter() {
  const r = express.Router();
  const admin = requirePermission(PERMISSIONS.LEGACY_IMPORT);

  r.get("/cancelled-sims", requirePermission(PERMISSIONS.CANCELLATION_VIEW), async (req, res) => {
    const q = String(req.query.q || "").trim().slice(0, 60) || null;
    const category = ["gps", "dashcam"].includes(req.query.category) ? req.query.category : null;
    const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
    ok(res, await legacy.cancelledSims({ q, category, page }));
  });
  r.get("/cancelled-sims/export", requirePermission(PERMISSIONS.CANCELLATION_VIEW), async (req, res) => {
    const q = String(req.query.q || "").trim().slice(0, 60) || null;
    const category = ["gps", "dashcam"].includes(req.query.category) ? req.query.category : null;
    const { items } = await legacy.cancelledSims({ q, category, all: true });
    const buf = buildWorkbook([{
      name: "Cancelled before 4S-OMS",
      columns: [
        { header: "SIM", width: 10 }, { header: "ICCID", width: 24, kind: "text" }, { header: "SIM No", width: 16, kind: "text" }, { header: "SIM Type", width: 10 },
        { header: "Service Profile", width: 16 }, { header: "SIM Status", width: 12 }, { header: "Activated", width: 12, kind: "date" }, { header: "Status (old workbook)", width: 40 }, { header: "Comment", width: 30 },
      ],
      rows: items.map((x) => [x.category === "gps" ? "GPS" : "Dashcam", x.iccid, x.msisdn || "", x.simType || "", x.serviceProfile || "", x.providerStatus || "", x.activatedOn || "", x.note || "", x.comment || ""]),
    }]);
    const name = `cancelled-sims-before-4s-oms-${stamp()}.xlsx`;
    await audit.recordExport(req, { what: "SIMs cancelled before 4S-OMS", fileName: name, rows: items.length, filters: { q, category } });
    sendXlsx(res, buf, name);
  });

  r.get("/", admin, async (req, res) => ok(res, await legacy.runs()));
  r.post("/preview", admin, excel, async (req, res) => ok(res, await legacy.preview({ buffer: fileBody(req), fileName: fileName(req) })));
  r.post("/preview/report", admin, excel, async (req, res) => {
    sendXlsx(res, await legacy.previewReport({ buffer: fileBody(req), fileName: fileName(req) }), `legacy-check-${stamp()}.xlsx`);
  });
  r.post("/import", admin, excel, async (req, res) => {
    ok(res, await legacy.apply(req.principal, { buffer: fileBody(req), fileName: fileName(req), options: options(req) }, req.id), 201);
  });
  r.get("/runs/:id/report", admin, async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("Import not found");
    const buf = await legacy.runReport(req.params.id);
    const name = `legacy-import-${stamp()}.xlsx`;
    await audit.recordExport(req, { what: "Legacy import report", fileName: name, entityId: req.params.id });
    sendXlsx(res, buf, name);
  });
  return r;
}

module.exports = { createLegacyRouter };
