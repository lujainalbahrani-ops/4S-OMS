"use strict";

const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const { buildWorkbook } = require("../utils/xlsxWriter");
const audit = require("../services/audit.service");
const consumption = require("../services/consumption.service");
const cancellation = require("../services/cancellation.service");

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const excel = express.raw({ type: ["application/octet-stream", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], limit: "20mb" });

function fileBody(req) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw AppError.validation([{ field: "file", message: "Choose the weekly consumption Excel file (.xlsx)" }]);
  return req.body;
}
function fileName(req) {
  try {
    return decodeURIComponent(req.get("x-file-name") || "").replace(/[\\/\r\n]/g, "_").slice(0, 200) || "Consumption.xlsx";
  } catch {
    return "Consumption.xlsx";
  }
}
const id = (name = "id", what = "Not found") => (req, res, next) => (UUID.test(req.params[name]) ? next() : next(AppError.notFound(what)));

/**
 * /api/admin/consumption (CR-8): the analysis and the import history are visible
 * with consumption.view; importing needs consumption.import.
 */
function createConsumptionRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.CONSUMPTION_VIEW));
  r.get("/analysis", async (req, res) => {
    const month = String(req.query.month || "");
    ok(res, await consumption.analysis({ month: DAY.test(month) ? month : null, category: String(req.query.category || "") }));
  });
  r.get("/imports", async (req, res) => ok(res, await consumption.listImports({ category: String(req.query.category || "") })));
  r.get("/imports/:id/exceptions", id("id", "Import not found"), async (req, res) => ok(res, await consumption.exceptions(req.params.id)));
  const imp = requirePermission(PERMISSIONS.CONSUMPTION_IMPORT);
  r.post("/import/preview", imp, excel, async (req, res) => ok(res, await consumption.preview({ buffer: fileBody(req), usageTill: req.query.usageTill, fileName: fileName(req) })));
  r.post("/import", imp, excel, async (req, res) => {
    ok(res, await consumption.apply(req.principal, { buffer: fileBody(req), fileName: fileName(req), usageTill: req.query.usageTill, replace: req.query.replace === "1" }, req.id), 201);
  });
  return r;
}

/** /api/admin/cancellation-batches: viewing with cancellation.view; changes need cancellation.manage. */
function createCancellationRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.CANCELLATION_VIEW));
  const manage = requirePermission(PERMISSIONS.CANCELLATION_MANAGE);
  const bid = id("id", "Batch not found");
  r.get("/", async (req, res) => ok(res, await cancellation.overview()));
  r.get("/waiting", async (req, res) => ok(res, await cancellation.waiting({ q: String(req.query.q || "").trim().slice(0, 30) })));
  r.get("/:id", bid, async (req, res) => ok(res, await cancellation.get(req.params.id)));
  r.post("/", manage, async (req, res) => ok(res, await cancellation.create(req.principal, req.body || {}, req.id), 201));
  r.post("/:id/sims", manage, bid, async (req, res) => ok(res, await cancellation.addWaiting(req.principal, req.params.id, req.body || {}, req.id)));
  r.delete("/:id/sims/:simId", manage, bid, id("simId", "SIM not found"), async (req, res) => ok(res, await cancellation.removeSim(req.principal, req.params.id, req.params.simId, req.id)));
  r.post("/:id/sent", manage, bid, async (req, res) => ok(res, await cancellation.markSent(req.principal, req.params.id, req.body || {}, req.id)));
  r.post("/:id/confirm", manage, bid, async (req, res) => ok(res, await cancellation.confirm(req.principal, req.params.id, req.body || {}, req.id)));
  r.post("/:id/cancel", manage, bid, async (req, res) => ok(res, await cancellation.cancel(req.principal, req.params.id, req.body || {}, req.id)));
  // The first export freezes the batch (Draft → Exported); later downloads give the same file.
  r.post("/:id/export", manage, bid, async (req, res) => {
    const { batchNo, rows } = await cancellation.exportBatch(req.principal, req.params.id, req.id);
    const columns = [
      { header: "SN", width: 6 }, { header: "SIM Card", width: 24, kind: "text" }, { header: "SIM No", width: 18, kind: "text" },
      { header: "SIM Type", width: 12 }, { header: "Service Profile", width: 16 }, { header: "SIM Status", width: 12 }, { header: "Activated sim card date", width: 22, kind: "date" },
    ];
    const sheet = (name, cat) => ({
      name,
      columns,
      rows: rows.filter((s) => s.category === cat).map((s, i) => [i + 1, s.iccid, s.msisdn || "", "Public", cat === "gps" ? "GPS" : "Dashcam", s.providerStatus === "active" ? "ACTIVE" : "INACTIVE", s.activationDate || ""]),
    });
    const buf = buildWorkbook([sheet("GPS SIMs", "gps"), sheet("Dashcam SIMs", "dashcam")]);
    await audit.recordExport(req, { what: `Cancellation batch ${batchNo}`, fileName: `${batchNo} - Public SIMs for cancellation.xlsx`, rows: rows.length, entityId: req.params.id });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${batchNo} - Public SIMs for cancellation.xlsx"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buf);
  });
  return r;
}

module.exports = { createConsumptionRouter, createCancellationRouter };
