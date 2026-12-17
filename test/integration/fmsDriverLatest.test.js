"use strict";

const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { hasTestDatabase, NO_DB_REASON, makeConfig, baseConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");
const db = require("../../src/config/db");
const migrator = require("../../src/db/migrator");

/** FMS Updates: only the latest driver change of an asset waits (17 Dec 2026). Fictional data. */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";

describe("FMS Updates - only the latest driver change waits", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let operator;
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const one = async (sql, p) => (await q(sql, p))[0];
  const driverTasks = () => q("SELECT id, reference, status, what, before_rows, superseded_by_task_id FROM fms_tasks WHERE task_type = 'driver' AND asset_id = $1 ORDER BY created_at, reference", [ids.asset]);

  before(async () => {
    env = await setupIsolatedDb();
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    operator = request.agent(app);
    await operator.post("/api/auth/login").send({ email: "operator@test.local", password: PW }).expect(200);
    const dep = (await one("SELECT id FROM departments ORDER BY sort_order LIMIT 1")).id;
    ids.asset = (await one("INSERT INTO assets (asset_no, description, department_id) VALUES ('936-01-001', 'TEST TRUCK', $1) RETURNING id", [dep])).id;
    const emp = async (b, n) => (await one("INSERT INTO employees (badge, full_name, is_active, source_present) VALUES ($1, $2, true, true) RETURNING id", [b, n])).id;
    ids.e1 = await emp("93601", "Test Driver One");
    ids.e2 = await emp("93602", "Test Driver Two");
  });

  after(async () => {
    if (env) await env.teardown();
  });

  const assign = (e) => operator.put(`/api/admin/assets/${ids.asset}/driver`).send({ employeeId: e }).expect(200);
  const unassign = () => operator.delete(`/api/admin/assets/${ids.asset}/driver`).expect(200);

  test("a change that is undone leaves nothing waiting", async () => {
    await assign(ids.e1);
    await unassign();
    const t = await driverTasks();
    assert.deepEqual(t.map((x) => [x.status, x.superseded_by_task_id]), [["superseded", null]], "no new task: the FMS still shows No driver");
    const waiting = (await operator.get("/api/admin/fms?status=waiting&kind=driver").expect(200)).body.data;
    assert.equal(waiting.total, 0);
    const shown = (await operator.get(`/api/admin/fms/${t[0].id}`).expect(200)).body.data;
    assert.deepEqual([shown.status, shown.supersededBy], ["superseded", null]);
  });

  test("a second change replaces the waiting one, keeping the oldest Before", async () => {
    await assign(ids.e1);
    await assign(ids.e2);
    const t = (await driverTasks()).slice(1);
    assert.equal(t.length, 2);
    assert.deepEqual([t[0].status, t[0].superseded_by_task_id], ["superseded", t[1].id]);
    assert.equal(t[1].status, "waiting");
    assert.equal(t[1].what, "No driver → Test Driver Two (93602)");
    assert.deepEqual(t[1].before_rows, [["Driver", "No driver"]]);

    const waiting = (await operator.get("/api/admin/fms?status=waiting&kind=driver").expect(200)).body.data;
    assert.deepEqual(waiting.items.map((x) => x.reference), [t[1].reference]);
    const all = (await operator.get("/api/admin/fms?status=all&kind=driver").expect(200)).body.data;
    assert.equal(all.items.find((x) => x.reference === t[0].reference).supersededBy, t[1].reference);
    const res = await operator.post(`/api/admin/fms/${t[0].id}/confirm`).send({}).expect(409);
    assert.match(res.body.message, /newer driver change replaced/);
  });

  test("a confirmed update is never replaced; the screenshot case (removed, then a new driver) becomes one update", async () => {
    const t3 = (await driverTasks()).pop();
    await operator.post(`/api/admin/fms/${t3.id}/confirm`).send({}).expect(200);
    await unassign();
    await assign(ids.e1);
    const t = await driverTasks();
    const [conf, removed, latest] = t.slice(-3);
    assert.deepEqual([conf.id, conf.status], [t3.id, "confirmed"]);
    assert.deepEqual([removed.status, removed.superseded_by_task_id], ["superseded", latest.id]);
    assert.equal(latest.status, "waiting");
    assert.equal(latest.what, "Test Driver Two (93602) → Test Driver One (93601)");
    assert.deepEqual(latest.before_rows, [["Driver", "Test Driver Two (93602)"]]);
    assert.equal((await operator.get("/api/admin/fms?status=waiting&kind=driver").expect(200)).body.data.total, 1);
  });
});

