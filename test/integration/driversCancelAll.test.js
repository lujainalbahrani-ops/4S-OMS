"use strict";

const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");

/**
 * Duplicate Drivers → Cancel all assignments is all or nothing: a failure part way through, or a
 * change to the driver's assignments while it runs, leaves every assignment, FMS update and audit
 * entry as it was. Fictional data.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";

describe("Duplicate Drivers - Cancel all assignments is atomic", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let operator;
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const one = async (sql, p) => (await q(sql, p))[0];

  const active = async (employeeId) => (await q("SELECT asset_id FROM driver_assignments WHERE employee_id = $1 AND ended_at IS NULL ORDER BY asset_id", [employeeId])).map((r) => r.asset_id);
  const cleanupTasks = async (assetIds) => (await one("SELECT count(*)::int AS n FROM fms_tasks WHERE task_type = 'driver' AND asset_id = ANY($1::uuid[])", [assetIds])).n;
  const unassignAudits = async (assetIds) => (await one("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'asset.driver_unassigned' AND entity_id = ANY($1::uuid[])", [assetIds])).n;
  const cancelAll = (employeeId, assetIds) => operator.post(`/api/admin/drivers/duplicates/employees/${employeeId}/cancel-all`).send({ assetIds });

  before(async () => {
    env = await setupIsolatedDb();
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    operator = request.agent(app);
    await operator.post("/api/auth/login").send({ email: "operator@test.local", password: PW }).expect(200);
    const dep = (await one("SELECT id FROM departments ORDER BY sort_order LIMIT 1")).id;
    const asset = async (no) => (await one("INSERT INTO assets (asset_no, description, department_id) VALUES ($1, 'TEST TRUCK', $2) RETURNING id", [no, dep])).id;
    const emp = async (b, n) => (await one("INSERT INTO employees (badge, full_name, is_active, source_present) VALUES ($1, $2, true, true) RETURNING id", [b, n])).id;
    ids.e1 = await emp("93701", "Test Driver Seventy-One");
    ids.e2 = await emp("93702", "Test Driver Seventy-Two");
    ids.e1Assets = [await asset("937-01-001"), await asset("937-01-002"), await asset("937-01-003")];
    ids.e2Assets = [await asset("937-02-001"), await asset("937-02-002")];
    for (const a of ids.e1Assets) await q("INSERT INTO driver_assignments (asset_id, employee_id, source) VALUES ($1, $2, 'import')", [a, ids.e1]);
    for (const a of ids.e2Assets) await q("INSERT INTO driver_assignments (asset_id, employee_id, source) VALUES ($1, $2, 'import')", [a, ids.e2]);
  });

  after(async () => {
    if (env) await env.teardown();
  });

  test("a failure part way through rolls back every assignment, FMS update and audit entry", async () => {
    // Fail the second FMS update of the request, after the first assignment was already ended.
    await q(`CREATE FUNCTION test_fail_second_cleanup() RETURNS trigger LANGUAGE plpgsql AS $f$
             BEGIN
               IF EXISTS (SELECT 1 FROM fms_tasks WHERE created_at = now() AND what LIKE '%(duplicate drivers clean-up)') THEN
                 RAISE EXCEPTION 'test: FMS update failed';
               END IF;
               RETURN NEW;
             END $f$`);
    await q("CREATE TRIGGER test_fail_second_cleanup BEFORE INSERT ON fms_tasks FOR EACH ROW EXECUTE FUNCTION test_fail_second_cleanup()");
    try {
      await cancelAll(ids.e1, ids.e1Assets).expect(500);
    } finally {
      await q("DROP TRIGGER test_fail_second_cleanup ON fms_tasks");
      await q("DROP FUNCTION test_fail_second_cleanup()");
    }
    assert.deepEqual(await active(ids.e1), [...ids.e1Assets].sort(), "no assignment was ended");
    assert.equal(await cleanupTasks(ids.e1Assets), 0, "no FMS update was kept");
    assert.equal(await unassignAudits(ids.e1Assets), 0, "no audit entry was kept");

    // The same request succeeds once nothing fails, and writes everything.
    const left = (await cancelAll(ids.e1, ids.e1Assets).expect(200)).body.data;
    assert.equal(left.items.some((g) => g.badge === "93701"), false);
    assert.deepEqual(await active(ids.e1), []);
    assert.equal(await cleanupTasks(ids.e1Assets), 3);
    assert.equal(await unassignAudits(ids.e1Assets), 3);
  });

  test("an assignment changed while the request runs: nothing is cancelled", async () => {
    // Another change ends one of the driver's assignments and has not committed yet.
    const other = await env.pool.connect();
    let pending;
    try {
      await other.query("BEGIN");
      await other.query("UPDATE driver_assignments SET ended_at = now(), end_reason = 'unassigned' WHERE asset_id = $1 AND employee_id = $2 AND ended_at IS NULL", [ids.e2Assets[1], ids.e2]);

      pending = cancelAll(ids.e2, ids.e2Assets).then((r) => r);
      // Wait until the request is blocked on that assignment's lock, then let the other change commit.
      let waiting = false;
      for (let i = 0; i < 100 && !waiting; i++) {
        waiting = (await one("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).n > 0;
        if (!waiting) await new Promise((r) => setTimeout(r, 50));
      }
      assert.ok(waiting, "the request waits for the other change");
      await other.query("COMMIT");
    } catch (err) {
      await other.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      other.release();
    }

    const res = await pending;
    assert.equal(res.status, 409);
    assert.match(res.body.message, /no longer assigned to more than one asset|have changed/);
    assert.deepEqual(await active(ids.e2), [ids.e2Assets[0]], "the remaining assignment was not cancelled");
    assert.equal(await cleanupTasks(ids.e2Assets), 0, "no FMS update was made");
    assert.equal(await unassignAudits(ids.e2Assets), 0, "no audit entry was made");
  });
});
