"use strict";

const http = require("node:http");
const { getConfig } = require("./config/env");
const db = require("./config/db");
const logger = require("./utils/logger");
const { createApp } = require("./app");
const { ensureUploadDirectories } = require("./utils/uploadStorage");
const { checkReadiness } = require("./services/health.service");

const SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * Start the HTTP server.
 * - Development: starts even if the database is missing (logs a warning) so
 *   the frontend shell can be worked on.
 * - Production: refuses to start unless the database is reachable and all
 *   migrations are applied (fail closed).
 */
async function start({ port, host } = {}) {
  const config = getConfig();
  logger.setLevel(config.logLevel);

  if (config.session.secretEphemeral) {
    logger.warn("session_secret_ephemeral", { note: "SESSION_SECRET not set; using a random per-process secret" });
  }

  await ensureUploadDirectories(config.uploads.root);

  const readiness = await checkReadiness(config);
  if (!readiness.ready) {
    if (config.isProduction) {
      throw new Error(`Refusing to start: database=${readiness.database}, migrations=${readiness.migrations}`);
    }
    logger.warn("startup_not_ready", readiness);
  } else {
    logger.info("startup_database_ready", { database: config.db.name });
  }

  const app = createApp(config);
  const server = http.createServer(app);
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 120_000;

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port ?? config.port, host ?? config.host, () => {
      server.off("error", reject);
      resolve();
    });
  });
  const address = server.address();
  logger.info("server_listening", { host: address.address, port: address.port, env: config.nodeEnv });
  // Bell: the 15-minute attention check (overdue items, low stock, daily expiry). Not in tests.
  const stopChecks = !config.isTest && config.db.configured ? require("./services/alerts.service").startChecks() : () => {};
  // Session ended (Audit Log): tabs closed or gone silent, checked every minute. Not in tests.
  const stopPresence = !config.isTest && config.db.configured ? require("./services/presence.service").startSweep() : () => {};

  let stopping = null;
  function stop(reason = "stop") {
    if (stopping) return stopping;
    logger.info("server_stopping", { reason });
    stopChecks();
    stopPresence();
    stopping = (async () => {
      const closed = new Promise((resolve) => server.close(() => resolve()));
      server.closeIdleConnections();
      const timer = setTimeout(() => {
        logger.warn("server_force_closing_connections");
        server.closeAllConnections();
      }, SHUTDOWN_TIMEOUT_MS);
      timer.unref();
      await closed;
      clearTimeout(timer);
      await db.closePool();
      logger.info("server_stopped");
    })();
    return stopping;
  }

  return { server, app, port: address.port, stop };
}

module.exports = { start };
