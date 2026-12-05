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
const db = require("../../src/config/db");
const bqLink = require("../../src/services/bqLink.service");

/**
 * Sprint 4 part 2: Return to Approval and reversing an approval (CR-5), Awaiting
 * BQ FLEET (CR-3 / CR-4), the Operations report (CR-15) and the asset's operations
 * history. Fictional data only.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const imei = (n) => {
  const b = "35100000" + String(n).padStart(6, "0");
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(b + d)) return b + d;
  throw new Error("no check digit");
};
const iccid = (n) => "8900000000001" + String(n).padStart(5, "0");

describe("Sprint 4 part 2 - returns, reversal, BQ FLEET links and operations", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  let tga; // TGA Agent (roles sheet, 3 Dec 2026)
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
  const approve = (id) => admin.post(`/api/admin/transactions/${id}/approve`).send({}).expect(200);
  const taskOf = async (txId) => one("SELECT id, status FROM fms_tasks WHERE transaction_id = $1 ORDER BY created_at DESC LIMIT 1", [txId]);
  const status = async (im) => (await one("SELECT inventory_status FROM devices WHERE imei = $1", [im])).inventory_status;
  const current = (assetNo, type) => one(
    `SELECT v.imei, s.iccid FROM installations i JOIN assets a ON a.id = i.asset_id JOIN devices v ON v.id = i.device_id
       LEFT JOIN sim_cards s ON s.id = i.sim_card_id WHERE a.asset_no = $1 AND i.device_type = $2 AND i.removed_at IS NULL`, [assetNo, type]
  );

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-ret-"));
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", TECHNICIAN_RATE_LIMIT_MAX: "1000", TECHNICIAN_SUBMISSION_ENABLED: "true", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    await env.createUser({ email: "tga-agent@test.local", displayName: "Test TGA Agent", password: PW, roles: ["tga_agent"] });
    tga = await signIn("tga-agent@test.local");
    key = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    ids.tech = (await one("INSERT INTO technicians (display_name) VALUES ('Test Tech Two') RETURNING id")).id;
    ids.tech2 = (await one("INSERT INTO technicians (display_name) VALUES ('Test Tech Three') RETURNING id")).id;
    for (const n of ["901-01-001", "901-01-002", "901-01-003"]) ids[n] = (await one("INSERT INTO assets (asset_no, description) VALUES ($1, 'TEST TRUCK') RETURNING id", [n])).id;
    const dev = async (n, st = "available") => (await one("INSERT INTO devices (device_type, imei, configuration_status, inventory_status) VALUES ('gps', $1, 'configured', $2) RETURNING id", [imei(n), st])).id;
    const sim = async (n) => (await one("INSERT INTO sim_cards (iccid, sim_category, profile, status) VALUES ($1, 'gps', 'm2mlight', 'available') RETURNING id", [iccid(n)])).id;
    for (const n of [1, 2]) ids["gps" + n] = await dev(n, "installed");
    for (const n of [3, 4, 5, 6, 7, 8]) ids["gps" + n] = await dev(n);
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) ids["sim" + n] = await sim(n);
    await q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, source, installed_on) VALUES ($1, 'gps', $2, $3, 'import', '2026-01-10')", [ids["901-01-001"], ids.gps1, ids.sim1]);
    await q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, source, installed_on) VALUES ($1, 'gps', $2, $3, 'import', '2026-01-11')", [ids["901-01-002"], ids.gps2, ids.sim2]);
  });
  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("an Operator returns a device replacement; the approver reverses it and it can be approved again", async () => {
    const id = await submit({ assetId: ids["901-01-001"], category: "gps", operation: "dev", newDeviceId: ids.gps3, newSimId: ids.sim3, oldDeviceGoesTo: "defective", oldSimBecomes: "defective" });
    await approve(id);
    assert.deepEqual(await current("901-01-001", "gps"), { imei: imei(3), iccid: iccid(3) });
    const task = await taskOf(id);

    // Return needs a reason; nothing changes on the asset yet.
    await operator.post(`/api/admin/fms/${task.id}/return`).send({ reason: "" }).expect(400);
    const ret = (await operator.post(`/api/admin/fms/${task.id}/return`).send({ reason: "Wrong SIM recorded — label shows another number" }).expect(200)).body.data;
    assert.deepEqual([ret.status, ret.returned.by, ret.returnable], ["returned", "Test Operator", false]);
    await operator.post(`/api/admin/fms/${task.id}/return`).send({ reason: "again" }).expect(409);
    await operator.post(`/api/admin/fms/${task.id}/confirm`).send({}).expect(409);
    assert.deepEqual(await current("901-01-001", "gps"), { imei: imei(3), iccid: iccid(3) }, "returning changes nothing");
    const waitingTab = (await operator.get("/api/admin/fms").expect(200)).body.data.items.map((t) => t.id);
    assert.ok(waitingTab.includes(task.id), "returned tasks stay in the Waiting tab");

    const list = (await admin.get("/api/admin/returns").expect(200)).body.data;
    assert.equal(list.total, 1);
    const r = list.items[0];
    assert.deepEqual([r.transactionId, r.returnedBy, r.approvedBy, r.typeLabel], [id, "Test Operator", "Test Admin", "GPS replacement"]);
    assert.equal((await admin.get("/api/admin/transactions?status=approved").expect(200)).body.data.counts.returned, 1);

    // Operators cannot reverse.
    await operator.post(`/api/admin/returns/${r.id}/reverse`).send({}).expect(403);
    const done = (await admin.post(`/api/admin/returns/${r.id}/reverse`).send({ note: "SIM to be corrected" }).expect(200)).body.data;
    assert.deepEqual([done.decision, done.decidedBy], ["reversed", "Test Admin"]);

    // Everything is back as before the approval, and the operation waits for review again.
    assert.deepEqual(await current("901-01-001", "gps"), { imei: imei(1), iccid: iccid(1) });
    assert.deepEqual([await status(imei(1)), await status(imei(3))], ["installed", "reserved"]);
    assert.equal((await one("SELECT status FROM sim_cards WHERE id = $1", [ids.sim1])).status, "available");
    const tx = await one("SELECT status, decided_at, applied_changes FROM transactions WHERE id = $1", [id]);
    assert.deepEqual(tx, { status: "pending", decided_at: null, applied_changes: null });
    assert.equal((await one("SELECT count(*)::int AS n FROM inventory_reservations WHERE transaction_id = $1 AND released_at IS NULL", [id])).n, 2);
    assert.deepEqual(await taskOf(id), { id: task.id, status: "cancelled" });
    const rows = await q("SELECT removal_source, restored_from_id IS NOT NULL AS restored, installed_on::text FROM installations WHERE asset_id = $1 ORDER BY created_at", [ids["901-01-001"]]);
    assert.deepEqual(rows.map((x) => [x.removal_source, x.restored]), [["operation", false], ["reversal", false], [null, true]], "nothing deleted: closed, reversed and restored rows");
    assert.equal(rows[2].installed_on, "2026-01-10", "the restored installation keeps its date");
    const detail = (await admin.get(`/api/admin/transactions/${id}`).expect(200)).body.data;
    assert.deepEqual([detail.status, detail.reversed, detail.returns[0].decision, detail.returns[0].returnedBy], ["pending", true, "reversed", "Test Operator"]);
    assert.ok(await one("SELECT 1 AS ok FROM audit_logs WHERE action = 'operation.reversed' AND entity_id = $1", [id]));

    // Approve again: applied again, with a new FMS task.
    await approve(id);
    assert.deepEqual(await current("901-01-001", "gps"), { imei: imei(3), iccid: iccid(3) });
    const again = await taskOf(id);
    assert.notEqual(again.id, task.id);
    assert.equal(again.status, "waiting");
  });

  test("Keep as approved puts the FMS task back to Waiting; driver changes cannot be returned", async () => {
    const id = await submit({ assetId: ids["901-01-003"], category: "gps", operation: "new", newDeviceId: ids.gps4, newSimId: ids.sim4 });
    await approve(id);
    const task = await taskOf(id);
    await operator.post(`/api/admin/fms/${task.id}/return`).send({ reason: "Please double-check the IMEI" }).expect(200);
    const r = (await admin.get("/api/admin/returns").expect(200)).body.data.items.find((x) => x.transactionId === id);
    const kept = (await admin.post(`/api/admin/returns/${r.id}/keep`).send({ note: "IMEI checked on the photo" }).expect(200)).body.data;
    assert.deepEqual([kept.decision, kept.decisionNote], ["kept", "IMEI checked on the photo"]);
    assert.equal((await taskOf(id)).status, "waiting");
    assert.equal((await one("SELECT status FROM transactions WHERE id = $1", [id])).status, "approved");
    await admin.post(`/api/admin/returns/${r.id}/reverse`).send({}).expect(409);

    const emp = (await one("INSERT INTO employees (badge, full_name, is_active, source_present) VALUES ('90021', 'Test Driver Twenty-One', true, true) RETURNING id")).id;
    await operator.put(`/api/admin/assets/${ids["901-01-003"]}/driver`).send({ employeeId: emp }).expect(200);
    const drv = await one("SELECT id FROM fms_tasks WHERE task_type = 'driver' ORDER BY created_at DESC LIMIT 1");
    const res = await operator.post(`/api/admin/fms/${drv.id}/return`).send({ reason: "Wrong driver" }).expect(409);
    assert.match(res.body.message, /Only approved GPS \/ Dashcam/);
  });

  test("a reversal is blocked when something newer used the asset or its items", async () => {
    const id = await submit({ assetId: ids["901-01-002"], category: "gps", operation: "dev", newDeviceId: ids.gps5, newSimId: ids.sim5, oldDeviceGoesTo: "available", oldSimBecomes: "available" });
    await approve(id);
    const task = await taskOf(id);
    await operator.post(`/api/admin/fms/${task.id}/return`).send({ reason: "Wrong device recorded" }).expect(200);
    // Meanwhile the old GPS sent to stock is picked for another asset, and a newer operation exists on this asset.
    const other = await submit({ assetId: ids["901-01-003"], category: "gps", operation: "dev", newDeviceId: ids.gps2, newSimId: ids.sim6, oldDeviceGoesTo: "available", oldSimBecomes: "available" });
    const later = await submit({ assetId: ids["901-01-002"], category: "gps", operation: "cfg" });
    const r = (await admin.get("/api/admin/returns").expect(200)).body.data.items.find((x) => x.transactionId === id);
    const res = await admin.post(`/api/admin/returns/${r.id}/reverse`).send({}).expect(409);
    assert.equal(res.body.code, "REVERSAL_BLOCKED");
    const messages = res.body.errors.map((e) => e.message).join(" | ");
    assert.match(messages, /A newer operation exists for this asset: TX-\d{4}-\d{6} · Configuration/);
    assert.match(messages, new RegExp(`GPS ${imei(2)} is now Reserved`));
    assert.deepEqual(await current("901-01-002", "gps"), { imei: imei(5), iccid: iccid(5) }, "nothing applied");
    assert.equal((await one("SELECT decision FROM operation_returns WHERE id = $1", [r.id])).decision, null);
    // Clean up: reject the newer operations, then the reversal goes through.
    await admin.post(`/api/admin/transactions/${other}/reject`).send({ reason: "Test clean-up" }).expect(200);
    await admin.post(`/api/admin/transactions/${later}/reject`).send({ reason: "Test clean-up" }).expect(200);
    await admin.post(`/api/admin/returns/${r.id}/reverse`).send({}).expect(200);
    assert.deepEqual(await current("901-01-002", "gps"), { imei: imei(2), iccid: iccid(2) });
    await admin.post(`/api/admin/transactions/${id}/reject`).send({ reason: "Device recorded wrongly" }).expect(200);
    assert.equal(await status(imei(5)), "available", "rejecting after a reversal frees the items");
  });

  test("Awaiting BQ FLEET: links by Asset No., by a single chassis match, or by the approver's choice", async () => {
    // Four technician-added New assets, created on approval.
    const add = async (no, chassis, dev, simId) => approve(await submit({ newAssetNo: no, newAssetReason: "new_asset", newAssetChassis5: chassis, newAssetType: "Tractor Head", newAssetPlate: "1234-TST", category: "gps", operation: "new", newDeviceId: dev, newSimId: simId }));
    await add("902-01-001", "AA111", ids.gps6, ids.sim7);
    await add("902-01-002", "BB222", ids.gps7, ids.sim8);
    await add("902-01-003", "CC333", ids.gps8, ids.sim6);
    await operator.get("/api/admin/bq-fleet-links").expect(403); // Operators: no Approvals / Operations (roles sheet)
    const ov = (await tga.get("/api/admin/bq-fleet-links").expect(200)).body.data;
    assert.deepEqual(ov.items.map((i) => [i.assetNo, i.status, i.technician]).sort(), [
      ["902-01-001", "awaiting", "Test Tech Two"], ["902-01-002", "awaiting", "Test Tech Two"], ["902-01-003", "awaiting", "Test Tech Two"],
    ]);

    // A sync brings: the same Asset No. for 001; one chassis match (other number) for 002; two matches for 003.
    const run = (await one("INSERT INTO sync_runs (source, status) VALUES ('bq_fleet', 'succeeded') RETURNING id")).id;
    await q("UPDATE assets SET maker = 'TESTMAKER', description = 'TRACTOR', chassis_full = 'WDB000000000AA111', source_present = true, last_sync_run_id = $1 WHERE asset_no = '902-01-001'", [run]);
    const fleet = (no, chassis) => q("INSERT INTO assets (asset_no, origin, maker, description, chassis_full, model_year, plate_no_en, source_present, last_sync_run_id) VALUES ($1, 'bq_fleet', 'TESTMAKER', 'TRACTOR', $2, 2026, '9014-TST', true, $3)", [no, chassis, run]);
    await fleet("902-01-012", "WDB0000000000BB222");
    await fleet("902-01-031", "JHD0000000000CC333");
    await fleet("902-01-032", "JHD0000000001CC333");
    await q("INSERT INTO asset_documents (asset_id, document_type, expiry_date) SELECT id, 'registration', '2027-05-01' FROM assets WHERE asset_no = '902-01-012'");
    const result = await db.withTransaction((c) => bqLink.matchAfterSync(c, run, null));
    assert.deepEqual(result, { linkedByNumber: 1, linkedByChassis: 1, needsDecision: 1 });

    const a1 = await one("SELECT origin, bq_link_status, link_method FROM assets WHERE asset_no = '902-01-001'");
    assert.deepEqual(a1, { origin: "bq_fleet", bq_link_status: "linked", link_method: "asset_no" });
    // 002 takes the BQ FLEET number and details; its GPS and history stay; the typed number is kept.
    const a2 = await one("SELECT id, origin, link_method, description, chassis_full FROM assets WHERE asset_no = '902-01-012'");
    assert.deepEqual([a2.origin, a2.link_method, a2.description, a2.chassis_full], ["bq_fleet", "chassis", "TRACTOR", "WDB0000000000BB222"]);
    assert.deepEqual(await current("902-01-012", "gps"), { imei: imei(7), iccid: iccid(8) });
    assert.equal((await one("SELECT count(*)::int AS n FROM assets WHERE asset_no = '902-01-002'")).n, 0);
    assert.equal((await one("SELECT old_asset_no FROM asset_number_changes WHERE asset_id = $1", [a2.id])).old_asset_no, "902-01-002");
    assert.equal((await one("SELECT count(*)::int AS n FROM asset_documents WHERE asset_id = $1", [a2.id])).n, 1, "BQ FLEET documents move to the asset");
    assert.equal((await one("SELECT count(*)::int AS n FROM transactions WHERE asset_id = $1", [a2.id])).n, 1, "the operation stays with the asset");
    const tasks = await q("SELECT what, before_rows, after_rows FROM fms_tasks WHERE task_type = 'asset_linked' ORDER BY created_at");
    assert.equal(tasks.length, 2);
    assert.match(tasks[1].what, /902-01-002 → 902-01-012 \(Asset No\. changed\) · linked to BQ FLEET/);
    assert.deepEqual(tasks[1].before_rows[0], ["Asset No.", "902-01-002"]);
    assert.deepEqual(tasks[1].after_rows[2], ["Chassis (Full)", "WDB0000000000BB222"]);

    // 003 needs a decision between two records.
    const ov2 = (await admin.get("/api/admin/bq-fleet-links").expect(200)).body.data;
    const w = ov2.items.find((i) => i.assetNo === "902-01-003");
    assert.equal(w.status, "needs_decision");
    assert.deepEqual(w.candidates.map((k) => k.assetNo), ["902-01-031", "902-01-032"]);
    assert.deepEqual(ov2.linked.map((l) => [l.typedNo, l.assetNo, l.linkedBy]).sort(), [["902-01-001", "902-01-001", "BQ FLEET sync"], ["902-01-002", "902-01-012", "BQ FLEET sync"]]);
    await tga.post(`/api/admin/bq-fleet-links/${w.assetId}/link`).send({ candidateId: w.candidates[1].id }).expect(403);
    await admin.post(`/api/admin/bq-fleet-links/${w.assetId}/link`).send({ candidateId: ids.gps1 }).expect(409);
    const linked = (await admin.post(`/api/admin/bq-fleet-links/${w.assetId}/link`).send({ candidateId: w.candidates[1].id }).expect(200)).body.data;
    assert.deepEqual([linked.assetNo, linked.changed], ["902-01-032", true]);
    assert.equal((await one("SELECT link_method FROM assets WHERE id = $1", [w.assetId])).link_method, "manual");
    assert.equal((await one("SELECT count(*)::int AS n FROM assets WHERE asset_no = '902-01-031'")).n, 1, "the other record stays");
    const ov3 = (await admin.get("/api/admin/bq-fleet-links").expect(200)).body.data;
    assert.equal(ov3.items.length, 0);
    assert.equal(ov3.linked.find((l) => l.assetNo === "902-01-032").linkedBy, "Test Admin");
  });

  test("Operations report: filters, technician summary, export, and the asset's operations history", async () => {
    // Two more operations by the second technician: a Configuration, rejected, and a Maintenance,
    // recorded at once without approval (it changes nothing on the asset).
    const extra = await submit({ technicianId: ids.tech2, assetId: ids["901-01-003"], category: "gps", operation: "cfg", performedAt: new Date(Date.now() - 7200_000).toISOString() });
    await admin.post(`/api/admin/transactions/${extra}/reject`).send({ reason: "No photo of the work" }).expect(200);
    const mnt = await submit({ technicianId: ids.tech2, assetId: ids["901-01-003"], category: "gps", operation: "mnt" });
    await admin.post(`/api/admin/transactions/${mnt}/reject`).send({ reason: "Too late" }).expect(409);

    await operator.get("/api/admin/operations").expect(403); // Operators: no Operations screen (roles sheet)
    const all = (await tga.get("/api/admin/operations").expect(200)).body.data;
    assert.ok(all.kpis.total >= 10);
    const t2 = all.technicians.find((t) => t.technician === "Test Tech Three");
    assert.deepEqual([t2.total, t2.cfg, t2.mnt, t2.rejected, t2.approved, t2.pending], [2, 1, 1, 1, 1, 0]);
    assert.equal(all.total.total, all.kpis.total);
    assert.ok(all.technicianNames.includes("Test Tech Two"));

    const byTech = (await tga.get("/api/admin/operations?technician=Test%20Tech%20Three").expect(200)).body.data;
    assert.deepEqual(byTech.items.map((i) => [i.operationLabel, i.status, i.reviewer]), [["Maintenance", "approved", "No approval needed"], ["Configuration", "rejected", "Test Admin"]]);
    const drill = (await tga.get("/api/admin/operations?drillTechnician=Test%20Tech%20Two&drillOperation=dev").expect(200)).body.data;
    assert.ok(drill.items.length >= 2 && drill.items.every((i) => i.operation === "dev" && i.technician === "Test Tech Two"));
    const today = new Date().toISOString().slice(0, 10);
    const none = (await tga.get("/api/admin/operations?from=2020-01-01&to=2020-01-31").expect(200)).body.data;
    assert.equal(none.kpis.total, 0);
    await tga.get("/api/admin/operations?from=yesterday").expect(400);
    await tga.get(`/api/admin/operations?category=gps&from=2020-01-01&to=${today}&status=approved`).expect(200);

    const file = await tga.get("/api/admin/operations/export?status=rejected").buffer(true).parse((res, cb) => { const parts = []; res.on("data", (d) => parts.push(d)); res.on("end", () => cb(null, Buffer.concat(parts))); }).expect(200);
    assert.match(file.headers["content-type"], /spreadsheetml/);
    assert.equal(file.body.subarray(0, 2).toString(), "PK");

    const asset = (await tga.get(`/api/admin/assets/${ids["901-01-003"]}`).expect(200)).body.data;
    assert.deepEqual(
      asset.operations.filter((o) => o.technician === "Test Tech Three").map((o) => [o.operationLabel, o.status, o.technician, o.recordedWithoutApproval]),
      [["Maintenance", "approved", "Test Tech Three", true], ["Configuration", "rejected", "Test Tech Three", false]]
    );
    assert.ok(asset.operations.some((o) => o.operationLabel === "New installation" && o.status === "approved"));
  });
});