describe("migration 036 merges driver updates already waiting", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  const schema = `its_mig_${crypto.randomBytes(4).toString("hex")}`;
  let admin;
  let pool;
  let tmpDir;

  before(async () => {
    admin = db.createPool({ max: 1 });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = db.createPool({ max: 2, options: `-c search_path=${schema}` });
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "its-mig36-"));
  });

  after(async () => {
    if (pool) await pool.end();
    if (admin) {
      await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await admin.end();
    }
    if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
  });

  test("keeps the newest per asset with the oldest Before; undone changes leave nothing waiting", async () => {
    const dir = baseConfig.paths.migrationsDir;
    for (const f of await fs.readdir(dir)) if (f < "036_") await fs.copyFile(path.join(dir, f), path.join(tmpDir, f));
    await migrator.migrateUp({ pool, migrationsDir: tmpDir, appliedBy: "test" });

    const dep = (await pool.query("SELECT id FROM departments ORDER BY sort_order LIMIT 1")).rows[0].id;
    const asset = async (no) => (await pool.query("INSERT INTO assets (asset_no, description, department_id) VALUES ($1, 'TEST TRUCK', $2) RETURNING id", [no, dep])).rows[0].id;
    const [x, y, z] = [await asset("936-02-001"), await asset("936-02-002"), await asset("936-02-003")];
    let n = 0;
    const task = async (a, from, to, extra = "") => {
      n += 1;
      await pool.query(
        `INSERT INTO fms_tasks (reference, task_type, asset_id, what, before_rows, after_rows, triggered_by_label, created_at)
         VALUES ($1, 'driver', $2, $3, $4, $5, 'Changed by Test', now() - make_interval(mins => $6))`,
        [`FMS-${String(900 + n).padStart(6, "0")}`, a, `${from} → ${to}${extra}`, JSON.stringify([["Driver", from]]), JSON.stringify([["Driver", to]]), 100 - n]
      );
    };
    // x: the screenshot case; y: changed and changed back; z: only one waiting.
    await task(x, "Test A (1)", "No driver");
    await task(x, "No driver", "Test B (2)", " (moved to 936-09-009)");
    await task(y, "Test A (1)", "No driver");
    await task(y, "No driver", "Test A (1)");
    await task(z, "No driver", "Test C (3)");

    await migrator.migrateUp({ pool, migrationsDir: dir, appliedBy: "test" });
    const rows = (await pool.query("SELECT reference, status, what, before_rows, superseded_by_task_id, (SELECT reference FROM fms_tasks s WHERE s.id = f.superseded_by_task_id) AS by FROM fms_tasks f ORDER BY reference")).rows;
    assert.deepEqual(rows.map((r) => [r.reference, r.status, r.by]), [
      ["FMS-000901", "superseded", "FMS-000902"],
      ["FMS-000902", "waiting", null],
      ["FMS-000903", "superseded", null],
      ["FMS-000904", "superseded", null],
      ["FMS-000905", "waiting", null],
    ]);
    assert.equal(rows[1].what, "Test A (1) → Test B (2) (moved to 936-09-009)");
    assert.deepEqual(rows[1].before_rows, [["Driver", "Test A (1)"]]);
    assert.equal(rows[4].what, "No driver → Test C (3)");
  });
});
