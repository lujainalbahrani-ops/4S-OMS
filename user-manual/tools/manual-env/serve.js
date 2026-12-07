"use strict";

/**
 * Serve the real app against the its_manual demo schema on http://127.0.0.1:3299
 * (admin pages at /admin/, the technician phone form at /t/).
 *
 *   node user-manual/tools/manual-env/serve.js
 *
 * Stops cleanly on Ctrl+C, SIGTERM, or typing "q" + Enter.
 */

const ENV = require("./env");
const fs = require("node:fs");
const path = require("node:path");

async function main() {
  // The BQ FLEET Google connection made by seed.js, answered by an in-process fake (no network).
  let google = null;
  if (fs.existsSync(ENV.GOOGLE_FILE)) {
    google = JSON.parse(fs.readFileSync(ENV.GOOGLE_FILE, "utf8"));
    ENV.applyFakeGoogleEnv(google.integrationKey);
  }
  const config = ENV.safeConfig();
  if (google) {
    const googleAuth = require(path.join(ENV.PROJECT_ROOT, "src", "services", "googleAuth.service"));
    googleAuth.setFetchForTesting(ENV.fakeGoogleFetch(googleAuth.SHEETS_SCOPE, () => google.sheet));
  }
  const db = require(path.join(ENV.PROJECT_ROOT, "src", "config", "db"));
  const { rows } = await db.query("SELECT to_regclass('users') IS NOT NULL AS ok, current_schema() AS s");
  if (!rows[0].ok || rows[0].s !== ENV.SCHEMA) {
    await db.closePool();
    throw new Error(`Schema ${ENV.SCHEMA} is not seeded. Run: node user-manual/tools/manual-env/seed.js`);
  }
  const { start } = require(path.join(ENV.PROJECT_ROOT, "src", "server"));
  const srv = await start({ port: ENV.PORT, host: "127.0.0.1" });
  console.log(`4S-OMS demo (schema ${ENV.SCHEMA}, NODE_ENV=${config.nodeEnv}) on http://127.0.0.1:${srv.port}/admin/  ·  technician form /t/`);
  console.log('Stop with Ctrl+C or type "q" and Enter.');

  let stopping = false;
  const stop = async (why) => {
    if (stopping) return;
    stopping = true;
    console.log(`Stopping (${why})...`);
    try {
      await srv.stop(why);
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", () => stop("SIGINT"));
  process.on("SIGTERM", () => stop("SIGTERM"));
  if (process.stdin && !process.stdin.destroyed) {
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => {
      if (String(d).trim().toLowerCase() === "q") stop("q");
    });
    process.stdin.on("error", () => {});
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
