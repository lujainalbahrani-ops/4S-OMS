#!/usr/bin/env node
"use strict";

/**
 * Production configuration pre-flight check (Sprint 8, go-live preparation). LOCAL ONLY:
 * it reads an environment file and checks it the way the app would start in production,
 * plus the deployment rules in DEPLOYMENT_PREPARATION.md. It never connects to a database
 * or any server and never prints a value (only the names of the variables at fault).
 *
 *   node scripts/preflight.js --env-file <path to the production env file> [--target replit]
 *
 * --target replit checks a Replit deployment instead of the company server: the app listens on
 * 0.0.0.0 behind Replit's proxy (set by the .replit run command), files are kept in the database,
 * and the database user is the one Replit creates.
 *
 * Exit code 0 = no errors (warnings may remain), 1 = errors, 2 = usage.
 */

const fs = require("node:fs");
const path = require("node:path");
const dotenv = require("dotenv");
const { buildConfig, describeDatabaseUrl, PROJECT_ROOT } = require("../src/config/env");

const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/**
 * Check one set of variables (as parsed from the env file). `devEnv` is the local .env, used
 * only to make sure no development secret is reused in production.
 */
function checkEnv(source, { devEnv = {}, target = "server" } = {}) {
  const errors = [];
  const warnings = [];
  const replit = target === "replit";
  const v = { ...source, NODE_ENV: "production" };
  if (source.NODE_ENV && source.NODE_ENV.trim() !== "production") errors.push("NODE_ENV must be production");

  let config = null;
  try {
    config = buildConfig(v);
  } catch (err) {
    String(err.message).replace(/^Refusing to start in production:\n/, "").split("\n").map((s) => s.replace(/^\s*-\s*/, "").trim()).filter(Boolean).forEach((m) => errors.push(m));
  }

  if (!replit && (v.HOST || "127.0.0.1") !== "127.0.0.1") errors.push("HOST must be 127.0.0.1 (the app is reached only through nginx)");
  if (!/^(1|true|yes|on)$/i.test(String(v.TRUST_PROXY || ""))) errors.push(replit ? "TRUST_PROXY must be true behind Replit's proxy (secure cookies and client IPs for the rate limits)" : "TRUST_PROXY must be true behind nginx (secure cookies and client IPs for the rate limits)");
  const port = Number.parseInt(v.PORT || "3100", 10);
  if (!replit && [3000, 3002, 3018, 5001, 33000, 33010].includes(port)) errors.push("PORT is used by DMS or another app on the server; use the approved free port");
  if (!/^https:\/\/[^/]+/i.test(v.APP_BASE_URL || "")) errors.push(replit ? "APP_BASE_URL must be the https:// address of the published app" : "APP_BASE_URL must be the https:// address of the approved subdomain");

  if (v.DATABASE_URL) {
    try {
      const db = describeDatabaseUrl(v.DATABASE_URL);
      if (/(^|_)test$/i.test(db.database) || /_dev$/i.test(db.database)) errors.push("DATABASE_URL names a development or test database");
      if (!replit && !LOCAL.has(db.host) && !db.host.startsWith("/") && !/[?&]sslmode=(require|verify-ca|verify-full)\b/i.test(v.DATABASE_URL)) {
        warnings.push("DATABASE_URL points at another host without sslmode=require; use TLS or a local socket");
      }
      let user = "";
      try {
        user = decodeURIComponent(new URL(v.DATABASE_URL).username || "");
      } catch {
        user = "";
      }
      if (/^(postgres|root|admin)$/i.test(user) || /ddl|owner/i.test(user)) {
        if (replit) warnings.push("DATABASE_URL uses the database owner (normal on Replit, which creates the user)");
        else errors.push("DATABASE_URL must use the least-privilege app role, not the owner / superuser");
      }
    } catch {
      // buildConfig already reported an unreadable DATABASE_URL.
    }
  }

  // Files are kept in the database (migration 022); UPLOADS_ROOT only holds in-flight uploads (tmp/).
  const uploads = v.UPLOADS_ROOT || "";
  if (!replit && (!uploads || !path.isAbsolute(uploads))) errors.push("UPLOADS_ROOT must be an absolute path to the shared uploads folder");
  else if (!replit && path.resolve(uploads).startsWith(path.resolve(PROJECT_ROOT))) errors.push("UPLOADS_ROOT must be outside the release folder (photos must survive a release)");

  const pool = Number.parseInt(v.DB_POOL_MAX || "10", 10);
  if (pool > 10) warnings.push("DB_POOL_MAX above 10 (the shared PostgreSQL server has limited connections)");
  if (/^(debug|trace)$/i.test(v.LOG_LEVEL || "")) warnings.push("LOG_LEVEL debug/trace in production may log too much; use info");
  if (/^(1|true|yes|on)$/i.test(String(v.TECHNICIAN_SUBMISSION_ENABLED || ""))) warnings.push("TECHNICIAN_SUBMISSION_ENABLED is on: only once the technician access mechanism is approved");
  if ((v.CORS_ORIGIN || "").trim()) warnings.push("CORS_ORIGIN is set; the app is same-origin and does not need it");

  if (v.GOOGLE_CLIENT_ID || v.GOOGLE_CLIENT_SECRET) {
    if (!/^[0-9a-f]{64}$/i.test(v.INTEGRATION_SECRET_KEY || "")) errors.push("INTEGRATION_SECRET_KEY (64 hex characters) is required to store the Google token encrypted");
    if (!/^https:\/\//i.test(v.GOOGLE_REDIRECT_URI || "")) errors.push("GOOGLE_REDIRECT_URI must be the https:// callback on the approved subdomain");
    else if (v.APP_BASE_URL && !String(v.GOOGLE_REDIRECT_URI).startsWith(String(v.APP_BASE_URL).replace(/\/+$/, "") + "/")) {
      errors.push("GOOGLE_REDIRECT_URI must be on APP_BASE_URL");
    }
    if (!v.BQ_FLEET_SPREADSHEET_ID) warnings.push("BQ_FLEET_SPREADSHEET_ID is empty: the BQ FLEET sync will not run");
  } else {
    warnings.push("Google is not configured: the BQ FLEET sync stays off until GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are set");
  }

  for (const k of ["SESSION_SECRET", "INTEGRATION_SECRET_KEY", "GOOGLE_CLIENT_SECRET", "DATABASE_URL"]) {
    if (v[k] && devEnv[k] && v[k] === devEnv[k]) errors.push(`${k} is the same as in the local development .env; production needs its own`);
  }
  const placeholders = Object.keys(v).filter((k) => /CHANGE_ME/i.test(String(v[k])));
  if (placeholders.length) errors.push(`Placeholder values still in: ${placeholders.sort().join(", ")}`);
  if (v.SESSION_SECRET && v.INTEGRATION_SECRET_KEY && !placeholders.length && v.SESSION_SECRET === v.INTEGRATION_SECRET_KEY) errors.push("SESSION_SECRET and INTEGRATION_SECRET_KEY must be different");

  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings: [...new Set(warnings)], config };
}

