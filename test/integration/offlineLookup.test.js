"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { buildXlsx } = require("../helpers/xlsx");
const { buildWorkbook } = require("../../src/utils/xlsxWriter");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");
const { imeiCheckOk } = require("../../src/services/deviceImport.service");

/** Sprint 6 part 2: Offline GPS devices (CR-14) and AI Lookup (CR-13). Fictional data only. */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const OFF_HEAD = ["Asset No.", "Last Communication Date"];
const imei = (n) => {
  const b = "35300000" + String(n).padStart(6, "0");
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(b + d)) return b + d;
  throw new Error("no check digit");
};
// Days counted from today in Riyadh, as the app does.
const ddmmyyyy = (daysAgo) => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());
  const d = new Date(Date.parse(`${today}T00:00:00Z`) - daysAgo * 86400000);
  return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
};
const isoDay = (daysAgo) => ddmmyyyy(daysAgo).split("/").reverse().join("-");

describe("Sprint 6 part 2 - offline GPS and AI Lookup", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  let uploads;
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const one = async (sql, p) => (await q(sql, p))[0];
  const upload = (agent, url, file, name) => agent.post(url).set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent(name)).send(file);

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-off-"));
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    const depts = await q("SELECT id, name FROM departments ORDER BY sort_order");
    ids.depA = depts[0];
    ids.depB = depts[1];
    ids.jafurah = depts.find((d) => d.name === "Jafurah Project");
    for (const [k, no] of [["a1", "905-01-001"], ["a2", "905-01-002"], ["a3", "905-01-003"], ["a4", "905-01-004"]]) {
      ids[k] = (await one("INSERT INTO assets (asset_no, department_id) VALUES ($1, $2) RETURNING id", [no, ids.depA.id])).id;
    }
    // a1–a3 have a GPS (Assets module); a4 has none. a1 has a Public SIM; a2's GPS still needs configuration.
    for (const [k, n] of [["a1", 1], ["a2", 2], ["a3", 3]]) {
      const d = (await one("INSERT INTO devices (device_type, imei, configuration_status, inventory_status) VALUES ('gps', $1, $2, 'installed') RETURNING id", [imei(n), n === 2 ? "requires_configuration" : "configured"])).id;
      const s = (await one("INSERT INTO sim_cards (iccid, msisdn, sim_category, profile, status) VALUES ($1, $2, 'gps', $3, $4) RETURNING id", ["89966011000000000" + n, "96683000000000" + n, n === 1 ? "public" : "m2mlight", n === 1 ? "public" : "available"])).id;
      await q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, source) VALUES ($1, 'gps', $2, $3, 'import')", [ids[k], d, s]);
    }
    const emp = async (b, n) => (await one("INSERT INTO employees (badge, full_name, is_active, source_present) VALUES ($1, $2, true, true) RETURNING id", [b, n])).id;
    ids.e1 = await emp("90071", "Test Driver Seventy-One");
    ids.e2 = await emp("90072", "Test Driver Seventy-Two");
    await q("INSERT INTO driver_assignments (asset_id, employee_id, source) VALUES ($1, $2, 'import')", [ids.a1, ids.e1]);
  });
  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("offline report: two columns, details from the system, status updates with the Public SIM rule and proof, re-import", async () => {
    // Only Asset No. and Last Communication Date are read; an extra column in the file is ignored.
    const r1 = buildXlsx([
      [...OFF_HEAD, "SIM Type"],
      ["905-01-001", `${ddmmyyyy(20)} 08:15`, "M2MLight"],
      ["905-01-002", `${ddmmyyyy(10)} 14:30`, ""],
      ["ZZ-404", `${ddmmyyyy(3)} 09:00`, ""],
      ["905-01-004", `${ddmmyyyy(6)} 23:59:30`, ""],
      ["905-01-003", ddmmyyyy(1), ""],
      ["905-01-001", `${ddmmyyyy(1)} 10:00`, ""],
      ["905-01-003", "", ""],
    ]);
    await upload(operator, "/api/admin/offline/import/preview", r1, "offline 1.xlsx").expect(403);
    const p = (await upload(admin, "/api/admin/offline/import/preview", r1, "offline 1.xlsx").expect(200)).body.data;
    assert.deepEqual([p.newOffline, p.stillOffline, p.rejected, p.noGps, p.unknownAsset], [4, 0, 3, 1, 1]);
    assert.deepEqual(p.missingColumns, []);
    assert.deepEqual(p.rejectedRows.map((x) => x.reason), [
      "Last Communication Date must be a date and time (DD/MM/YYYY HH:MM)",
      "Asset listed twice (first on row 2)",
      "Last Communication Date is empty",
    ]);
    assert.deepEqual(p.validSample[0].values, ["905-01-001", `${ddmmyyyy(20)} 08:15`, ids.depA.name, imei(1), "899660110000000001", "966830000000001", "Public", "Configured"], "the preview shows what the system fills in");
    assert.deepEqual(p.flaggedRows.map((x) => [x.values[0], x.reason]), [["ZZ-404", "Asset not in the system"], ["905-01-004", "No GPS installed in the system"]]);
    const imp1 = (await upload(admin, "/api/admin/offline/import", r1, "offline 1.xlsx").expect(201)).body.data;
    let list = (await operator.get("/api/admin/offline").expect(200)).body.data;
    assert.deepEqual([list.stats.offline, list.stats.over14, list.stats.over7, list.stats.public, list.stats.m2mlight], [4, 1, 2, 1, 1]);
    const c1 = list.items.find((x) => x.assetNo === "905-01-001");
    assert.deepEqual(
      [c1.department, c1.gpsImei, c1.simIccid, c1.simNo, c1.simType, c1.configuration, c1.ageDays, c1.lastCommRiyadh],
      [ids.depA.name, imei(1), "899660110000000001", "966830000000001", "public", "configured", 20, `${isoDay(20)} 08:15:00`],
      "GPS, SIM, SIM type, configuration and department come from the system; the file's SIM Type is ignored"
    );
    assert.equal(list.items.find((x) => x.assetNo === "905-01-002").configuration, "pending");
    const c4 = list.items.find((x) => x.assetNo === "905-01-004");
    assert.deepEqual([c4.systemFlag, c4.gpsImei, c4.simType, c4.lastCommRiyadh], ["no_gps", null, null, `${isoDay(6)} 23:59:30`]);

    // Public SIM: only "SIM replaced"; Back Online needs a proof picture; operators cannot update.
    const status = (agent, id, fields, withProof) => {
      let r = agent.post(`/api/admin/offline/${id}/status`);
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      if (withProof) r = r.attach("proof", PNG, { filename: "fms.png", contentType: "image/png" });
      return r;
    };
    await status(operator, c1.id, { status: "gps_removed" }).expect(403);
    await status(admin, c1.id, { status: "back_online", fix: "sim_replaced" }).expect(400);
    const bad = await status(admin, c1.id, { status: "back_online", fix: "gps_replaced" }, true).expect(400);
    assert.match(bad.body.errors[0].message, /Public SIM/);
    const done = (await status(admin, c1.id, { status: "back_online", fix: "sim_replaced", notes: "New SIM installed" }, true).expect(200)).body.data;
    assert.deepEqual([done.status, done.fixLabel, done.hasProof], ["back_online", "SIM replaced", true]);
    const pic = await operator.get(`/api/admin/offline/${c1.id}/proof`).expect(200);
    assert.equal(pic.headers["content-type"], "image/png");
    const c2 = list.items.find((x) => x.assetNo === "905-01-002");
    await status(admin, c2.id, { status: "gps_removed", notes: "Truck sold" }).expect(200);
    await status(admin, c2.id, { status: "gps_removed" }).expect(409);

    // Second report: 905-01-001 comes back (Offline again); 905-01-004 is refreshed; ZZ-404 is missing → probably back online.
    // A real Excel date-time cell (14:40 is stored as a day fraction that reads back a hair short) and a text with AM/PM.
    const r2 = buildWorkbook([{ name: "Offline GPS", columns: [{ header: "Asset No.", kind: "text" }, { header: "Last Communication Date", kind: "datetime" }], rows: [["905-01-001", `${isoDay(2)} 14:40`], ["905-01-004", `${ddmmyyyy(5)} 2:30 PM`]] }]);
    const imp2 = (await upload(admin, "/api/admin/offline/import", r2, "offline 2.xlsx").expect(201)).body.data;
    assert.deepEqual([imp2.offlineAgain, imp2.stillOffline, imp2.probablyBackOnline], [1, 1, 1]);
    assert.deepEqual(imp2.missing.map((m) => [m.assetNo, m.tick]), [["ZZ-404", true]]);
    const closed = (await admin.post(`/api/admin/offline/imports/${imp2.importId}/close-missing`).send({ caseIds: imp2.missing.map((m) => m.caseId) }).expect(200)).body.data;
    assert.equal(closed.closed, 1);
    list = (await operator.get("/api/admin/offline?tab=completed").expect(200)).body.data;
    assert.deepEqual(list.items.map((x) => [x.assetNo, x.status, x.fix]).sort(), [["905-01-001", "back_online", "sim_replaced"], ["905-01-002", "gps_removed", null], ["ZZ-404", "back_online", "not_in_report"]]);
    const open = (await operator.get("/api/admin/offline").expect(200)).body.data.items;
    assert.deepEqual(open.map((x) => [x.assetNo, x.offlineAgain, x.lastCommRiyadh]), [["905-01-004", false, `${isoDay(5)} 14:30:00`], ["905-01-001", true, `${isoDay(2)} 14:40:00`]]);
    assert.ok(imp1.importId);

    const file = await operator.get("/api/admin/offline/export?tab=completed").buffer(true).parse((res, cb) => { const parts = []; res.on("data", (d) => parts.push(d)); res.on("end", () => cb(null, Buffer.concat(parts))); }).expect(200);
    assert.match(file.headers["content-type"], /spreadsheetml/);
    const dash = (await operator.get("/api/admin/dashboard").expect(200)).body.data;
    assert.deepEqual(dash.attention.offline, { total: 2, over14: 0, d8to14: 0, upto7: 2 });
    assert.equal((await operator.get("/api/admin/dashboard/counts").expect(200)).body.data.offline, 2);
  });

  test("offline report: an Asset No. with words after it matches the asset (whole cell, then without the words, then the first 10 characters)", async () => {
    // An 11-character asset number must not be cut to another asset's 10 characters.
    const longId = (await one("INSERT INTO assets (asset_no, department_id) VALUES ('905-01-0010', $1) RETURNING id", [ids.depB.id])).id;
    // A case opened before this change, under the whole cell.
    const lastImp = (await one("SELECT id FROM offline_imports ORDER BY uploaded_at DESC LIMIT 1")).id;
    const oldCase = (await one("INSERT INTO offline_gps_cases (asset_no, asset_key, first_import_id, last_import_id, system_flag) VALUES ('905-01-002 DHA Parking', '905-01-002DHAPARKING', $1, $1, 'unknown_asset') RETURNING id", [lastImp])).id;
    try {
      const file = buildXlsx([
        OFF_HEAD,
        ["905-01-001 BREAKDOWN", `${ddmmyyyy(3)} 08:00`],
        ["905-01-003Battery Removed", `${ddmmyyyy(3)} 08:00`],
        ["905-01-0010 DHA Parking", `${ddmmyyyy(3)} 08:00`],
        ["905-01-002 DHA Parking", `${ddmmyyyy(3)} 08:00`],
        ["905-01-002", `${ddmmyyyy(2)} 08:00`],
        ["ZZ-404 BREAKDOWN", `${ddmmyyyy(3)} 08:00`],
      ]);
      const p = (await upload(admin, "/api/admin/offline/import/preview", file, "offline 3.xlsx").expect(200)).body.data;
      assert.deepEqual(p.validSample.map((x) => [x.values[0], x.values[3]]), [["905-01-001", imei(1)], ["905-01-003", imei(3)], ["905-01-0010", ""], ["905-01-002", imei(2)], ["ZZ-404 BREAKDOWN", ""]]);
      assert.deepEqual(p.validSample.map((x) => x.action), ["Still offline", "New offline", "New offline", "Still offline", "New offline"], "open cases of 905-01-001 and of the old '905-01-002 DHA Parking' are found");
      assert.ok(!p.missing.some((m) => m.caseId === oldCase), "the old case is in the file, not probably back online");
      assert.deepEqual(p.rejectedRows.map((x) => [x.row, x.reason]), [[6, "Asset listed twice (first on row 5)"]]);
      assert.deepEqual(p.flaggedRows.map((x) => [x.values[0], x.reason]), [["905-01-0010", "No GPS installed in the system"], ["ZZ-404 BREAKDOWN", "Asset not in the system"]]);
    } finally {
      await q("DELETE FROM assets WHERE id = $1", [longId]);
    }
    // Importing moves the old case to the asset number and links it to the asset.
    await upload(admin, "/api/admin/offline/import", buildXlsx([OFF_HEAD, ["905-01-002 DHA Parking", `${ddmmyyyy(3)} 08:00`]]), "offline 3.xlsx").expect(201);
    const moved = await one("SELECT asset_no, asset_key, asset_id, gps_imei, system_flag FROM offline_gps_cases WHERE id = $1", [oldCase]);
    assert.deepEqual(moved, { asset_no: "905-01-002", asset_key: "905-01-002", asset_id: ids.a2, gps_imei: imei(2), system_flag: null });
  });

  test("Delete import: System Administrator only, newest first; removes the cases it opened and their pictures, reopens what it closed", async () => {
    const imps = await q("SELECT id, file_name FROM offline_imports ORDER BY uploaded_at");
    assert.deepEqual(imps.map((x) => x.file_name), ["offline 1.xlsx", "offline 2.xlsx", "offline 3.xlsx"]);
    const [imp1, imp2, imp3] = imps.map((x) => x.id);
    assert.equal((await admin.get("/api/admin/offline").expect(200)).body.data.lastImport.id, imp3);
    await operator.get(`/api/admin/offline/imports/${imp3}/delete-check`).expect(403);
    await operator.delete(`/api/admin/offline/imports/${imp3}`).expect(403);
    // Admin and Approver can import (offline.manage) but cannot delete: System Administrator only.
    for (const [email, role] of [["admin-role@test.local", ROLES.ADMIN], ["approver@test.local", ROLES.APPROVER]]) {
      await env.createUser({ email, displayName: `Test ${role}`, password: PW, roles: [role] });
      const agent = await signIn(email);
      await agent.get(`/api/admin/offline/imports/${imp3}/delete-check`).expect(403);
      await agent.delete(`/api/admin/offline/imports/${imp3}`).expect(403);
    }
    await admin.delete(`/api/admin/offline/imports/${imp1}`).expect(409);

    // offline 3 opened nothing; it refreshed the case of 905-01-002 opened by offline 2.
    let x = (await admin.get(`/api/admin/offline/imports/${imp3}/delete-check`).expect(200)).body.data;
    assert.deepEqual([x.opened, x.refreshed, x.reopened, x.previous.fileName], [0, 1, 0, "offline 2.xlsx"]);
    await admin.delete(`/api/admin/offline/imports/${imp3}`).expect(200);
    assert.deepEqual(await q("SELECT asset_no, status FROM offline_gps_cases WHERE first_import_id = $1 ORDER BY asset_no", [imp2]), [{ asset_no: "905-01-001", status: "offline" }, { asset_no: "905-01-002", status: "offline" }]);

    // offline 2 opened 905-01-001 (again) and 905-01-002; it refreshed 905-01-004 and closed ZZ-404 as not in the report.
    x = (await admin.get(`/api/admin/offline/imports/${imp2}/delete-check`).expect(200)).body.data;
    assert.deepEqual([x.opened, x.stillOffline, x.completed, x.refreshed, x.reopened], [2, 2, 0, 1, 1]);
    await admin.delete(`/api/admin/offline/imports/${imp2}`).expect(200);
    assert.deepEqual(await q("SELECT asset_no, status, closed_fix FROM offline_gps_cases ORDER BY asset_no"), [
      { asset_no: "905-01-001", status: "back_online", closed_fix: "sim_replaced" },
      { asset_no: "905-01-002", status: "gps_removed", closed_fix: null },
      { asset_no: "905-01-004", status: "offline", closed_fix: null },
      { asset_no: "ZZ-404", status: "offline", closed_fix: null },
    ]);

    // offline 1 is the last one: deleting it leaves a clean list, and its proof picture goes with it.
    const pic = (await one("SELECT proof_storage_key AS k FROM offline_gps_cases WHERE proof_storage_key IS NOT NULL")).k;
    x = (await admin.get(`/api/admin/offline/imports/${imp1}/delete-check`).expect(200)).body.data;
    assert.deepEqual([x.opened, x.stillOffline, x.completed, x.pictures, x.previous], [4, 2, 2, 1, null]);
    await admin.delete(`/api/admin/offline/imports/${imp1}`).expect(200);
    assert.equal((await one("SELECT count(*)::int AS n FROM offline_gps_cases")).n, 0);
    assert.equal((await one("SELECT count(*)::int AS n FROM stored_files WHERE storage_key = $1", [pic])).n, 0);
    assert.equal((await admin.get("/api/admin/offline").expect(200)).body.data.lastImport, null);
    assert.equal((await one("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'offline.import_deleted'")).n, 3);
  });

  test("Department Lookup: differences, problems, confirm one and all (history source AI Lookup, FMS updates)", async () => {
    const file = buildXlsx([["Asset No.", "Department"], ["905-01-001", ids.depB.name], ["905-01-002", "Jafurah"], ["905-01-003", ids.depA.name], ["905-01-004", ids.depB.name], ["NOT-THERE", ids.depB.name], ["905-01-003", "Nowhere Project"]]);
    await upload(operator, "/api/admin/lookups/department/import", file, "dept.xlsx").expect(403);
    const run = (await upload(admin, "/api/admin/lookups/department/import", file, "dept.xlsx").expect(201)).body.data;
    assert.deepEqual([run.counts.differences, run.counts.matching, run.counts.onlyInFile, run.counts.problems], [2, 0, 2, 2]);
    assert.deepEqual(run.problems.map((p) => p.reason), ["Asset listed twice in the file", "Asset listed twice in the file"]);
    // The problems table exports to Excel: SN, Row, Asset No., value in the file, Reason.
    const xlsx = await admin.get(`/api/admin/lookups/${run.id}/problems/export`).buffer(true).parse((res, cb) => { const parts = []; res.on("data", (d) => parts.push(d)); res.on("end", () => cb(null, Buffer.concat(parts))); }).expect(200);
    assert.match(xlsx.headers["content-type"], /spreadsheetml/);
    assert.match(xlsx.headers["content-disposition"], /department-lookup-problems-/);
    const sheet = (await require("read-excel-file/node").default(xlsx.body))[0].data;
    assert.deepEqual(sheet[0], ["SN", "Row", "Asset No.", "Department / project in the file", "Reason"]);
    assert.deepEqual(sheet.slice(1).map((r) => [r[0], r[2], r[4]]), [[1, "905-01-003", "Asset listed twice in the file"], [2, "905-01-003", "Asset listed twice in the file"]]);
    await operator.get(`/api/admin/lookups/${run.id}/problems/export`).expect(403);
    const d1 =run.differences.find((x) => x.assetNo === "905-01-001");
    assert.deepEqual([d1.systemValue, d1.importedValue], [ids.depA.name, ids.depB.name]);
    const after1 = (await admin.post(`/api/admin/lookups/differences/${d1.id}/confirm`).send({}).expect(200)).body.data;
    assert.equal(after1.differences.find((x) => x.id === d1.id).status, "applied");
    await admin.post(`/api/admin/lookups/differences/${d1.id}/confirm`).send({}).expect(409);
    const h = await one("SELECT h.source, d.name FROM asset_department_history h JOIN departments d ON d.id = h.department_id WHERE h.asset_id = $1 AND h.valid_to IS NULL", [ids.a1]);
    assert.deepEqual(h, { source: "ai_lookup", name: ids.depB.name });
    const all = (await admin.post(`/api/admin/lookups/${run.id}/confirm-all`).send({}).expect(200)).body.data;
    assert.deepEqual([all.result.applied, all.result.message], [1, null]);
    assert.equal((await one("SELECT d.name FROM assets a JOIN departments d ON d.id = a.department_id WHERE a.id = $1", [ids.a2])).name, "Jafurah Project");
    const tasks = await q("SELECT triggered_by_label FROM fms_tasks WHERE task_type = 'dept' ORDER BY created_at");
    assert.deepEqual(tasks.map((t) => t.triggered_by_label), ["Changed by Test Admin (AI Lookup)", "Changed by Test Admin (AI Lookup)"]);
    const runs = (await admin.get("/api/admin/lookups?kind=department").expect(200)).body.data;
    assert.deepEqual([runs[0].open, runs[0].applied], [0, 2]);
  });

  test("Department Lookup matches short names, aliases and typos (MGS, Fabrocation, Ras Tanur), and shows what the file said", async () => {
    await env.pool.query("INSERT INTO departments (name, sort_order) VALUES ('Salasil-FAB', 900), ('Fabrication', 901)");
    const file = buildXlsx([["Asset No.", "Department"], ["905-01-001", "Ras Tanur"], ["905-01-002", "MGS"], ["905-01-003", "Fabrocation"]]);
    const run = (await upload(admin, "/api/admin/lookups/department/import", file, "dept smart.xlsx").expect(201)).body.data;
    assert.deepEqual(run.problems, []);
    assert.deepEqual(run.differences.map((d) => [d.assetNo, d.importedValue, d.fileValue]), [
      ["905-01-001", "Ras Tanura Project", "Ras Tanur"], ["905-01-002", "MGS Project", "MGS"], ["905-01-003", "Salasil-FAB", "Fabrocation"],
    ]);
  });

  test("Driver Lookup: empty badge skipped, unknown badge is a problem, a driver on another asset asks; Confirm all keeps both", async () => {
    const file = buildXlsx([["Asset No.", "Driver Badge"], ["905-01-002", 90071], ["905-01-001", ""], ["905-01-003", "99999"]]);
    const run = (await upload(admin, "/api/admin/lookups/driver/import", file, "drivers.xlsx").expect(201)).body.data;
    assert.deepEqual([run.counts.differences, run.counts.skippedEmpty, run.counts.problems], [1, 1, 1]);
    assert.equal(run.problems[0].reason, "Badge not in the employee list");
    const d = run.differences[0];
    assert.deepEqual([d.systemValue, d.importedValue], [null, "90071 · Test Driver Seventy-One"]);
    const ask = await admin.post(`/api/admin/lookups/differences/${d.id}/confirm`).send({}).expect(409);
    assert.equal(ask.body.code, "DRIVER_ON_OTHER_ASSETS");
    const kept = (await admin.post(`/api/admin/lookups/differences/${d.id}/confirm`).send({ cancelOthers: false }).expect(200)).body.data;
    assert.equal(kept.differences[0].note, "Also driver of 905-01-001 (kept)");
    assert.equal((await one("SELECT source FROM driver_assignments WHERE asset_id = $1 AND ended_at IS NULL", [ids.a2])).source, "ai_lookup");

    // FMS update "Show details": the new driver's Badge, Name, ID and Phone; full for whoever confirms
    // FMS updates (Operator), masked for View Only.
    await env.pool.query("UPDATE employees SET id_number = '1000000071', mobile = '966500000071' WHERE badge = '90071'");
    const task = await one("SELECT id FROM fms_tasks WHERE task_type = 'driver' AND asset_id = $1 ORDER BY created_at DESC LIMIT 1", [ids.a2]);
    const shown = (await operator.get(`/api/admin/fms/${task.id}`).expect(200)).body.data;
    assert.deepEqual(shown.after, [["Badge", "90071"], ["Name", "Test Driver Seventy-One"], ["ID number", "1000000071"], ["Phone", "966500000071"]]);
    assert.deepEqual(shown.before, [["Driver", "No driver"]]);
    await env.createUser({ email: "viewer@test.local", displayName: "Test Viewer", password: PW, roles: [ROLES.VIEWER] });
    const viewer = await signIn("viewer@test.local");
    const masked = (await viewer.get(`/api/admin/fms/${task.id}`).expect(200)).body.data;
    assert.deepEqual(masked.after.slice(2), [["ID number", "••••••0071"], ["Phone", "••••••••0071"]]);

    const file2 = buildXlsx([["Asset No.", "Driver Badge"], ["905-01-003", "90071"]]);
    const run2 = (await upload(admin, "/api/admin/lookups/driver/import", file2, "drivers 2.xlsx").expect(201)).body.data;
    const all = (await admin.post(`/api/admin/lookups/${run2.id}/confirm-all`).send({}).expect(200)).body.data;
    assert.deepEqual([all.result.applied, all.result.duplicates], [1, 1]);
    assert.equal(all.result.message, "This change created duplicate drivers, please review the Duplicate Drivers tab.");
    const dup = (await admin.get("/api/admin/drivers/duplicates").expect(200)).body.data;
    assert.deepEqual(dup.items[0].assets.map((a) => a.assetNo), ["905-01-001", "905-01-002", "905-01-003"]);
    await operator.get("/api/admin/lookups?kind=driver").expect(403);
  });
});
