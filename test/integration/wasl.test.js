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
    await admin.post(`/api/admin/wasl/forms/${out.id}/status`).send({ status: "Exported" }).expect(409);
    await admin.post(`/api/admin/wasl/forms/${out.id}/status`).send({ status: "Sent to IOT", remarks: "Sent to IOT support by email" }).expect(200);
    const f = (await admin.post(`/api/admin/wasl/forms/${out.id}/status`).send({ status: "OC Printed" }).expect(200)).body.data;
    assert.deepEqual(f.history.map((h) => [h.status, h.remarks, h.by]), [["Exported", null, "Test Admin"], ["Sent to IOT", "Sent to IOT support by email", "Test Admin"], ["OC Printed", null, "Test Admin"]]);
    assert.equal((await admin.get("/api/admin/wasl/forms").expect(200)).body.data[0].lastRemark, "Sent to IOT support by email");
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
});
