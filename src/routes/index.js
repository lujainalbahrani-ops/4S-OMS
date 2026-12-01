"use strict";

const express = require("express");
const { createHealthRouter } = require("./health.routes");
const { createAuthRouter } = require("./auth.routes");
const { requireAuth, technicianSubmissionScope } = require("../middleware/auth");
const { createSessionMiddleware } = require("../config/session");
const { sameOriginMutations } = require("../middleware/security");
const { createRateLimiters } = require("../middleware/rateLimiters");

/**
 * API route mounting. One router per module; each module router declares its
 * own guards. Future routers (Sprint 1+) mount under:
 *   /api/admin/<module>       authenticated Operator / System Administrator APIs
 *   /api/technician/...       submission-only technician APIs (no login)
 */
function createApiRouter(config, deps = {}) {
  const api = express.Router();
  const limiters = deps.rateLimiters || createRateLimiters(config);

  // Health checks: no session, no rate limit (used by local checks and future release tooling).
  api.use("/health", createHealthRouter(config));

  api.use(limiters.api);
  api.use(express.json({ limit: "1mb", strict: true }));
  api.use(sameOriginMutations(config));

  // Admin/Operator surface: sessions only exist here.
  const sessionMiddleware = deps.sessionMiddleware || createSessionMiddleware(config);
  api.use("/auth", sessionMiddleware, createAuthRouter());

  const admin = express.Router();
  admin.use(requireAuth);
  // Sprint 1+: admin.use("/users", ...), admin.use("/technicians", ...), etc.
  // Until then every /api/admin request is 401 without a session and 404 with one.
  api.use("/admin", sessionMiddleware, admin);

  // Technician surface: never has a session; disabled until access control is approved.
  const technician = express.Router();
  technician.use(limiters.technician, technicianSubmissionScope(config));
  api.use("/technician", technician);

  return api;
}

module.exports = { createApiRouter };
