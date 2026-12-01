"use strict";

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const authController = require("../controllers/auth.controller");

/**
 * /api/auth - Operator / System Administrator authentication.
 * Sprint 1 adds: POST /login (with rateLimiters.login + Joi), POST /logout.
 */
function createAuthRouter() {
  const router = express.Router();
  router.get("/me", requireAuth, authController.me);
  return router;
}

module.exports = { createAuthRouter };
