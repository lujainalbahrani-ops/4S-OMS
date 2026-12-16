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
const { buildWaslTemplate, JPEG } = require("../helpers/waslTemplate");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");
const W = require("../../src/utils/waslWorkbook");

/** Sprint 7: WASL & TGA (CR-9) — trucks, operation cards, WASL drivers, template and form export. Fictional data only. */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const riyadh = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date(Date.now() + offset * 86400000));
const binary = (res, cb) => { const parts = []; res.on("data", (d) => parts.push(d)); res.on("end", () => cb(null, Buffer.concat(parts))); };

describe("Sprint 7 - WASL & TGA", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  let uploads;
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const one = async (sql, p) => (await q(sql, p))[0];
  const raw = (agent, url, buf, name) => agent.post(url).set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent(name)).send(buf);

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-wasl-"));
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    const year = +riyadh().slice(0, 4);
    const truck = async (no, modelYear, ocInDays, n) => {
      const id = (await one(
        `INSERT INTO assets (asset_no, maker, description, model_year, plate_no_en, use_text, serial_registration_no, source_present)
         VALUES ($1, 'TESTMAKER', 'TRACTOR HEAD', $2, $3, 'Private Transport', $4, true) RETURNING id`,
        [no, modelYear, `${1000 + n}-TST`, String(900000000 + n)]
      )).id;
      const d = (await one("INSERT INTO devices (device_type, imei, configuration_status, inventory_status) VALUES ('gps', $1, 'configured', 'installed') RETURNING id", [`35400000000000${n}`])).id;
      await q("INSERT INTO installations (asset_id, device_type, device_id, source) VALUES ($1, 'gps', $2, 'import')", [id, d]);
      if (ocInDays !== null) await q("INSERT INTO asset_documents (asset_id, document_type, expiry_date) VALUES ($1, 'operation_card', $2)", [id, riyadh(ocInDays)]);
      return id;
    };
    ids.t1 = await truck("007-91-001", year - 5, 10, 1); // expiring in 10 days
    ids.t2 = await truck("007-91-002", year - 25, -40, 2); // 25 years old: exempt
    ids.t3 = await truck("007-91-003", year - 3, -3, 3); // expired
    ids.t4 = await truck("007-91-004", year - 3, 200, 4); // valid
    ids.other = await truck("006-91-005", year - 3, 5, 5); // not a 007- truck
    ids.tech = (await one("INSERT INTO technicians (display_name) VALUES ('Test Tech Seven') RETURNING id")).id;
    await q(
      `INSERT INTO transactions (reference, status, technician_id, technician_name, ownership, asset_id, category, operation, performed_at, decided_at)
       VALUES ('TX-2026-091001', 'approved', $1, 'Test Tech Seven', 'company', $2, 'gps', 'new', now() - interval '2 days', now() - interval '1 day')`,
      [ids.tech, ids.t1]
    );
  });
  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("WASL & TGA is not for Operators; trucks, new installations and operation cards", async () => {
    await operator.get("/api/admin/wasl/overview").expect(403);
    await operator.get("/api/admin/wasl/trucks").expect(403);
    const trucks = (await admin.get("/api/admin/wasl/trucks").expect(200)).body.data;
    assert.deepEqual(trucks.items.map((t) => t.assetNo), ["007-91-001", "007-91-002", "007-91-003", "007-91-004"]);
    const t2 = trucks.items.find((t) => t.assetNo === "007-91-002");
    assert.deepEqual([t2.operationCard.exempt, t2.operationCard.text], [true, "Not required (20+ years)"]);
    const news = (await admin.get("/api/admin/wasl/new-installations").expect(200)).body.data;
    assert.deepEqual(news.map((t) => [t.assetNo, t.approval.operation, t.approval.technician]), [["007-91-001", "New installation", "Test Tech Seven"]]);
    const exp = (await admin.get("/api/admin/wasl/expiring").expect(200)).body.data;
    assert.deepEqual(exp.map((t) => [t.assetNo, t.operationCard.tone, t.operationCard.text]), [["007-91-003", "danger", "Expired"], ["007-91-001", "warning", "Expires in 10 days"]]);
    const found = (await admin.get("/api/admin/wasl/trucks?q=1003").expect(200)).body.data;
    assert.deepEqual([found.items.map((t) => t.assetNo), found.total], [["007-91-003"], 4]);
  });

  test("the WASL template must be laid out like the vendor form; customer details are read from it", async () => {
    const bad = await raw(admin, "/api/admin/wasl/template", buildXlsx([["Asset No.", "Department"]]), "not wasl.xlsx").expect(400);
    assert.match(bad.body.errors[0].message, /not laid out like the vendor WASL form \(check cell B6\)/);
    const t = (await raw(admin, "/api/admin/wasl/template", buildWaslTemplate(), "WASL Form.xlsx").expect(201)).body.data;
    assert.equal(t.fileName, "WASL Form.xlsx");
    assert.equal(t.customer.length, 8);
    assert.deepEqual(t.customer[0], ["Customer Name  / اسم الشركة", "Test Company Ltd."]);
    const file = await admin.get("/api/admin/wasl/template/file").buffer(true).parse(binary).expect(200);
    assert.equal(file.body.subarray(0, 2).toString(), "PK");
  });

  test("WASL drivers: the mockup's checks, Iqama picture required, masked ID in lists, import of the drivers template", async () => {
    const add = (agent, fields, pic) => {
      let r = agent.post("/api/admin/wasl/drivers");
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      if (pic) r = r.attach("iqama", JPEG, { filename: "iqama.jpg", contentType: "image/jpeg" });
      return r;
    };
    const ok = { name: "Test Driver One", idNumber: "2400000001", dob: "1988-03-12", mobile: "0551230101" };
    await add(operator, ok, true).expect(403);
    assert.equal((await add(admin, { ...ok, idNumber: "3400000001" }, true).expect(400)).body.errors[0].message, "Driver ID number must be 10 digits starting with 1 or 2.");
    assert.equal((await add(admin, { ...ok, dob: riyadh(1) }, true).expect(400)).body.errors[0].message, "Date of birth must be in the past.");
    assert.equal((await add(admin, ok, false).expect(400)).body.errors[0].message, "Add the Iqama picture.");
    const d1 = (await add(admin, ok, true).expect(201)).body.data;
    assert.deepEqual([d1.idNumber, d1.dob, d1.iqama], ["••••••0001", "12, Mar, 1988", true]);
    assert.equal((await add(admin, ok, true).expect(400)).body.errors[0].message, "A WASL driver with this ID number already exists.");
    ids.d1 = d1.id;
    assert.equal((await admin.get(`/api/admin/wasl/drivers/${d1.id}`).expect(200)).body.data.idNumber, "2400000001");

    const xlsx = buildXlsx([["Driver Name", "Driver ID Number", "Date of Birth", "Mobile Number"], ["Test Driver Two", "1400000002", "03/07/1991", "0551230102"], ["Test Driver One Renamed", "2400000001", "12/03/1988", ""], ["", "2400000009", "01/01/1990", ""], ["Test Driver Bad", "12345", "01/01/1990", ""]]);
    const res = (await raw(admin, "/api/admin/wasl/drivers/import", xlsx, "WASL DRIVERS.xlsx").expect(200)).body.data.results;
    assert.deepEqual(res.map((r) => [r.row, r.tone, r.added === undefined ? r.result : r.added]), [[2, "ok", true], [3, "ok", false], [4, "bad", "Driver Name is empty"], [5, "bad", "Driver ID Number must be 10 digits"]]);
    const two = res[0];
    await admin.post(`/api/admin/wasl/drivers/${two.driverId}/iqama`).attach("iqama", JPEG, { filename: "1400000002.jpg", contentType: "image/jpeg" }).expect(200);
    const list = (await admin.get("/api/admin/wasl/drivers").expect(200)).body.data;
    assert.deepEqual(list.map((d) => [d.name, d.iqama]), [["Test Driver One Renamed", true], ["Test Driver Two", true]]);

    // Replacing an Iqama picture (on its own, or while editing the driver) deletes the old picture with the change.
    const keyOf = async (id) => (await q("SELECT iqama_storage_key AS k FROM wasl_drivers WHERE id = $1", [id]))[0].k;
    const fileCount = async (k) => (await q("SELECT count(*)::int AS n FROM stored_files WHERE storage_key = $1", [k]))[0].n;
    const first = await keyOf(d1.id);
    await admin.post(`/api/admin/wasl/drivers/${d1.id}/iqama`).attach("iqama", JPEG, { filename: "2400000001.jpg", contentType: "image/jpeg" }).expect(200);
    const second = await keyOf(d1.id);
    assert.notEqual(second, first);
    assert.deepEqual([await fileCount(first), await fileCount(second)], [0, 1]);
    await admin.post(`/api/admin/wasl/drivers/${d1.id}`).field("name", "Test Driver One Renamed").field("idNumber", "2400000001").field("dob", "1988-03-12")
      .attach("iqama", JPEG, { filename: "iqama.jpg", contentType: "image/jpeg" }).expect(200);
    const third = await keyOf(d1.id);
    assert.deepEqual([await fileCount(second), await fileCount(third)], [0, 1]);
    await admin.post(`/api/admin/wasl/drivers/${d1.id}`).field("name", "Test Driver One Renamed").field("idNumber", "2400000001").field("dob", "1988-03-12").expect(200);
    assert.equal(await keyOf(d1.id), third, "editing without a new picture keeps the picture");
    const wrong = await raw(admin, "/api/admin/wasl/drivers/import", buildXlsx([["Name", "ID"]]), "x.xlsx").expect(400);
    assert.match(wrong.body.errors[0].message, /does not match WASL DRIVERS TEMPLATE\.xlsx/);
  });

  test("Create WASL form: the vendor template is filled where the preview shows; logged with its status history", async () => {
    const pre = (await admin.get(`/api/admin/wasl/trucks/${ids.t1}/form`).expect(200)).body.data;
    const day = riyadh();
    assert.equal(pre.fileName, `WASL Form - 007-91-001 - ${day}.xlsx`);
    assert.equal(pre.date, W.titleDate(day));
    await admin.get(`/api/admin/wasl/trucks/${ids.other}/form`).expect(404);
    await admin.post("/api/admin/wasl/forms").field("assetId", ids.t1).field("driverId", ids.d1).expect(400);
    const out = (await admin.post("/api/admin/wasl/forms").field("assetId", ids.t1).field("driverId", ids.d1)
      .attach("istimara", JPEG, { filename: "istimara.jpg", contentType: "image/jpeg" }).expect(201)).body.data;
    assert.deepEqual([out.reference, out.fileName], ["WF-0001", `WASL Form - 007-91-001 - ${day}.xlsx`]);

    const file = await admin.get(`/api/admin/wasl/forms/${out.id}/file`).buffer(true).parse(binary).expect(200);
    assert.match(file.headers["content-disposition"], /WASL Form - 007-91-001/);
    const z = W.unzip(file.body);
    const m = W.cellMap(z);
    assert.equal(m.sheet, "007-91-001");
    assert.ok(m.cells.B1.includes(W.titleDate(day)), "the date inside the title");
    assert.deepEqual(["C15", "C16", "C20", "C21", "C22", "C25", "C26", "C27", "C28"].map((r) => m.cells[r]), ["900000001", "1001-TST", "007-91-001", "354000000000001", "Private Transport", "Test Driver One Renamed", "2400000001", "12, Mar, 1988", undefined], "the import left the mobile empty");
    assert.equal(m.cells.C23, undefined, "Wasl Activity stays empty");
    assert.equal(m.cells.C6, "Test Company Ltd.", "customer details unchanged");
    const drawing = Buffer.from(z.files["xl/drawings/drawing1.xml"]).toString();
    assert.equal((drawing.match(/<xdr:pic>/g) || []).length, 3, "logo + Istimara + Iqama");
    assert.ok(z.files["xl/media/image1.png"], "the vendor logo is kept");
    assert.equal((await q("SELECT count(*)::int AS n FROM stored_files WHERE storage_key LIKE 'wasl/%' AND mime_type = 'image/jpeg'"))[0].n, 2, "only the two Iqama pictures are kept on their own; the Istimara is not");
    assert.equal((await q("SELECT count(*)::int AS n FROM wasl_forms f JOIN stored_files s ON s.storage_key = f.storage_key"))[0].n, (await q("SELECT count(*)::int AS n FROM wasl_forms"))[0].n, "every exported form is kept in the database");

    // The truck leaves New GPS installations; the form is in the log.
    assert.deepEqual((await admin.get("/api/admin/wasl/new-installations").expect(200)).body.data, []);
    const log = (await admin.get("/api/admin/wasl/forms").expect(200)).body.data;
    assert.deepEqual(log.map((f) => [f.reference, f.assetNo, f.driver, f.status]), [["WF-0001", "007-91-001", "Test Driver One Renamed", "Exported"]]);
    // Same status with no remarks: nothing to save.
    const same = await admin.post(`/api/admin/wasl/forms/${out.id}/status`).send({ status: "Exported" }).expect(400);
    assert.match(same.body.errors[0].message, /already Exported: type the new remarks/);
    await admin.post(`/api/admin/wasl/forms/${out.id}/status`).send({ status: "Sent to IOT", remarks: "Sent to IOT support by email" }).expect(200);
    // Same status with remarks: only the remarks are updated, and the audit log says so.
    const kept = (await admin.post(`/api/admin/wasl/forms/${out.id}/status`).send({ status: "Sent to IOT", remarks: "IOT asked for the Istimara again" }).expect(200)).body.data;
    assert.equal(kept.status, "Sent to IOT");
    assert.equal((await admin.get("/api/admin/wasl/forms").expect(200)).body.data[0].lastRemark, "IOT asked for the Istimara again");
    const remAudit = await q("SELECT before_json, after_json FROM audit_logs WHERE action = 'wasl.form_remarks'");
    assert.deepEqual([remAudit[0].before_json.remarks, remAudit[0].after_json.remarks, remAudit[0].after_json.status], ["Sent to IOT support by email", "IOT asked for the Istimara again", "Sent to IOT"]);
    const f = (await admin.post(`/api/admin/wasl/forms/${out.id}/status`).send({ status: "OC Printed" }).expect(200)).body.data;
    assert.deepEqual(f.history.map((h) => [h.status, h.remarks, h.by, h.remarksOnly]), [
      ["Exported", null, "Test Admin", false], ["Sent to IOT", "Sent to IOT support by email", "Test Admin", false],
      ["Sent to IOT", "IOT asked for the Istimara again", "Test Admin", true], ["OC Printed", null, "Test Admin", false],
    ]);
    assert.equal((await admin.get("/api/admin/wasl/forms").expect(200)).body.data[0].lastRemark, "IOT asked for the Istimara again");
    const all = (await admin.get("/api/admin/wasl/trucks?q=007-91-001").expect(200)).body.data.items[0];
    assert.deepEqual(all.lastForm.reference, "WF-0001");

    // Removing a driver keeps the exported forms.
    await admin.delete(`/api/admin/wasl/drivers/${ids.d1}`).expect(200);
    await admin.get(`/api/admin/wasl/forms/${out.id}/file`).expect(200);
    const audit = (await q("SELECT action, entity_label FROM audit_logs WHERE action LIKE 'wasl.%' ORDER BY created_at")).map((r) => r.action);
    assert.ok(audit.includes("wasl.form_exported") && audit.includes("wasl.form_status") && audit.includes("wasl.driver_removed"));
    const labels = JSON.stringify(await q("SELECT entity_label, after_json FROM audit_logs WHERE action LIKE 'wasl.driver%'"));
    assert.ok(!labels.includes("2400000001"), "no full ID number in the audit log");
  });

  test("dashboard: WASL tiles for WASL & TGA users only", async () => {
    const a = (await admin.get("/api/admin/dashboard").expect(200)).body.data;
    assert.deepEqual(a.wasl.operationCards, { total: 3, valid: 1, expiring: 1, expired: 1, noDate: 0 }, "the 25-year-old truck is left out");
    assert.equal(a.wasl.newForms, 0);
    const o = (await operator.get("/api/admin/dashboard").expect(200)).body.data;
    assert.equal(o.wasl, null);
  });

  test("delete a WASL form: System Administrator only; form, history and file go, the audit log keeps it", async () => {
    await env.createUser({ email: "wasladmin@test.local", displayName: "Test Admin Role", password: PW, roles: [ROLES.ADMIN] });
    await env.createUser({ email: "tga@test.local", displayName: "Test TGA Agent", password: PW, roles: [ROLES.TGA_AGENT] });
    const adminRole = await signIn("wasladmin@test.local");
    const tga = await signIn("tga@test.local");
    const driverId = (await admin.get("/api/admin/wasl/drivers").expect(200)).body.data[0].id;
    const out = (await tga.post("/api/admin/wasl/forms").field("assetId", ids.t4).field("driverId", driverId)
      .attach("istimara", JPEG, { filename: "istimara.jpg", contentType: "image/jpeg" }).expect(201)).body.data;
    assert.equal(out.reference, "WF-0002");
    const key = (await one("SELECT storage_key FROM wasl_forms WHERE id = $1", [out.id])).storage_key;

    for (const agent of [adminRole, tga]) {
      const r = await agent.delete(`/api/admin/wasl/forms/${out.id}`).expect(403);
      assert.match(r.body.message, /Only the System Administrator/);
    }
    await operator.delete(`/api/admin/wasl/forms/${out.id}`).expect(403);
    await admin.delete("/api/admin/wasl/forms/not-a-uuid").expect(404);

    await admin.delete(`/api/admin/wasl/forms/${out.id}`).expect(200);
    assert.deepEqual((await admin.get("/api/admin/wasl/forms").expect(200)).body.data.map((f) => f.reference), ["WF-0001"]);
    await admin.get(`/api/admin/wasl/forms/${out.id}`).expect(404);
    assert.equal((await one("SELECT count(*)::int AS n FROM wasl_form_status_history WHERE form_id = $1", [out.id])).n, 0);
    assert.equal((await one("SELECT count(*)::int AS n FROM stored_files WHERE storage_key = $1", [key])).n, 0, "the exported file is deleted");
    const a = await one("SELECT entity_label, before_json FROM audit_logs WHERE action = 'wasl.form_deleted'");
    assert.equal(a.entity_label, "WF-0002 · 007-91-004");
    await admin.delete(`/api/admin/wasl/forms/${out.id}`).expect(404);

    // The number is not used again.
    const next = (await admin.post("/api/admin/wasl/forms").field("assetId", ids.t4).field("driverId", driverId)
      .attach("istimara", JPEG, { filename: "istimara.jpg", contentType: "image/jpeg" }).expect(201)).body.data;
    assert.equal(next.reference, "WF-0003");
  });

  test("search on every list tab, and Excel exports of Expiring, All trucks and the forms log that follow the search", async () => {
    const readXlsx = require("read-excel-file/node").default;
    const get = async (url) => (await admin.get(url).expect(200)).body.data;
    const xl = async (url) => {
      const res = await admin.get(url).buffer(true).parse(binary).expect(200);
      assert.match(res.headers["content-type"], /spreadsheetml\.sheet/);
      const [s] = await readXlsx(res.body);
      const [head, ...rows] = s.data;
      return { name: decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(res.headers["content-disposition"])[1]), head, rows: rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))) };
    };

    // New GPS installations: a device replacement approved now on 007-91-003.
    await q(
      `INSERT INTO transactions (reference, status, technician_id, technician_name, ownership, asset_id, category, operation, performed_at, decided_at)
       VALUES ('TX-2026-091002', 'approved', $1, 'Test Tech Seven', 'company', $2, 'gps', 'dev', now() - interval '1 hour', now())`,
      [ids.tech, ids.t3]
    );
    assert.deepEqual((await get("/api/admin/wasl/new-installations?q=91-003")).map((t) => t.assetNo), ["007-91-003"]);
    assert.deepEqual((await get("/api/admin/wasl/new-installations?q=seven")).map((t) => t.assetNo), ["007-91-003"], "the technician is searched too");
    assert.deepEqual(await get("/api/admin/wasl/new-installations?q=zzz"), []);
    // Operation cards expiring: by door number or plate; every word must match.
    assert.deepEqual((await get("/api/admin/wasl/expiring")).map((t) => t.assetNo), ["007-91-003", "007-91-001"]);
    assert.deepEqual((await get("/api/admin/wasl/expiring?q=1001-TST")).map((t) => t.assetNo), ["007-91-001"]);
    assert.deepEqual(await get("/api/admin/wasl/expiring?q=007-91-003%20zzz"), []);
    // Forms log: by form, door number, driver, status or remark.
    assert.deepEqual((await get("/api/admin/wasl/forms")).map((f) => f.reference), ["WF-0003", "WF-0001"]);
    assert.deepEqual((await get("/api/admin/wasl/forms?q=wf-0001")).map((f) => f.reference), ["WF-0001"]);
    assert.deepEqual((await get("/api/admin/wasl/forms?q=Istimara%20again")).map((f) => f.reference), ["WF-0001"], "the latest remark is searched");

    // Expiring export: the truck and each document's status and expiry date; SN from 1.
    const exp = await xl("/api/admin/wasl/export/expiring");
    assert.match(exp.name, /^WASL - Operation cards expiring - \d{4}-\d{2}-\d{2}\.xlsx$/);
    assert.deepEqual(exp.head, ["SN", "Door No.", "Maker", "Model", "Plate No.", "M. Year", "Operation Card Status", "Operation Card Expiry", "Registration Status", "Registration Expiry", "MVPI Status", "MVPI Expiry"]);
    assert.deepEqual(exp.rows.map((r) => [r.SN, r["Door No."], r["Operation Card Status"], r["Registration Status"]]), [[1, "007-91-003", "Expired", "No date"], [2, "007-91-001", "Expires in 10 days", "No date"]]);
    assert.ok(exp.rows[0]["Operation Card Expiry"] instanceof Date, "the expiry is a real Excel date");
    // Filter buttons: Expired / Expiring soon, on the list and the export (SN from 1 again).
    assert.deepEqual((await get("/api/admin/wasl/expiring?status=expired")).map((t) => t.assetNo), ["007-91-003"]);
    assert.deepEqual((await get("/api/admin/wasl/expiring?status=soon")).map((t) => t.assetNo), ["007-91-001"]);
    assert.equal((await get("/api/admin/wasl/expiring?status=other")).length, 2, "an unknown filter shows both");
    const soon = await xl("/api/admin/wasl/export/expiring?status=soon");
    assert.match(soon.name, /^WASL - Operation cards expiring soon - /);
    assert.deepEqual(soon.rows.map((r) => [r.SN, r["Door No."]]), [[1, "007-91-001"]]);
    assert.match((await xl("/api/admin/wasl/export/expiring?status=expired")).name, /^WASL - Operation cards expired - /);
    // All trucks export follows the search; SN still starts at 1; the last WASL form is included.
    const all = await xl("/api/admin/wasl/export/trucks?q=91-004");
    assert.deepEqual(all.head.slice(-2), ["Last WASL Form", "Last WASL Form Status"]);
    assert.deepEqual(all.rows.map((r) => [r.SN, r["Door No."], r["Operation Card Status"], r["Last WASL Form"], r["Last WASL Form Status"]]), [[1, "007-91-004", "Valid", "WF-0003", "Exported"]]);
    assert.equal((await xl("/api/admin/wasl/export/trucks")).rows.length, 4);
    // Forms log export.
    const log = await xl("/api/admin/wasl/export/forms");
    assert.deepEqual(log.head, ["SN", "Form", "Door No.", "Driver", "Exported On", "Exported By", "Status", "Latest Remark"]);
    assert.deepEqual(log.rows.map((r) => [r.SN, r.Form, r["Door No."], r.Status, r["Latest Remark"]]), [[1, "WF-0003", "007-91-004", "Exported", null], [2, "WF-0001", "007-91-001", "OC Printed", "IOT asked for the Istimara again"]]);
    assert.deepEqual((await xl("/api/admin/wasl/export/forms?q=WF-0001")).rows.map((r) => [r.SN, r.Form]), [[1, "WF-0001"]]);
    // Status filter buttons of the log, on the list and the export.
    assert.deepEqual((await get("/api/admin/wasl/forms?status=OC%20Printed")).map((f) => f.reference), ["WF-0001"]);
    assert.deepEqual((await get("/api/admin/wasl/forms?status=Exported")).map((f) => f.reference), ["WF-0003"]);
    assert.deepEqual(await get("/api/admin/wasl/forms?status=Sent%20to%20IOT"), []);
    assert.equal((await get("/api/admin/wasl/forms?status=nonsense")).length, 2, "an unknown status shows all");
    const printed = await xl("/api/admin/wasl/export/forms?status=OC%20Printed");
    assert.match(printed.name, /^WASL - Forms log - OC Printed - /);
    assert.deepEqual(printed.rows.map((r) => [r.SN, r.Form]), [[1, "WF-0001"]]);

    await admin.get("/api/admin/wasl/export/drivers").expect(404);
    await operator.get("/api/admin/wasl/export/trucks").expect(403);
  });

  test("several WASL forms at once: one Excel file with a tab per truck; each form logged with its own number and file", async () => {
    const readXlsx = require("read-excel-file/node").default;
    const driverId = (await admin.get("/api/admin/wasl/drivers").expect(200)).body.data[0].id;
    const batch = (agent, items, pics) => {
      let r = agent.post("/api/admin/wasl/forms/batch").field("items", JSON.stringify(items));
      pics.forEach((i) => { r = r.attach(`istimara_${i}`, JPEG, { filename: `ist${i}.jpg`, contentType: "image/jpeg" }); });
      return r;
    };
    const before = (await q("SELECT count(*)::int AS n FROM wasl_forms"))[0].n;

    // Every truck is checked first; one problem and nothing is saved.
    const missing = await batch(admin, [{ assetId: ids.t3, driverId }, { assetId: ids.t2, driverId }], [0]).expect(400);
    assert.equal(missing.body.errors[0].message, "007-91-002: upload the truck Istimara");
    const noDriver = await batch(admin, [{ assetId: ids.t3, driverId }, { assetId: ids.t2 }], [0, 1]).expect(400);
    assert.equal(noDriver.body.errors[0].message, "007-91-002: choose the driver");
    await batch(admin, [{ assetId: ids.t3, driverId }, { assetId: ids.t3, driverId }], [0, 1]).expect(400);
    await batch(admin, [{ assetId: ids.other, driverId }], [0]).expect(404);
    await batch(admin, Array.from({ length: 21 }, () => ({ assetId: ids.t3, driverId })), []).expect(400);
    await batch(operator, [{ assetId: ids.t3, driverId }], [0]).expect(403);
    assert.equal((await q("SELECT count(*)::int AS n FROM wasl_forms"))[0].n, before, "nothing saved");
    assert.equal((await q("SELECT count(*)::int AS n FROM stored_files WHERE storage_key LIKE 'wasl/%' AND mime_type = 'image/jpeg'"))[0].n, 2, "the uploaded Istimara pictures are not kept");

    const res = await batch(admin, [{ assetId: ids.t3, driverId }, { assetId: ids.t2, driverId }, { assetId: ids.t1, driverId }], [0, 1, 2]).buffer(true).parse(binary).expect(201);
    assert.equal(res.headers["x-wasl-references"], "WF-0004,WF-0005,WF-0006");
    assert.match(decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(res.headers["content-disposition"])[1]), /^WASL Forms - 3 trucks - \d{4}-\d{2}-\d{2}\.xlsx$/);

    // One tab per truck, named with the door number, each filled like a single form.
    const sheets = await readXlsx(res.body);
    assert.deepEqual(sheets.map((s) => s.sheet), ["007-91-003", "007-91-002", "007-91-001"]);
    const cell = (s, ref) => { const c = ref.charCodeAt(0) - 65; const r = +ref.slice(1) - 1; return (s.data[r] || [])[c]; };
    assert.deepEqual(sheets.map((s) => [cell(s, "C20"), cell(s, "C16"), cell(s, "C21"), cell(s, "C6")]), [
      ["007-91-003", "1003-TST", "354000000000003", "Test Company Ltd."],
      ["007-91-002", "1002-TST", "354000000000002", "Test Company Ltd."],
      ["007-91-001", "1001-TST", "354000000000001", "Test Company Ltd."],
    ]);
    // Each tab has its own drawing: the vendor logo + Istimara + Iqama; only the first tab is selected.
    const z = W.unzip(res.body);
    const drawings = Object.keys(z.files).filter((f) => /^xl\/drawings\/drawing[^/]*\.xml$/.test(f)).sort();
    assert.equal(drawings.length, 3);
    for (const dp of drawings) assert.equal((Buffer.from(z.files[dp]).toString().match(/<xdr:pic>/g) || []).length, 3, dp);
    const sheetXml = Object.keys(z.files).filter((f) => /^xl\/worksheets\/[^/]+\.xml$/.test(f)).map((f) => Buffer.from(z.files[f]).toString());
    assert.equal(sheetXml.filter((x) => /tabSelected="1"/.test(x)).length <= 1, true);
    const ct = Buffer.from(z.files["[Content_Types].xml"]).toString();
    for (const f of Object.keys(z.files).filter((p) => /^xl\/(worksheets|drawings)\/[^/]+\.xml$/.test(p))) assert.ok(ct.includes(`PartName="/${f}"`), `content type for ${f}`);

    // The log: three forms, each with its own single-sheet file.
    const log = (await admin.get("/api/admin/wasl/forms").expect(200)).body.data;
    const added = log.filter((f) => ["WF-0004", "WF-0005", "WF-0006"].includes(f.reference));
    assert.deepEqual(added.map((f) => [f.reference, f.assetNo, f.status]).sort(), [["WF-0004", "007-91-003", "Exported"], ["WF-0005", "007-91-002", "Exported"], ["WF-0006", "007-91-001", "Exported"]]);
    const one = await admin.get(`/api/admin/wasl/forms/${added.find((f) => f.reference === "WF-0005").id}/file`).buffer(true).parse(binary).expect(200);
    assert.deepEqual((await readXlsx(one.body)).map((s) => s.sheet), ["007-91-002"]);
    // 007-91-003 left New GPS installations now that its form is exported.
    assert.deepEqual((await admin.get("/api/admin/wasl/new-installations").expect(200)).body.data, []);
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'wasl.form_exported' AND after_json->>'batch' = '3'"))[0].n, 3);
  });

  test("WASL request in progress: no new form until OC Printed (unless a GPS was installed since); Export follows the ticked trucks", async () => {
    const readXlsx = require("read-excel-file/node").default;
    const get = async (url) => (await admin.get(url).expect(200)).body.data;
    const driverId = (await get("/api/admin/wasl/drivers"))[0].id;
    const byNo = async () => Object.fromEntries((await get("/api/admin/wasl/trucks")).items.map((t) => [t.assetNo, t.activeForm]));

    // WF-0003 (007-91-004) and WF-0004–6 (007-91-003, -002, -001) are Exported: requests in progress.
    let active = await byNo();
    assert.deepEqual(active["007-91-004"], { reference: "WF-0003", status: "Exported" });
    assert.deepEqual(active["007-91-001"], { reference: "WF-0006", status: "Exported" });
    assert.equal((await get("/api/admin/wasl/expiring")).find((t) => t.assetNo === "007-91-003").activeForm.reference, "WF-0004");

    const one = (assetId) => admin.post("/api/admin/wasl/forms").field("assetId", assetId).field("driverId", driverId)
      .attach("istimara", JPEG, { filename: "istimara.jpg", contentType: "image/jpeg" });
    const refused = await one(ids.t4).expect(409);
    assert.equal(refused.body.message, "007-91-004: WASL request in progress (WF-0003 · Exported). A new form can be created once it is OC Printed.");
    const inBatch = await admin.post("/api/admin/wasl/forms/batch").field("items", JSON.stringify([{ assetId: ids.t4, driverId }]))
      .attach("istimara_0", JPEG, { filename: "ist0.jpg", contentType: "image/jpeg" }).expect(409);
    assert.match(inBatch.body.message, /^007-91-004: WASL request in progress \(WF-0003/);

    // Still in progress at Sent to IOT; completed at OC Printed.
    const wf3 = (await get("/api/admin/wasl/forms")).find((f) => f.reference === "WF-0003").id;
    await admin.post(`/api/admin/wasl/forms/${wf3}/status`).send({ status: "Sent to IOT" }).expect(200);
    assert.deepEqual((await byNo())["007-91-004"], { reference: "WF-0003", status: "Sent to IOT" });
    await admin.post(`/api/admin/wasl/forms/${wf3}/status`).send({ status: "OC Printed" }).expect(200);
    assert.equal((await byNo())["007-91-004"], null);
    assert.equal((await one(ids.t4).expect(201)).body.data.reference, "WF-0007");
    assert.deepEqual((await byNo())["007-91-004"], { reference: "WF-0007", status: "Exported" });

    // A GPS replacement approved after the form: the truck needs a new form (New GPS installations).
    await q(
      `INSERT INTO transactions (reference, status, technician_id, technician_name, ownership, asset_id, category, operation, performed_at, decided_at)
       VALUES ('TX-2026-091003', 'approved', $1, 'Test Tech Seven', 'company', $2, 'gps', 'dev', now() - interval '1 minute', now())`,
      [ids.tech, ids.t1]
    );
    active = await byNo();
    assert.equal(active["007-91-001"], null);
    assert.deepEqual((await get("/api/admin/wasl/new-installations")).map((t) => [t.assetNo, t.activeForm]), [["007-91-001", null]]);

    // Export: only the ticked trucks among the rows (search and filter still apply); none ticked → every row.
    const xl = async (url) => {
      const res = await admin.get(url).buffer(true).parse(binary).expect(200);
      const [sh] = await readXlsx(res.body);
      return { name: decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(res.headers["content-disposition"])[1]), doors: sh.data.slice(1).map((r) => r[1]) };
    };
    const all = await xl(`/api/admin/wasl/export/trucks?ids=${ids.t4},${ids.t1}`);
    assert.deepEqual(all.doors, ["007-91-001", "007-91-004"]);
    assert.match(all.name, /^WASL - All trucks \(ticked\) - /);
    assert.deepEqual((await xl(`/api/admin/wasl/export/trucks?q=91-004&ids=${ids.t4},${ids.t1}`)).doors, ["007-91-004"], "the search still applies");
    assert.deepEqual((await xl(`/api/admin/wasl/export/expiring?ids=${ids.t3},${ids.t4}`)).doors, ["007-91-003"], "a ticked truck not in the tab is left out");
    assert.deepEqual((await xl(`/api/admin/wasl/export/expiring?status=soon&ids=${ids.t3},${ids.t1}`)).doors, ["007-91-001"], "the filter still applies");
    assert.deepEqual((await xl("/api/admin/wasl/export/expiring?ids=not-an-id")).doors, ["007-91-003", "007-91-001"], "no valid tick: every row");
  });

  test("Operation cards expiring: status filters per document (operation card, registration, MVPI), and the export follows them", async () => {
    const readXlsx = require("read-excel-file/node").default;
    const get = async (url) => (await admin.get(url).expect(200)).body.data.map((t) => t.assetNo);
    // 007-91-003: card expired, registration expired; 007-91-001: card expiring soon, registration valid, MVPI in 5 days.
    await q("INSERT INTO asset_documents (asset_id, document_type, expiry_date) VALUES ($1, 'registration', $2)", [ids.t3, riyadh(-10)]);
    await q("INSERT INTO asset_documents (asset_id, document_type, expiry_date) VALUES ($1, 'registration', $2), ($1, 'mvpi', $3)", [ids.t1, riyadh(300), riyadh(5)]);
    assert.deepEqual(await get("/api/admin/wasl/expiring"), ["007-91-003", "007-91-001"]);
    assert.deepEqual(await get("/api/admin/wasl/expiring?oc=expired"), ["007-91-003"]);
    assert.deepEqual(await get("/api/admin/wasl/expiring?oc=expired,soon"), ["007-91-003", "007-91-001"]);
    assert.deepEqual(await get("/api/admin/wasl/expiring?reg=valid"), ["007-91-001"]);
    assert.deepEqual(await get("/api/admin/wasl/expiring?reg=expired,valid"), ["007-91-003", "007-91-001"]);
    assert.deepEqual(await get("/api/admin/wasl/expiring?mvpi=none"), ["007-91-003"]);
    assert.deepEqual(await get("/api/admin/wasl/expiring?mvpi=soon&oc=soon"), ["007-91-001"], "filters combine");
    assert.deepEqual(await get("/api/admin/wasl/expiring?oc=expired&reg=valid"), []);
    assert.deepEqual(await get("/api/admin/wasl/expiring?oc=valid"), ["007-91-003", "007-91-001"], "a status the tab never lists for the card is not a filter that hides everything");
    assert.deepEqual(await get("/api/admin/wasl/expiring?reg=nonsense"), ["007-91-003", "007-91-001"], "unknown values are ignored");
    assert.deepEqual(await get("/api/admin/wasl/expiring?status=soon"), ["007-91-001"], "older links still work");

    const res = await admin.get("/api/admin/wasl/export/expiring?oc=soon&reg=valid").buffer(true).parse(binary).expect(200);
    const [sh] = await readXlsx(res.body);
    assert.deepEqual(sh.data.slice(1).map((r) => r[1]), ["007-91-001"]);
    assert.match(decodeURIComponent(/filename\*=UTF-8''(.+)$/.exec(res.headers["content-disposition"])[1]), /^WASL - Operation cards expiring soon \(filtered\) - /);
  });
});
