"use strict";

const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS, ROLES } = require("../auth/permissions");
const { createUploadMiddleware } = require("../middleware/uploads");
const fileStore = require("../services/files.service");
const wasl = require("../services/wasl.service");
const audit = require("../services/audit.service");

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idParam = (name, what) => (req, res, next) => (UUID.test(req.params[name]) ? next() : next(AppError.notFound(what)));
const excel = express.raw({ type: ["application/octet-stream", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], limit: "10mb" });
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function fileName(req, fallback) {
  try {
    return decodeURIComponent(req.get("x-file-name") || "").replace(/[\\/\r\n]/g, "_").slice(0, 200) || fallback;
  } catch {
    return fallback;
  }
}
/** RFC 5987 attachment header (file names carry the door number). */
function attachment(res, name) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  res.setHeader("Content-Disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
}

/** /api/admin/wasl: WASL & TGA (wasl.manage; hidden from Operators, CR-9). */
function createWaslRouter(config) {
  fs.mkdirSync(path.join(config.uploads.root, "tmp"), { recursive: true });
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.WASL_MANAGE));
  const picture = (field) => createUploadMiddleware(config, { category: "wasl", fieldName: field, maxFiles: 1, minFiles: 0 });
  // Run a handler; on failure delete the pictures stored for this request.
  const withFiles = (fn) => async (req, res) => {
    const files = req.uploadedFiles || [];
    try {
      await fn(req, res, files[0] || null);
    } catch (err) {
      await fileStore.remove(files.map((f) => f.storageKey));
      throw err;
    }
  };

  const q = (req) => String(req.query.q || "").trim().slice(0, 60) || null;
  // Filter buttons: Expiring (expired / soon) and the forms log (one of wasl.STATUSES); the service ignores the rest.
  const statusParam = (req) => (typeof req.query.status === "string" ? req.query.status.slice(0, 40) : null);
  r.get("/overview", async (req, res) => ok(res, await wasl.overview()));
  r.get("/new-installations", async (req, res) => ok(res, await wasl.newInstallations({ q: q(req) })));
  r.get("/expiring", async (req, res) => ok(res, await wasl.expiring({ q: q(req), status: statusParam(req), filters: wasl.parseDocFilters(req.query) })));
  r.get("/trucks", async (req, res) => ok(res, await wasl.trucks({ q: q(req) })));

  // ---- Excel exports of the tabs (follow the search box): /export/expiring, /export/trucks, /export/forms
  r.get("/export/:kind", async (req, res) => {
    // ids: the trucks ticked on Expiring / All trucks (comma-separated); unknown values are ignored.
    const ids = String(req.query.ids || "").split(",").map((x) => x.trim()).filter((x) => UUID.test(x)).slice(0, 500);
    const filters = wasl.parseDocFilters(req.query);
    const f = await wasl.exportFile(req.params.kind, { q: q(req), status: statusParam(req), ids: ids.length ? ids : null, filters });
    await audit.recordExport(req, { what: f.title, fileName: f.fileName, rows: f.rows, filters: { q: q(req), status: statusParam(req), ticked: ids.length || null, ...(filters || {}) } });
    res.setHeader("Content-Type", XLSX);
    res.setHeader("Cache-Control", "no-store");
    attachment(res, f.fileName);
    res.send(f.buffer);
  });
  r.get("/trucks/:assetId/form", idParam("assetId", "Truck not found"), async (req, res) => ok(res, await wasl.formPreview(req.params.assetId)));

  // ---- template
  r.get("/template", async (req, res) => ok(res, await wasl.currentTemplate().then((t) => t && { ...t, storageKey: undefined })));
  r.get("/template/file", async (req, res) => {
    const t = await wasl.templateFile();
    res.setHeader("Content-Type", XLSX);
    res.setHeader("Cache-Control", "no-store");
    attachment(res, t.fileName);
    res.send(t.buffer);
  });
  r.post("/template", excel, async (req, res) => {
    ok(res, (await wasl.replaceTemplate(req.principal, { buffer: Buffer.isBuffer(req.body) ? req.body : null, fileName: fileName(req, "WASL Form.xlsx") }, req.id)), 201);
  });

  // ---- WASL drivers
  r.get("/drivers", async (req, res) => ok(res, await wasl.drivers()));
  r.post("/drivers", picture("iqama"), withFiles(async (req, res, f) => ok(res, await wasl.saveDriver(req.principal, null, req.body || {}, f, req.id), 201)));
  r.post("/drivers/import", excel, async (req, res) => {
    ok(res, await wasl.importDrivers(req.principal, { buffer: Buffer.isBuffer(req.body) ? req.body : null, fileName: fileName(req, "WASL drivers.xlsx") }, req.id));
  });
  r.get("/drivers/:id", idParam("id", "WASL driver not found"), async (req, res) => ok(res, await wasl.driver(req.params.id, true)));
  r.post("/drivers/:id", idParam("id", "WASL driver not found"), picture("iqama"), withFiles(async (req, res, f) => ok(res, await wasl.saveDriver(req.principal, req.params.id, req.body || {}, f, req.id))));
  r.post("/drivers/:id/iqama", idParam("id", "WASL driver not found"), picture("iqama"), withFiles(async (req, res, f) => ok(res, await wasl.setIqama(req.principal, req.params.id, f, req.id))));
  r.delete("/drivers/:id", idParam("id", "WASL driver not found"), async (req, res) => ok(res, await wasl.removeDriver(req.principal, req.params.id, req.id)));
  r.get("/drivers/:id/iqama", idParam("id", "Picture not found"), async (req, res) => {
    fileStore.send(res, await wasl.iqamaPicture(req.params.id), { cacheControl: "private, no-store" });
  });

  // ---- WASL forms
  r.get("/forms", async (req, res) => ok(res, await wasl.forms({ q: q(req), status: statusParam(req) })));
  r.post("/forms", picture("istimara"), async (req, res) => {
    const f = (req.uploadedFiles || [])[0] || null;
    try {
      ok(res, await wasl.exportForm(req.principal, { assetId: req.body && req.body.assetId, driverId: req.body && req.body.driverId }, f, req.id), 201);
    } finally {
      // The Istimara is used for this form only: it is inside the exported file, not kept on its own.
      if (f) await fileStore.remove([f.storageKey]);
    }
  });
  // Several forms at once: items = JSON [{ assetId, driverId }], Istimara pictures istimara_0, istimara_1, …
  // The answer is the Excel file itself (a tab per truck); X-Wasl-References lists the new WF numbers.
  const batchUpload = createUploadMiddleware(config, { category: "wasl", maxFiles: wasl.MAX_BATCH, minFiles: 0 });
  r.post("/forms/batch", batchUpload, async (req, res) => {
    const files = req.uploadedFiles || [];
    try {
      let items;
      try {
        items = JSON.parse((req.body && req.body.items) || "[]");
      } catch {
        throw AppError.validation([{ field: "items", message: "Choose the trucks" }]);
      }
      if (!Array.isArray(items) || items.some((i) => !i || !UUID.test(String(i.assetId)) || (i.driverId && !UUID.test(String(i.driverId))))) {
        throw AppError.validation([{ field: "items", message: "Choose the trucks" }]);
      }
      const byField = Object.fromEntries(files.map((f) => [f.fieldName, f]));
      const out = await wasl.exportForms(req.principal, items, items.map((_, i) => byField[`istimara_${i}`] || null), req.id);
      res.setHeader("Content-Type", XLSX);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Wasl-References", out.forms.map((f) => f.reference).join(","));
      await audit.recordExport(req, { what: "WASL forms", fileName: out.fileName, rows: out.forms.length, filters: { forms: out.forms.map((x) => x.reference) } });
      attachment(res, out.fileName);
      res.status(201).send(out.buffer);
    } finally {
      // The Istimara pictures are used for these forms only: they are inside the files, not kept on their own.
      await fileStore.remove(files.map((f) => f.storageKey));
    }
  });
  r.get("/forms/:id", idParam("id", "WASL form not found"), async (req, res) => ok(res, await wasl.form(req.params.id)));
  r.get("/forms/:id/file", idParam("id", "WASL form not found"), async (req, res) => {
    const f = await wasl.formFile(req.params.id);
    await audit.recordExport(req, { what: "WASL form", fileName: f.fileName, entityId: req.params.id });
    attachment(res, f.fileName);
    fileStore.send(res, { ...f.file, mimeType: XLSX }, { cacheControl: "no-store", disposition: null });
  });
  r.post("/forms/:id/status", idParam("id", "WASL form not found"), async (req, res) => ok(res, await wasl.setStatus(req.principal, req.params.id, req.body || {}, req.id)));
  // Deleting a form (test or mistake) is for the System Administrator only, not Admin or TGA Agent.
  r.delete("/forms/:id", idParam("id", "WASL form not found"), async (req, res) => {
    if (!(req.principal.roles || []).includes(ROLES.SYSTEM_ADMINISTRATOR)) throw AppError.forbidden("Only the System Administrator can delete a WASL form");
    ok(res, await wasl.deleteForm(req.principal, req.params.id, req.id));
  });
  return r;
}

module.exports = { createWaslRouter };
