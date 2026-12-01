"use strict";

const express = require("express");
const validate = require("../middleware/validate");
const schemas = require("../models/access.schemas");
const authController = require("../controllers/auth.controller");

/**
 * /api/auth - Operator / System Administrator authentication.
 *   POST /login            (login rate limiter + validation)
 *   POST /logout
 *   GET  /me               (allowed while a temporary password must be changed)
 *   POST /password         change own password (same)
 */
function createAuthRouter({ requireAuthAllowPending, loginLimiter }) {
  const router = express.Router();
  router.post("/login", loginLimiter, validate(schemas.login), authController.login);
  router.post("/logout", authController.logout);
  router.get("/me", requireAuthAllowPending, authController.me);
  router.post("/password", requireAuthAllowPending, validate(schemas.changePassword), authController.changePassword);
  return router;
}

module.exports = { createAuthRouter };
