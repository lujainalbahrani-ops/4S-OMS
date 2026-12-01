"use strict";

const { hasTestDatabase, NO_DB_REASON, baseConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const db = require("../../src/config/db");
const migrator = require("../../src/db/migrator");

/**
 * Each run uses its own throw-away schema inside the test database, so
 * migration tests never interfere with other tests or leave state behind.
 */
describe("migration runner against PostgreSQL", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  const schema = `its_mig_${crypto.randomBytes(4).toString("hex")}`;
  let admin;
  let pool;
  let tmpDir;

  before(async () => {
    admin = db.createPool({ max: 1 });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = db.createPool({ max: 2, options: `-c search_path=${schema}` });
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "its-mig-db-"));
  });

  after(async () => {
    if (pool) await pool.end();
    if (admin) {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    }
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
  });

  test("applies the project migrations and records them in schema_migrations", async () => {
    const before = await migrator.status({ pool, migrationsDir: baseConfig.paths.migrationsDir });
    assert.equal(before.trackingTable, false);
    assert.ok(before.pending.includes("001_session_store.sql"));

    const applied = await migrator.migrateUp({ pool, migrationsDir: baseConfig.paths.migrationsDir, appliedBy: "test" });
    assert.ok(applied.includes("001_session_store.sql"));

    const { rows } = await pool.query("SELECT name, checksum, applied_by, execution_ms FROM schema_migrations ORDER BY name");
    assert.equal(rows[0].name, "001_session_store.sql");
    assert.equal(rows[0].checksum.length, 64);
    assert.equal(rows[0].applied_by, "test");

    const { rows: t } = await pool.query("SELECT to_regclass('sessions') AS t");
    assert.ok(t[0].t, "sessions table exists");
  });

  test("re-running is a no-op", async () => {
    const applied = await migrator.migrateUp({ pool, migrationsDir: baseConfig.paths.migrationsDir });
    assert.deepEqual(applied, []);
    const s = await migrator.status({ pool, migrationsDir: baseConfig.paths.migrationsDir });
    assert.deepEqual(s.pending, []);
  });

  test("a failing migration is rolled back completely and not recorded", async () => {
    await fs.writeFile(path.join(tmpDir, "001_ok.sql"), "BEGIN;\nCREATE TABLE fixture_ok (id int);\nCOMMIT;\n");
    await fs.writeFile(
      path.join(tmpDir, "002_broken.sql"),
      "BEGIN;\nCREATE TABLE fixture_partial (id int);\nSELECT * FROM table_that_does_not_exist;\nCOMMIT;\n"
    );
    await pool.query("DELETE FROM schema_migrations");
    await assert.rejects(migrator.migrateUp({ pool, migrationsDir: tmpDir }), /002_broken\.sql failed and was rolled back/);

    const { rows } = await pool.query("SELECT name FROM schema_migrations ORDER BY name");
    assert.deepEqual(rows.map((r) => r.name), ["001_ok.sql"]);
    const { rows: partial } = await pool.query("SELECT to_regclass('fixture_partial') AS t");
    assert.equal(partial[0].t, null, "no partial schema change may remain");
  });

  test("editing an applied migration is detected and blocks further runs", async () => {
    await fs.writeFile(path.join(tmpDir, "002_broken.sql"), "BEGIN;\nCREATE TABLE fixture_two (id int);\nCOMMIT;\n");
    await migrator.migrateUp({ pool, migrationsDir: tmpDir });
    await fs.writeFile(path.join(tmpDir, "001_ok.sql"), "BEGIN;\nCREATE TABLE fixture_ok (id bigint);\nCOMMIT;\n");

    const s = await migrator.status({ pool, migrationsDir: tmpDir });
    assert.deepEqual(s.mismatched, ["001_ok.sql"]);
    await assert.rejects(migrator.migrateUp({ pool, migrationsDir: tmpDir }), /changed on disk/);
  });
});
