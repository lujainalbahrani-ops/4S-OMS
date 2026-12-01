"use strict";

/**
 * Installations Tracking System - process entry point.
 * Starts the HTTP server and wires graceful shutdown (SIGINT/SIGTERM from
 * Ctrl+C locally, or PM2 in a future deployment).
 */

const logger = require("./src/utils/logger");
const { start } = require("./src/server");

async function main() {
  let instance;
  try {
    instance = await start();
  } catch (err) {
    logger.error("startup_failed", { error: err });
    process.exit(1);
  }

  const shutdown = (signal) => {
    instance
      .stop(signal)
      .then(() => process.exit(0))
      .catch((err) => {
        logger.error("shutdown_failed", { error: err });
        process.exit(1);
      });
  };
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));

  process.on("unhandledRejection", (reason) => logger.error("unhandled_rejection", { error: reason }));
  process.on("uncaughtException", (err) => {
    logger.error("uncaught_exception", { error: err });
    shutdown("uncaughtException");
  });
}

main();
