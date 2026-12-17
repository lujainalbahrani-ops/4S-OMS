"use strict";

const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS, ROLES } = require("../auth/permissions");
const { createUploadMiddleware } = require("../middleware/uploads");
const fileStore = require("../services/files.service");
const { buildWorkbook } = require("../utils/xlsxWriter");
const audit = require("../services/audit.service");
const offline = require("../services/offline.service");
const lookup = require("../services/lookup.service");

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const excel = express.raw({ type: ["application/octet-stream", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], limit: "15mb" });
const idParam = (name, what) => (req, res, next) => (UUID.test(req.params[name]) ? next() : next(AppError.notFound(what)));

function fileBody(req, what) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw AppError.validation([{ field: "file", message: `Choose the ${what} Excel file (.xlsx)` }]);
  return req.body;
}
function fileName(req, fallback) {
  try {
    return decodeURIComponent(req.get("x-file-name") || "").replace(/[\\/\r\n]/g, "_").slice(0, 200) || fallback;
  } catch {
    return fallback;
  }
}
function listFilters(q) {
  const s = (v, n = 60) => String(v || "").trim().slice(0, n);
  const departmentId = s(q.departmentId);
  if (departmentId && !UUID.test(departmentId)) throw AppError.validation([{ field: "departmentId", message: "Unknown department / project" }]);
  return { tab: q.tab === "completed" ? "completed" : "offline", q: s(q.q) || null, departmentId: departmentId || null, simType: ["public", "m2mlight"].includes(q.simType) ? q.simType : null };
}

/**
 * /api/admin/offline (CR-14): viewing and export with offline.view; importing the report
 * and updating a status with offline.manage.
 */
