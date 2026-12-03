"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { hasTestDatabase, NO_DB_REASON, makeConfig, baseConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const db = require("../../src/config/db");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");
const { imeiCheckOk } = require("../../src/services/deviceImport.service");
const { buildStorageKey } = require("../../src/utils/uploadStorage");
const fileStore = require("../../src/services/files.service");
const maintenance = require("../../src/services/fileMaintenance.service");

/**
 * Files kept in PostgreSQL (migrations 022-023), end to end: upload, preview / download, access
 * control, no file bytes in lists, record -> file foreign keys, orphans and checksums, the copy of
 * files from disk, a restart, and a pg_dump backup restored with the file contents checked.
 * All data is fictional; the photos are a tiny PNG followed by random bytes (about 300 KB).
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const bigPng = () => Buffer.concat([PNG, crypto.randomBytes(300 * 1024)]);
/** Constraint names repeat in every test schema: look only in this test's own schema. */
const HERE = "connamespace = (SELECT oid FROM pg_namespace WHERE nspname = current_schema())";
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const imei = (n) => {
  const b = "35100000" + String(n).padStart(6, "0");
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(b + d)) return b + d;
  throw new Error("no check digit");
};
const iccid = (n) => "8900000000001" + String(n).padStart(5, "0");
const binary = (res, cb) => {
  const chunks = [];
  res.on("data", (c) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

/** pg_dump / pg_restore: PG_BIN, the PATH, or a standard Windows installation. */
function pgTool(name) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  const dirs = [process.env.PG_BIN, ...(process.env.PATH || "").split(path.delimiter)];
  if (process.platform === "win32") {
    const base = "C:\\Program Files\\PostgreSQL";
    if (fs.existsSync(base)) for (const v of fs.readdirSync(base).sort().reverse()) dirs.push(path.join(base, v, "bin"));
  }
  for (const d of dirs) if (d && fs.existsSync(path.join(d, exe))) return path.join(d, exe);
  return null;
}
/** Connection for the PostgreSQL tools through PG* variables, so no credential is on a command line. */
function pgEnv() {
  const u = new URL(baseConfig.db.url);
  return {
    ...process.env,
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
  };
}
function runTool(tool, args) {
  try {
    execFileSync(tool, args, { env: pgEnv(), stdio: ["ignore", "ignore", "pipe"] });
  } catch (err) {
    throw new Error(`${path.basename(tool)} failed: ${String(err.stderr || "").split("\n")[0]}`);
  }
}

describe("files kept in the database", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let config;
  let admin;
  let tga; // TGA Agent: Operations View Only
  let nobody; // signed in, no role
  let uploads;
  const ids = {};
  const photos = {}; // transaction id -> [{ id, bytes }]
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;

  async function signIn(email, onApp = app) {
    const agent = request.agent(onApp);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }
  const download = (agent, txId, photoId) => agent.get(`/api/admin/transactions/${txId}/photos/${photoId}`).buffer(true).parse(binary);

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-files-"));
    config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", TECHNICIAN_RATE_LIMIT_MAX: "1000", TECHNICIAN_SUBMISSION_ENABLED: "true", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "tga@test.local", displayName: "Test TGA", password: PW, roles: ["tga_agent"] });
    await env.createUser({ email: "nobody@test.local", displayName: "Test Nobody", password: PW, roles: [] });
    admin = await signIn("admin@test.local");
    tga = await signIn("tga@test.local");
    nobody = await signIn("nobody@test.local");
    ids.tech = (await q("INSERT INTO technicians (display_name) VALUES ('Test Tech Files') RETURNING id"))[0].id;
    for (const n of [1, 2]) {
      ids[`asset${n}`] = (await q("INSERT INTO assets (asset_no, description) VALUES ($1, 'TEST TRUCK') RETURNING id", [`900-09-00${n}`]))[0].id;
      ids[`gps${n}`] = (await q("INSERT INTO devices (device_type, imei, configuration_status, inventory_status) VALUES ('gps', $1, 'configured', 'available') RETURNING id", [imei(n)]))[0].id;
      ids[`sim${n}`] = (await q("INSERT INTO sim_cards (iccid, msisdn, sim_category, profile, status, provider_status) VALUES ($1, $2, 'gps', 'm2mlight', 'available', 'active') RETURNING id", [iccid(n), "96681000" + String(n).padStart(7, "0")]))[0].id;
    }
    const key = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    // Two operations, each with its own photos, sent through the technician form.
    for (const [n, count] of [[1, 2], [2, 1]]) {
      const files = Array.from({ length: count }, bigPng);
      let r = request(app).post("/api/technician/operations").set("X-Technician-Key", key);
      const fields = { technicianId: ids.tech, ownership: "company", performedAt: new Date(Date.now() - 3600_000).toISOString(), assetId: ids[`asset${n}`], category: "gps", operation: "new", newDeviceId: ids[`gps${n}`], newSimId: ids[`sim${n}`] };
      for (const [k, v] of Object.entries(fields)) r = r.field(k, String(v));
      files.forEach((b, i) => { r = r.attach("photos", b, { filename: `photo${i}.png`, contentType: "image/png" }); });
      await r.expect(201);
      const txId = (await q("SELECT id FROM transactions WHERE asset_id = $1", [ids[`asset${n}`]]))[0].id;
      const rows = await q("SELECT id, sha256 FROM attachments WHERE transaction_id = $1", [txId]);
      photos[txId] = rows.map((row) => ({ id: row.id, bytes: files.find((b) => sha(b) === row.sha256) }));
      ids[`tx${n}`] = txId;
    }
  });

  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("upload: the photos are stored as bytea with type, size and checksum; preview and download return the same bytes", async () => {
    const rows = await q("SELECT a.storage_key, a.sha256 AS a_sha, s.sha256, s.size_bytes, s.mime_type, s.content FROM attachments a JOIN stored_files s USING (storage_key)");
    assert.equal(rows.length, 3);
    for (const r of rows) {
      assert.ok(Buffer.isBuffer(r.content), "bytea, not text / Base64");
      assert.deepEqual([r.mime_type, r.size_bytes, r.sha256, r.a_sha], ["image/png", r.content.length, sha(r.content), sha(r.content)]);
    }
    const p = photos[ids.tx1][0];
    const res = await download(admin, ids.tx1, p.id).expect(200);
    assert.ok(res.body.equals(p.bytes), "same bytes as uploaded");
    assert.equal(res.headers["content-type"], "image/png");
    assert.equal(res.headers["content-disposition"], "inline");
    assert.match(res.headers["cache-control"], /^private/);
    assert.deepEqual(fs.readdirSync(path.join(uploads, "tmp")), [], "nothing is left on disk");
  });

  test("lists and records never carry file bytes, and never read the file table", async () => {
    const seen = [];
    const original = env.pool.query.bind(env.pool);
    env.pool.query = (...args) => {
      seen.push(String(args[0] && (args[0].text || args[0])));
      return original(...args);
    };
    let list;
    let one;
    let started;
    try {
      started = Date.now();
      list = await admin.get("/api/admin/transactions?status=pending").expect(200);
      one = await admin.get(`/api/admin/transactions/${ids.tx1}`).expect(200);
    } finally {
      env.pool.query = original;
    }
    const elapsed = Date.now() - started;
    assert.ok(seen.some((s) => /FROM attachments/i.test(s)), "the queries were captured (the record reads its photo list)");
    assert.ok(!seen.some((s) => /stored_files/i.test(s)), "no query touches stored_files");
    for (const res of [list, one]) {
      assert.ok(res.text.length < 20_000, `small response (${res.text.length} bytes)`);
      assert.ok(!res.text.includes(photos[ids.tx1][0].bytes.subarray(0, 300).toString("base64")), "no Base64 file contents");
    }
    assert.deepEqual(Object.keys(one.body.data.photos[0]).sort(), ["id", "mimeType", "sizeBytes"]);
    assert.ok(elapsed < 2000, `list and record answered in ${elapsed} ms`);
    // Opening a photo reads exactly that one file.
    const seenOpen = [];
    env.pool.query = (...args) => {
      seenOpen.push(String(args[0] && (args[0].text || args[0])));
      return original(...args);
    };
    try {
      await download(admin, ids.tx1, photos[ids.tx1][0].id).expect(200);
    } finally {
      env.pool.query = original;
    }
    assert.equal(seenOpen.filter((s) => /FROM stored_files WHERE storage_key = \$1/.test(s)).length, 1);
  });

  test("access: signed-out 401, no permission 403, another operation's photo 404 (no IDOR), View Only role allowed", async () => {
    const p1 = photos[ids.tx1][0].id;
    const p2 = photos[ids.tx2][0].id;
    await request(app).get(`/api/admin/transactions/${ids.tx1}/photos/${p1}`).expect(401);
    await nobody.get(`/api/admin/transactions/${ids.tx1}/photos/${p1}`).expect(403);
    await admin.get(`/api/admin/transactions/${ids.tx1}/photos/${p2}`).expect(404);
    await admin.get(`/api/admin/transactions/${ids.tx2}/photos/${p1}`).expect(404);
    await admin.get(`/api/admin/transactions/${ids.tx1}/photos/not-a-uuid`).expect(404);
    await admin.get(`/api/admin/transactions/${ids.tx1}/photos/${crypto.randomUUID()}`).expect(404);
    assert.ok((await download(tga, ids.tx1, p1).expect(200)).body.equals(photos[ids.tx1][0].bytes));
    // Files are never public static files.
    const keyPath = (await q("SELECT storage_key FROM attachments LIMIT 1"))[0].storage_key;
    for (const url of [`/${keyPath}`, `/uploads/${keyPath}`, `/storage/uploads/${keyPath}`]) {
      const res = await request(app).get(url);
      assert.ok([401, 403, 404].includes(res.status), `${url} is not served (${res.status})`);
      assert.ok(!(res.body && Buffer.isBuffer(res.body) && res.body.length > 300 * 1024), "no file bytes");
    }
  });

  test("links: every record -> file foreign key is in place and validated; a file in use cannot be deleted", async () => {
    const cons = await q(`SELECT conname, convalidated FROM pg_constraint WHERE conname = ANY($1) AND ${HERE} ORDER BY conname`, [maintenance.OWNERS.map((o) => o.constraint)]);
    assert.equal(cons.length, 5);
    assert.ok(cons.every((c) => c.convalidated), "validated on a new database");
    const used = (await q("SELECT storage_key FROM attachments LIMIT 1"))[0].storage_key;
    await assert.rejects(env.pool.query("DELETE FROM stored_files WHERE storage_key = $1", [used]), (e) => e.code === "23503");
    await assert.rejects(
      env.pool.query("INSERT INTO attachments (transaction_id, storage_key, mime_type, size_bytes, sha256) VALUES ($1, $2, 'image/png', 10, $3)", [ids.tx1, buildStorageKey("operations", ".png"), sha("x")]),
      (e) => e.code === "23503"
    );
    await fileStore.remove([used]); // the best-effort cleanup cannot remove a file in use either
    assert.equal((await q("SELECT count(*)::int AS n FROM stored_files WHERE storage_key = $1", [used]))[0].n, 1);
  });

  test("files:check finds files without a record and checksum mismatches; --delete-orphans removes only old orphans", async () => {
    const old = buildStorageKey("operations", ".png");
    const fresh = buildStorageKey("operations", ".png");
    const bad = buildStorageKey("operations", ".png");
    const b = bigPng();
    await fileStore.save({ storageKey: old, mimeType: "image/png", buffer: b });
    await q("UPDATE stored_files SET created_at = now() - interval '2 hours' WHERE storage_key = $1", [old]);
    await fileStore.save({ storageKey: fresh, mimeType: "image/png", buffer: b });
    await fileStore.save({ storageKey: bad, mimeType: "image/png", buffer: b, sha256: sha("something else") });
    const r = await maintenance.check();
    assert.equal(r.files, 6);
    assert.deepEqual([r.orphans.count, r.orphans.olderThanGrace, r.orphans.deleted], [3, 1, 0]);
    assert.equal(r.checksumMismatches, 1);
    assert.ok(r.missing.every((m) => m.n === 0));
    const d = await maintenance.check({ deleteOrphans: true });
    assert.equal(d.orphans.deleted, 1);
    assert.equal((await q("SELECT count(*)::int AS n FROM stored_files WHERE storage_key = $1", [old]))[0].n, 0);
    assert.equal((await q("SELECT count(*)::int AS n FROM attachments a JOIN stored_files s USING (storage_key)"))[0].n, 3, "files in use are kept");
    await q("DELETE FROM stored_files WHERE storage_key = ANY($1)", [[fresh, bad]]);
  });

  test("files:to-db on a database from before migration 022: copies from disk, verifies checksums, repeatable, deletes nothing", async () => {
    // Recreate an old database: the key is not validated and some photos exist only on disk.
    await q("ALTER TABLE attachments DROP CONSTRAINT attachments_stored_file_fk");
    const onDisk = (key, buffer) => {
      const full = path.join(uploads, ...key.split("/"));
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, buffer);
      return full;
    };
    const addRecord = (key, buffer) => q("INSERT INTO attachments (transaction_id, storage_key, mime_type, size_bytes, sha256) VALUES ($1, $2, 'image/png', $3, $4)", [ids.tx2, key, buffer.length, sha(buffer)]);
    const diskOnly = buildStorageKey("operations", ".png");
    const diskBytes = bigPng();
    const diskFile = onDisk(diskOnly, diskBytes);
    await addRecord(diskOnly, diskBytes);
    const differs = buildStorageKey("operations", ".png"); // the disk copy is not the stored copy
    const stored = bigPng();
    await fileStore.save({ storageKey: differs, mimeType: "image/png", buffer: stored });
    onDisk(differs, bigPng());
    await addRecord(differs, stored);
    const lost = buildStorageKey("operations", ".png"); // neither on disk nor in the database
    await addRecord(lost, bigPng());
    await q("ALTER TABLE attachments ADD CONSTRAINT attachments_stored_file_fk FOREIGN KEY (storage_key) REFERENCES stored_files (storage_key) ON DELETE RESTRICT NOT VALID");

    const first = (await maintenance.copyFromDisk(uploads)).find((r) => r.label === "technician photos");
    assert.deepEqual(
      [first.recorded, first.copied, first.already, first.verified, first.mismatched, first.notInDatabase],
      [6, 1, 4, 4, 1, 1]
    );
    const copied = (await q("SELECT content, sha256 FROM stored_files WHERE storage_key = $1", [diskOnly]))[0];
    assert.ok(copied.content.equals(diskBytes));
    assert.equal(copied.sha256, sha(diskBytes));
    assert.ok(fs.existsSync(diskFile), "the disk copy is not deleted");
    const links = await maintenance.validateLinks();
    assert.match(links.find((l) => l.label === "technician photos").state, /not validated: 1 record/);
    assert.equal((await maintenance.check()).missing.find((m) => m.label === "technician photos").n, 1);

    // Run again: nothing copied twice, no duplicates.
    const again = (await maintenance.copyFromDisk(uploads)).find((r) => r.label === "technician photos");
    assert.deepEqual([again.copied, again.already], [0, 5]);
    assert.equal((await q("SELECT count(*)::int AS n FROM stored_files WHERE storage_key = $1", [diskOnly]))[0].n, 1);

    // Once the two problem records are dealt with, the key is validated.
    await q("DELETE FROM attachments WHERE storage_key = ANY($1)", [[lost, differs]]);
    await q("DELETE FROM stored_files WHERE storage_key = $1", [differs]);
    assert.equal((await maintenance.validateLinks()).find((l) => l.label === "technician photos").state, "checked (validated now)");
    assert.equal((await q(`SELECT convalidated FROM pg_constraint WHERE conname = 'attachments_stored_file_fk' AND ${HERE}`))[0].convalidated, true);
  });

  test("restart: a new application process with a new connection pool serves the same files", async () => {
    const pool2 = db.createPool({ max: 2, options: `-c search_path=${env.schema}` });
    db.setPoolForTesting(pool2);
    try {
      const app2 = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
      const agent = await signIn("admin@test.local", app2);
      for (const [txId, list] of Object.entries(photos)) {
        for (const p of list) assert.ok((await download(agent, txId, p.id).expect(200)).body.equals(p.bytes));
      }
    } finally {
      db.setPoolForTesting(env.pool);
      await pool2.end();
    }
  });

  test("backup and restore: pg_dump of the database includes the files; after a restore they match byte for byte", { skip: !pgTool("pg_dump") && "pg_dump / pg_restore not found (set PG_BIN)" }, async () => {
    const before = await q("SELECT storage_key, sha256, encode(sha256(content), 'hex') AS actual FROM stored_files ORDER BY storage_key");
    assert.ok(before.length >= 4);
    const dump = path.join(uploads, "backup.dump");
    runTool(pgTool("pg_dump"), ["--format=custom", `--schema=${env.schema}`, `--file=${dump}`]);
    assert.ok(fs.statSync(dump).size > 900 * 1024, "the backup holds the file bytes (about 1 MB of photos)");

    // Lose everything, then restore from the backup.
    const adminPool = db.createPool({ max: 1 });
    try {
      await adminPool.query(`DROP SCHEMA ${env.schema} CASCADE`);
      runTool(pgTool("pg_restore"), ["--no-owner", `--dbname=${pgEnv().PGDATABASE}`, dump]);
    } finally {
      await adminPool.end();
    }
    const pool2 = db.createPool({ max: 2, options: `-c search_path=${env.schema}` });
    db.setPoolForTesting(pool2);
    try {
      const after = (await pool2.query("SELECT storage_key, sha256, encode(sha256(content), 'hex') AS actual FROM stored_files ORDER BY storage_key")).rows;
      assert.deepEqual(after, before);
      assert.ok(after.every((r) => r.sha256 === r.actual), "every restored file matches its checksum");
      const cons = (await pool2.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE conname = ANY($1) AND convalidated AND ${HERE}`, [maintenance.OWNERS.map((o) => o.constraint)])).rows[0].n;
      assert.equal(cons, 5, "the foreign keys are restored");
      const app2 = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
      const agent = await signIn("admin@test.local", app2);
      const p = photos[ids.tx1][0];
      assert.ok((await download(agent, ids.tx1, p.id).expect(200)).body.equals(p.bytes), "the app serves the restored photo");
    } finally {
      db.setPoolForTesting(env.pool);
      await pool2.end();
    }
  });
});
