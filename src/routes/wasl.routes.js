"use strict";

const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const { createUploadMiddleware } = require("../middleware/uploads");
const { resolveContainedPath, removeQuietly } = require("../utils/uploadStorage");
const wasl = require("../services/wasl.service");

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
  const root = config.uploads.root;
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.WASL_MANAGE));
  const picture = (field) => createUploadMiddleware(config, { category: "wasl", fieldName: field, maxFiles: 1, minFiles: 0 });
  // Run a handler; on failure delete the pictures stored for this request.
  const withFiles = (fn) => async (req, res) => {
    const files = req.uploadedFiles || [];
    try {
      await fn(req, res, files[0] || null);
    } catch (err) {
      await Promise.all(files.map((f) => removeQuietly(resolveContainedPath(root, f.storageKey))));
      throw err;
    }
  };

  r.get("/overview", async (req, res) => ok(res, await wasl.overview()));
  r.get("/new-installations", async (req, res) => ok(res, await wasl.newInstallations()));
  r.get("/expiring", async (req, res) => ok(res, await wasl.expiring()));
  r.get("/trucks", async (req, res) => ok(res, await wasl.trucks({ q: String(req.query.q || "").trim().slice(0, 60) || null })));
  r.get("/trucks/:assetId/form", idParam("assetId", "Truck not found"), async (req, res) => ok(res, await wasl.formPreview(req.params.assetId)));

  // ---- template
  r.get("/template", async (req, res) => ok(res, await wasl.currentTemplate().then((t) => t && { ...t, storageKey: undefined })));
  r.get("/template/file", async (req, res) => {
    const t = await wasl.templateFile(root);
    res.setHeader("Content-Type", XLSX);
    res.setHeader("Cache-Control", "no-store");
    attachment(res, t.fileName);
    res.send(t.buffer);
  });
  r.post("/template", excel, async (req, res) => {
    ok(res, (await wasl.replaceTemplate(req.principal, root, { buffer: Buffer.isBuffer(req.body) ? req.body : null, fileName: fileName(req, "WASL Form.xlsx") }, req.id)), 201);
  });

  // ---- WASL drivers
  r.get("/drivers", async (req, res) => ok(res, await wasl.drivers()));
  r.post("/drivers", picture("iqama"), withFiles(async (req, res, f) => ok(res, await wasl.saveDriver(req.principal, root, null, req.body || {}, f, req.id), 201)));
  r.post("/drivers/import", excel, async (req, res) => {
    ok(res, await wasl.importDrivers(req.principal, { buffer: Buffer.isBuffer(req.body) ? req.body : null, fileName: fileName(req, "WASL drivers.xlsx") }, req.id));
  });
  r.get("/drivers/:id", idParam("id", "WASL driver not found"), async (req, res) => ok(res, await wasl.driver(req.params.id, true)));
  r.post("/drivers/:id", idParam("id", "WASL driver not found"), picture("iqama"), withFiles(async (req, res, f) => ok(res, await wasl.saveDriver(req.principal, root, req.params.id, req.body || {}, f, req.id))));
  r.post("/drivers/:id/iqama", idParam("id", "WASL driver not found"), picture("iqama"), withFiles(async (req, res, f) => ok(res, await wasl.setIqama(req.principal, root, req.params.id, f, req.id))));
  r.delete("/drivers/:id", idParam("id", "WASL driver not found"), async (req, res) => ok(res, await wasl.removeDriver(req.principal, req.params.id, req.id)));
  r.get("/drivers/:id/iqama", idParam("id", "Picture not found"), async (req, res) => {
    const file = await wasl.iqamaPicture(root, req.params.id);
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(file, (err) => { if (err && !res.headersSent) res.status(404).json({ success: false, code: "NOT_FOUND", message: "Picture not found" }); });
  });

  // ---- WASL forms
  r.get("/forms", async (req, res) => ok(res, await wasl.forms()));
  r.post("/forms", picture("istimara"), async (req, res) => {
    const f = (req.uploadedFiles || [])[0] || null;
    try {
      ok(res, await wasl.exportForm(req.principal, root, { assetId: req.body && req.body.assetId, driverId: req.body && req.body.driverId }, f, req.id), 201);
    } finally {
      // The Istimara is used for this form only: it is inside the exported file, not kept on its own.
      if (f) await removeQuietly(resolveContainedPath(root, f.storageKey));
    }
  });
  r.get("/forms/:id", idParam("id", "WASL form not found"), async (req, res) => ok(res, await wasl.form(req.params.id)));
  r.get("/forms/:id/file", idParam("id", "WASL form not found"), async (req, res) => {
    const f = await wasl.formFile(root, req.params.id);
    res.setHeader("Content-Type", XLSX);
    res.setHeader("Cache-Control", "no-store");
    attachment(res, f.fileName);
    res.sendFile(f.path, (err) => { if (err && !res.headersSent) res.status(404).json({ success: false, code: "NOT_FOUND", message: "File not found" }); });
  });
  r.post("/forms/:id/status", idParam("id", "WASL form not found"), async (req, res) => ok(res, await wasl.setStatus(req.principal, req.params.id, req.body || {}, req.id)));
  return r;
}

module.exports = { createWaslRouter };
