"use strict";

const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const { resolveContainedPath } = require("../utils/uploadStorage");
const tx = require("../services/transactions.service");
const approvals = require("../services/approvals.service");
const fms = require("../services/fms.service");

const ok = (res, data) => res.status(200).json({ success: true, data });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * /api/admin/transactions: operations submitted by technicians (operations.view).
 * Photos are served from private storage only through this authenticated route.
 */
function createTransactionsRouter(config) {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.OPERATIONS_VIEW));
  r.get("/", async (req, res) => {
    const status = ["pending", "approved", "rejected"].includes(req.query.status) ? req.query.status : "pending";
    const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
    ok(res, await tx.list({ status, q: String(req.query.q || "").trim().slice(0, 60), page }));
  });
  r.get("/:id", async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("Operation not found");
    ok(res, await tx.get(req.params.id));
  });
  // Approve / Reject (operations.approve; System Administrator by default).
  r.post("/:id/approve", requirePermission(PERMISSIONS.OPERATIONS_APPROVE), async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("Operation not found");
    ok(res, await approvals.approve(req.principal, req.params.id, req.id));
  });
  r.post("/:id/reject", requirePermission(PERMISSIONS.OPERATIONS_APPROVE), async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("Operation not found");
    ok(res, await approvals.reject(req.principal, req.params.id, { reason: req.body && req.body.reason }, req.id));
  });
  r.get("/:id/photos/:photoId", async (req, res) => {
    if (!UUID.test(req.params.id) || !UUID.test(req.params.photoId)) throw AppError.notFound("Photo not found");
    const p = await tx.photo(req.params.id, req.params.photoId);
    res.setHeader("Content-Type", p.mime_type);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("Content-Disposition", "inline");
    res.sendFile(resolveContainedPath(config.uploads.root, p.storage_key), (err) => {
      if (err && !res.headersSent) res.status(404).json({ success: false, code: "NOT_FOUND", message: "Photo not found" });
    });
  });
  return r;
}

/** /api/admin/fms: FMS Updates (fms.confirm; Operators confirm, CR-7). */
function createFmsRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.FMS_CONFIRM));
  r.get("/", async (req, res) => {
    const status = ["waiting", "confirmed", "all"].includes(req.query.status) ? req.query.status : "waiting";
    const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
    ok(res, await fms.list({ status, q: String(req.query.q || "").trim().slice(0, 60), page }));
  });
  r.get("/:id", async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("FMS task not found");
    ok(res, await fms.get(req.params.id));
  });
  r.post("/:id/confirm", async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("FMS task not found");
    ok(res, await fms.confirm(req.principal, req.params.id, { note: req.body && req.body.note }, req.id));
  });
  return r;
}

module.exports = { createTransactionsRouter, createFmsRouter };
