"use strict";

const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { buildXlsx } = require("../helpers/xlsx");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");
const { imeiCheckOk } = require("../../src/services/deviceImport.service");

/**
 * Installation sheet (layout of the real sheet, decisions 2 Dec 2026). All data
 * is fictional. The personal columns (Iqama, name, mobile) carry obviously fake
 * values that must never be stored.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const imei = (n) => {
  const b = "35000000" + String(n).padStart(6, "0");
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(b + d)) return b + d;
  throw new Error("no check digit");
};
const iccid = (n) => "8900000000000" + String(n).padStart(5, "0");
const msisdn = (n) => "96680000" + String(n).padStart(7, "0");

const GROUP = ["fleet Details", null, null, null, null, null, null, null, null, null, null, "DRIVER DETAILS"];
const HEAD = ["SN", "Asset No.", "Brand", "Model", "Location/Dept", "Badge No", "Iqama", "Emp Name", "Mobile No", "Technician Name",
  "GPS Device", "GPS Installation Date", "GPS IMEI No", "GPS SIM Serial", "GPS SIM No", "GPS SIM Type", "Weight Sensor",
  "Dashcam", "Dashcam Installation Date", "Dashcam_IMEI No", "Dashcam_Serial", "A.I Camera No.", "D_Sim ICCID", "D_Sim MSISDN", "D_SIM Type", "Sim Status"];

function row(sn, asset, o = {}) {
  return [sn, asset, "X", "Y", o.dept ?? "Logistics", o.badge ?? "", "1999999999", "FAKE PERSON NAME", "0500000000", o.tech ?? "Tester",
    "Yes", o.gpsDate ?? "15/03/2025", o.gpsImei ?? "", o.gpsIccid ?? "", o.gpsMsisdn ?? "", "Private", o.weight ?? "No",
    o.dc ?? "", o.dcDate ?? "", o.dcImei ?? "", o.dcSerial ?? "", o.ai ?? "", o.dcIccid ?? "", o.dcMsisdn ?? "", "", ""];
}

describe("Installation sheet import", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  const ids = {};

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }
  const upload = (agent, url, rows) =>
    agent.post(url).set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent("Installation sheet test.xlsx")).send(buildXlsx([GROUP, HEAD, ...rows], "Main Trucks List"));
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;

  before(async () => {
    env = await setupIsolatedDb();
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    for (const n of ["900-01-001", "900-01-002", "900-01-003", "900-01-004", "900-01-005"]) {
      ids[n] = (await q("INSERT INTO assets (asset_no, maker, description) VALUES ($1, 'TESTMAKER', 'TEST TRUCK') RETURNING id", [n]))[0].id;
    }
    for (let i = 1; i <= 6; i++) await q("INSERT INTO devices (device_type, imei, configuration_status) VALUES ('gps', $1, 'configured')", [imei(i)]);
    await q("INSERT INTO devices (device_type, imei, serial_number, configuration_status) VALUES ('dashcam', $1, 'TSTDC0000021', 'configured')", [imei(21)]);
    await q("INSERT INTO devices (device_type, imei, configuration_status, serial_needs_review) VALUES ('dashcam', $1, 'configured', true)", [imei(22)]);
    for (const s of ["TSTAI0000001", "TSTAI0000002"]) await q("INSERT INTO devices (device_type, serial_number) VALUES ('ai_camera', $1)", [s]);
    for (const n of [1, 2, 3]) await q("INSERT INTO sim_cards (iccid, msisdn, sim_category, profile, status, provider_status) VALUES ($1, $2, 'gps', 'm2mlight', 'available', 'active')", [iccid(n), msisdn(n)]);
    await q("INSERT INTO sim_cards (iccid, msisdn, sim_category, profile, status, provider_status) VALUES ($1, $2, 'dashcam', 'm2mlight', 'available', 'active')", [iccid(21), msisdn(21)]);
    await q("INSERT INTO employees (badge, full_name, is_active, source_present) VALUES ('90001', 'Test Driver One', true, true), ('90002', 'Test Driver Two', false, false)");
  });
  after(async () => {
    if (env) await env.teardown();
  });

  const SHEET = () => [
    row(1, "900-01-001", { gpsImei: Number(imei(1)), gpsIccid: iccid(1), gpsMsisdn: msisdn(1), weight: "YES", badge: 90001, dept: "MGS Riyadh",
      dc: "Yes", dcDate: "20/03/2025", dcImei: Number(imei(21)), dcSerial: "TSTDC0000021", ai: "TSTAI0000001", dcIccid: iccid(21), dcMsisdn: msisdn(21) }),
    row(2, "900-01-002 OLD", { gpsImei: imei(2), gpsIccid: iccid(2), gpsMsisdn: "830000000099", dept: "Rig Move", badge: "90002", weight: "NA",
      dc: "Yes", dcImei: imei(22), dcSerial: "TSTDC0000022", ai: "TSTAI0000002" }), // suffix match; MSISDN differs; inactive badge; review serial filled
    row(3, "RENT 1234-ABC", { gpsImei: imei(3), gpsIccid: iccid(3), dept: "rig  move", badge: "99999", dc: "Removed" }), // not in BQ FLEET; unknown badge
    row(4, "900-01-004", { gpsImei: imei(4), dc: "Yes", dcImei: imei(23), ai: "TSTAI0000002" }), // dashcam not in inventory; AI camera repeated
    row(5, "900-01-005", { gpsImei: "" }), // no GPS: rejected
    row(6, "900-01-003", { gpsImei: imei(99) }), // GPS not in inventory: rejected
    [7, null, null, null, null, null, null, null, null, null, null, null, null], // numbering-only row: skipped
  ];

  test("preview writes nothing and reports what will happen", async () => {
    await upload(operator, "/api/admin/installations/import/preview", SHEET()).expect(403);
    const pre = (await upload(admin, "/api/admin/installations/import/preview", SHEET()).expect(200)).body.data;
    assert.deepEqual([pre.assets, pre.newAssets, pre.suffixMatches, pre.rejected], [4, 1, 1, 2]);
    assert.deepEqual(pre.gps, { add: 4, update: 0, unchanged: 0, replace: 0 });
    assert.deepEqual([pre.dashcam.add, pre.aiLinked, pre.gpsSimsLinked, pre.dashcamSimsLinked, pre.weightSensorsAdded, pre.driversSet, pre.dashcamSerialsFilled], [2, 1, 3, 1, 1, 1, 1]);
    assert.deepEqual(pre.newDepartments, ["Rig Move"]);
    const reasons = pre.rejectedRows.map((r) => `${r.row}: ${r.reason}`);
    assert.match(reasons[0], /^7: GPS IMEI No is empty/);
    assert.match(reasons[1], /^8: GPS IMEI No is not in the GPS inventory/);
    const notes = pre.noteRows.map((r) => `${r.row}: ${r.reason}`).join("\n");
    assert.match(notes, /4: GPS SIM No differs from the SIM inventory/);
    assert.match(notes, /4: Badge No is inactive in BQ EMP/);
    assert.match(notes, /4: Matched to BQ FLEET asset 900-01-002/);
    assert.match(notes, /4: A.I Camera No. is on more than one asset in this sheet/);
    assert.match(notes, /5: Badge No is not in BQ EMP/);
    assert.match(notes, /6: Dashcam_IMEI No is not in the Dashcam inventory/);
    assert.equal((await q("SELECT count(*)::int AS n FROM installations"))[0].n, 0, "preview must not save");
    assert.ok(!JSON.stringify(pre).includes("FAKE PERSON NAME") && !JSON.stringify(pre).includes("1999999999"), "personal columns are not read");
  });

  test("import links assets, devices, SIMs, departments and drivers; the Assets module lists GPS assets", async () => {
    const res = (await upload(admin, "/api/admin/installations/import", SHEET()).expect(201)).body.data;
    assert.equal(res.assets, 4);

    const list = (await operator.get("/api/admin/assets").expect(200)).body.data;
    assert.deepEqual(list.items.map((a) => a.assetNo), ["900-01-001", "900-01-002", "900-01-004", "RENT 1234-ABC"]);
    const a1 = list.items[0];
    assert.deepEqual([a1.gpsInstalled, a1.dashcamInstalled, a1.weightSensor, a1.department.name, a1.driver.badge], [true, true, true, "MGS Project", "90001"]);
    const ws = await q("SELECT technician_name FROM equipment_records WHERE asset_id = $1", [ids["900-01-001"]]);
    assert.deepEqual(ws, [{ technician_name: "Tester" }], "the weight sensor gets the row's Technician Name");
    const rent = list.items[3];
    assert.deepEqual([rent.inBqFleet, rent.department.name, rent.dashcamInstalled], [false, "Rig Move", false]);
    assert.equal((await operator.get("/api/admin/assets?dashcam=yes").expect(200)).body.data.total, 2);
    assert.equal((await operator.get("/api/admin/assets?dashcam=no").expect(200)).body.data.total, 2);
    // The search looks at the door number only, and finds part of it.
    const search = async (q) => (await operator.get(`/api/admin/assets?q=${encodeURIComponent(q)}`).expect(200)).body.data.items.map((a) => a.assetNo);
    assert.ok((await search("01-001")).includes("900-01-001"), "part of the door number finds the asset");
    assert.deepEqual(await search(imei(21)), [], "an IMEI is not searched");
    assert.deepEqual(await search("Rig Move"), [], "a department is not searched");

    const profile = (await operator.get(`/api/admin/assets/${ids["900-01-001"]}`).expect(200)).body.data;
    assert.deepEqual([profile.equipment.gps.imei, profile.equipment.gps.sim.iccid, profile.equipment.gps.installedOn, profile.equipment.gps.technician], [imei(1), iccid(1), "2025-03-15", "Tester"]);
    assert.deepEqual([profile.equipment.dashcam.imei, profile.equipment.dashcam.aiCamera, profile.equipment.dashcam.sim.iccid], [imei(21), "TSTAI0000001", iccid(21)]);

    const dev = await q("SELECT imei, serial_number, inventory_status, serial_needs_review FROM devices WHERE imei IN ($1, $2, $3)", [imei(1), imei(22), imei(5)]);
    const byImei = Object.fromEntries(dev.map((d) => [d.imei, d]));
    assert.equal(byImei[imei(1)].inventory_status, "installed");
    assert.deepEqual([byImei[imei(22)].serial_number, byImei[imei(22)].serial_needs_review], ["TSTDC0000022", false]);
    assert.equal(byImei[imei(5)].inventory_status, "available");
    // AI camera listed on two assets: linked to neither.
    assert.equal((await q("SELECT inventory_status FROM devices WHERE serial_number = 'TSTAI0000002'"))[0].inventory_status, "available");
    // Device and SIM lists show where each is installed.
    const gpsList = (await operator.get(`/api/admin/devices?type=gps&q=${imei(2)}`).expect(200)).body.data.items[0];
    assert.equal(gpsList.assetNo, "900-01-002");
    const simList = (await operator.get(`/api/admin/sims?q=${iccid(3)}`).expect(200)).body.data.items[0];
    assert.equal(simList.assetNo, "RENT 1234-ABC");

    const audit = await q("SELECT after_json FROM audit_logs WHERE action = 'installations.imported'");
    assert.equal(audit.length, 1);
    assert.ok(!JSON.stringify(audit).includes(imei(1)), "audit log holds counts only");
    const stored = JSON.stringify(await q("SELECT * FROM installations"));
    assert.ok(!stored.includes("FAKE PERSON NAME") && !stored.includes("0500000000"), "personal columns are never stored");
  });

  test("a later sheet updates in place, replaces a different GPS and never removes", async () => {
    const again = (await upload(admin, "/api/admin/installations/import/preview", SHEET()).expect(200)).body.data;
    assert.deepEqual(again.gps, { add: 0, update: 0, unchanged: 4, replace: 0 });
    const next = [
      row(1, "900-01-001", { gpsImei: imei(5), gpsIccid: iccid(1), dept: "MGS Riyadh", badge: 90001 }), // new GPS on the asset
      row(4, "900-01-004", { gpsImei: imei(4), gpsDate: "01/04/2025" }), // date added
    ];
    const res = (await upload(admin, "/api/admin/installations/import", next).expect(201)).body.data;
    assert.deepEqual(res.gps, { add: 0, update: 1, unchanged: 0, replace: 1 });
    const old = await q("SELECT inventory_status FROM devices WHERE imei = $1", [imei(1)]);
    assert.equal(old[0].inventory_status, "available");
    const profile = (await operator.get(`/api/admin/assets/${ids["900-01-001"]}`).expect(200)).body.data;
    assert.equal(profile.equipment.gps.imei, imei(5));
    assert.equal(profile.equipment.history[0].imei, imei(1));
    assert.ok(profile.equipment.dashcam, "the Dashcam is not removed by a sheet that omits it");
    assert.equal((await operator.get("/api/admin/assets").expect(200)).body.data.total, 4, "assets missing from the sheet stay");
  });
});
