"use strict";

const { hasTestDatabase, NO_DB_REASON, baseConfig, makeConfig } = require("../helpers/testEnv");
const { test, describe, after, before } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const db = require("../../src/config/db");
const migrator = require("../../src/db/migrator");
const { createApp } = require("../../src/app");

describe("local PostgreSQL connectivity", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  before(async () => {
    // The real (public-schema) test database is brought up to date so readiness can pass.
    await migrator.migrateUp({ pool: db.getPool(), migrationsDir: baseConfig.paths.migrationsDir });
  });
  after(() => db.closePool());

  test("connects to the disposable local test database", async () => {
    const { rows } = await db.query("SELECT current_database() AS name, 1 + 1 AS two");
    assert.equal(rows[0].two, 2);
    assert.match(rows[0].name, /_test/);
  });

  test("parameterised queries are used for values", async () => {
    const hostile = "'; DROP TABLE schema_migrations; --";
    const { rows } = await db.query("SELECT $1::text AS v", [hostile]);
    assert.equal(rows[0].v, hostile);
  });

  test("withTransaction commits on success and rolls back on failure", async () => {
    const pool = db.getPool();
    // A real scratch table (temp tables are per-connection and the pool may switch connections).
    await db.query("DROP TABLE IF EXISTS its_tx_probe");
    await db.query("CREATE TABLE its_tx_probe (v int)");
    try {
      await db.withTransaction((c) => c.query("INSERT INTO its_tx_probe VALUES (1)"), { pool });
      await assert.rejects(
        db.withTransaction(async (c) => {
          await c.query("INSERT INTO its_tx_probe VALUES (2)");
          throw new Error("simulated failure");
        }, { pool }),
        /simulated failure/
      );
      const { rows } = await db.query("SELECT array_agg(v ORDER BY v) AS vs FROM its_tx_probe");
      assert.deepEqual(rows[0].vs, [1]);
    } finally {
      await db.query("DROP TABLE IF EXISTS its_tx_probe");
    }
  });

  test("readiness endpoint reports the database as ready", async () => {
    const app = createApp(makeConfig());
    const res = await request(app).get("/api/health/ready").expect(200);
    assert.equal(res.body.data.database, "ok");
    assert.equal(res.body.data.migrations, "up_to_date");
  });
});
