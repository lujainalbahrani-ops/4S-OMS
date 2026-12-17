"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");
const { imeiCheckOk } = require("../../src/services/deviceImport.service");

/** Sprint 6 part 1: Dashboard, notifications (bell), Duplicate Drivers · No Driver. Fictional data. */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const imei = (n) => {
  const b = "35200000" + String(n).padStart(6, "0");
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(b + d)) return b + d;
  throw new Error("no check digit");
};

describe("Sprint 6 - dashboard, notifications and duplicate drivers", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  let key;
  let uploads;
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const one = async (sql, p) => (await q(sql, p))[0];

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-dash-"));
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", TECHNICIAN_RATE_LIMIT_MAX: "1000", TECHNICIAN_SUBMISSION_ENABLED: "true", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    key = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    ids.tech = (await one("INSERT INTO technicians (display_name) VALUES ('Test Tech Six') RETURNING id")).id;
    const depts = await q("SELECT id, name FROM departments ORDER BY sort_order LIMIT 2");
    ids.depA = depts[0].id;
    ids.depB = depts[1].id;
    const asset = async (no, dep) => (await one("INSERT INTO assets (asset_no, description, department_id) VALUES ($1, $2, $3) RETURNING id", [no, "TEST TRACTOR", dep])).id;
    ids.a1 = await asset("904-01-001", ids.depA);
    ids.a2 = await asset("904-01-002", ids.depA);
    ids.a3 = await asset("904-01-003", ids.depB);
    const dev = async (n, type, st) => (await one("INSERT INTO devices (device_type, imei, serial_number, configuration_status, inventory_status) VALUES ($1, $2, $3, $4, $5) RETURNING id", [type, imei(n), type === "dashcam" ? "TSTDC" + n : null, n === 3 ? "configured" : "requires_configuration", st])).id;
    const sim = async (n) => (await one("INSERT INTO sim_cards (iccid, sim_category, profile, status) VALUES ($1, 'gps', 'm2mlight', 'available') RETURNING id", ["8900000000000" + String(n).padStart(6, "0")])).id;
    const inst = (a, type, d, s) => q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, source) VALUES ($1, $2, $3, $4, 'import')", [a, type, d, s]);
    await inst(ids.a1, "gps", await dev(1, "gps", "installed"), await sim(1));
    await inst(ids.a1, "dashcam", await dev(11, "dashcam", "installed"), null);
    await inst(ids.a2, "gps", await dev(2, "gps", "installed"), await sim(2));
    await inst(ids.a3, "gps", await dev(3, "gps", "installed"), await sim(3));
    ids.stockGps = await dev(4, "gps", "available");
    ids.stockSim = await sim(4);
    // One driver on two assets (a duplicate), a3 never had a driver, a2 had one removed.
    const emp = async (b, n) => (await one("INSERT INTO employees (badge, full_name, is_active, source_present) VALUES ($1, $2, true, true) RETURNING id", [b, n])).id;
    ids.e1 = await emp("90061", "Test Driver Sixty-One");
    ids.e2 = await emp("90062", "Test Driver Sixty-Two");
    await q("INSERT INTO driver_assignments (asset_id, employee_id, source) VALUES ($1, $2, 'import'), ($3, $2, 'import')", [ids.a1, ids.e1, ids.a3]);
    await q("INSERT INTO driver_assignments (asset_id, employee_id, source, ended_at, end_reason) VALUES ($1, $2, 'import', now(), 'unassigned')", [ids.a2, ids.e2]);
  });
  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("notifications: a submission notifies approvers only; marking read is per user", async () => {
    // Performed earlier today in Riyadh (UTC+3), also just after midnight, so the "today" ranking below counts it.
    const now = Date.now();
    const riyadhDayStart = Math.floor((now + 3 * 3600_000) / 86_400_000) * 86_400_000 - 3 * 3600_000;
    const performedAt = new Date(Math.max(now - 3600_000, Math.floor((riyadhDayStart + now) / 2))).toISOString();
    // The technician link made in before() notified the System Administrator; start from a read bell.
    await admin.post("/api/admin/notifications/read").send({}).expect(200);
    const res = await request(app).post("/api/technician/operations").set("X-Technician-Key", key)
      .field("technicianId", ids.tech).field("ownership", "company").field("performedAt", performedAt)
      .field("assetId", ids.a1).field("category", "gps").field("operation", "dev").field("newDeviceId", ids.stockGps).field("newSimId", ids.stockSim)
      .field("oldDeviceGoesTo", "available").field("oldSimBecomes", "available")
      .attach("photos", PNG, { filename: "p.png", contentType: "image/png" }).expect(201);
    ids.tx = (await one("SELECT id FROM transactions WHERE reference = $1", [res.body.data.reference])).id;
    const mine = (await admin.get("/api/admin/notifications").expect(200)).body.data;
    assert.equal(mine.unread, 1);
    assert.match(mine.items[0].title, /^New operation to review: Device replacement · GPS · 904-01-001$/);
    assert.equal(mine.items[0].link, `/admin/approvals.html?tx=${ids.tx}`);
    const theirs = (await operator.get("/api/admin/notifications").expect(200)).body.data;
    assert.equal(theirs.items.length, 0, "operators cannot approve, so they are not notified");
    const after1 = (await admin.post("/api/admin/notifications/read").send({ id: mine.items[0].id }).expect(200)).body.data;
    assert.deepEqual([after1.unread, after1.items.length], [0, 0], "a read notification leaves the bell");
    await admin.post("/api/admin/notifications/read").send({ id: "nope" }).expect(404);
    const counts = (await admin.get("/api/admin/dashboard/counts").expect(200)).body.data;
    assert.deepEqual(counts, { approvals: 1, fms: 0, drivers: 1, offline: 0 });
    assert.deepEqual((await operator.get("/api/admin/dashboard/counts").expect(200)).body.data, { fms: 0, drivers: 1, offline: 0 });
  });

  test("dashboard: installed figures follow the department filter; stock and Public SIMs do not", async () => {
    const all = (await operator.get("/api/admin/dashboard").expect(200)).body.data;
    assert.deepEqual(all.installed, { assets: 3, gps: 3, dashcam: 1, aiCameras: 0, weightSensors: 0, pwas: 0 });
    assert.deepEqual([all.pending.approvals, all.pending.duplicateDrivers, all.attention.withoutDriver], [1, 1, 1]);
    assert.deepEqual(all.attention.configuration, { gps: 3, dashcam: 1, installedOnly: false }, "installed and in stock");
    assert.deepEqual(all.types, [{ type: "TEST TRACTOR", total: 3, withDashcam: 1 }]);
    assert.equal(all.departments.length, 2);
    assert.equal(all.stock.threshold, 80);
    assert.deepEqual(all.stock.items.slice(0, 1), [{ label: "GPS devices", available: 0, low: true }], "the stock GPS is reserved by the pending operation");
    assert.equal(all.attention.usage, null, "no consumption file yet");

    const b = (await operator.get(`/api/admin/dashboard?departmentId=${ids.depB}`).expect(200)).body.data;
    assert.deepEqual([b.installed.gps, b.installed.dashcam, b.pending.approvals, b.pending.duplicateDrivers, b.attention.withoutDriver], [1, 0, 0, 1, 0]);
    assert.deepEqual(b.attention.configuration, { gps: 0, dashcam: 0, installedOnly: true });
    assert.deepEqual(b.departments, []);
    assert.deepEqual(b.stock, all.stock);
    await operator.get("/api/admin/dashboard?departmentId=bad").expect(400);

    // The ranking counts approved operations.
    await admin.post(`/api/admin/transactions/${ids.tx}/approve`).send({}).expect(200);
    const r = (await operator.get("/api/admin/dashboard?period=today").expect(200)).body.data;
    assert.deepEqual(r.ranking, [{ name: "Test Tech Six", n: 1 }]);
    assert.deepEqual((await operator.get(`/api/admin/dashboard?period=all&departmentId=${ids.depB}`).expect(200)).body.data.ranking, []);
  });

  test("Duplicate Drivers: inspect, cancel one assignment (FMS update), the driver leaves the list; No Driver shows the last driver", async () => {
    const dup = (await operator.get("/api/admin/drivers/duplicates").expect(200)).body.data;
    assert.equal(dup.total, 1);
    assert.deepEqual(dup.items[0].assets.map((a) => a.assetNo), ["904-01-001", "904-01-003"]);
    const left = (await operator.post(`/api/admin/drivers/duplicates/${ids.a3}/cancel`).send({}).expect(200)).body.data;
    assert.equal(left.total, 0);
    const da = await one("SELECT end_reason FROM driver_assignments WHERE asset_id = $1 AND employee_id = $2", [ids.a3, ids.e1]);
    assert.equal(da.end_reason, "duplicate_cancelled");
    const task = await one("SELECT what FROM fms_tasks WHERE task_type = 'driver' AND asset_id = $1", [ids.a3]);
    assert.match(task.what, /Test Driver Sixty-One \(90061\) → No driver \(duplicate drivers clean-up\)/);
    await operator.post(`/api/admin/drivers/duplicates/${ids.a1}/cancel`).send({}).expect(409);

    const nod = (await operator.get("/api/admin/drivers/no-driver").expect(200)).body.data;
    assert.deepEqual(nod.items.map((a) => a.assetNo), ["904-01-002", "904-01-003"]);
    const a3 = nod.items.find((a) => a.assetNo === "904-01-003");
    assert.deepEqual([a3.lastDriver.badge, a3.lastDriver.endReason, a3.lastDriver.endedBy], ["90061", "duplicate_cancelled", "Test Operator"]);
    const filtered = (await operator.get(`/api/admin/drivers/no-driver?departmentId=${ids.depA}&q=904`).expect(200)).body.data;
    assert.deepEqual(filtered.items.map((a) => a.assetNo), ["904-01-002"]);
    await request(app).get("/api/admin/drivers/duplicates").expect(401);
  });

  test("Duplicate Drivers: cancel all assignments of a driver (one FMS update each); a changed list cancels nothing", async () => {
    // Imported assignments create no FMS update, so the earlier driver updates count as entered in the FMS.
    await q("UPDATE fms_tasks SET status = 'confirmed', confirmed_at = now() WHERE task_type = 'driver' AND status = 'waiting'");
    await q("INSERT INTO driver_assignments (asset_id, employee_id, source) VALUES ($1, $2, 'import'), ($3, $2, 'import')", [ids.a2, ids.e2, ids.a3]);
    const dup = (await operator.get("/api/admin/drivers/duplicates").expect(200)).body.data;
    assert.deepEqual(dup.items.map((g) => [g.badge, g.assets.map((a) => a.assetNo)]), [["90062", ["904-01-002", "904-01-003"]]]);
    const url = `/api/admin/drivers/duplicates/employees/${ids.e2}/cancel-all`;

    await operator.post(url).send({}).expect(400);
    await operator.post(url).send({ assetIds: ["nope"] }).expect(400);
    await operator.post(url).send({ assetIds: [ids.a2] }).expect(409);
    assert.equal((await one("SELECT count(*)::int AS n FROM driver_assignments WHERE employee_id = $1 AND ended_at IS NULL", [ids.e2])).n, 2, "a stale list cancels nothing");
    await operator.post("/api/admin/drivers/duplicates/employees/00000000-0000-4000-8000-000000000000/cancel-all").send({ assetIds: [ids.a2] }).expect(404);

    const left = (await operator.post(url).send({ assetIds: [ids.a3, ids.a2] }).expect(200)).body.data;
    assert.equal(left.total, 0);
    const ended = await q("SELECT end_reason FROM driver_assignments WHERE employee_id = $1 AND asset_id = ANY($2::uuid[]) AND source = 'import' AND ended_at IS NOT NULL AND end_reason = 'duplicate_cancelled'", [ids.e2, [ids.a2, ids.a3]]);
    assert.equal(ended.length, 2);
    assert.equal((await one("SELECT count(*)::int AS n FROM driver_assignments WHERE employee_id = $1 AND ended_at IS NULL", [ids.e2])).n, 0);
    const tasks = await q("SELECT asset_id FROM fms_tasks WHERE task_type = 'driver' AND what LIKE 'Test Driver Sixty-Two (90062) → No driver (duplicate drivers clean-up)%'");
    assert.deepEqual(tasks.map((t) => t.asset_id).sort(), [ids.a2, ids.a3].sort());
    await operator.post(url).send({ assetIds: [ids.a2, ids.a3] }).expect(409);
  });
});
