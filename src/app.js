"use strict";

const path = require("node:path");
const express = require("express");
const logger = require("./utils/logger");
const requestContext = require("./middleware/requestContext");
const requestLogger = require("./middleware/requestLogger");
const { securityHeaders, corsPolicy } = require("./middleware/security");
const { notFound, errorHandler } = require("./middleware/errorHandler");
const { createApiRouter } = require("./routes");

/**
 * Build the Express application. No network listener is opened here;
 * see src/server.js. `deps` lets tests inject a session store or limiters.
 */
function createApp(config, deps = {}) {
  logger.setLevel(config.logLevel);
  const app = express();

  app.disable("x-powered-by");
  app.locals.sessionCookieName = config.session.name;
  app.locals.sessionRememberMs = config.session.rememberDays * 24 * 60 * 60 * 1000;
  // Shown to signed-in users as the environment label (Live / Local development / Test).
  app.locals.environment = config.isProduction ? "production" : config.isTest ? "test" : "development";
  app.set("trust proxy", config.trustProxy ? 1 : false);
  app.set("query parser", "simple");

  app.use(requestContext);
  if (config.logLevel !== "silent") app.use(requestLogger());
  app.use(securityHeaders(config));
  app.use(corsPolicy(config));

  app.use("/api", createApiRouter(config, deps));

  // Static frontend (admin shell, future technician PWA). Upload storage is
  // outside this directory and is never served statically.
  const staticOptions = { dotfiles: "ignore", index: "index.html", maxAge: config.isProduction ? "1h" : 0, redirect: true };
  app.get("/", (req, res) => res.redirect(302, "/admin/"));
  app.use(express.static(config.paths.publicDir, staticOptions));
  app.get("/favicon.ico", (req, res) => res.sendFile(path.join(config.paths.publicDir, "shared", "img", "favicon.svg")));

  app.use(notFound(config));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
