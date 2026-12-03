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

/**
 * 3 Dec 2026 requests: GPS + Dashcam / weight sensor installed together (submitted one after the
 * other, the GPS approved first); search by any digits; moving devices to another location;
 * the asset profile's driver details. Fictional data.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

describe("Installed together, digit search, device location, asset profile", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  let key;
  let uploads;
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const one = async (sql, p) => (await q(sql, p))[0];
  const tech = (method, url) => request(app)[method](`/api/technician${url}`).set("X-Technician-Key", key);
  function submit(fields) {
    let r = tech("post", "/operations");
    const base = { technicianId: ids.tech, ownership: "company", performedAt: new Date(Date.now() - 3600_000).toISOString() };
    for (const [k, v] of Object.entries({ ...base, ...fields })) if (v !== undefined && v !== null) r = r.field(k, String(v));
    return r.attach("photos", PNG, { filename: "p.png", contentType: "image/png" });
  }
  const approve = (id) => admin.post(`/api/admin/transactions/${id}/approve`).send({});
  const txOf = async (ref) => one("SELECT id, asset_id, new_asset_no FROM transactions WHERE reference = $1", [ref]);

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-together-"));
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", TECHNICIAN_RATE_LIMIT_MAX: "1000", TECHNICIAN_SUBMISSION_ENABLED: "true", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = request.agent(app);
    await admin.post("/api/auth/login").send({ email: "admin@test.local", password: PW }).expect(200);
    operator = request.agent(app);
    await operator.post("/api/auth/login").send({ email: "operator@test.local", password: PW }).expect(200);
    key = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    ids.tech = (await one("INSERT INTO technicians (display_name) VALUES ('Test Tech Together') RETURNING id")).id;
    ids.asset = (await one("INSERT INTO assets (asset_no, description) VALUES ('900-08-001', 'TEST TRUCK') RETURNING id")).id;
    const dev = async (type, im, serial = null) => (await one("INSERT INTO devices (device_type, imei, serial_number, configuration_status) VALUES ($1, $2, $3, $4) RETURNING id", [type, im, serial, type === "ai_camera" ? null : "configured"])).id;
    const sim = async (ic, cat) => (await one("INSERT INTO sim_cards (iccid, sim_category, profile, status) VALUES ($1, $2, 'm2mlight', 'available') RETURNING id", [ic, cat])).id;
    ids.gps1 = await dev("gps", "354000000823456");
    ids.gps2 = await dev("gps", "354000000877777");
    ids.dc1 = await dev("dashcam", "354000000899991", "TSTDC0891");
    ids.dc2 = await dev("dashcam", "354000000899992", "TSTDC0892");
    ids.simG1 = await sim("8900000000000812345", "gps");
    ids.simG2 = await sim("8900000000000867890", "gps");
    ids.simD1 = await sim("8900000000000855501", "dashcam");
    ids.simD2 = await sim("8900000000000855502", "dashcam");
  });
  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("the technician finds devices and SIMs by any digits, e.g. the last 5", async () => {
    const devs = (await tech("get", "/stock?category=gps&kind=device&q=23456").expect(200)).body.data;
    assert.deepEqual(devs.map((d) => d.label), ["354000000823456"]);
    const sims = (await tech("get", "/stock?category=gps&kind=sim&q=67890").expect(200)).body.data;
    assert.deepEqual(sims.map((s) => s.label), ["8900000000000867890"]);
    const middle = (await tech("get", "/stock?category=gps&kind=device&q=0008").expect(200)).body.data;
    assert.equal(middle.length, 2, "digits in the middle match too");
  });

  test("existing asset: Dashcam and weight sensor submitted right after the GPS; the GPS is approved first", async () => {
    const gps = (await submit({ assetId: ids.asset, category: "gps", operation: "new", newDeviceId: ids.gps1, newSimId: ids.simG1 }).expect(201)).body.data;
    const dc = (await submit({ assetId: ids.asset, category: "dashcam", operation: "new", newDeviceId: ids.dc1, newSimId: ids.simD1 }).expect(201)).body.data;
    const ws = (await submit({ assetId: ids.asset, category: "weight_sensor", operation: "new" }).expect(201)).body.data;
    // Still one waiting operation per category.
    const again = await submit({ assetId: ids.asset, category: "dashcam", operation: "new", newDeviceId: ids.dc2, newSimId: ids.simD2 }).expect(409);
    assert.match(again.body.message, /waiting for approval/);
    const first = await approve((await txOf(dc.reference)).id).expect(409);
    assert.equal(first.body.code, "GPS_FIRST");
    assert.match(first.body.message, new RegExp(`Approve the GPS installation ${gps.reference} first`));
    await approve((await txOf(ws.reference)).id).expect(409);
    await approve((await txOf(gps.reference)).id).expect(200);
    await approve((await txOf(dc.reference)).id).expect(200);
    await approve((await txOf(ws.reference)).id).expect(200);
    const inst = await q("SELECT device_type FROM installations WHERE asset_id = $1 AND removed_at IS NULL ORDER BY device_type", [ids.asset]);
    assert.deepEqual(inst.map((i) => i.device_type), ["dashcam", "gps"]);
  });

  test("new asset: the Dashcam follows its GPS installation, and is linked to the asset when the GPS is approved", async () => {
    const na = { newAssetNo: "NEW-0801", newAssetReason: "new_asset", newAssetChassis5: "AB801", newAssetType: "Trailer" };
    const early = await submit({ ...na, category: "dashcam", operation: "new", newDeviceId: ids.dc2, newSimId: ids.simD2 }).expect(400);
    assert.match(early.body.errors[0].message, /start with a GPS New installation/);
    const gps = (await submit({ ...na, category: "gps", operation: "new", newDeviceId: ids.gps2, newSimId: ids.simG2 }).expect(201)).body.data;
    const dc = (await submit({ ...na, category: "dashcam", operation: "new", newDeviceId: ids.dc2, newSimId: ids.simD2 }).expect(201)).body.data;
    assert.match(dc.summary, /NEW-0801 \(new asset\)/);
    const pwas = await submit({ ...na, category: "pwas", operation: "new", pwasModel: "X1" }).expect(400);
    assert.match(pwas.body.errors[0].message, /Only a Dashcam or weight sensor installation can be added after its GPS installation/);
    const first = await approve((await txOf(dc.reference)).id).expect(409);
    assert.equal(first.body.code, "GPS_FIRST");
    await approve((await txOf(gps.reference)).id).expect(200);
    const linked = await txOf(dc.reference);
    const asset = await one("SELECT id FROM assets WHERE asset_no = 'NEW-0801'");
    assert.deepEqual([linked.asset_id, linked.new_asset_no], [asset.id, null]);
    await approve(linked.id).expect(200);
    assert.equal((await q("SELECT 1 FROM installations WHERE asset_id = $1 AND removed_at IS NULL", [asset.id])).length, 2);
  });

  test("devices can be moved to another location without changing their status; installed ones are skipped", async () => {
    const free = (await one("INSERT INTO devices (device_type, imei, configuration_status, inventory_status, location_text) VALUES ('gps', '354000000811111', 'configured', 'maintenance', 'Dammam warehouse') RETURNING id")).id;
    await operator.post("/api/admin/devices/location").send({ ids: [free], location: "Yanbu Project" }).expect(403);
    await admin.post("/api/admin/devices/location").send({ ids: [free], location: "" }).expect(400);
    const res = (await admin.post("/api/admin/devices/location").send({ ids: [free, ids.gps1], location: "Yanbu Project", note: "Yanbu shipment" }).expect(200)).body.data;
    assert.equal(res.moved, 1);
    assert.deepEqual(res.skipped.map((s) => s.reason), ["Installed on an asset: its location is the asset"]);
    const d = await one("SELECT inventory_status, location_text FROM devices WHERE id = $1", [free]);
    assert.deepEqual([d.inventory_status, d.location_text], ["maintenance", "Yanbu Project"]);
    const audit = await one("SELECT reason, before_json, after_json FROM audit_logs WHERE action = 'device.location_changed' AND entity_id = $1", [free]);
    assert.deepEqual([audit.reason, audit.before_json.location, audit.after_json.location], ["Yanbu shipment", "Dammam warehouse", "Yanbu Project"]);
    const locs = (await operator.get("/api/admin/devices/locations").expect(200)).body.data;
    assert.ok(locs.includes("Yanbu Project"));
  });

  test("asset profile: the installing operation and the driver's details (masked without employees.personal)", async () => {
    const emp = (await one("INSERT INTO employees (badge, full_name, id_number, mobile, position) VALUES ('90801', 'Test Driver Eight', '2400000801', '966500000801', 'Heavy Driver') RETURNING id")).id;
    await q("INSERT INTO driver_assignments (asset_id, employee_id) VALUES ($1, $2)", [ids.asset, emp]);
    const a = (await operator.get(`/api/admin/assets/${ids.asset}`).expect(200)).body.data;
    assert.match(a.equipment.gps.installedBy, /^TX-\d{4}-\d{6}$/);
    assert.equal(a.equipment.gps.sim.status, "available");
    assert.deepEqual([a.driverDetails.position, a.driverDetails.personal, a.driverDetails.idNumber.slice(-4), a.driverDetails.idNumber.includes("2400")], ["Heavy Driver", false, "0801", false]);
    const full = (await admin.get(`/api/admin/assets/${ids.asset}`).expect(200)).body.data;
    assert.deepEqual([full.driverDetails.idNumber, full.driverDetails.mobile, full.driverDetails.personal], ["2400000801", "966500000801", true]);
    assert.deepEqual(full.driverDetails.assignedAssets, [{ id: ids.asset, assetNo: "900-08-001", current: true }]);
    // The same driver on a second asset: both profiles list both assets, each marking its own.
    const second = (await one("INSERT INTO assets (asset_no, description) VALUES ('900-08-002', 'TEST TRUCK 2') RETURNING id")).id;
    await q("INSERT INTO driver_assignments (asset_id, employee_id) VALUES ($1, $2)", [second, emp]);
    const other = (await operator.get(`/api/admin/assets/${second}`).expect(200)).body.data;
    assert.deepEqual(other.driverDetails.assignedAssets.map((x) => [x.assetNo, x.current]), [["900-08-001", false], ["900-08-002", true]]);
  });
});
