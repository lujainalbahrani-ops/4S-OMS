"use strict";

/**
 * Environment for the user-manual demo dataset. Require this FIRST (before anything from src/).
 *
 *  - NODE_ENV=test, so the app only ever uses TEST_DATABASE_URL from .env.test (a *_test database).
 *  - Every node-postgres pool in the process uses the dedicated schema its_manual (PGOPTIONS).
 *  - Uploads go to a scratch folder outside the repository.
 *  - The technician form accepts submissions; rate limits are raised for scripted use.
 *
 * Nothing here reads or prints values from .env / .env.test.
 */

const fs = require("node:fs");
const path = require("node:path");

const SCHEMA = "its_manual";
const SCRATCH = "C:\\Users\\Lujain Al-Bahrani\\AppData\\Local\\Temp\\claude\\s\\089800169916\\scratchpad";
const UPLOADS_ROOT = path.join(SCRATCH, "manual-uploads");
const ACCOUNTS_FILE = path.join(SCRATCH, "manual-accounts.json");
const PROJECT_ROOT = path.resolve(__dirname, "..", "..", "..");
const PORT = 3299;

process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "silent";
process.env.PGOPTIONS = `-c search_path=${SCHEMA}`;
process.env.UPLOADS_ROOT = UPLOADS_ROOT;
process.env.TECHNICIAN_SUBMISSION_ENABLED = "true";
process.env.LOGIN_RATE_LIMIT_MAX = "100000";
process.env.API_RATE_LIMIT_MAX = "100000";
process.env.TECHNICIAN_RATE_LIMIT_MAX = "100000";

fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

/** Load the app config and refuse to go on unless it is the disposable *_test database. */
function safeConfig() {
  const { getConfig } = require(path.join(PROJECT_ROOT, "src", "config", "env"));
  const config = getConfig();
  if (!config.isTest) throw new Error("Refusing: config.isTest is not true");
  if (!config.db.configured || !/_test$/i.test(String(config.db.name || ""))) {
    throw new Error("Refusing: the configured database name does not end in _test");
  }
  return config;
}

/**
 * Fictional Google settings (the BQ FLEET sheet is served by a fake, in-process "Google":
 * no request ever leaves the machine). Must run before the app config is first loaded.
 */
const GOOGLE_FILE = path.join(SCRATCH, "manual-google.json");
const SHEET_ID = "manual-preview-sheet";
function applyFakeGoogleEnv(integrationKey) {
  process.env.GOOGLE_CLIENT_ID = "manual-preview.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "manual-preview-client-secret";
  process.env.BQ_FLEET_SPREADSHEET_ID = SHEET_ID;
  process.env.BQ_FLEET_SHEET_NAME = "BQFLEET FULL";
  process.env.INTEGRATION_SECRET_KEY = integrationKey;
}
/** A fetch replacement answering Google's token and Sheets endpoints with fictional data. */
function fakeGoogleFetch(sheetsScope, getValues) {
  return (url, init = {}) => {
    const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: async () => body });
    const u = String(url);
    if (u === "https://oauth2.googleapis.com/token") {
      const form = new URLSearchParams(init.body);
      if (form.get("grant_type") === "authorization_code") {
        if (form.get("code") !== "good-code") return json(400, { error: "invalid_grant" });
        const idToken = ["x", Buffer.from(JSON.stringify({ email: "fleet.owner@example.test", email_verified: true })).toString("base64url"), "sig"].join(".");
        return json(200, { access_token: "fake-access", refresh_token: "fake-refresh", id_token: idToken, scope: `openid email ${sheetsScope}` });
      }
      if (form.get("grant_type") === "refresh_token") return json(200, { access_token: "fake-access-2" });
      return json(400, { error: "unsupported_grant_type" });
    }
    if (u === "https://oauth2.googleapis.com/revoke") return json(200, {});
    if (u.startsWith(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/`)) return json(200, { values: getValues() });
    return json(404, {});
  };
}

module.exports = { SCHEMA, SCRATCH, UPLOADS_ROOT, ACCOUNTS_FILE, GOOGLE_FILE, PROJECT_ROOT, PORT, safeConfig, applyFakeGoogleEnv, fakeGoogleFetch };
