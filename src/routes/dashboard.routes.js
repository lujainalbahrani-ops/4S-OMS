"use strict";

const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const dashboard = require("../services/dashboard.service");
const notifications = require("../services/notifications.service");
const drivers = require("../services/drivers.service");

const ok = (res, data) => res.status(200).json({ success: true, data });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const optionalUuid = (v, field) => {
  const s = String(v || "").trim();
  if (!s) return null;
  if (!UUID.test(s)) throw AppError.validation([{ field, message: "Unknown department / project" }]);
  return s;
};

/** /api/admin/dashboard (dashboard.view) and /api/admin/dashboard/counts (any signed-in user; counts only for what they may open). */
function createDashboardRouter() {
  const r = express.Router();
  r.get("/counts", async (req, res) => ok(res, await dashboard.navCounts(req.principal)));
  r.get("/", requirePermission(PERMISSIONS.DASHBOARD_VIEW), async (req, res) => {
    const period = ["today", "week", "month", "all"].includes(req.query.period) ? req.query.period : "month";
    ok(res, await dashboard.summary({ departmentId: optionalUuid(req.query.departmentId, "departmentId"), period, canWasl: (req.principal.permissions || []).includes("wasl.manage") }));
  });
  return r;
}

/** /api/admin/notifications: the bell. Every signed-in user sees the notifications for their permissions. */
function createNotificationsRouter() {
  const r = express.Router();
  r.get("/", async (req, res) => ok(res, await notifications.listFor(req.principal)));
  r.post("/read", async (req, res) => {
    const id = req.body && req.body.id ? String(req.body.id) : null;
    if (id && !UUID.test(id)) throw AppError.notFound("Notification not found");
    ok(res, await notifications.markRead(req.principal, id));
  });
  return r;
}

/** /api/admin/drivers: Duplicate Drivers and No Driver (CR-11). Viewing assets.view; cancelling assets.manage. */
function createDriversRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.ASSETS_VIEW));
  r.get("/duplicates", async (req, res) => ok(res, await drivers.duplicates()));
  r.get("/no-driver", async (req, res) => {
    ok(res, await drivers.noDriver({ q: String(req.query.q || "").trim().slice(0, 60), departmentId: optionalUuid(req.query.departmentId, "departmentId") }));
  });
  r.post("/duplicates/:assetId/cancel", requirePermission(PERMISSIONS.ASSETS_MANAGE), async (req, res) => {
    if (!UUID.test(req.params.assetId)) throw AppError.notFound("Asset not found");
    ok(res, await drivers.cancelAssignment(req.principal, req.params.assetId, req.id));
  });
  // Cancel all: body.assetIds are the assets shown in Inspect, so nothing added since is cancelled unseen.
  r.post("/duplicates/employees/:employeeId/cancel-all", requirePermission(PERMISSIONS.ASSETS_MANAGE), async (req, res) => {
    if (!UUID.test(req.params.employeeId)) throw AppError.notFound("Driver not found");
    const assetIds = req.body && Array.isArray(req.body.assetIds) ? req.body.assetIds.map(String) : null;
    if (!assetIds || !assetIds.length || assetIds.length > 500 || !assetIds.every((id) => UUID.test(id))) {
      throw AppError.validation([{ field: "assetIds", message: "List the assets whose assignments to cancel" }]);
    }
    ok(res, await drivers.cancelAllAssignments(req.principal, req.params.employeeId, assetIds, req.id));
  });
  return r;
}

module.exports = { createDashboardRouter, createNotificationsRouter, createDriversRouter };
