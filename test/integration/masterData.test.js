"use strict";

// Fictional Google settings for this file only (no request ever leaves the machine: fetch is faked).
const crypto = require("node:crypto");
process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
process.env.BQ_FLEET_SPREADSHEET_ID = "test-spreadsheet-id";
process.env.BQ_FLEET_SHEET_NAME = "BQFLEET FULL";
process.env.INTEGRATION_SECRET_KEY = crypto.randomBytes(32).toString("hex");

const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { buildXlsx } = require("../helpers/xlsx");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES, SYSTEM_ADMINISTRATOR_ONLY } = require("../../src/auth/permissions");
const googleAuth = require("../../src/services/googleAuth.service");
const { parseFleet, parseDate } = require("../../src/services/fleetSync.service");
const { normalizeMobile } = require("../../src/services/employees.service");
const { toEnglishPlate } = require("../../src/utils/plate");

/**
 * Sprint 1 master data: departments, BQ EMP Excel import, Google connection,
 * BQ FLEET sync and asset department / driver. All data here is fictional.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const EMP_HEADER = ["BQ-Badge", "ID", "HR_CANDIDATE_FULL_NAME", "PHONE NUMBER", "POSITION"];
const FLEET_HEADER = ["SN", "Asset No.", "Maker", "Description", "Use", "Chassis (Full)", "M.Year", "Plate No.", "Color", "Registration", "Serial Reg. No.",
  "M", "Y", "Registration Exp. Date", "M", "Y", "MVPI EXP. Date", "M", "Y", "Operation Card EXP. Date"];
const BANNER = ["THIS SHEET IS LIVE UPDATED (test banner)"];

function fleetRow(sn, assetNo, extra = {}) {
  const r = [String(sn), assetNo, "TESTMAKER", "PICKUP TEST", "Service", `TESTCHASSIS0000${sn}AB12${sn}`, "2022", "أ ب ح " + (1000 + sn), "White", "Private", `SR${sn}`,
    "3", "2027", "15/03/2027", "", "", "", "11", "2026", "01/11/2026"];
  if (extra.maker) r[2] = extra.maker;
  if (extra.mvpi) r[16] = extra.mvpi;
  return r;
}

describe("Sprint 1 - master data", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  let sheetValues;
  const calls = [];

  function fakeGoogle(url, init = {}) {
    calls.push(String(url));
    const json = (status, body) => Promise.resolve({ ok: status < 400, status, json: async () => body });
    if (url === "https://oauth2.googleapis.com/token") {
      const form = new URLSearchParams(init.body);
      if (form.get("grant_type") === "authorization_code") {
        if (form.get("code") !== "good-code") return json(400, { error: "invalid_grant" });
        const idToken = ["x", Buffer.from(JSON.stringify({ email: "fleet.owner@example.test", email_verified: true })).toString("base64url"), "sig"].join(".");
        return json(200, { access_token: "at-1", refresh_token: "rt-secret-value", id_token: idToken, scope: `openid email ${googleAuth.SHEETS_SCOPE}` });
      }
      if (form.get("grant_type") === "refresh_token") {
        return form.get("refresh_token") === "rt-secret-value" ? json(200, { access_token: "at-2" }) : json(400, { error: "invalid_grant" });
      }
    }
    if (url === "https://oauth2.googleapis.com/revoke") return json(200, {});
    if (String(url).startsWith("https://sheets.googleapis.com/v4/spreadsheets/test-spreadsheet-id/values/")) {
      assert.equal(init.headers.Authorization, "Bearer at-2");
      return json(200, { values: sheetValues });
    }
    return json(404, {});
  }

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }

  before(async () => {
    env = await setupIsolatedDb();
    googleAuth.setFetchForTesting(fakeGoogle);
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
  });
  after(async () => {
    googleAuth.setFetchForTesting(null);
    if (env) await env.teardown();
  });

  describe("departments", () => {
    test("the agreed list is seeded and can be extended by an administrator only", async () => {
      const list = await operator.get("/api/admin/departments").expect(200);
      assert.deepEqual(list.body.data.map((d) => d.name), ["4S", "Logistics", "Facility", "MGS Project", "Jafurah Project", "Ras Tanura Project", "Yanbu Project"]);
      await operator.post("/api/admin/departments").send({ name: "Test Project" }).expect(403);
      const created = await admin.post("/api/admin/departments").send({ name: "Test Project" }).expect(201);
      await admin.post("/api/admin/departments").send({ name: " test project " }).expect(409);
      const off = await admin.patch(`/api/admin/departments/${created.body.data.id}`).send({ isActive: false }).expect(200);
      assert.equal(off.body.data.isActive, false);
    });
  });

  describe("BQ EMP import", () => {
    test("mobile numbers are normalised to 9665XXXXXXXX", () => {
      assert.equal(normalizeMobile("512345678").value, "966512345678");
      assert.equal(normalizeMobile("0512345678").value, "966512345678");
      assert.equal(normalizeMobile(966512345678).value, "966512345678");
      assert.equal(normalizeMobile("+966 51 234 5678").value, "966512345678");
      assert.equal(normalizeMobile("").value, null);
      assert.equal(normalizeMobile("12345").unusual, true);
    });

    test("imports new employees, rejects bad rows and keeps personal data out of the audit log", async () => {
      const file = buildXlsx([
        EMP_HEADER,
        [90001, 1000000001, "Test Driver One", 966500000001, "Driver"],
        [90002, 2000000002, "Test Driver Two", 500000002, "Driver"],
        [90003, 1000000003, "Test Technician", "", "Technician"],
        [90002, 1000000004, "Duplicate Badge", 500000004, "Driver"],
        ["", 1000000005, "No Badge", 500000005, "Driver"],
        [90006, 1000000006, "", 500000006, "Driver"],
      ]);
      const res = await admin.post("/api/admin/employees/import").set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent("BQ EMP test.xlsx")).send(file).expect(201);
      assert.equal(res.body.data.inserted, 3);
      assert.equal(res.body.data.rejected, 3);
      const { rows } = await env.pool.query("SELECT badge, mobile FROM employees ORDER BY badge");
      assert.deepEqual(rows, [
        { badge: "90001", mobile: "966500000001" },
        { badge: "90002", mobile: "966500000002" },
        { badge: "90003", mobile: null },
      ]);
      const audit = await env.pool.query("SELECT after_json FROM audit_logs WHERE action = 'employees.imported'");
      const text = JSON.stringify(audit.rows);
      assert.ok(!/1000000001|966500000001|Test Driver One/.test(text), "audit log must hold counts only");
    });

    test("re-import applies only differences and flags employees no longer in the file", async () => {
      const file = buildXlsx([EMP_HEADER, [90001, 1000000001, "Test Driver One", 966500000001, "Senior Driver"], [90002, 2000000002, "Test Driver Two", 500000002, "Driver"]]);
      const res = await admin.post("/api/admin/employees/import").set("Content-Type", "application/octet-stream").send(file).expect(201);
      assert.deepEqual([res.body.data.inserted, res.body.data.updated, res.body.data.unchanged, res.body.data.notInFile], [0, 1, 1, 1]);
      const gone = await env.pool.query("SELECT is_active, source_present FROM employees WHERE badge = '90003'");
      assert.deepEqual(gone.rows[0], { is_active: false, source_present: false });
    });

    test("the Employees section is for the System Administrator only; operators get only the driver picker", async () => {
      await operator.get("/api/admin/employees").expect(403);
      await operator.get("/api/admin/employees/imports").expect(403);
      await operator.post("/api/admin/employees/import").set("Content-Type", "application/octet-stream").send(Buffer.from("PK..")).expect(403);
      const picker = await operator.get("/api/admin/employees/search?q=Driver One").expect(200);
      assert.deepEqual(Object.keys(picker.body.data[0]).sort(), ["badge", "fullName", "id", "position"]);
      const full = await admin.get("/api/admin/employees?q=Driver One").expect(200);
      assert.equal(full.body.data.canSeePersonal, true);
      assert.equal(full.body.data.items[0].mobile, "966500000001");
    });

    test("whoever may assign a driver may add one who is not in BQ EMP; an import never marks them inactive", async () => {
      const bad = await operator.post("/api/admin/employees/drivers").send({ badge: "95001", fullName: "Test New Driver", idNumber: "123", mobile: "" }).expect(400);
      assert.deepEqual(bad.body.errors.map((e) => e.field).sort(), ["idNumber", "mobile"]);
      await operator.post("/api/admin/employees/drivers").send({ badge: "90001", fullName: "Someone", idNumber: "1000000099", mobile: "500000099" }).expect(400);
      const res = await operator.post("/api/admin/employees/drivers").send({ badge: "95001", fullName: "Test New Driver", idNumber: "1000000095", mobile: "0500000095" }).expect(201);
      assert.deepEqual(Object.keys(res.body.data).sort(), ["badge", "fullName", "id", "position"]);
      const picker = await operator.get("/api/admin/employees/search?q=95001").expect(200);
      assert.equal(picker.body.data[0].id, res.body.data.id);
      const audit = await env.pool.query("SELECT after_json FROM audit_logs WHERE action = 'employees.driver_added'");
      assert.equal(audit.rowCount, 1);
      assert.ok(!/1000000095|966500000095/.test(JSON.stringify(audit.rows)), "no ID number or mobile in the audit log");
      const list = await admin.get("/api/admin/employees?q=95001").expect(200);
      assert.equal(list.body.data.items[0].addedInApp, true);
      assert.equal(list.body.data.stats.added_in_app, 1);

      // An import without the badge leaves the driver active; one with it takes the driver over.
      const keep = buildXlsx([EMP_HEADER, [90001, 1000000001, "Test Driver One", 966500000001, "Senior Driver"], [90002, 2000000002, "Test Driver Two", 500000002, "Driver"]]);
      await admin.post("/api/admin/employees/import").set("Content-Type", "application/octet-stream").send(keep).expect(201);
      let row = (await env.pool.query("SELECT is_active, source_present FROM employees WHERE badge = '95001'")).rows[0];
      assert.deepEqual(row, { is_active: true, source_present: false });
      const take = buildXlsx([EMP_HEADER, [90001, 1000000001, "Test Driver One", 966500000001, "Senior Driver"], [90002, 2000000002, "Test Driver Two", 500000002, "Driver"], [95001, 1000000095, "Test New Driver", 500000095, "Driver"]]);
      const t = await admin.post("/api/admin/employees/import").set("Content-Type", "application/octet-stream").send(take).expect(201);
      assert.deepEqual([t.body.data.inserted, t.body.data.updated], [0, 1]);
      row = (await env.pool.query("SELECT is_active, source_present FROM employees WHERE badge = '95001'")).rows[0];
      assert.deepEqual(row, { is_active: true, source_present: true });
    });

    test("Administration permissions are System Administrator only, in the database and in the code", async () => {
      const { rows } = await env.pool.query("SELECT code FROM permissions WHERE system_admin_only ORDER BY code");
      assert.deepEqual(rows.map((r) => r.code), [...SYSTEM_ADMINISTRATOR_ONLY].sort());
      const leaked = await env.pool.query(
        `SELECT rp.permission_code FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.code = rp.permission_code
          WHERE p.system_admin_only AND r.code <> 'system_administrator'`
      );
      assert.equal(leaked.rowCount, 0);
      for (const path of ["/api/admin/users", "/api/admin/technicians", "/api/admin/audit", "/api/admin/integrations/google"]) {
        await operator.get(path).expect(403);
      }
      await operator.post("/api/admin/departments").send({ name: "Operator Project" }).expect(403);
    });

    test("a file that is not an Excel workbook is refused", async () => {
      const res = await admin.post("/api/admin/employees/import").set("Content-Type", "application/octet-stream").send(Buffer.from("badge,name\n1,x")).expect(400);
      assert.equal(res.body.code, "VALIDATION_ERROR");
    });
  });

  describe("BQ FLEET parser", () => {
    test("skips the banner, ignores the Registration column and maps the three expiry groups", () => {
      const parsed = parseFleet([BANNER, FLEET_HEADER, fleetRow(1, "900-00-001"), ["", "", ""], fleetRow(2, "bad asset!"), fleetRow(3, "900-00-001")]);
      assert.equal(parsed.assets.length, 1);
      assert.equal(parsed.rejected, 2);
      const a = parsed.assets[0];
      assert.equal(a.plate, "أ ب ح 1001");
      assert.equal(a.plateEn, "1001-JBA");
      assert.equal(a.serialReg, "SR1");
      assert.equal(a.year, 2022);
      assert.deepEqual(a.documents.map((d) => [d.type, d.date]), [["registration", "2027-03-15"], ["operation_card", "2026-11-01"]]);
      assert.ok(!JSON.stringify(a).includes("Private"), "the Registration column is ignored");
    });

    test("expiry groups without document names are taken in order", () => {
      const header = FLEET_HEADER.map((h) => (/exp/i.test(h) ? "EXP. Date" : h));
      const parsed = parseFleet([header, fleetRow(1, "900-00-001", { mvpi: "29/02/2028" })]);
      assert.deepEqual(parsed.assets[0].documents.map((d) => d.type), ["registration", "mvpi", "operation_card"]);
    });

    test("a Hijri-only date is converted with Umm al-Qura; when both exist the Gregorian date wins", () => {
      const onlyHijri = fleetRow(7, "900-00-007");
      onlyHijri.splice(11, 3, "9", "1441", "20/09/1441"); // registration written in Hijri only
      const both = fleetRow(8, "900-00-008");
      both.splice(17, 3, "20/09/1441", "01/11/2026", "11");
      const parsed = parseFleet([FLEET_HEADER, onlyHijri, both]);
      const reg = parsed.assets[0].documents.find((d) => d.type === "registration");
      assert.deepEqual([reg.date, reg.source, reg.hijri], ["2020-05-13", "hijri_converted", "20/09/1441"]);
      const op = parsed.assets[1].documents.find((d) => d.type === "operation_card");
      assert.deepEqual([op.date, op.source, op.hijri], ["2026-11-01", "gregorian", "20/09/1441"]);
      assert.equal(parsed.hijriConverted, 1);
      assert.equal(parseDate("31/13/1441").bad, true);
    });

    test("real BQ FLEET layouts: the Gregorian date is found wherever it sits; formula errors and SN-only rows are ignored", () => {
      const row = fleetRow(5, "900-00-005");
      // Registration: normal (M, Y, date). MVPI: date first, then Hijri month / year.
      row.splice(14, 3, "20/12/2026", "6", "1448");
      // Operation card: Hijri date, Gregorian date, month number.
      row.splice(17, 3, "10/05/1448", "01/11/2026", "11");
      const errors = fleetRow(6, "900-00-006");
      errors.splice(14, 6, "", "", "#VALUE!", "", "#VALUE!", "#N/A");
      const parsed = parseFleet([BANNER, FLEET_HEADER, row, errors, ["777"], ["778", ""]]);
      assert.equal(parsed.rejected, 0);
      assert.equal(parsed.snOnlyRows, 2);
      assert.equal(parsed.assets.length, 2);
      assert.deepEqual(parsed.assets[0].documents.map((d) => [d.type, d.date, d.month, d.year]), [
        ["registration", "2027-03-15", "3", "2027"],
        ["mvpi", "2026-12-20", "12", "2026"],
        ["operation_card", "2026-11-01", "11", "2026"],
      ]);
      assert.deepEqual(parsed.assets[1].documents.map((d) => d.type), ["registration"]);
      assert.equal(parsed.formulaErrors, 3);
      assert.equal(parsed.hijriConverted, 0);
      assert.equal(parsed.assets[0].documents[2].hijri, "10/05/1448");
      assert.equal(parsed.problems.length, 0);
    });

    test("Arabic plates are converted to the English plate for WASL", () => {
      assert.equal(toEnglishPlate("أ ب ح 1234").value, "1234-JBA");
      assert.equal(toEnglishPlate("د ر س ٥٦٧٨").value, "5678-SRD");
      assert.equal(toEnglishPlate("ص ط ع ق ").reason, "is not a plate (letters and digits expected)");
      assert.equal(toEnglishPlate("ك ل م ن").reason, "is not a plate (letters and digits expected)");
      assert.equal(toEnglishPlate("ك ل م  12").value, "12-ZLK");
      assert.equal(toEnglishPlate("هـ و ى 9").value, "9-VUH");
      assert.equal(toEnglishPlate("ج خ ذ 1").reason, "has a letter that is not used on Saudi plates");
      assert.equal(toEnglishPlate("").value, null);
      const badPlate = fleetRow(1, "900-00-001");
      badPlate[7] = "تحت الإجراء";
      const parsed = parseFleet([FLEET_HEADER, badPlate]);
      assert.equal(parsed.assets[0].plateEn, null);
      assert.equal(parsed.platesNotConverted, 1);
    });

    test("dates are DD/MM/YYYY and impossible dates are refused", () => {
      assert.equal(parseDate("2027/01/05").value, "2027-01-05");
      assert.equal(parseDate("10/05/1448").hijri, "10/05/1448");
      assert.equal(parseDate("05/01/2027").value, "2027-01-05");
      assert.equal(parseDate("31/02/2027").bad, true);
      assert.equal(parseDate("").value, null);
    });
  });

  describe("Google connection and BQ FLEET sync", () => {
    test("operators cannot reach the integration", async () => {
      await operator.get("/api/admin/integrations/google").expect(403);
    });

    test("a callback without the matching state is refused", async () => {
      await admin.post("/api/admin/integrations/google/connect").send({}).expect(200);
      const res = await admin.get("/api/admin/integrations/google/callback?code=good-code&state=forged").expect(303);
      assert.match(res.headers.location, /google=error&code=GOOGLE_STATE_INVALID/);
      const s = await admin.get("/api/admin/integrations/google").expect(200);
      assert.equal(s.body.data.connected, false);
    });

    test("connect stores only an encrypted refresh token", async () => {
      const start = await admin.post("/api/admin/integrations/google/connect").send({}).expect(200);
      const url = new URL(start.body.data.url);
      assert.equal(url.hostname, "accounts.google.com");
      assert.match(url.searchParams.get("scope"), /spreadsheets\.readonly/);
      assert.equal(url.searchParams.get("access_type"), "offline");
      const res = await admin.get(`/api/admin/integrations/google/callback?code=good-code&state=${encodeURIComponent(url.searchParams.get("state"))}`).expect(303);
      assert.match(res.headers.location, /google=connected/);
      const { rows } = await env.pool.query("SELECT account_email, encrypted_refresh_token FROM integration_credentials WHERE revoked_at IS NULL");
      assert.equal(rows[0].account_email, "fleet.owner@example.test");
      assert.ok(!rows[0].encrypted_refresh_token.includes("rt-secret-value"));
      const status = await admin.get("/api/admin/integrations/google").expect(200);
      assert.equal(status.body.data.connected, true);
      assert.ok(!JSON.stringify(status.body).includes("rt-secret-value"));
    });

    test("first sync creates assets with their expiry dates", async () => {
      sheetValues = [BANNER, FLEET_HEADER, fleetRow(1, "900-00-001"), fleetRow(2, "900-00-002"), fleetRow(3, "900-00-003")];
      const res = await admin.post("/api/admin/integrations/bq-fleet/sync").send({}).expect(200);
      assert.equal(res.body.data.status, "succeeded");
      assert.equal(res.body.data.inserted, 3);
      const docs = await env.pool.query("SELECT count(*)::int AS n FROM asset_documents");
      assert.equal(docs.rows[0].n, 6);
      const a = await env.pool.query("SELECT chassis_last5, plate_no_ar FROM assets WHERE asset_no = '900-00-002'");
      assert.equal(a.rows[0].chassis_last5, "AB122");
    });

    test("re-sync updates changes and flags assets no longer in BQ FLEET without deleting them", async () => {
      sheetValues = [BANNER, FLEET_HEADER, fleetRow(1, "900-00-001", { maker: "OTHERMAKER" }), fleetRow(2, "900-00-002")];
      const res = await admin.post("/api/admin/integrations/bq-fleet/sync").send({}).expect(200);
      assert.deepEqual([res.body.data.inserted, res.body.data.updated, res.body.data.unchanged, res.body.data.missingFlagged], [0, 1, 1, 1]);
      const gone = await env.pool.query("SELECT source_present FROM assets WHERE asset_no = '900-00-003'");
      assert.equal(gone.rows[0].source_present, false);
    });

    test("an empty read changes nothing and is recorded as a failed run", async () => {
      sheetValues = [BANNER, FLEET_HEADER];
      const res = await admin.post("/api/admin/integrations/bq-fleet/sync").send({}).expect(422);
      assert.equal(res.body.code, "BQ_FLEET_EMPTY");
      const present = await env.pool.query("SELECT count(*)::int AS n FROM assets WHERE source_present");
      assert.equal(present.rows[0].n, 2);
      const runs = await admin.get("/api/admin/integrations/bq-fleet/runs").expect(200);
      assert.equal(runs.body.data[0].status, "failed");
    });
  });

  describe("assets", () => {
    let assetA;
    let assetB;
    let driverId;

    before(async () => {
      const list = await operator.get("/api/admin/assets?scope=all").expect(200);
      assetA = list.body.data.items.find((a) => a.assetNo === "900-00-001").id;
      assetB = list.body.data.items.find((a) => a.assetNo === "900-00-002").id;
      driverId = (await env.pool.query("SELECT id FROM employees WHERE badge = '90001'")).rows[0].id;
    });

    test("the Assets module lists assets with a GPS installed; scope=all and presence filter the rest", async () => {
      const installed = await operator.get("/api/admin/assets").expect(200);
      assert.equal(installed.body.data.total, 0, "no GPS installed yet, so the Assets module is empty");
      const present = await operator.get("/api/admin/assets?scope=all&presence=present").expect(200);
      assert.equal(present.body.data.total, 2);
      const missing = await operator.get("/api/admin/assets?scope=all&presence=missing").expect(200);
      assert.equal(missing.body.data.items[0].assetNo, "900-00-003");
    });

    test("an operator sets the department; history is kept", async () => {
      const depts = (await operator.get("/api/admin/departments").expect(200)).body.data;
      await operator.put(`/api/admin/assets/${assetA}/department`).send({ departmentId: depts[0].id }).expect(200);
      const res = await operator.put(`/api/admin/assets/${assetA}/department`).send({ departmentId: depts[1].id }).expect(200);
      assert.equal(res.body.data.department.name, depts[1].name);
      assert.equal(res.body.data.departmentHistory.length, 2);
      assert.ok(res.body.data.departmentHistory[1].to);
    });

    test("a driver already on another asset needs a decision (CR-11)", async () => {
      await operator.put(`/api/admin/assets/${assetA}/driver`).send({ employeeId: driverId }).expect(200);
      const conflict = await operator.put(`/api/admin/assets/${assetB}/driver`).send({ employeeId: driverId }).expect(409);
      assert.equal(conflict.body.code, "DRIVER_ON_OTHER_ASSETS");
      assert.deepEqual(conflict.body.errors.assets, ["900-00-001"]);

      await operator.put(`/api/admin/assets/${assetB}/driver`).send({ employeeId: driverId, cancelOthers: true }).expect(200);
      const a = (await operator.get(`/api/admin/assets/${assetA}`).expect(200)).body.data;
      assert.equal(a.driver, null);
      assert.equal(a.driverHistory[0].endReason, "duplicate_cancelled");
    });

    test("keeping both assignments is allowed when chosen; unassign ends it", async () => {
      await operator.put(`/api/admin/assets/${assetA}/driver`).send({ employeeId: driverId, cancelOthers: false }).expect(200);
      const emp = await admin.get("/api/admin/employees?q=Driver One").expect(200);
      assert.deepEqual(emp.body.data.items[0].currentAssets, ["900-00-001", "900-00-002"]);
      const res = await operator.delete(`/api/admin/assets/${assetA}/driver`).expect(200);
      assert.equal(res.body.data.driver, null);
    });

    test("Export to Excel: every asset detail, section by section, as in the old installation sheet", async () => {
      // What is installed on 900-00-002 (fictional): GPS with SIM, weight sensor, PWAS, Dashcam with AI camera and SIM.
      const one = async (sql, p) => (await env.pool.query(sql, p)).rows[0];
      const dev = (type, imei, serial) => one("INSERT INTO devices (device_type, imei, serial_number, configuration_status, inventory_status) VALUES ($1, $2, $3, $4, 'installed') RETURNING id",
        [type, imei, serial, type === "ai_camera" ? null : type === "gps" ? "configured" : "requires_configuration"]);
      const sim = (cat, iccid, msisdn) => one("INSERT INTO sim_cards (iccid, msisdn, sim_category, profile, status) VALUES ($1, $2, $3, 'm2mlight', 'available') RETURNING id", [iccid, msisdn, cat]);
      const gps = await dev("gps", "352000000000017", null);
      const dc = await dev("dashcam", "352000000000025", "TSTDC90002");
      const ai = await dev("ai_camera", null, "TSTAI90002");
      const gSim = await sim("gps", "8996600000000090002", "966570000002");
      const dSim = await sim("dashcam", "8996600000000190002", "966580000002");
      await env.pool.query(
        `INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, ai_camera_id, installed_on, technician_name, source)
         VALUES ($1, 'gps', $2, $3, NULL, '2026-10-05', 'Test Tech GPS', 'import'), ($1, 'dashcam', $4, $5, $6, '2026-10-06', 'Test Tech DC', 'import')`,
        [assetB, gps.id, gSim.id, dc.id, dSim.id, ai.id]
      );
      await env.pool.query("INSERT INTO equipment_records (asset_id, equipment_type, source, installed_at, technician_name) VALUES ($1, 'weight_sensor', 'technician', '2026-10-07T09:00:00Z', 'Test Tech WS')", [assetB]);
      // An imported weight sensor: the import date is not an installation date, so it is left empty.
      await env.pool.query("INSERT INTO equipment_records (asset_id, equipment_type, source, technician_name) VALUES ($1, 'weight_sensor', 'import', 'Test Tech Sheet')", [assetA]);
      await env.pool.query("INSERT INTO pwas_units (asset_no, model, installed_source, installed_at, technician_name) VALUES ('900-00-002', 'TESTPWAS', 'technician', '2026-10-08T22:30:00Z', 'Test Tech PW')");

      const readXlsx = require("read-excel-file/node").default;
      const binary = (r, cb) => { const parts = []; r.on("data", (d) => parts.push(d)); r.on("end", () => cb(null, Buffer.concat(parts))); };
      const res = await operator.get("/api/admin/assets/export?scope=all").buffer(true).parse(binary).expect(200);
      assert.match(res.headers["content-type"], /spreadsheetml\.sheet/);
      assert.match(res.headers["content-disposition"], /attachment; filename="assets-\d{4}-\d{2}-\d{2}\.xlsx"/);
      const [sheet] = await readXlsx(res.body);
      const [head, ...rows] = sheet.data;
      assert.deepEqual(head, [
        "SN", "Asset No.", "Maker", "Description", "Use", "Chassis No.", "M. Year", "Color", "Serial Reg. No.", "Plate No. (AR)", "Plate No. (EN)",
        "Registration Expiry", "MVPI Expiry", "Operation Card Expiry",
        "Location/Dept",
        "Badge No", "Driver Name", "Position", "ID (Iqama) No", "Mobile",
        "GPS Device", "GPS Installation Date", "GPS IMEI No", "GPS Configuration", "GPS SIM Serial", "GPS SIM No", "GPS SIM Profile", "GPS Technician Name",
        "Weight Sensor", "Weight Sensor Installed On", "Weight Sensor Technician Name",
        "PWAS", "PWAS Model", "PWAS Installed On", "PWAS Technician Name",
        "Dashcam", "Dashcam Installation Date", "Dashcam_IMEI No", "Dashcam_Serial", "Dashcam Configuration", "A.I Camera No.", "D_Sim ICCID", "D_Sim MSISDN", "Dashcam Technician Name",
      ]);
      assert.deepEqual(rows.map((r) => r[1]), ["900-00-001", "900-00-002", "900-00-003"]);
      const day = (s) => new Date(`${s}T00:00:00Z`);
      const b = Object.fromEntries(head.map((h, i) => [h, rows[1][i]]));
      assert.deepEqual(
        [b.SN, b.Maker, b["Chassis No."], b["M. Year"], b["Plate No. (AR)"], b["Plate No. (EN)"], b["Registration Expiry"], b["MVPI Expiry"], b["Operation Card Expiry"]],
        [2, "TESTMAKER", "TESTCHASSIS00002AB122", 2022, "أ ب ح 1002", "1002-JBA", day("2027-03-15"), null, day("2026-11-01")]
      );
      // The driver's ID and mobile are filled for everyone who can export (decision 5 Dec 2026).
      assert.deepEqual([b["Badge No"], b["Driver Name"], b.Position, b["ID (Iqama) No"], b.Mobile], ["90001", "Test Driver One", "Senior Driver", "1000000001", "966500000001"]);
      assert.deepEqual(
        [b["GPS Device"], b["GPS Installation Date"], b["GPS IMEI No"], b["GPS Configuration"], b["GPS SIM Serial"], b["GPS SIM No"], b["GPS SIM Profile"], b["GPS Technician Name"]],
        ["Yes", day("2026-10-05"), "352000000000017", "Configured", "8996600000000090002", "966570000002", "M2MLight", "Test Tech GPS"]
      );
      assert.deepEqual([b["Weight Sensor"], b["Weight Sensor Installed On"], b["Weight Sensor Technician Name"]], ["Yes", day("2026-10-07"), "Test Tech WS"]);
      // Installed at 22:30 UTC = the next day in Riyadh.
      assert.deepEqual([b.PWAS, b["PWAS Model"], b["PWAS Installed On"], b["PWAS Technician Name"]], ["Yes", "TESTPWAS", day("2026-10-09"), "Test Tech PW"]);
      assert.deepEqual(
        [b.Dashcam, b["Dashcam Installation Date"], b["Dashcam_IMEI No"], b.Dashcam_Serial, b["Dashcam Configuration"], b["A.I Camera No."], b["D_Sim ICCID"], b["D_Sim MSISDN"], b["Dashcam Technician Name"]],
        ["Yes", day("2026-10-06"), "352000000000025", "TSTDC90002", "Requires configuration", "TSTAI90002", "8996600000000190002", "966580000002", "Test Tech DC"]
      );
      // Nothing installed: "No" and the rest of each section empty.
      const a = Object.fromEntries(head.map((h, i) => [h, rows[0][i]]));
      assert.deepEqual(
        [a.Maker, a["GPS Device"], a["GPS IMEI No"], a.PWAS, a["PWAS Model"], a.Dashcam, a["D_Sim ICCID"], a["Badge No"]],
        ["OTHERMAKER", "No", null, "No", null, "No", null, null]
      );
      assert.deepEqual([a["Weight Sensor"], a["Weight Sensor Installed On"], a["Weight Sensor Technician Name"]], ["Yes", null, "Test Tech Sheet"]);

      // The list filters apply: the Assets module (GPS installed) has 900-00-002 only.
      const installed = await operator.get("/api/admin/assets/export").buffer(true).parse(binary).expect(200);
      assert.deepEqual((await readXlsx(installed.body))[0].data.slice(1).map((r) => r[1]), ["900-00-002"]);
      // SN numbers the exported rows from 1 (not BQ FLEET's SN), also when the export is filtered.
      assert.deepEqual(rows.map((r) => r[0]), [1, 2, 3]);
      assert.deepEqual((await readXlsx(installed.body))[0].data.slice(1).map((r) => r[0]), [1]);
    });

    test("an inactive employee cannot be assigned", async () => {
      const inactive = (await env.pool.query("SELECT id FROM employees WHERE badge = '90003'")).rows[0].id;
      await operator.put(`/api/admin/assets/${assetA}/driver`).send({ employeeId: inactive }).expect(400);
    });
  });

  describe("disconnect", () => {
    test("disconnect revokes the stored connection", async () => {
      await admin.post("/api/admin/integrations/google/disconnect").send({}).expect(200);
      const s = await admin.get("/api/admin/integrations/google").expect(200);
      assert.equal(s.body.data.connected, false);
      assert.ok(calls.includes("https://oauth2.googleapis.com/revoke"));
    });
  });
});
