"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { buildXlsx } = require("../helpers/xlsx");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");
const { parseWorkbook, imeiCheckOk } = require("../../src/services/deviceImport.service");

/**
 * Sprint 2 devices (layouts of the real GPS / Dashcam / AI camera files,
 * decisions 2 Dec 2026). All numbers are fictional: IMEIs are built from a
 * 14-digit test prefix plus the right check digit.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";

/** A valid fictional IMEI: 14 digits + Luhn check digit. */
function imei(n) {
  const body = "35000000" + String(n).padStart(6, "0");
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(body + d)) return body + d;
  throw new Error("no check digit");
}
const badCheck = (n) => {
  const ok = imei(n);
  return ok.slice(0, 14) + ((Number(ok[14]) + 1) % 10);
};

describe("Sprint 2 - devices", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }
  const upload = (agent, url, rows) =>
    agent.post(url).set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent("Devices test.xlsx")).send(buildXlsx(rows));
  const device = async (key) => (await env.pool.query("SELECT * FROM devices WHERE imei = $1 OR serial_number = $1", [key])).rows[0];

  before(async () => {
    env = await setupIsolatedDb();
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
  });
  after(async () => {
    if (env) await env.teardown();
  });

  test("the parsers read the real layouts and reject bad IMEIs", async () => {
    const gps = await parseWorkbook("gps", buildXlsx([
      ["IMEI", "Reconfiguration Status"],
      [Number(imei(1)), "Done"],
      [imei(2), "Pending"],
      [null, null], // blank row
      [Number(badCheck(3)), "Done"],
      ["35000000000004", "Done"], // 14 digits
      [imei(1), "Done"], // same data again: counted once
      [imei(2), "Done"], // same IMEI, different status: rejected
      [imei(5), "Maybe"],
      [imei(6), ""], // empty status = Pending
    ]));
    assert.deepEqual(gps.rows.map((r) => [r.imei, r.config]), [[imei(1), "configured"], [imei(2), "requires_configuration"], [imei(6), "requires_configuration"]]);
    assert.equal(gps.repeats, 1);
    assert.equal(gps.configEmpty, 1);
    const reasons = gps.rejected.map((r) => `${r.row}: ${r.reason}`);
    assert.equal(reasons.length, 4);
    assert.match(reasons[0], /^5: IMEI check digit is wrong/);
    assert.match(reasons[1], /^6: IMEI must be 15 digits \(14 found\)/);
    assert.match(reasons[2], /^8: IMEI repeated with different details \(first on row 3\)/);
    assert.match(reasons[3], /^9: Configuration Status must be Done or Pending/);

    const ai = await parseWorkbook("ai_camera", buildXlsx([["A.I Camera No."], ["tst0000000001"], ["TST0000000002"], ["TST0000000001"], ["bad serial!"]]));
    assert.deepEqual(ai.rows.map((r) => r.serial), ["TST0000000001", "TST0000000002"]);
    assert.equal(ai.repeats, 1);
    assert.equal(ai.rejected.length, 1);
  });

  test("the downloadable templates have the agreed columns and no data", async () => {
    for (const [type, file] of [["gps", "gps"], ["dashcam", "dashcam"], ["ai_camera", "ai-camera"]]) {
      const p = await parseWorkbook(type, fs.readFileSync(path.join(__dirname, `../../src/public/admin/templates/${file}-import-template.xlsx`)));
      assert.equal(p.rows.length + p.rejected.length, 0, type);
    }
  });

  test("GPS import: preview writes nothing; devices start as Available with the file's configuration", async () => {
    const rows = [["IMEI", "Reconfiguration Status"], [imei(1), "Done"], [imei(2), "Pending"], [badCheck(3), "Done"]];
    await upload(operator, "/api/admin/devices/import/gps/preview", rows).expect(403);
    const pre = await upload(admin, "/api/admin/devices/import/gps/preview", rows).expect(200);
    assert.deepEqual([pre.body.data.added, pre.body.data.rejected, pre.body.data.configured, pre.body.data.requiresConfiguration], [2, 1, 1, 1]);
    assert.equal((await env.pool.query("SELECT count(*)::int AS n FROM devices")).rows[0].n, 0, "preview must not save");
    const res = await upload(admin, "/api/admin/devices/import/gps", rows).expect(201);
    assert.equal(res.body.data.added, 2);
    const a = await device(imei(1));
    assert.deepEqual([a.device_type, a.inventory_status, a.configuration_status], ["gps", "available", "configured"]);

    // A later file updates the configuration only; the inventory status is never changed by an import.
    await env.pool.query("UPDATE devices SET inventory_status = 'maintenance' WHERE imei = $1", [imei(2)]);
    const again = await upload(admin, "/api/admin/devices/import/gps", [["IMEI", "Reconfiguration Status"], [imei(1), "Done"], [imei(2), "Done"]]).expect(201);
    assert.deepEqual([again.body.data.added, again.body.data.updated, again.body.data.unchanged], [0, 1, 1]);
    const b = await device(imei(2));
    assert.deepEqual([b.configuration_status, b.inventory_status], ["configured", "maintenance"]);

    const list = await operator.get("/api/admin/devices?type=gps&filter=other").expect(200);
    assert.deepEqual(list.body.data.items.map((d) => d.imei), [imei(2)]);
    assert.deepEqual(list.body.data.counts.gps, { total: 2, installed: 0, stock: 1, reserved: 0, other: 1, cfg: 0, review: 0 });
    const audit = await env.pool.query("SELECT after_json FROM audit_logs WHERE action = 'devices.imported'");
    assert.equal(audit.rows.length, 2);
    assert.ok(!JSON.stringify(audit.rows).includes(imei(1)), "audit log holds counts only");
  });

  test("Dashcam import: a serial shared by two IMEIs is left empty and flagged for review", async () => {
    const rows = [
      ["D_IMEI", "D_Serial", "Configuration Status"],
      [imei(11), "TSTDC0000011", "Done"],
      [imei(12), "TSTDC0000099", "Pending"],
      [imei(13), "TSTDC0000099", "Done"],
      [imei(1), "TSTDC0000014", "Done"], // already a GPS
    ];
    const pre = await upload(admin, "/api/admin/devices/import/dashcam/preview", rows).expect(200);
    assert.deepEqual([pre.body.data.added, pre.body.data.serialToReview, pre.body.data.rejected], [3, 2, 1]);
    assert.match(pre.body.data.rejectedRows[0].reason, /already registered as a GPS/);
    assert.deepEqual(pre.body.data.serialReviewRows.map((r) => r.row), [3, 4]);
    await upload(admin, "/api/admin/devices/import/dashcam", rows).expect(201);
    const d12 = await device(imei(12));
    assert.deepEqual([d12.serial_number, d12.serial_needs_review, d12.configuration_status], [null, true, "requires_configuration"]);
    const review = await operator.get("/api/admin/devices?type=dashcam&filter=review").expect(200);
    assert.deepEqual(review.body.data.items.map((d) => d.imei).sort(), [imei(12), imei(13)]);

    // The right serial is entered with Update status (reason required); the flag clears.
    await operator.patch(`/api/admin/devices/${d12.id}/status`).send({ serialNumber: "TSTDC0000012", reason: "Checked label" }).expect(403);
    const noReason = await admin.patch(`/api/admin/devices/${d12.id}/status`).send({ serialNumber: "TSTDC0000012" }).expect(400);
    assert.equal(noReason.body.errors[0].field, "reason");
    const dup = await admin.patch(`/api/admin/devices/${d12.id}/status`).send({ serialNumber: "TSTDC0000011", reason: "Checked label" }).expect(409);
    assert.match(dup.body.message, /serial number is already on another device/);
    const fixed = await admin.patch(`/api/admin/devices/${d12.id}/status`).send({ serialNumber: "tstdc0000012", reason: "Checked label" }).expect(200);
    assert.deepEqual([fixed.body.data.serialNumber, fixed.body.data.serialNeedsReview], ["TSTDC0000012", false]);
    // A later file with a unique serial for the other one fills it in and clears its flag.
    await upload(admin, "/api/admin/devices/import/dashcam", [["D_IMEI", "D_Serial", "Configuration Status"], [imei(13), "TSTDC0000013", "Done"]]).expect(201);
    const d13 = await device(imei(13));
    assert.deepEqual([d13.serial_number, d13.serial_needs_review], ["TSTDC0000013", false]);
  });

  test("AI camera import counts a repeated number once", async () => {
    const res = await upload(admin, "/api/admin/devices/import/ai_camera", [["A.I Camera No."], ["TST0000000001"], ["TST0000000002"], ["TST0000000001"]]).expect(201);
    assert.deepEqual([res.body.data.added, res.body.data.repeats], [2, 1]);
    const again = await upload(admin, "/api/admin/devices/import/ai_camera", [["A.I Camera No."], ["TST0000000001"], ["TST0000000003"]]).expect(201);
    assert.deepEqual([again.body.data.added, again.body.data.unchanged], [1, 1]);
    const cam = await device("TST0000000003");
    assert.deepEqual([cam.device_type, cam.imei, cam.configuration_status, cam.inventory_status], ["ai_camera", null, null, "available"]);
  });

  test("Add device and Update status follow the mockup rules", async () => {
    await operator.post("/api/admin/devices").send({ deviceType: "gps", imei: imei(30) }).expect(403);
    const bad = await admin.post("/api/admin/devices").send({ deviceType: "gps", imei: badCheck(30) }).expect(400);
    assert.match(bad.body.errors[0].message, /check digit/);
    const gps = await admin.post("/api/admin/devices").send({ deviceType: "gps", imei: imei(30), configurationStatus: "configured", location: "Test warehouse" }).expect(201);
    assert.deepEqual([gps.body.data.inventoryStatus, gps.body.data.configurationStatus, gps.body.data.location], ["available", "configured", "Test warehouse"]);
    await admin.post("/api/admin/devices").send({ deviceType: "gps", imei: imei(30) }).expect(409);
    await admin.post("/api/admin/devices").send({ deviceType: "ai_camera" }).expect(400);

    const upd = await admin.patch(`/api/admin/devices/${gps.body.data.id}/status`).send({ inventoryStatus: "defective", configurationStatus: "requires_configuration", reason: "Screen broken" }).expect(200);
    assert.deepEqual([upd.body.data.inventoryStatus, upd.body.data.configurationStatus], ["defective", "requires_configuration"]);
    // Installed devices change only through operations.
    await env.pool.query("UPDATE devices SET inventory_status = 'installed' WHERE id = $1", [gps.body.data.id]);
    await admin.patch(`/api/admin/devices/${gps.body.data.id}/status`).send({ inventoryStatus: "available", reason: "Back to stock" }).expect(409);
    const audit = await env.pool.query("SELECT reason FROM audit_logs WHERE action = 'device.status_updated' AND entity_id = $1", [gps.body.data.id]);
    assert.deepEqual(audit.rows.map((r) => r.reason), ["Screen broken"]);
  });

  test("an installed device's location is its asset's Department / Project, changed on the asset only", async () => {
    const one = async (sql, p) => (await env.pool.query(sql, p)).rows[0];
    const depA = (await one("INSERT INTO departments (name) VALUES ('Test Yanbu Project') RETURNING id")).id;
    const depB = (await one("INSERT INTO departments (name) VALUES ('Test MGS Project') RETURNING id")).id;
    const asset = (await one("INSERT INTO assets (asset_no, description, department_id) VALUES ('901-77-001', 'TEST', $1) RETURNING id", [depA])).id;
    const dev = (await one("INSERT INTO devices (device_type, imei, configuration_status, inventory_status, location_text) VALUES ('gps', $1, 'configured', 'installed', 'Old warehouse') RETURNING id", [imei(77)])).id;
    await env.pool.query("INSERT INTO installations (asset_id, device_type, device_id, source) VALUES ($1, 'gps', $2, 'import')", [asset, dev]);
    const shown = async () => (await operator.get(`/api/admin/devices?type=gps&q=${imei(77)}`).expect(200)).body.data.items[0];

    let d = await shown();
    assert.deepEqual([d.assetNo, d.location, d.locationFromAsset], ["901-77-001", "Test Yanbu Project", true], "the asset's Department / Project, not the old warehouse");
    // Searching the location finds the device by its asset's department.
    assert.ok((await operator.get("/api/admin/devices?type=gps&q=Yanbu").expect(200)).body.data.items.some((x) => x.id === dev));

    // Changed on the asset: the device follows.
    await admin.put(`/api/admin/assets/${asset}/department`).send({ departmentId: depB }).expect(200);
    d = await shown();
    assert.equal(d.location, "Test MGS Project");
    await admin.put(`/api/admin/assets/${asset}/department`).send({ departmentId: null }).expect(200);
    assert.equal((await shown()).location, null, "no department: shown as –");

    // It cannot be changed on the device.
    const res = await admin.patch(`/api/admin/devices/${dev}/status`).send({ location: "Somewhere else", reason: "Test move" }).expect(400);
    assert.match(JSON.stringify(res.body), /Change it on the asset/);
    const moved = (await admin.post("/api/admin/devices/location").send({ ids: [dev], location: "Somewhere else" }).expect(200)).body.data;
    assert.equal(moved.moved, 0, "Change location skips installed devices");

    // Not installed: its own stock location.
    const stock = (await admin.post("/api/admin/devices").send({ deviceType: "gps", imei: imei(78), configurationStatus: "configured", location: "Test Dammam warehouse" }).expect(201)).body.data;
    assert.deepEqual([stock.location, stock.locationFromAsset], ["Test Dammam warehouse", false]);
  });

  test("Export to Excel: the current view or all devices of a type, IMEIs kept as text", async () => {
    const readXlsx = require("read-excel-file/node").default;
    const download = async (query) => {
      const res = await operator.get(`/api/admin/devices/export${query}`).buffer(true).parse((r, cb) => {
        const chunks = [];
        r.on("data", (c) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      const [sheet] = await readXlsx(res.body);
      // Every export starts with SN, numbering its own rows 1, 2, 3…
      assert.deepEqual(sheet.data.map((r) => r[0]), ["SN", ...sheet.data.slice(1).map((_, i) => i + 1)]);
      return { name: res.headers["content-disposition"], rows: sheet.data.map((r) => r.slice(1)) };
    };
    const all = await download("?type=dashcam");
    assert.deepEqual(all.rows[0], ["IMEI", "Serial number", "Configuration", "Inventory status", "Asset No.", "Location", "Since"]);
    assert.equal(all.rows.length - 1, 3);
    assert.ok(all.rows.some((r) => r[0] === imei(11) && r[1] === "TSTDC0000011"), "IMEI exported as full text");
    assert.match(all.name, /Dashcam devices - \d{4}/);
    const view = await download("?type=gps&filter=other");
    assert.deepEqual(view.rows.slice(1).map((r) => [r[0], r[2]]), [[imei(2), "Maintenance"]]);
    assert.match(view.name, /GPS devices - Maintenance-Defective-Retired/);
  });
});
