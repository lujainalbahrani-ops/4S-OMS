"use strict";

require("../helpers/testEnv");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { extractBody, checksum, readMigrationFiles, MigrationError } = require("../../src/db/migrator");
const { getConfig } = require("../../src/config/env");

test("extractBody accepts a comment header and strips the BEGIN/COMMIT wrapper", () => {
  const body = extractBody("-- header\n-- more\n\nBEGIN;\nCREATE TABLE t (id int);\nCOMMIT;\n\n", "001_t.sql");
  assert.equal(body, "CREATE TABLE t (id int);");
});

test("extractBody rejects files without the transactional wrapper", () => {
  assert.throws(() => extractBody("CREATE TABLE t (id int);\nCOMMIT;", "x.sql"), /BEGIN/);
  assert.throws(() => extractBody("BEGIN;\nCREATE TABLE t (id int);\n", "x.sql"), /COMMIT/);
  assert.throws(() => extractBody("BEGIN;\nCOMMIT;", "x.sql"), /empty/);
});

test("extractBody rejects psql meta-commands and nested transaction control", () => {
  assert.throws(() => extractBody("BEGIN;\n\\connect other\nCOMMIT;", "x.sql"), MigrationError);
  assert.throws(() => extractBody("BEGIN;\nSELECT 1;\nCOMMIT;\nBEGIN;\nSELECT 2;\nCOMMIT;", "x.sql"), /nested/);
});

test("extractBody allows PL/pgSQL BEGIN ... END blocks", () => {
  const sql = "BEGIN;\nCREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$\nBEGIN\n  PERFORM 1;\nEND;\n$$;\nCOMMIT;";
  assert.match(extractBody(sql, "x.sql"), /PERFORM 1/);
});

test("checksum ignores CRLF vs LF line endings", () => {
  assert.equal(checksum("BEGIN;\r\nSELECT 1;\r\nCOMMIT;\r\n"), checksum("BEGIN;\nSELECT 1;\nCOMMIT;\n"));
  assert.notEqual(checksum("SELECT 1;"), checksum("SELECT 2;"));
});

test("readMigrationFiles enforces naming and unique numbering", async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "its-mig-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, "001_first.sql"), "BEGIN;\nSELECT 1;\nCOMMIT;\n");
  await fs.writeFile(path.join(dir, "notes.txt"), "ignored");
  assert.deepEqual((await readMigrationFiles(dir)).map((f) => f.name), ["001_first.sql"]);

  await fs.writeFile(path.join(dir, "001_second.sql"), "BEGIN;\nSELECT 1;\nCOMMIT;\n");
  await assert.rejects(readMigrationFiles(dir), /Duplicate migration number 001/);
  await fs.rm(path.join(dir, "001_second.sql"));

  await fs.writeFile(path.join(dir, "2_BadName.sql"), "BEGIN;\nSELECT 1;\nCOMMIT;\n");
  await assert.rejects(readMigrationFiles(dir), /Invalid migration file name/);
});

test("the repository's own migrations are all well-formed", async () => {
  const files = await readMigrationFiles(getConfig().paths.migrationsDir);
  assert.ok(files.length >= 1);
  assert.equal(files[0].name, "001_session_store.sql");
});
