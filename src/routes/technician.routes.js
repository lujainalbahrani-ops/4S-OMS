"use strict";

const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const { createUploadMiddleware } = require("../middleware/uploads");
const { resolveContainedPath, removeQuietly } = require("../utils/uploadStorage");
const form = require("../services/technicianForm.service");
const access = require("../services/technicianAccess.service");

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PHOTOS = 10;

/**
 * /api/technician: the technician form (no login). Mounted behind the rate
 * limiter and technicianSubmissionScope (kill switch + shared link key), so
 * only these submission endpoints are reachable without a session. Responses
 * carry only what the form needs.
 */
function createTechnicianRouter(config) {
  // Uploads stream to <UPLOADS_ROOT>/tmp first (private storage, never under src/public).
  fs.mkdirSync(path.join(config.uploads.root, "tmp"), { recursive: true });
  const r = express.Router();
  r.get("/session", async (req, res) => ok(res, await form.session()));
  r.get("/assets", async (req, res) => {
    const q = String(req.query.q || "").slice(0, 40);
    ok(res, await form.searchAssets({ ownership: req.query.ownership === "rental" ? "rental" : "company", q }));
  });
  r.get("/assets/:id", async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("Asset not found");
    ok(res, await form.assetState(req.params.id));
  });
  r.get("/stock", async (req, res) => {
    const kind = ["device", "sim", "ai"].includes(req.query.kind) ? req.query.kind : "device";
    ok(res, await form.stock({ category: req.query.category, kind, q: String(req.query.q || "").slice(0, 40) }));
  });
  // Offline mode: everything the form needs without signal (kept on the phone, refreshed when online).
  r.get("/offline-pack", async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    ok(res, await form.offlinePack());
  });
  r.post(
    "/operations",
    createUploadMiddleware(config, { category: "operations", fieldName: "photos", maxFiles: MAX_PHOTOS, minFiles: 0 }),
    async (req, res) => {
      const files = req.uploadedFiles || [];
      try {
        const result = await form.submit(req.technicianLink, req.body || {}, files, req.id);
        if (result.duplicate) {
          // Sent twice by the phone: the first submission stands; these copies of the photos are not needed.
          await Promise.all(files.map((f) => removeQuietly(resolveContainedPath(config.uploads.root, f.storageKey))));
          return ok(res, result, 200);
        }
        ok(res, result, 201);
      } catch (err) {
        // Nothing was stored: delete the photos that were saved for this request.
        await Promise.all(files.map((f) => removeQuietly(resolveContainedPath(config.uploads.root, f.storageKey))));
        throw err;
      }
    }
  );
  return r;
}

/** /api/admin/technician-link: the shared link (System Administrator: technicians.manage). */
function createTechnicianLinkRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.TECHNICIANS_MANAGE));
  r.get("/", async (req, res) => ok(res, await access.status()));
  r.post("/", async (req, res) => ok(res, await access.create(req.principal, req.id), 201));
  r.delete("/", async (req, res) => ok(res, await access.revoke(req.principal, req.id)));
  return r;
}

module.exports = { createTechnicianRouter, createTechnicianLinkRouter };
