"use strict";

const express = require("express");
const db = require("../config/db");
const { createHealthRouter } = require("./health.routes");
const { createAuthRouter } = require("./auth.routes");
const { createAccessRouters } = require("./access.routes");
const { createMasterDataRouters } = require("./masterData.routes");
const { createInventoryRouters } = require("./inventory.routes");
const { createTechnicianRouter, createTechnicianLinkRouter } = require("./technician.routes");
const { createTransactionsRouter, createFmsRouter, createReturnsRouter, createBqLinkRouter } = require("./transactions.routes");
const { createOperationsRouter } = require("./operations.routes");
const { createConsumptionRouter, createCancellationRouter } = require("./simManagement.routes");
const { createDashboardRouter, createNotificationsRouter, createDriversRouter } = require("./dashboard.routes");
const { createOfflineRouter, createLookupRouter } = require("./offlineLookup.routes");
const { createWaslRouter } = require("./wasl.routes");
const { createLegacyRouter } = require("./legacy.routes");
const { createRequireAuth, technicianSubmissionScope } = require("../middleware/auth");
const { createSessionMiddleware } = require("../config/session");
const { sameOriginMutations } = require("../middleware/security");
const { createRateLimiters } = require("../middleware/rateLimiters");
const { loadPrincipal: dbLoadPrincipal } = require("../services/principal.service");
const { createPresenceRouter } = require("./presence.routes");

/**
 * API route mounting. One router per module; each module router declares its
 * own guards.
 *   /api/auth                 sign-in, sign-out, me, own password
 *   /api/admin/<module>       authenticated Operator / System Administrator APIs
 *   /api/technician/...       submission-only technician APIs (no login)
 *
 * deps (tests): sessionMiddleware, rateLimiters, loadPrincipal.
 *   loadPrincipal defaults to the database loader when a database is
 *   configured; pass `null` to trust a principal placed in the session.
 */
function createApiRouter(config, deps = {}) {
  const api = express.Router();
  const limiters = deps.rateLimiters || createRateLimiters(config);
  const loadPrincipal = deps.loadPrincipal !== undefined ? deps.loadPrincipal : db.isConfigured() ? dbLoadPrincipal : null;
  const requireAuth = createRequireAuth(loadPrincipal);
  const requireAuthAllowPending = createRequireAuth(loadPrincipal, { allowPasswordChangePending: true });

  // Health checks: no session, no rate limit (used by local checks and future release tooling).
  api.use("/health", createHealthRouter(config));

  api.use(limiters.api);
  api.use(express.json({ limit: "1mb", strict: true }));
  api.use(sameOriginMutations(config));

  // Admin/Operator surface: sessions only exist here.
  const sessionMiddleware = deps.sessionMiddleware || createSessionMiddleware(config);
  api.use("/auth", sessionMiddleware, createAuthRouter({ requireAuthAllowPending, loginLimiter: limiters.login }));

  const admin = express.Router();
  admin.use(requireAuth);
  const access = createAccessRouters();
  admin.use("/users", access.users);
  admin.use("/roles", access.roles);
  admin.use("/technicians", access.technicians);
  admin.use("/audit", access.audit);
  const master = createMasterDataRouters();
  admin.use("/departments", master.departments);
  admin.use("/employees", master.employees);
  admin.use("/assets", master.assets);
  admin.use("/integrations", master.integrations);
  const inventory = createInventoryRouters();
  admin.use("/sims", inventory.sims);
  admin.use("/pwas", inventory.pwas);
  admin.use("/devices", inventory.devices);
  admin.use("/installations", inventory.installations);
  admin.use("/technician-link", createTechnicianLinkRouter());
  admin.use("/transactions", createTransactionsRouter());
  admin.use("/fms", createFmsRouter());
  admin.use("/returns", createReturnsRouter());
  admin.use("/bq-fleet-links", createBqLinkRouter());
  admin.use("/operations", createOperationsRouter());
  admin.use("/consumption", createConsumptionRouter());
  admin.use("/cancellation-batches", createCancellationRouter());
  admin.use("/dashboard", createDashboardRouter());
  admin.use("/notifications", createNotificationsRouter());
  admin.use("/drivers", createDriversRouter());
  admin.use("/offline", createOfflineRouter(config));
  admin.use("/lookups", createLookupRouter());
  admin.use("/wasl", createWaslRouter(config));
  admin.use("/legacy", createLegacyRouter());
  admin.use("/presence", createPresenceRouter());
  api.use("/admin", sessionMiddleware, admin);

  // Technician surface: never has a session. Off unless TECHNICIAN_SUBMISSION_ENABLED is set,
  // and every request needs the shared technician link's key (decision R-02, 2 Dec 2026).
  const technician = express.Router();
  technician.use(limiters.technician, technicianSubmissionScope(config, deps.technicianScope));
  technician.use(createTechnicianRouter(config));
  api.use("/technician", technician);

  return api;
}

module.exports = { createApiRouter };
