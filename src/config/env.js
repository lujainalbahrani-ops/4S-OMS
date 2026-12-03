"use strict";

/**
 * Single place that reads environment variables, applies defaults and
 * validates them. Every other module reads configuration from here.
 *
 * Safety rules enforced here:
 *  - Outside production, the database host must be local (loopback / socket).
 *  - DMS database names are always refused.
 *  - Under the test runner, the database name must end in "_test".
 *  - Production fails closed on weak or missing secrets.
 */

const path = require("node:path");
const crypto = require("node:crypto");
const dotenv = require("dotenv");

const PROJECT_ROOT = path.resolve(__dirname, "..", "..");

const LOCAL_DB_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const FORBIDDEN_DB_NAME_PATTERNS = [/^bqs/i, /dms/i];
const PLACEHOLDER_PATTERN = /CHANGE_ME/i;

class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

function loadDotenv(nodeEnv) {
  // Tests never read the developer's .env, so a dev database URL cannot leak into tests.
  const file = nodeEnv === "test" ? ".env.test" : ".env";
  dotenv.config({ path: path.join(PROJECT_ROOT, file), quiet: true });
}

function toBool(value, fallback) {
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).trim().toLowerCase());
}

function toInt(value, fallback, { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER, name } = {}) {
  if (value === undefined || value === "") return fallback;
  const n = Number.parseInt(String(value), 10);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new ConfigError(`${name || "value"} must be an integer between ${min} and ${max}`);
  }
  return n;
}

function toList(value) {
  if (!value) return [];
  return String(value)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Parse a PostgreSQL connection string and return { host, database }.
 * Accepts postgres:// and postgresql:// URLs.
 */
function describeDatabaseUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new ConfigError("DATABASE_URL is not a valid connection URL");
  }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) {
    throw new ConfigError("DATABASE_URL must use the postgres:// or postgresql:// scheme");
  }
  const socketHost = parsed.searchParams.get("host");
  const host = (socketHost || parsed.hostname || "localhost").toLowerCase();
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  return { host, database };
}

function isLocalHost(host) {
  // A host starting with "/" is a Unix socket directory, which is local by definition.
  return LOCAL_DB_HOSTS.has(host) || host.startsWith("/");
}

/**
 * Guard against ever pointing this application at a non-local or DMS database
 * during development or testing.
 */
function assertSafeDatabaseUrl(url, { nodeEnv, label = "DATABASE_URL" }) {
  const { host, database } = describeDatabaseUrl(url);
  if (!database) throw new ConfigError(`${label} must name a database`);

  for (const pattern of FORBIDDEN_DB_NAME_PATTERNS) {
    if (pattern.test(database)) {
      throw new ConfigError(
        `${label} points at database "${database}", which looks like a DMS database. ` +
          "This application must use its own database."
      );
    }
  }
  if (nodeEnv !== "production" && !isLocalHost(host)) {
    throw new ConfigError(
      `${label} host "${host}" is not local. Development and tests may only use a local PostgreSQL server.`
    );
  }
  if (nodeEnv === "test" && !/_test(_[a-z0-9_]+)?$/i.test(database)) {
    throw new ConfigError(`${label} database "${database}" must end in "_test" when running tests.`);
  }
  return { host, database };
}