function main(argv) {
  const i = argv.indexOf("--env-file");
  const file = i !== -1 ? argv[i + 1] : null;
  // --from-environment: check the variables of this shell (e.g. Replit Secrets) instead of a file.
  const fromEnv = argv.includes("--from-environment");
  const t = argv.indexOf("--target");
  const target = t !== -1 ? argv[t + 1] : "server";
  if ((!file && !fromEnv) || !["server", "replit"].includes(target)) {
    console.error("Usage: node scripts/preflight.js (--env-file <production env file> | --from-environment) [--target replit]");
    return 2;
  }
  if (file && !fs.existsSync(file)) {
    console.error("The env file was not found.");
    return 2;
  }
  const source = fromEnv ? { ...process.env } : dotenv.parse(fs.readFileSync(file));
  const devPath = path.join(PROJECT_ROOT, ".env");
  const devEnv = fs.existsSync(devPath) && (fromEnv || path.resolve(devPath) !== path.resolve(file)) ? dotenv.parse(fs.readFileSync(devPath)) : {};
  const r = checkEnv(source, { devEnv, target });
  console.log(`4S-OMS production configuration check${target === "replit" ? " for Replit" : ""} (nothing is connected; no values are shown)\n`);
  r.errors.forEach((m) => console.log(`  ERROR    ${m}`));
  r.warnings.forEach((m) => console.log(`  WARNING  ${m}`));
  if (!r.errors.length && !r.warnings.length) console.log("  All checks passed.");
  const nvmrc = path.join(PROJECT_ROOT, ".nvmrc");
  if (fs.existsSync(nvmrc)) console.log(`\n  Node.js on this machine: ${process.versions.node} (.nvmrc: ${fs.readFileSync(nvmrc, "utf8").trim()}; agree the server version with the administrator)`);
  console.log(`\n${r.errors.length} error(s), ${r.warnings.length} warning(s).`);
  return r.ok ? 0 : 1;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));

module.exports = { checkEnv };
