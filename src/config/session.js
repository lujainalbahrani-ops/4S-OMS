"use strict";

const session = require("express-session");
const connectPgSimple = require("connect-pg-simple");
const db = require("./db");
const logger = require("../utils/logger");

/**
 * Server-side sessions for Operators and System Administrators, stored in the
 * PostgreSQL "sessions" table (created by migration 001). Technicians never
 * receive a session.
 *
 * The session middleware is mounted only on /api/auth and /api/admin, so
 * health checks and the technician surface never touch the session store.
 */
function createSessionMiddleware(config, { store } = {}) {
  let sessionStore = store;
  if (!sessionStore && db.isConfigured()) {
    const PgStore = connectPgSimple(session);
    sessionStore = new PgStore({
      pool: db.getPool(),
      tableName: config.session.tableName,
      createTableIfMissing: false, // schema is owned by migrations
      pruneSessionInterval: config.isTest ? false : 15 * 60,
      errorLog: (...args) => logger.error("session_store_error", { detail: args.map(String).join(" ") }),
    });
  }
  if (!sessionStore) {
    if (config.isProduction) throw new Error("A PostgreSQL session store is required in production");
    // Development/test without a database: in-memory store (sessions lost on restart).
    logger.warn("session_store_memory", { reason: "DATABASE_URL not configured" });
    sessionStore = new session.MemoryStore();
  }

  return session({
    name: config.session.name,
    secret: config.session.secret,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    proxy: config.trustProxy,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: config.session.cookieSecure,
      maxAge: config.session.ttlHours * 60 * 60 * 1000,
      path: "/",
    },
  });
}

module.exports = { createSessionMiddleware };
