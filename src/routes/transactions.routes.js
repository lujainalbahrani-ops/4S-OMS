"use strict";

const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const { resolveContainedPath } = require("../utils/uploadStorage");
const tx = require("../services/transactions.service");
const approvals = require("../services/approvals.service");
const fms = require("../services/fms.service");
const returns = require("../services/returns.service");
const bqLink = require("../services/bqLink.service");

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

/** /api/admin/fms: FMS Updates. Viewing with fms.view; confirming with fms.confirm; Return to Approval with operations.return. */
function createFmsRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.FMS_VIEW));
  r.get("/", async (req, res) => {
    const status = ["waiting", "confirmed", "all"].includes(req.query.status) ? req.query.status : "waiting";
    const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
    ok(res, await fms.list({ status, q: String(req.query.q || "").trim().slice(0, 60), page }));
  });
  r.get("/:id", async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("FMS task not found");
    ok(res, await fms.get(req.params.id));
  });
  r.post("/:id/confirm", requirePermission(PERMISSIONS.FMS_CONFIRM), async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("FMS task not found");
    ok(res, await fms.confirm(req.principal, req.params.id, { note: req.body && req.body.note }, req.id));
  });
  // Return to Approval (CR-5): Operators may send an approved operation back (operations.return).
  r.post("/:id/return", requirePermission(PERMISSIONS.OPERATIONS_RETURN), async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("FMS task not found");
    ok(res, await returns.returnTask(req.principal, req.params.id, { reason: req.body && req.body.reason }, req.id));
  });
  return r;
}

/** /api/admin/returns: operations returned by Operators (Approvals → Returned by Operator). */
function createReturnsRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.OPERATIONS_VIEW));
  r.get("/", async (req, res) => ok(res, await returns.listOpen()));
  r.post("/:id/keep", requirePermission(PERMISSIONS.OPERATIONS_APPROVE), async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("Return request not found");
    ok(res, await returns.keep(req.principal, req.params.id, { note: req.body && req.body.note }, req.id));
  });
  r.post("/:id/reverse", requirePermission(PERMISSIONS.OPERATIONS_APPROVE), async (req, res) => {
    if (!UUID.test(req.params.id)) throw AppError.notFound("Return request not found");
    ok(res, await returns.reverse(req.principal, req.params.id, { note: req.body && req.body.note }, req.id));
  });
  return r;
}

/** /api/admin/bq-fleet-links: technician-added New assets waiting for BQ FLEET (CR-3). */
function createBqLinkRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.OPERATIONS_VIEW));
  r.get("/", async (req, res) => ok(res, await bqLink.overview()));
  r.post("/:assetId/link", requirePermission(PERMISSIONS.OPERATIONS_APPROVE), async (req, res) => {
    const candidateId = req.body && req.body.candidateId;
    if (!UUID.test(req.params.assetId)) throw AppError.notFound("Asset not found");
    if (!UUID.test(String(candidateId || ""))) throw AppError.validation([{ field: "candidateId", message: "Choose the BQ FLEET record." }]);
    ok(res, await bqLink.linkChosen(req.principal, req.params.assetId, candidateId, req.id));
  });
  return r;
}

module.exports = { createTransactionsRouter, createFmsRouter, createReturnsRouter, createBqLinkRouter };
