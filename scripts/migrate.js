#!/usr/bin/env node
"use strict";

/**
 * Migration CLI (local development database only).
 *   npm run db:migrate          apply pending migrations
 *   npm run db:migrate:status   show applied / pending migrations
 *
 * The connection string passes the same local-only and DMS-name guards as the
 * application (src/config/env.js).
 */

const { getConfig } = require("../src/config/env");
const db = require("../src/config/db");
const migrator = require("../src/db/migrator");

async function main() {
  const command = process.argv[2] || "status";
  const config = getConfig();
  if (!config.db.configured) {
    console.error("DATABASE_URL is not set. Copy .env.example to .env and configure your LOCAL database.");
    process.exit(2);
  }
  console.log(`Database: ${config.db.name} on ${config.db.host} (${config.nodeEnv})`);
  const pool = db.getPool();
  try {
    if (command === "up") {
      const applied = await migrator.migrateUp({ pool, migrationsDir: config.paths.migrationsDir, log: (m) => console.log(`  ${m}`) });
      console.log(applied.length ? `Applied ${applied.length} migration(s).` : "Database is up to date.");
    } else if (command === "status") {
      const s = await migrator.status({ pool, migrationsDir: config.paths.migrationsDir });
      console.log(`Tracking table: ${s.trackingTable ? "present" : "not created yet"}`);
      console.log(`Applied (${s.applied.length}): ${s.applied.join(", ") || "-"}`);
      console.log(`Pending (${s.pending.length}): ${s.pending.join(", ") || "-"}`);
      if (s.mismatched.length) console.log(`CHECKSUM MISMATCH: ${s.mismatched.join(", ")}`);
      if (s.missingFiles.length) console.log(`Applied but missing on disk: ${s.missingFiles.join(", ")}`);
      if (s.mismatched.length) process.exitCode = 1;
    } else {
      console.error(`Unknown command "${command}". Use "up" or "status".`);
      process.exitCode = 2;
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    await db.closePool();
  }
}

main();
