"use strict";

const { rateLimit } = require("express-rate-limit");

function limitHandler(req, res) {
  res.status(429).json({
    success: false,
    code: "RATE_LIMITED",
    message: "Too many requests. Please wait and try again.",
    requestId: req.id,
  });
}

function build({ windowMs, limit, keyGenerator }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: limitHandler,
    ...(keyGenerator ? { keyGenerator } : {}),
  });
}

/**
 * Rate limiters. Keys are per client IP (express-rate-limit handles IPv6 subnets).
 * Behind nginx in future, TRUST_PROXY must be enabled so req.ip is the real client.
 */
function createRateLimiters(config) {
  return {
    api: build({ windowMs: 60_000, limit: config.rateLimits.apiPerMinute }),
    // Prepared for Sprint 1 login endpoint.
    login: build({ windowMs: 15 * 60_000, limit: config.rateLimits.loginPer15Minutes }),
    // Prepared for the Sprint 3 unauthenticated technician submission surface.
    technician: build({ windowMs: 60_000, limit: config.rateLimits.technicianPerMinute }),
  };
}

module.exports = { createRateLimiters };