function buildConfig(source = process.env) {
  const nodeEnv = (source.NODE_ENV || "development").trim();
  if (!["development", "test", "production"].includes(nodeEnv)) {
    throw new ConfigError('NODE_ENV must be one of "development", "test" or "production"');
  }
  const isProduction = nodeEnv === "production";
  const isTest = nodeEnv === "test";

  // In tests, TEST_DATABASE_URL is the only database the app may use.
  const databaseUrl = (isTest ? source.TEST_DATABASE_URL : source.DATABASE_URL) || "";
  let database = null;
  if (databaseUrl) {
    database = assertSafeDatabaseUrl(databaseUrl, {
      nodeEnv,
      label: isTest ? "TEST_DATABASE_URL" : "DATABASE_URL",
    });
  }

  let sessionSecret = source.SESSION_SECRET || "";
  const weakSecret = !sessionSecret || sessionSecret.length < 32 || PLACEHOLDER_PATTERN.test(sessionSecret);
  let sessionSecretEphemeral = false;
  if (weakSecret && !isProduction) {
    // Local convenience only: a random per-process secret (sessions reset on restart).
    sessionSecret = crypto.randomBytes(48).toString("hex");
    sessionSecretEphemeral = true;
  }

  // DATABASE_SSL (optional): "no-verify" = encrypted without checking the certificate (Replit's
  // production database, as Replit recommends), "verify" = encrypted and checked, unset = as the URL says.
  const sslMode = String(source.DATABASE_SSL || "").trim().toLowerCase();
  if (sslMode && !["no-verify", "verify"].includes(sslMode)) throw new ConfigError('DATABASE_SSL must be "no-verify", "verify" or empty');

  const uploadsRoot = path.resolve(PROJECT_ROOT, source.UPLOADS_ROOT || "./storage/uploads");
  const publicDir = path.join(PROJECT_ROOT, "src", "public");

  const config = {
    projectRoot: PROJECT_ROOT,
    nodeEnv,
    isProduction,
    isTest,
    host: source.HOST || "127.0.0.1",
    port: toInt(source.PORT, 3100, { min: 0, max: 65535, name: "PORT" }),
    appBaseUrl: source.APP_BASE_URL || "",
    trustProxy: toBool(source.TRUST_PROXY, false),
    corsOrigins: toList(source.CORS_ORIGIN),
    logLevel: source.LOG_LEVEL || (isTest ? "silent" : isProduction ? "info" : "debug"),
    db: {
      url: databaseUrl,
      configured: Boolean(databaseUrl),
      host: database ? database.host : null,
      name: database ? database.database : null,
      poolMax: toInt(source.DB_POOL_MAX, 10, { min: 1, max: 50, name: "DB_POOL_MAX" }),
      ssl: sslMode || null,
      idleTimeoutMs: 60_000,
      connectionTimeoutMs: 3_000,
    },
    session: {
      secret: sessionSecret,
      secretEphemeral: sessionSecretEphemeral,
      name: source.SESSION_NAME || "its.sid",
      ttlHours: toInt(source.SESSION_TTL_HOURS, 12, { min: 1, max: 24 * 30, name: "SESSION_TTL_HOURS" }),
      // "Remember me on this device" at sign-in: the session then lasts this many days (renewed while in use).
      rememberDays: toInt(source.SESSION_REMEMBER_DAYS, 30, { min: 1, max: 90, name: "SESSION_REMEMBER_DAYS" }),
      cookieSecure: toBool(source.COOKIE_SECURE, isProduction),
      tableName: "sessions",
    },
    auth: {
      bcryptCost: 12,
      passwordMinLength: toInt(source.PASSWORD_MIN_LENGTH, 12, { min: 8, max: 128, name: "PASSWORD_MIN_LENGTH" }),
    },
    technician: {
      submissionEnabled: toBool(source.TECHNICIAN_SUBMISSION_ENABLED, false),
    },
    // BQ FLEET Google Sheet, read with the business owner's Google account (docs/GOOGLE_SHEETS_SETUP.md).
    google: {
      clientId: source.GOOGLE_CLIENT_ID || "",
      clientSecret: source.GOOGLE_CLIENT_SECRET || "",
      redirectUri: source.GOOGLE_REDIRECT_URI || "http://127.0.0.1:3100/api/admin/integrations/google/callback",
      configured: Boolean(source.GOOGLE_CLIENT_ID && source.GOOGLE_CLIENT_SECRET && !PLACEHOLDER_PATTERN.test(source.GOOGLE_CLIENT_ID)),
      spreadsheetId: source.BQ_FLEET_SPREADSHEET_ID || "",
      sheetName: source.BQ_FLEET_SHEET_NAME || "BQFLEET FULL",
    },
    // 32-byte key (64 hex characters) that encrypts stored integration tokens.
    integrationSecretKey: /^[0-9a-f]{64}$/i.test(source.INTEGRATION_SECRET_KEY || "") ? source.INTEGRATION_SECRET_KEY : "",
    uploads: {
      root: uploadsRoot,
      maxFileBytes: toInt(source.UPLOAD_MAX_FILE_MB, 10, { min: 1, max: 100, name: "UPLOAD_MAX_FILE_MB" }) * 1024 * 1024,
      maxFilesPerRequest: toInt(source.UPLOAD_MAX_FILES_PER_REQUEST, 20, {
        min: 1,
        max: 100,
        name: "UPLOAD_MAX_FILES_PER_REQUEST",
      }),
      allowedTypes: toList(source.UPLOAD_ALLOWED_TYPES || "image/jpeg,image/png,image/webp"),
    },
    rateLimits: {
      apiPerMinute: toInt(source.API_RATE_LIMIT_MAX, 600, { min: 1, name: "API_RATE_LIMIT_MAX" }),
      loginPer15Minutes: toInt(source.LOGIN_RATE_LIMIT_MAX, 20, { min: 1, name: "LOGIN_RATE_LIMIT_MAX" }),
      technicianPerMinute: toInt(source.TECHNICIAN_RATE_LIMIT_MAX, 30, { min: 1, name: "TECHNICIAN_RATE_LIMIT_MAX" }),
    },
    paths: {
      publicDir,
      migrationsDir: path.join(PROJECT_ROOT, "sql", "migrations"),
    },
  };

  if (uploadsRoot === publicDir || uploadsRoot.startsWith(publicDir + path.sep)) {
    throw new ConfigError("UPLOADS_ROOT must not be inside src/public (uploaded files must stay private)");
  }

  if (isProduction) {
    const problems = [];
    if (weakSecret) problems.push("SESSION_SECRET must be at least 32 characters and not a placeholder");
    if (!config.db.configured) problems.push("DATABASE_URL is required");
    if (!config.session.cookieSecure) problems.push("COOKIE_SECURE must be true in production");
    if (config.corsOrigins.includes("*")) problems.push("CORS_ORIGIN must not be *");
    if (problems.length) throw new ConfigError(`Refusing to start in production:\n - ${problems.join("\n - ")}`);
  }

  return Object.freeze(config);
}

let cached = null;

function getConfig() {
  if (!cached) {
    loadDotenv((process.env.NODE_ENV || "development").trim());
    cached = buildConfig(process.env);
  }
  return cached;
}

/** Test helper: forget the cached config so a test can rebuild it. */
function resetConfigForTests() {
  cached = null;
}

module.exports = {
  getConfig,
  buildConfig,
  assertSafeDatabaseUrl,
  describeDatabaseUrl,
  resetConfigForTests,
  ConfigError,
  PROJECT_ROOT,
};
