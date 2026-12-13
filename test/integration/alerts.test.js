"use strict";

const crypto = require("node:crypto");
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
const alerts = require("../../src/services/alerts.service");

/** Bell notifications for changes and things that need attention (9 Dec 2026). All data is fictional. */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const imei = (n) => {
  const b = "35290000" + String(n).padStart(6, "0");
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(b + d)) return b + d;
  throw new Error("no IMEI");
};

describe("Bell notifications for changes and attention", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let uploads;
  let admin;
  let operator;
  let tga;
  let approver;
  let key;
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const one = async (sql, p) => (await q(sql, p))[0];
  const signIn = async (email) => {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  };
  const bell = async (agent) => (await agent.get("/api/admin/notifications").expect(200)).body.data.items;
  const sent = async (type) => q("SELECT title, body, audience_permission AS perm, link FROM notifications WHERE type = $1 ORDER BY created_at", [type]);
  const submit = (fields) => {
    let r = request(app).post("/api/technician/operations").set("X-Technician-Key", key)
      .field("technicianId", ids.tech).field("ownership", "company").field("performedAt", new Date(Date.now() - 3600_000).toISOString());
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return r.attach("photos", PNG, { filename: "p.png", contentType: "image/png" });
  };

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-alerts-"));
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", TECHNICIAN_RATE_LIMIT_MAX: "1000", TECHNICIAN_SUBMISSION_ENABLED: "true", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    await env.createUser({ email: "tga@test.local", displayName: "Test TGA", password: PW, roles: [ROLES.TGA_AGENT] });
    await env.createUser({ email: "approver@test.local", displayName: "Test Approver", password: PW, roles: [ROLES.APPROVER] });
    await env.createUser({ email: "locked@test.local", displayName: "Test Locked", password: PW, roles: [ROLES.VIEWER] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    tga = await signIn("tga@test.local");
    approver = await signIn("approver@test.local");
    key = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    ids.tech = (await one("INSERT INTO technicians (display_name) VALUES ('Test Tech Alerts') RETURNING id")).id;
    ids.truck = (await one("INSERT INTO assets (asset_no, description) VALUES ('007-95-001', 'TEST TRUCK') RETURNING id")).id;
    ids.other = (await one("INSERT INTO assets (asset_no, description) VALUES ('905-01-001', 'TEST TRACTOR') RETURNING id")).id;
    const dev = async (n) => (await one("INSERT INTO devices (device_type, imei, configuration_status, inventory_status) VALUES ('gps', $1, 'configured', 'available') RETURNING id", [imei(n)])).id;
    const sim = async (n, profile = "m2mlight", status = "available") => (await one("INSERT INTO sim_cards (iccid, sim_category, profile, status) VALUES ($1, 'gps', $2, $3) RETURNING id", ["8900000095" + String(n).padStart(9, "0"), profile, status])).id;
    ids.d1 = await dev(1); ids.s1 = await sim(1);
    ids.d2 = await dev(2); ids.s2 = await sim(2);
    ids.publicSim = await sim(9, "public", "public"); // removed Public SIM: waits for a cancellation batch
    const emp = async (b, n) => (await one("INSERT INTO employees (badge, full_name) VALUES ($1, $2) RETURNING id", [b, n])).id;
    ids.e1 = await emp("95001", "Test Driver Alerts");
    await q("INSERT INTO asset_documents (asset_id, document_type, expiry_date) VALUES ($1, 'registration', current_date - 3)", [ids.other]);
  });
  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("approving a GPS installation on a 007- truck: Operators get the FMS update, WASL users the truck", async () => {
    const res = await submit({ assetId: ids.truck, category: "gps", operation: "new", newDeviceId: ids.d1, newSimId: ids.s1 }).expect(201);
    ids.tx = (await one("SELECT id FROM transactions WHERE reference = $1", [res.body.data.reference])).id;
    await admin.post(`/api/admin/transactions/${ids.tx}/approve`).send({}).expect(200);

    const fmsBell = (await bell(operator)).find((n) => /^FMS update to enter: GPS installation · 007-95-001$/.test(n.title));
    assert.ok(fmsBell, "the Operator is told to enter the FMS update");
    assert.equal(fmsBell.link, "/admin/fms.html");
    const wasl = (await bell(tga)).map((n) => n.title);
    assert.ok(wasl.includes("WASL form needed: 007-95-001 (GPS installed)"), "the TGA Agent is told a WASL form is needed");
    assert.ok(!wasl.some((t) => /^FMS update/.test(t)), "the TGA Agent cannot enter FMS updates, so is not told");

    // Solved: the new operation was approved, so it is no longer in anyone's bell (read or not).
    assert.equal((await sent("operation.submitted")).length, 1, "it was sent");
    assert.ok(!(await bell(admin)).some((n) => /^New operation to review/.test(n.title)), "an approved operation leaves the bell");
  });

  test("a notification leaves a user's bell once that user reads it", async () => {
    const fmsItem = (await bell(operator)).find((n) => /^FMS update to enter: GPS installation/.test(n.title));
    await operator.post("/api/admin/notifications/read").send({ id: fmsItem.id }).expect(200);
    assert.ok(!(await bell(operator)).some((n) => n.id === fmsItem.id), "read: gone");
    assert.ok((await bell(admin)).some((n) => n.id === fmsItem.id), "others still see it until they read it or it is solved");
  });

  test("driver changes: FMS update, duplicate driver, and a driver added who is not in BQ EMP", async () => {
    await operator.put(`/api/admin/assets/${ids.truck}/driver`).send({ employeeId: ids.e1 }).expect(200);
    assert.equal((await sent("fms.task")).filter((n) => /Driver change · 007-95-001/.test(n.title)).length, 1);
    // Also the driver of another asset, kept on both.
    await operator.put(`/api/admin/assets/${ids.other}/driver`).send({ employeeId: ids.e1 }).expect(409);
    await operator.put(`/api/admin/assets/${ids.other}/driver`).send({ employeeId: ids.e1, cancelOthers: false }).expect(200);
    const dup = await sent("driver.duplicate");
    assert.deepEqual(dup.map((n) => [n.title, n.perm]), [["Duplicate driver: Test Driver Alerts (95001) drives 905-01-001 and 007-95-001", "assets.manage"]]);

    await operator.post("/api/admin/employees/drivers").send({ badge: "95099", fullName: "Test Outside Driver", idNumber: "1000000099", mobile: "500000099" }).expect(201);
    const added = await sent("employees.driver_added");
    assert.deepEqual(added.map((n) => [n.title, n.perm]), [["Driver added who is not in BQ EMP: 95099 Test Outside Driver", "employees.manage"]]);
    assert.ok(!JSON.stringify(added).includes("1000000099"), "no ID number in the bell");
  });

  test("administration: technician link, account locked", async () => {
    await admin.delete("/api/admin/technician-link").expect(200);
    assert.deepEqual((await sent("technician_link.revoked")).map((n) => n.perm), ["technicians.manage"]);
    key = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;

    for (let i = 0; i < 5; i++) await request(app).post("/api/auth/login").send({ email: "locked@test.local", password: "wrong-" + i }).expect(401);
    await request(app).post("/api/auth/login").send({ email: "locked@test.local", password: "wrong-again" }).expect(401); // while locked: no second message
    const locked = await sent("user.locked");
    assert.deepEqual(locked.map((n) => [n.title, n.perm]), [["Account locked: locked@test.local", "users.manage"]]);
    assert.ok(!(await bell(operator)).some((n) => /Account locked/.test(n.title)), "Operators do not see security messages");
  });

  test("the 15-minute check: overdue operations and FMS updates, stuck WASL form, low stock, cancellations, daily expiry", async () => {
    // An operation waiting 13 hours, and the FMS update from the first test not entered for 13 hours.
    const res = await submit({ assetId: ids.other, category: "gps", operation: "new", newDeviceId: ids.d2, newSimId: ids.s2 }).expect(201);
    await q("UPDATE transactions SET submitted_at = now() - interval '13 hours' WHERE reference = $1", [res.body.data.reference]);
    await q("UPDATE fms_tasks SET created_at = now() - interval '13 hours' WHERE transaction_id = $1", [ids.tx]);
    // A WASL form at Sent to IOT for 25 hours (a remarks update an hour ago keeps the status).
    const file = async (n) => {
      const k = `wasl/2026/12/${crypto.randomUUID()}.xlsx`;
      const b = Buffer.from("test " + n);
      await q("INSERT INTO stored_files (storage_key, mime_type, size_bytes, sha256, content) VALUES ($1, 'application/octet-stream', $2, $3, $4)", [k, b.length, crypto.createHash("sha256").update(b).digest("hex"), b]);
      return { k, sha: crypto.createHash("sha256").update(b).digest("hex") };
    };
    const t = await file(1);
    const tpl = (await one("INSERT INTO wasl_templates (file_name, storage_key, sha256, sheet_name, in_use) VALUES ('t.xlsx', $1, $2, 'Sheet1', false) RETURNING id", [t.k, t.sha])).id;
    const f = await file(2);
    const form = (await one("INSERT INTO wasl_forms (reference, asset_id, asset_no, driver_name, template_id, file_name, storage_key, status) VALUES ('WF-0950', $1, '007-95-001', 'Test', $2, 'f.xlsx', $3, 'Sent to IOT') RETURNING id", [ids.truck, tpl, f.k])).id;
    await q("INSERT INTO wasl_form_status_history (form_id, status, changed_at) VALUES ($1, 'Exported', now() - interval '30 hours'), ($1, 'Sent to IOT', now() - interval '25 hours'), ($1, 'Sent to IOT', now() - interval '1 hour')", [form]);
    ids.form = form;

    const done = await alerts.runChecks();
    assert.equal(done.length, 6, "every check ran");
    assert.equal((await sent("operation.overdue")).length, 1);
    assert.match((await sent("operation.overdue"))[0].title, /^Waiting more than 12 hours: TX-.* · New installation · 905-01-001$/);
    assert.deepEqual((await sent("fms.overdue")).map((n) => [n.title, n.perm]), [["Not entered in the FMS after 12 hours: GPS installation · 007-95-001", "fms.confirm"]]);
    assert.deepEqual((await sent("wasl.form_stuck")).map((n) => n.title), ["WF-0950 · 007-95-001 has been Sent to IOT for 24 hours"], "a remarks update does not restart the count");
    assert.deepEqual((await sent("stock.low")).map((n) => n.perm).sort(), ["devices.manage", "devices.manage", "sims.manage", "sims.manage"]);
    assert.deepEqual((await sent("cancellation.waiting")).map((n) => n.title), ["1 Public SIM removed and waiting for a cancellation batch"]);
    assert.deepEqual((await sent("assets.documents_expiring")).map((n) => n.title), ["BQ FLEET documents: 0 assets expiring within 30 days, 1 asset expired"]);

    // The next run reports nothing again.
    const before = (await one("SELECT count(*)::int AS n FROM notifications")).n;
    await alerts.runChecks();
    assert.equal((await one("SELECT count(*)::int AS n FROM notifications")).n, before, "each item is reported once");

    // Stock back above the limit, then down again: reported again.
    await q("DELETE FROM alert_marks WHERE kind = 'stock.low' AND key = 'gps_sim'");
    await alerts.runChecks();
    assert.equal((await sent("stock.low")).length, 5);
  });

  test("WASL forms: alerts at 24, 48, 72 hours and every day after; Sent to IOT also at 12 hours", async () => {
    const stuck = async () => (await bell(tga)).filter((n) => n.title.startsWith("WF-0950")).map((n) => n.title);
    assert.deepEqual(await stuck(), ["WF-0950 · 007-95-001 has been Sent to IOT for 24 hours"]);
    const older = (h) => q(`UPDATE wasl_form_status_history SET changed_at = changed_at - interval '${h} hours' WHERE form_id = $1`, [ids.form]);

    // A day later: the 48-hour alert replaces the 24-hour one in the bell.
    await older(24);
    await alerts.runChecks();
    assert.deepEqual(await stuck(), ["WF-0950 · 007-95-001 has been Sent to IOT for 48 hours"]);
    await alerts.runChecks();
    assert.equal((await sent("wasl.form_stuck")).length, 2, "each step is sent once");
    await older(24);
    await alerts.runChecks();
    await older(24);
    await alerts.runChecks();
    assert.deepEqual(await stuck(), ["WF-0950 · 007-95-001 has been Sent to IOT for 96 hours"], "and every 24 hours after 72");

    // The status moves on: the alert leaves the bell; the new status counts from 0.
    await q("UPDATE wasl_forms SET status = 'Integration completed' WHERE id = $1", [ids.form]);
    await q("INSERT INTO wasl_form_status_history (form_id, status) VALUES ($1, 'Integration completed')", [ids.form]);
    assert.deepEqual(await stuck(), [], "solved once the status changes");
    await alerts.runChecks();
    assert.deepEqual(await stuck(), [], "nothing before 24 hours in the new status");
    await older(25);
    await alerts.runChecks();
    const [n] = (await bell(tga)).filter((x) => x.title.startsWith("WF-0950"));
    assert.deepEqual([n.title, n.body], ["WF-0950 · 007-95-001 has been Integration completed for 24 hours", "Print the operation card, then set the status to OC Printed."]);

    // OC Printed is the last step: no more alerts.
    await q("UPDATE wasl_forms SET status = 'OC Printed' WHERE id = $1", [ids.form]);
    await q("INSERT INTO wasl_form_status_history (form_id, status) VALUES ($1, 'OC Printed')", [ids.form]);
    await older(100);
    await alerts.runChecks();
    assert.deepEqual(await stuck(), []);

    // Sent to IOT also alerts at 12 hours; the other statuses start at 24 hours.
    // (older() moves the whole history back, so earlier alerts would look newer than it: start clean.)
    await q("DELETE FROM notifications WHERE type = 'wasl.form_stuck'");
    const setStatus = async (s) => {
      await q("UPDATE wasl_forms SET status = $2 WHERE id = $1", [ids.form, s]);
      await q("INSERT INTO wasl_form_status_history (form_id, status) VALUES ($1, $2)", [ids.form, s]);
    };
    await setStatus("Exported");
    await older(13);
    await alerts.runChecks();
    assert.deepEqual(await stuck(), [], "Exported: nothing at 13 hours");
    await setStatus("Sent to IOT");
    await older(13);
    await alerts.runChecks();
    assert.deepEqual(await stuck(), ["WF-0950 · 007-95-001 has been Sent to IOT for 12 hours"]);
    await older(12);
    await alerts.runChecks();
    assert.deepEqual(await stuck(), ["WF-0950 · 007-95-001 has been Sent to IOT for 24 hours"]);
    await older(12);
    await alerts.runChecks();
    assert.ok(!(await sent("wasl.form_stuck")).some((n) => /for 36 hours/.test(n.title)), "no alert at 36 hours: after 24 it is every 24 hours");
    assert.deepEqual(await stuck(), ["WF-0950 · 007-95-001 has been Sent to IOT for 24 hours"]);
    await older(12);
    await alerts.runChecks();
    assert.deepEqual(await stuck(), ["WF-0950 · 007-95-001 has been Sent to IOT for 48 hours"]);
  });

  test("imports with rejected rows tell the users who manage that data", async () => {
    const { buildXlsx } = require("../helpers/xlsx");
    const file = buildXlsx([["BQ-Badge", "ID", "HR_CANDIDATE_FULL_NAME", "PHONE NUMBER", "POSITION"], [95001, 1000000001, "Test Driver Alerts", 500000001, "Driver"], ["", 1, "No badge", "", ""]]);
    await admin.post("/api/admin/employees/import").set("Content-Type", "application/octet-stream").set("X-File-Name", "BQ EMP.xlsx").send(file).expect(201);
    assert.deepEqual((await sent("import.rejected_rows")).map((n) => [n.title, n.perm]), [["BQ EMP import: 1 row rejected in BQ EMP.xlsx", "employees.import"]]);
  });

  test("the installation sheet import alert is for the System Administrator only, not Approvers", async () => {
    await alerts.onAudit(env.pool, { actor: { label: "Test Admin" }, action: "installations.imported", entityLabel: "Installations.xlsx", after: { rejected: 2 } });
    const title = "Installation sheet import: 2 rows rejected in Installations.xlsx";
    assert.deepEqual((await sent("import.rejected_rows")).filter((n) => n.title === title).map((n) => n.perm), ["settings.manage"]);
    assert.ok((await bell(admin)).some((n) => n.title === title), "the System Administrator gets it");
    assert.ok(!(await bell(approver)).some((n) => n.title === title), "Approvers do not");
    // Approvers keep their other alerts: low stock (Devices, SIM Cards) and operations.
    const types = new Set((await bell(approver)).map((n) => n.type));
    assert.ok(types.has("stock.low") && types.has("operation.overdue"));
  });
});
