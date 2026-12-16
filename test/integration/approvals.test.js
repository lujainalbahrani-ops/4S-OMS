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

/**
 * Sprint 4 part 1: Approve / Reject and FMS Updates. Fictional data only.
 * Operations are submitted through the technician API exactly as the phone does.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const imei = (n) => {
  const b = "35000000" + String(n).padStart(6, "0");
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(b + d)) return b + d;
  throw new Error("no check digit");
};
const iccid = (n) => "8900000000000" + String(n).padStart(5, "0");

describe("Sprint 4 - approvals and FMS Updates", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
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
  async function submit(fields) {
    let r = request(app).post("/api/technician/operations").set("X-Technician-Key", key);
    const base = { technicianId: ids.tech, ownership: "company", performedAt: new Date(Date.now() - 3600_000).toISOString() };
    for (const [k, v] of Object.entries({ ...base, ...fields })) if (v !== undefined) r = r.field(k, String(v));
    const res = await r.attach("photos", PNG, { filename: "p.png", contentType: "image/png" }).expect(201);
    return (await one("SELECT id FROM transactions WHERE reference = $1", [res.body.data.reference])).id;
  }
  const approve = (id, agent = admin) => agent.post(`/api/admin/transactions/${id}/approve`).send({});
  const device = (im) => one("SELECT inventory_status, configuration_status FROM devices WHERE imei = $1 OR serial_number = $1", [im]);
  const current = (assetNo, type) => one(
    `SELECT v.imei, s.iccid, ai.serial_number AS ai FROM installations i JOIN assets a ON a.id = i.asset_id JOIN devices v ON v.id = i.device_id
       LEFT JOIN sim_cards s ON s.id = i.sim_card_id LEFT JOIN devices ai ON ai.id = i.ai_camera_id
      WHERE a.asset_no = $1 AND i.device_type = $2 AND i.removed_at IS NULL`, [assetNo, type]
  );

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-appr-"));
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", TECHNICIAN_RATE_LIMIT_MAX: "1000", TECHNICIAN_SUBMISSION_ENABLED: "true", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    key = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    ids.tech = (await one("INSERT INTO technicians (display_name) VALUES ('Test Tech One') RETURNING id")).id;
    for (const n of ["900-03-001", "900-03-002", "900-03-003"]) ids[n] = (await one("INSERT INTO assets (asset_no, description) VALUES ($1, 'TEST TRUCK') RETURNING id", [n])).id;
    const dev = async (type, im, serial, status = "available") => (await one("INSERT INTO devices (device_type, imei, serial_number, configuration_status, inventory_status) VALUES ($1, $2, $3, $4, $5) RETURNING id", [type, im, serial, type === "ai_camera" ? null : "requires_configuration", status])).id;
    const sim = async (n, cat, profile = "m2mlight") => (await one("INSERT INTO sim_cards (iccid, msisdn, sim_category, profile, status, provider_status) VALUES ($1, $2, $3, $4, $5, 'active') RETURNING id", [iccid(n), "96680000" + String(n).padStart(7, "0"), cat, profile, profile === "public" ? "public" : "available"])).id;
    // 900-03-001: GPS + Dashcam (with AI). 900-03-002: GPS only. 900-03-003: nothing.
    ids.gpsA = await dev("gps", imei(1), null, "installed");
    ids.gpsB = await dev("gps", imei(2), null, "installed");
    ids.dcA = await dev("dashcam", imei(21), "TSTDC0000021", "installed");
    ids.aiA = await dev("ai_camera", null, "TSTAI0000001", "installed");
    for (const n of [3, 4, 5, 6]) ids["gps" + n] = await dev("gps", imei(n), null);
    ids.dc22 = await dev("dashcam", imei(22), "TSTDC0000022");
    ids.simA = await sim(1, "gps");
    ids.simB = await sim(2, "gps");
    ids.simDcA = await sim(21, "dashcam", "public");
    for (const n of [3, 4, 5, 6]) ids["sim" + n] = await sim(n, "gps");
    ids.simDc22 = await sim(22, "dashcam");
    const install = (asset, type, d, s, ai) => q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, ai_camera_id, source) VALUES ($1, $2, $3, $4, $5, 'import')", [asset, type, d, s, ai || null]);
    await install(ids["900-03-001"], "gps", ids.gpsA, ids.simA);
    await install(ids["900-03-001"], "dashcam", ids.dcA, ids.simDcA, ids.aiA);
    await install(ids["900-03-002"], "gps", ids.gpsB, ids.simB);
  });
  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("approving a GPS New installation installs it, releases the reservation and creates an FMS task", async () => {
    const id = await submit({ assetId: ids["900-03-003"], category: "gps", operation: "new", newDeviceId: ids.gps3, newSimId: ids.sim3 });
    await approve(id, operator).expect(403);
    const res = await approve(id).expect(200);
    assert.deepEqual([res.body.data.status, res.body.data.decidedBy], ["approved", "Test Admin"]);
    assert.match(res.body.data.fmsReference, /^FMS-\d{6}$/);
    assert.deepEqual(await current("900-03-003", "gps"), { imei: imei(3), iccid: iccid(3), ai: null });
    assert.equal((await device(imei(3))).inventory_status, "installed");
    assert.equal((await one("SELECT count(*)::int AS n FROM inventory_reservations WHERE released_at IS NULL")).n, 0);
    const inst = await one("SELECT installed_on, technician_name, source, installed_by_transaction_id FROM installations WHERE device_id = $1", [ids.gps3]);
    assert.deepEqual([inst.technician_name, inst.source, inst.installed_by_transaction_id], ["Test Tech One", "operation", id]);
    // The asset now has a GPS, so it is in the Assets module.
    const assets = (await operator.get("/api/admin/assets").expect(200)).body.data.items.map((a) => a.assetNo);
    assert.ok(assets.includes("900-03-003"));
    const task = (await operator.get("/api/admin/fms").expect(200)).body.data.items.find((t) => t.transactionReference);
    assert.deepEqual([task.typeLabel, task.assetNo, task.status], ["GPS installation", "900-03-003", "waiting"]);
    assert.match(task.what, new RegExp(`Device IMEI ${imei(3)} · SIM ICCID ${iccid(3)}`));
    await approve(id).expect(409);
  });

  test("Device replacement, Removal with AI camera, Configuration and a weight sensor are applied as chosen", async () => {
    const rep = await submit({ assetId: ids["900-03-002"], category: "gps", operation: "dev", newDeviceId: ids.gps4, newSimId: ids.sim4, oldDeviceGoesTo: "defective", oldSimBecomes: "available" });
    await approve(rep).expect(200);
    assert.deepEqual(await current("900-03-002", "gps"), { imei: imei(4), iccid: iccid(4), ai: null });
    assert.equal((await device(imei(2))).inventory_status, "defective");
    const old = await one("SELECT removal_reason, removed_by_transaction_id FROM installations WHERE device_id = $1", [ids.gpsB]);
    assert.match(old.removal_reason, /^Device replaced \(TX-/);
    assert.equal(old.removed_by_transaction_id, rep);

    const rem = await submit({ assetId: ids["900-03-001"], category: "dashcam", operation: "rem", removalReason: "sold_asset", oldDeviceGoesTo: "maintenance", oldAiGoesTo: "available" });
    await approve(rem).expect(200);
    assert.equal(await current("900-03-001", "dashcam"), undefined);
    const gone = await one("SELECT removal_reason FROM installations WHERE removed_by_transaction_id = $1", [rem]);
    assert.match(gone.removal_reason, /^Removed: Sold asset \(TX-/, "the technician's reason is kept on the removed installation");
    const remTx = (await admin.get(`/api/admin/transactions/${rem}`).expect(200)).body.data;
    assert.equal(remTx.removalReason, "Sold asset");
    assert.deepEqual([(await device(imei(21))).inventory_status, (await device("TSTAI0000001")).inventory_status], ["maintenance", "available"]);
    assert.equal((await one("SELECT status FROM sim_cards WHERE iccid = $1", [iccid(21)])).status, "public", "a Public SIM stays Public");

    const cfg = await submit({ assetId: ids["900-03-002"], category: "gps", operation: "cfg" });
    await approve(cfg).expect(200);
    assert.equal((await device(imei(4))).configuration_status, "configured");

    const ws = await submit({ assetId: ids["900-03-003"], category: "weight_sensor", operation: "new" });
    await approve(ws).expect(200);
    const sensors = await q("SELECT technician_name FROM equipment_records WHERE asset_id = $1 AND removed_at IS NULL", [ids["900-03-003"]]);
    assert.deepEqual(sensors, [{ technician_name: "Test Tech One" }], "one weight sensor, with the operation's technician");

    const types = (await q("SELECT f.task_type FROM fms_tasks f ORDER BY f.created_at")).map((r) => r.task_type);
    assert.deepEqual(types, ["gps_new", "gps_rep", "dc_rem"], "configuration and weight sensor do not create FMS tasks");
  });

  test("approval re-checks the asset: if it changed since the technician submitted, it is refused", async () => {
    const id = await submit({ assetId: ids["900-03-001"], category: "gps", operation: "sim", newSimId: ids.sim5, oldSimBecomes: "defective" });
    // Meanwhile the GPS on the asset changes (e.g. a later installation sheet).
    await q("UPDATE installations SET device_id = $2 WHERE device_id = $1 AND removed_at IS NULL", [ids.gpsA, ids.gps6]);
    const res = await approve(id).expect(409);
    assert.equal(res.body.code, "ASSET_CHANGED");
    assert.equal((await one("SELECT status FROM transactions WHERE id = $1", [id])).status, "pending", "nothing applied");
    await q("UPDATE installations SET device_id = $2 WHERE device_id = $1 AND removed_at IS NULL", [ids.gps6, ids.gpsA]);
    await approve(id).expect(200);
    assert.deepEqual(await current("900-03-001", "gps"), { imei: imei(1), iccid: iccid(5), ai: null });
    assert.equal((await one("SELECT status FROM sim_cards WHERE iccid = $1", [iccid(1)])).status, "defective");
  });

  test("rejecting needs a reason and releases the reserved items", async () => {
    const id = await submit({ assetId: ids["900-03-002"], category: "gps", operation: "dev", newDeviceId: ids.gps5, newSimId: ids.sim6, oldDeviceGoesTo: "available", oldSimBecomes: "available" });
    assert.equal((await device(imei(5))).inventory_status, "reserved");
    const noReason = await admin.post(`/api/admin/transactions/${id}/reject`).send({ reason: "" }).expect(400);
    assert.equal(noReason.body.errors[0].field, "reason");
    await operator.post(`/api/admin/transactions/${id}/reject`).send({ reason: "Photo missing" }).expect(403);
    const res = await admin.post(`/api/admin/transactions/${id}/reject`).send({ reason: "Photo of the SIM label is missing" }).expect(200);
    assert.deepEqual([res.body.data.status, res.body.data.decisionReason], ["rejected", "Photo of the SIM label is missing"]);
    assert.equal((await device(imei(5))).inventory_status, "available");
    assert.equal((await one("SELECT count(*)::int AS n FROM inventory_reservations WHERE transaction_id = $1 AND release_reason = 'rejected'", [id])).n, 2);
    assert.deepEqual(await current("900-03-002", "gps"), { imei: imei(4), iccid: iccid(4), ai: null }, "nothing changed on the asset");
    const audit = await one("SELECT reason FROM audit_logs WHERE action = 'transaction.rejected'");
    assert.equal(audit.reason, "Photo of the SIM label is missing");
  });

  test("a technician-added rental asset is created on approval; New assets await BQ FLEET", async () => {
    const id = await submit({ ownership: "rental", newAssetNo: "RNT-0002", newAssetReason: "rental_asset", newAssetChassis5: "XY123", newAssetType: "Crane", category: "gps", operation: "new", newDeviceId: ids.gps6, newSimId: ids.sim6 });
    const res = await approve(id).expect(200);
    assert.deepEqual([res.body.data.assetNo, res.body.data.newAsset, res.body.data.newAssetInfo.created], ["RNT-0002", true, true]);
    const a = await one("SELECT origin, ownership, source_present, bq_link_status, added_reason, added_asset_type, added_chassis_last5 FROM assets WHERE asset_no = 'RNT-0002'");
    assert.deepEqual(a, { origin: "technician", ownership: "rental", source_present: false, bq_link_status: "not_applicable", added_reason: "rental_asset", added_asset_type: "Crane", added_chassis_last5: "XY123" });
    assert.deepEqual(await current("RNT-0002", "gps"), { imei: imei(6), iccid: iccid(6), ai: null });
    const pwas = await submit({ newAssetNo: "NEW-0003", newAssetReason: "new_asset", newAssetChassis5: "AB999", category: "pwas", operation: "new", pwasModel: "HQ-YX924" });
    await approve(pwas).expect(200);
    assert.equal((await one("SELECT bq_link_status FROM assets WHERE asset_no = 'NEW-0003'")).bq_link_status, "awaiting");
    const unit = await one("SELECT installed_source, technician_name FROM pwas_units WHERE asset_no = 'NEW-0003' AND removed_at IS NULL");
    assert.deepEqual(unit, { installed_source: "technician", technician_name: "Test Tech One" });
  });

  test("FMS Updates: operators confirm with an optional note; department and driver changes create tasks too", async () => {
    const waiting = (await operator.get("/api/admin/fms").expect(200)).body.data;
    assert.ok(waiting.stats.waiting >= 3);
    const t = waiting.items[0];
    const detail = (await operator.get(`/api/admin/fms/${t.id}`).expect(200)).body.data;
    assert.ok(detail.after.length && detail.technician === "Test Tech One");
    const done = (await operator.post(`/api/admin/fms/${t.id}/confirm`).send({ note: "Unit re-mapped, ticket 4471" }).expect(200)).body.data;
    assert.deepEqual([done.status, done.confirmedBy, done.confirmNote], ["confirmed", "Test Operator", "Unit re-mapped, ticket 4471"]);
    await operator.post(`/api/admin/fms/${t.id}/confirm`).send({}).expect(409);
    const log = (await operator.get("/api/admin/fms?status=confirmed").expect(200)).body.data.items;
    assert.equal(log[0].id, t.id);

    const dept = (await q("SELECT id FROM departments ORDER BY name LIMIT 1"))[0].id;
    await operator.put(`/api/admin/assets/${ids["900-03-002"]}/department`).send({ departmentId: dept }).expect(200);
    const emp = (await one("INSERT INTO employees (badge, full_name, is_active, source_present) VALUES ('90011', 'Test Driver Eleven', true, true) RETURNING id")).id;
    await operator.put(`/api/admin/assets/${ids["900-03-002"]}/driver`).send({ employeeId: emp }).expect(200);
    const types = (await q("SELECT task_type, what FROM fms_tasks WHERE task_type IN ('dept', 'driver') ORDER BY created_at"));
    assert.deepEqual(types.map((r) => r.task_type), ["dept", "driver"]);
    assert.match(types[1].what, /No driver → Test Driver Eleven \(90011\)/);

    // Filter the waiting list by type (installations = approved operations, driver, department), with counts.
    const kinds = {};
    for (const kind of ["installation", "driver", "department"]) kinds[kind] = (await operator.get(`/api/admin/fms?kind=${kind}`).expect(200)).body.data;
    assert.ok(kinds.installation.items.length >= 2 && kinds.installation.items.every((x) => /^(gps|dc)_/.test(x.type) && x.transactionId));
    assert.deepEqual(kinds.driver.items.map((x) => x.type), ["driver"]);
    assert.deepEqual(kinds.department.items.map((x) => x.type), ["dept"]);
    const s = kinds.driver.stats;
    assert.deepEqual([s.waiting_installation, s.waiting_driver, s.waiting_department], [kinds.installation.total, 1, 1]);
    assert.equal((await operator.get("/api/admin/fms?kind=driver&status=confirmed").expect(200)).body.data.total, 0);
    assert.ok((await operator.get("/api/admin/fms?kind=nonsense").expect(200)).body.data.total >= 4);
    // Newest first, like the log: the department change came before the driver change.
    const queue = (await operator.get("/api/admin/fms?status=waiting").expect(200)).body.data.items;
    const times = queue.map((x) => new Date(x.createdAt).getTime());
    assert.deepEqual(times, [...times].sort((x, y) => y - x), "the waiting list is newest first");
    assert.ok(queue.findIndex((x) => x.type === "driver") < queue.findIndex((x) => x.type === "dept"));
    await request(app).get("/api/admin/fms").expect(401);
  });
});