function createOfflineRouter(config) {
  fs.mkdirSync(path.join(config.uploads.root, "tmp"), { recursive: true });
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.OFFLINE_VIEW));
  const manage = requirePermission(PERMISSIONS.OFFLINE_MANAGE);
  r.get("/", async (req, res) => ok(res, await offline.list(listFilters(req.query))));
  r.get("/export", async (req, res) => {
    const f = listFilters(req.query);
    const { items } = await offline.list({ ...f, all: true });
    const done = f.tab === "completed";
    const cols = [
      { header: "Asset No.", width: 14, kind: "text" }, { header: "Project / Department", width: 24 }, { header: "GPS IMEI", width: 18, kind: "text" },
      { header: "SIM ICCID", width: 22, kind: "text" }, { header: "SIM No", width: 16, kind: "text" }, { header: "SIM Type", width: 10 }, { header: "Configuration Status", width: 14 },
      { header: "Last communication", width: 18, kind: "datetime" }, { header: done ? "Closed" : "Days offline", width: done ? 14 : 12 },
    ].concat(done ? [{ header: "Closed on", width: 14, kind: "date" }, { header: "Fixing operation", width: 22 }, { header: "Notes", width: 30 }, { header: "By", width: 18 }] : [{ header: "System check", width: 40 }]);
    const rows = items.map((o) => [
      o.assetNo, o.department || "", o.gpsImei || "", o.simIccid || "", o.simNo || "", o.simType === "public" ? "Public" : o.simType === "m2mlight" ? "M2MLight" : "",
      o.configuration === "configured" ? "Configured" : o.configuration === "pending" ? "Pending" : "", o.lastCommRiyadh || o.offlineSince || "",
      done ? (o.status === "gps_removed" ? "GPS removed" : "Back online") : o.ageDays,
    ].concat(done ? [o.closedOn || "", o.fixLabel || "", o.closedNotes || "", o.closedBy || ""] : [o.systemFlag === "unknown_asset" ? "Unknown asset" : o.systemFlag === "no_gps" ? "No GPS in the system" : o.systemFlag === "differs" ? `Differs from system: ${o.systemNote}` : ""]));
    const buf = buildWorkbook([{ name: done ? "Completed" : "Offline", columns: cols, rows }]);
    const name = `offline-gps-${f.tab}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    await audit.recordExport(req, { what: done ? "Offline GPS (completed)" : "Offline GPS", fileName: name, rows: rows.length, filters: f });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buf);
  });
  r.get("/:id/proof", idParam("id", "Picture not found"), async (req, res) => {
    const p = await offline.proof(req.params.id);
    fileStore.send(res, await fileStore.read(p.storageKey, "Picture not found"));
  });
  r.post("/import/preview", manage, excel, async (req, res) => ok(res, await offline.preview({ buffer: fileBody(req, "offline report") })));
  r.post("/import", manage, excel, async (req, res) => ok(res, await offline.apply(req.principal, { buffer: fileBody(req, "offline report"), fileName: fileName(req, "Offline report.xlsx") }, req.id), 201));
  r.post("/imports/:id/close-missing", manage, idParam("id", "Import not found"), async (req, res) => {
    ok(res, await offline.closeMissing(req.principal, req.params.id, req.body && req.body.caseIds, req.id));
  });
  // Deleting an import (to start again from a clean list) is for the System Administrator only.
  const sysAdmin = (req, res, next) => ((req.principal.roles || []).includes(ROLES.SYSTEM_ADMINISTRATOR) ? next() : next(AppError.forbidden("Only the System Administrator can delete an offline report import")));
  r.get("/imports/:id/delete-check", sysAdmin, idParam("id", "Import not found"), async (req, res) => ok(res, await offline.importToDelete(req.params.id)));
  r.delete("/imports/:id", sysAdmin, idParam("id", "Import not found"), async (req, res) => ok(res, await offline.deleteImport(req.principal, req.params.id, req.id)));
  r.post(
    "/:id/status",
    manage,
    idParam("id", "Offline case not found"),
    createUploadMiddleware(config, { category: "offline", fieldName: "proof", maxFiles: 1, minFiles: 0 }),
    async (req, res) => {
      const files = req.uploadedFiles || [];
      try {
        ok(res, await offline.updateStatus(req.principal, req.params.id, req.body || {}, files[0] || null, req.id));
      } catch (err) {
        await fileStore.remove(files.map((f) => f.storageKey));
        throw err;
      }
    }
  );
  return r;
}

/** /api/admin/lookups: AI Lookup (CR-13). Viewing runs with lookup.view; importing and confirming with lookup.run. */
function createLookupRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.LOOKUP_VIEW));
  const run = requirePermission(PERMISSIONS.LOOKUP_RUN);
  r.get("/", async (req, res) => ok(res, await lookup.runs(req.query.kind === "driver" ? "driver" : "department")));
  r.post("/differences/:id/confirm", run, idParam("id", "Difference not found"), async (req, res) => {
    const c = req.body && req.body.cancelOthers;
    ok(res, await lookup.confirm(req.principal, req.params.id, { cancelOthers: c === undefined || c === null ? undefined : Boolean(c) }, req.id));
  });
  r.post("/:kind/import", run, excel, async (req, res) => {
    if (!lookup.KIND[req.params.kind]) throw AppError.notFound("Unknown lookup");
    ok(res, await lookup.importFile(req.principal, req.params.kind, { buffer: fileBody(req, "lookup"), fileName: fileName(req, "Lookup.xlsx") }, req.id), 201);
  });
  r.get("/:id", idParam("id", "Lookup not found"), async (req, res) => ok(res, await lookup.get(req.params.id)));
  // The run's "Problems — not applied" table as Excel (13 Dec 2026), for whoever can view the run.
  r.get("/:id/problems/export", idParam("id", "Lookup not found"), async (req, res) => {
    const run = await lookup.get(req.params.id);
    const value = run.kind === "driver" ? "Driver in the file" : "Department / project in the file";
    const buf = buildWorkbook([{
      name: "Problems",
      columns: [{ header: "Row", width: 8 }, { header: "Asset No.", width: 14, kind: "text" }, { header: value, width: 30, kind: "text" }, { header: "Reason", width: 44 }],
      rows: (run.problems || []).map((p) => [p.row, p.assetNo || "", p.value || "", p.reason || ""]),
    }]);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const name = `${run.kind}-lookup-problems-${new Date(run.uploadedAt).toISOString().slice(0, 10)}.xlsx`;
    await audit.recordExport(req, { what: `AI Lookup problems (${run.kind})`, fileName: name, rows: (run.problems || []).length, entityId: req.params.id });
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buf);
  });
  r.post("/:id/confirm-all", run, idParam("id", "Lookup not found"), async (req, res) => ok(res, await lookup.confirmAll(req.principal, req.params.id, req.id)));
  return r;
}

module.exports = { createOfflineRouter, createLookupRouter };
