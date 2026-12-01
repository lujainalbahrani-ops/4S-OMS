"use strict";

const healthService = require("../services/health.service");
const pkg = require("../../package.json");

function createHealthController(config) {
  return {
    live(req, res) {
      res.json({
        success: true,
        data: { status: "ok", service: pkg.name, version: pkg.version, uptimeSeconds: Math.round(process.uptime()) },
      });
    },

    async ready(req, res) {
      const result = await healthService.checkReadiness(config);
      res.status(result.ready ? 200 : 503).json({
        success: result.ready,
        data: { status: result.ready ? "ready" : "not_ready", ...result },
      });
    },
  };
}

module.exports = { createHealthController };
