"use strict";

const express = require("express");
const { createHealthController } = require("../controllers/health.controller");

function createHealthRouter(config) {
  const router = express.Router();
  const controller = createHealthController(config);
  router.get("/live", controller.live);
  router.get("/ready", controller.ready);
  // DMS-compatible alias used by release tooling.
  router.get("/", controller.ready);
  return router;
}

module.exports = { createHealthRouter };
