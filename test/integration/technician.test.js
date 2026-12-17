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
 * Sprint 3: the technician form (no login, shared link) and its rules.
 * All data is fictional; photos are a tiny generated PNG.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const imei = (n) => {
  const b = "35000000" + String(n).padStart(6, "0");
  for (let d = 0; d <= 9; d++) if (imeiCheckOk(b + d)) return b + d;
  throw new Error("no check digit");
};
const iccid = (n) => "8900000000000" + String(n).padStart(5, "0");

describe("Sprint 3 - technician form", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  let approver; // Approver (roles sheet, 3 Dec 2026)
  let key;
  let uploads;
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }
  const tech = (method, url) => request(app)[method](`/api/technician${url}`).set("X-Technician-Key", key);
  /** Submit an operation as the form does (multipart with photos). */
  function submit(fields, { photos = 1 } = {}) {
    let r = tech("post", "/operations");
    const base = { technicianId: ids.tech, ownership: "company", performedAt: new Date(Date.now() - 3600_000).toISOString() };
    for (const [k, v] of Object.entries({ ...base, ...fields })) if (v !== undefined && v !== null) r = r.field(k, String(v));
    for (let i = 0; i < photos; i++) r = r.attach("photos", PNG, { filename: `photo${i}.png`, contentType: "image/png" });
    return r;
  }

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-tech-"));
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", TECHNICIAN_RATE_LIMIT_MAX: "1000", TECHNICIAN_SUBMISSION_ENABLED: "true", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    await env.createUser({ email: "approver@test.local", displayName: "Test Approver", password: PW, roles: ["approver"] });
    approver = await signIn("approver@test.local");
    ids.tech = (await q("INSERT INTO technicians (display_name) VALUES ('Test Tech One') RETURNING id"))[0].id;
    await q("INSERT INTO technicians (display_name, is_active) VALUES ('Old Tech', false)");
    // Assets: A with GPS + Dashcam (+ AI) + weight sensor; B with GPS only; C with nothing.
    for (const n of ["900-02-001", "900-02-002", "900-02-003"]) ids[n] = (await q("INSERT INTO assets (asset_no, description) VALUES ($1, 'TEST TRUCK') RETURNING id", [n]))[0].id;
    const dev = async (type, im, serial, status = "available") => (await q("INSERT INTO devices (device_type, imei, serial_number, configuration_status, inventory_status) VALUES ($1, $2, $3, $4, $5) RETURNING id", [type, im, serial, type === "ai_camera" ? null : "configured", status]))[0].id;
    const sim = async (n, cat, profile = "m2mlight") => (await q("INSERT INTO sim_cards (iccid, msisdn, sim_category, profile, status, provider_status) VALUES ($1, $2, $3, $4, $5, 'active') RETURNING id", [iccid(n), "96680000" + String(n).padStart(7, "0"), cat, profile, profile === "public" ? "public" : "available"]))[0].id;
    ids.gpsA = await dev("gps", imei(1), null, "installed");
    ids.gpsB = await dev("gps", imei(2), null, "installed");
    ids.dcA = await dev("dashcam", imei(21), "TSTDC0000021", "installed");
    ids.aiA = await dev("ai_camera", null, "TSTAI0000001", "installed");
    ids.gpsFree1 = await dev("gps", imei(3), null);
    ids.gpsFree2 = await dev("gps", imei(4), null);
    ids.gpsDefective = await dev("gps", imei(5), null, "defective");
    ids.dcFree = await dev("dashcam", imei(22), "TSTDC0000022");
    ids.aiFree = await dev("ai_camera", null, "TSTAI0000002");
    ids.simA = await sim(1, "gps", "public");
    ids.simB = await sim(2, "gps");
    ids.simDcA = await sim(21, "dashcam");
    ids.simFree1 = await sim(3, "gps");
    ids.simFree2 = await sim(4, "gps");
    ids.simPublicFree = await sim(5, "gps", "public");
    ids.simDcFree = await sim(22, "dashcam");
    const install = (asset, type, device, simId, ai) => q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, ai_camera_id, source) VALUES ($1, $2, $3, $4, $5, 'import')", [asset, type, device, simId, ai || null]);
    await install(ids["900-02-001"], "gps", ids.gpsA, ids.simA);
    await install(ids["900-02-001"], "dashcam", ids.dcA, ids.simDcA, ids.aiA);
    await install(ids["900-02-002"], "gps", ids.gpsB, ids.simB);
    await q("INSERT INTO equipment_records (asset_id, equipment_type, source) VALUES ($1, 'weight_sensor', 'import')", [ids["900-02-001"]]);
  });
  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("the shared link: administrator only, shown once, replaced and revoked", async () => {
    await operator.get("/api/admin/technician-link").expect(403);
    assert.equal((await admin.get("/api/admin/technician-link").expect(200)).body.data.active, false);
    await request(app).get("/api/technician/session").expect(401);
    const first = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    await request(app).get("/api/technician/session").set("X-Technician-Key", first).expect(200);
    const second = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    const old = await request(app).get("/api/technician/session").set("X-Technician-Key", first).expect(401);
    assert.equal(old.body.code, "TECHNICIAN_LINK_INVALID");
    await admin.delete("/api/admin/technician-link").expect(200);
    await request(app).get("/api/technician/session").set("X-Technician-Key", second).expect(401);
    key = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    const stored = await q("SELECT token_hash FROM technician_access_links");
    assert.ok(!JSON.stringify(stored).includes(key), "only the hash of the link is stored");
    const audit = await q("SELECT action FROM audit_logs WHERE entity_type = 'technician_access_link' ORDER BY created_at");
    assert.deepEqual(audit.map((a) => a.action), ["technician_link.created", "technician_link.replaced", "technician_link.revoked", "technician_link.created"]);
  });

  test("the form sees only what it needs: active technicians, assets, installed equipment and free stock", async () => {
    const s = (await tech("get", "/session").expect(200)).body.data;
    assert.deepEqual(s.technicians.map((t) => t.name), ["Test Tech One"]);
    const found = (await tech("get", "/assets?q=900-02").expect(200)).body.data;
    assert.deepEqual(found.map((a) => a.assetNo), ["900-02-001", "900-02-002", "900-02-003"]);
    assert.deepEqual(Object.keys(found[0]).sort(), ["assetNo", "description", "id"]);
    const a = (await tech("get", `/assets/${ids["900-02-001"]}`).expect(200)).body.data;
    assert.deepEqual([a.gps.imei, a.gps.sim.profile, a.dashcam.aiCamera, a.weightSensor], [imei(1), "public", "TSTAI0000001", true]);
    assert.ok(!("deviceId" in a.gps) && !("driver" in a) && !("department" in a), "no internal ids, driver or department");
    const gpsStock = (await tech("get", "/stock?category=gps&kind=device").expect(200)).body.data.map((d) => d.label);
    assert.deepEqual(gpsStock, [imei(3), imei(4)], "installed and defective devices are not offered");
    const simStock = (await tech("get", "/stock?category=gps&kind=sim").expect(200)).body.data.map((d) => d.label);
    assert.deepEqual(simStock, [iccid(3), iccid(4)], "installed and Public SIMs are not offered");
    assert.deepEqual((await tech("get", "/stock?category=dashcam&kind=ai").expect(200)).body.data.map((d) => d.label), ["TSTAI0000002"]);
  });

  test("a GPS New installation on an asset with nothing is stored, reserves its items and returns only the reference", async () => {
    const res = await submit({ assetId: ids["900-02-003"], category: "gps", operation: "new", newDeviceId: ids.gpsFree1, newSimId: ids.simFree1, notes: "Fitted behind the dashboard" }, { photos: 2 }).expect(201);
    assert.match(res.body.data.reference, /^TX-\d{4}-000001$/);
    assert.deepEqual(res.body.data, { reference: res.body.data.reference, summary: "New installation · GPS · Asset 900-02-003", recorded: false });
    const tx = (await q("SELECT status, category, operation, technician_name, new_device_id, new_sim_card_id FROM transactions"))[0];
    assert.deepEqual([tx.status, tx.category, tx.operation, tx.technician_name], ["pending", "gps", "new", "Test Tech One"]);
    assert.equal((await q("SELECT inventory_status FROM devices WHERE id = $1", [ids.gpsFree1]))[0].inventory_status, "reserved");
    assert.equal((await q("SELECT count(*)::int AS n FROM inventory_reservations WHERE released_at IS NULL"))[0].n, 2);
    const photos = await q("SELECT storage_key, mime_type FROM attachments");
    assert.equal(photos.length, 2);
    const stored = await q("SELECT mime_type, size_bytes FROM stored_files WHERE storage_key = $1", [photos[0].storage_key]);
    assert.equal(stored.length, 1, "photos are kept privately in the database");
    assert.ok(stored[0].size_bytes > 0);
    // Reserved items disappear from the pickers, and nothing changed on the asset yet.
    assert.deepEqual((await tech("get", "/stock?category=gps&kind=device").expect(200)).body.data.map((d) => d.label), [imei(4)]);
    assert.equal((await q("SELECT count(*)::int AS n FROM installations WHERE asset_id = $1", [ids["900-02-003"]]))[0].n, 0);
    const audit = (await q("SELECT actor_label, after_json FROM audit_logs WHERE action = 'transaction.submitted'"))[0];
    assert.deepEqual([audit.actor_label, audit.after_json.photos], ["Technician Test Tech One", 2]);
    // One operation per asset and category may wait at a time.
    const again = await submit({ assetId: ids["900-02-003"], category: "gps", operation: "new", newDeviceId: ids.gpsFree2, newSimId: ids.simFree2 }).expect(409);
    assert.match(again.body.message, /waiting for approval \(TX-/);
  });

  test("the mockup rules are enforced by the server", async () => {
    const msg = async (fields, status = 400) => {
      const r = await submit(fields).expect(status);
      return r.body.errors ? r.body.errors[0].message : r.body.message;
    };
    assert.match(await msg({ assetId: ids["900-02-001"], category: "gps", operation: "new", newDeviceId: ids.gpsFree2, newSimId: ids.simFree2 }), /already has a GPS installed/);
    assert.match(await msg({ assetId: ids["900-02-001"], category: "gps", operation: "rem", removalReason: "inside_plant", oldDeviceGoesTo: "available" }), /also has a Dashcam installed/);
    assert.match(await msg({ assetId: ids["900-02-002"], category: "dashcam", operation: "cfg" }), /No Dashcam is installed/);
    // A new asset without a GPS installation cannot start with a weight sensor (one after a waiting GPS is tested in technicianTogether.test.js).
    assert.match(await msg({ newAssetNo: "NEW-0009", newAssetReason: "new_asset", newAssetChassis5: "AB123", category: "weight_sensor", operation: "new" }), /start with a GPS New installation/);
    assert.match(await msg({ assetId: ids["900-02-001"], category: "weight_sensor", operation: "new" }), /already has a weight sensor/);
    // Every removal needs a reason; "Other" needs it typed.
    assert.match(await msg({ assetId: ids["900-02-001"], category: "weight_sensor", operation: "rem" }), /Choose the reason for the removal/);
    assert.match(await msg({ assetId: ids["900-02-001"], category: "weight_sensor", operation: "rem", removalReason: "stolen" }), /Choose the reason for the removal/);
    assert.match(await msg({ assetId: ids["900-02-001"], category: "weight_sensor", operation: "rem", removalReason: "other", removalReasonOther: "  " }), /Type the reason for the removal/);
    assert.match(await msg({ assetId: ids["900-02-002"], category: "gps", operation: "dev", newDeviceId: ids.gpsDefective, newSimId: ids.simFree2, oldDeviceGoesTo: "available", oldSimBecomes: "available" }), /no longer available/);
    assert.match(await msg({ assetId: ids["900-02-002"], category: "gps", operation: "sim", newSimId: ids.simPublicFree, oldSimBecomes: "available" }), /no longer available/);
    assert.match(await msg({ assetId: ids["900-02-002"], category: "gps", operation: "sim", newSimId: ids.simFree2 }), /Old SIM: choose Available or Defective/);
    assert.match(await msg({ assetId: ids["900-02-002"], category: "pwas", operation: "new" }), /Choose the PWAS model/);
    assert.match(await msg({ assetId: ids["900-02-002"], category: "gps", operation: "mnt", performedAt: new Date(Date.now() + 86400_000).toISOString() }), /cannot be in the future/);
    const noPhoto = await submit({ assetId: ids["900-02-002"], category: "gps", operation: "mnt" }, { photos: 0 }).expect(400);
    assert.match(noPhoto.body.errors[0].message, /at least one photo/);
    assert.equal((await q("SELECT count(*)::int AS n FROM transactions"))[0].n, 1, "nothing stored by refused submissions");
    assert.equal((await q("SELECT count(*)::int AS n FROM stored_files WHERE storage_key LIKE 'operations/%.png'"))[0].n, 2, "photos of refused submissions are deleted");
    await submit({ technicianId: (await q("SELECT id FROM technicians WHERE NOT is_active"))[0].id, assetId: ids["900-02-002"], category: "gps", operation: "mnt" }).expect(400);
  });

  test("other operations: SIM replacement with a Public SIM, AI camera replacement, PWAS install, a new rental asset", async () => {
    // The old SIM is Public: it stays Public automatically, no choice needed.
    await submit({ assetId: ids["900-02-001"], category: "gps", operation: "sim", newSimId: ids.simFree2 }).expect(201);
    assert.equal((await q("SELECT old_sim_becomes FROM transactions WHERE operation = 'sim'"))[0].old_sim_becomes, "public");
    await submit({ assetId: ids["900-02-001"], category: "dashcam", operation: "ai", newAiId: ids.aiFree, oldAiGoesTo: "defective" }).expect(201);
    // A PWAS Install on an existing asset is recorded at once, without approval (decision 17 Dec 2026).
    const pwasNew = (await submit({ assetId: ids["900-02-002"], category: "pwas", operation: "new", pwasModel: "hq-yx924" }).expect(201)).body.data;
    assert.deepEqual([pwasNew.summary, pwasNew.recorded], ["Install · PWAS · Asset 900-02-002", true]);
    const pwasTx = (await q("SELECT id, pwas_model, status, decided_by_user_id FROM transactions WHERE category = 'pwas'"))[0];
    assert.deepEqual([pwasTx.pwas_model, pwasTx.status, pwasTx.decided_by_user_id], ["HQ-YX924", "approved", null]);
    const unit = (await q("SELECT model, installed_source, transaction_id, technician_name FROM pwas_units WHERE asset_no = '900-02-002' AND removed_at IS NULL"))[0];
    assert.deepEqual([unit.model, unit.installed_source, unit.transaction_id, Boolean(unit.technician_name)], ["HQ-YX924", "technician", pwasTx.id, true]);    // A new asset only allows a GPS New installation (or PWAS Install) and must not exist already.
    const exists = await submit({ newAssetNo: "900-02-001", newAssetReason: "new_asset", newAssetChassis5: "AB123", category: "gps", operation: "new" }).expect(400);
    assert.match(exists.body.errors[0].message, /already exists/);
    const res = await submit({ ownership: "rental", newAssetNo: "rnt-0001", newAssetReason: "rental_asset", newAssetChassis5: "ab123", newAssetType: "Crane", category: "pwas", operation: "new", pwasModel: "ENSCO681" }).expect(201);
    assert.match(res.body.data.summary, /RNT-0001 \(new asset\)/);
    const tx = (await q("SELECT asset_id, new_asset_no, new_asset_chassis5, ownership FROM transactions WHERE new_asset_no IS NOT NULL"))[0];
    assert.deepEqual([tx.asset_id, tx.new_asset_no, tx.new_asset_chassis5, tx.ownership], [null, "RNT-0001", "AB123", "rental"]);
    assert.equal((await q("SELECT count(*)::int AS n FROM assets WHERE asset_no = 'RNT-0001'"))[0].n, 0, "the asset is created only on approval");
  });

  test("Approvals (read-only): the queue, before / after, dispositions and photos for signed-in users only", async () => {
    await request(app).get("/api/admin/transactions").expect(401);
    await operator.get("/api/admin/transactions").expect(403); // Operators: no Approvals / Operations (roles sheet)
    const list = (await approver.get("/api/admin/transactions").expect(200)).body.data;
    assert.equal(list.counts.pending, 4, "the PWAS Install on an existing asset does not wait");
    assert.equal(list.items[0].reference.endsWith("000001"), true, "oldest first");
    assert.deepEqual([list.items[0].operationLabel, list.items[0].categoryLabel, list.items[0].assetNo, list.items[0].photos], ["New installation", "GPS", "900-02-003", 2]);
    const found = (await approver.get("/api/admin/transactions?q=RNT-0001").expect(200)).body.data.items;
    assert.deepEqual(found.map((t) => [t.assetNo, t.newAsset, t.operationLabel]), [["RNT-0001", true, "Install"]]);

    const first = (await approver.get(`/api/admin/transactions/${list.items[0].id}`).expect(200)).body.data;
    assert.deepEqual(first.before, [], "nothing installed before");
    assert.deepEqual(first.after.map((r) => r[0]), ["Device IMEI", "Configuration", "SIM ICCID"]);
    assert.equal(first.after[0][1], imei(3));
    assert.equal(first.notes, "Fitted behind the dashboard");
    const simOp = list.items.find((t) => t.operation === "sim");
    const sim = (await approver.get(`/api/admin/transactions/${simOp.id}`).expect(200)).body.data;
    assert.deepEqual(sim.dispositions, [["Old SIM", "Public"]]);
    assert.ok(sim.before.some((r) => r[0] === "SIM ICCID" && r[1].startsWith(iccid(1))));
    const aiOp = list.items.find((t) => t.operation === "ai");
    const ai = (await approver.get(`/api/admin/transactions/${aiOp.id}`).expect(200)).body.data;
    assert.deepEqual([ai.after, ai.dispositions], [[["AI camera", "TSTAI0000002"]], [["Old AI camera", "Defective"]]]);

    // Photos come from private storage, only through the signed-in API.
    const photo = first.photos[0];
    const img = await approver.get(`/api/admin/transactions/${first.id}/photos/${photo.id}`).buffer(true).expect(200);
    assert.equal(img.headers["content-type"], "image/png");
    assert.ok(Buffer.compare(img.body, PNG) === 0, "the same bytes the technician sent");
    await request(app).get(`/api/admin/transactions/${first.id}/photos/${photo.id}`).expect(401);
    await approver.get(`/api/admin/transactions/${simOp.id}/photos/${photo.id}`).expect(404);
    await request(app).get("/storage/uploads/" + (await q("SELECT storage_key FROM attachments LIMIT 1"))[0].storage_key).expect(404);
  });

  test("Maintenance (GPS, Dashcam, weight sensor, PWAS) is recorded at once, without approval", async () => {
    await q("INSERT INTO pwas_units (asset_no, model, installed_source) VALUES ('900-02-001', 'TESTPWAS', 'import')");
    const noPwas = await submit({ assetId: ids["900-02-003"], category: "pwas", operation: "mnt" }).expect(400);
    assert.match(noPwas.body.errors[0].message, /no PWAS recorded\. Maintenance needs an installed PWAS/);
    const notifiedBefore = (await q("SELECT count(*)::int AS n FROM notifications"))[0].n;
    const pendingBefore = (await approver.get("/api/admin/transactions").expect(200)).body.data.counts.pending;

    const pw = (await submit({ assetId: ids["900-02-001"], category: "pwas", operation: "mnt", notes: "Cleaned the sensor" }).expect(201)).body.data;
    assert.deepEqual([pw.summary, pw.recorded], ["Maintenance · PWAS · Asset 900-02-001", true]);
    const ws = (await submit({ assetId: ids["900-02-001"], category: "weight_sensor", operation: "mnt" }).expect(201)).body.data;
    const gps = (await submit({ assetId: ids["900-02-002"], category: "gps", operation: "mnt" }).expect(201)).body.data;
    assert.deepEqual([ws.recorded, gps.recorded], [true, true]);
    // Nothing waits: the next maintenance on the same equipment can follow straight away.
    await submit({ assetId: ids["900-02-001"], category: "weight_sensor", operation: "mnt" }).expect(201);

    const rows = await q("SELECT status, decided_at IS NOT NULL AS decided, decided_by_user_id, applied_changes FROM transactions WHERE operation = 'mnt'");
    assert.equal(rows.length, 4);
    assert.ok(rows.every((r) => r.status === "approved" && r.decided && r.decided_by_user_id === null && r.applied_changes.devices.length === 0));
    // Not sent for review: approvers only get "Maintenance recorded", for information.
    const sent = await q("SELECT type, audience_permission FROM notifications ORDER BY created_at OFFSET $1", [notifiedBefore]);
    assert.deepEqual(sent.map((n) => [n.type, n.audience_permission]), Array(4).fill(["operation.maintenance", "operations.approve"]));
    assert.equal((await q("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'transaction.recorded'"))[0].n, 5, "4 maintenance + the PWAS Install of the earlier test");
    assert.equal((await q("SELECT count(*)::int AS n FROM pwas_units WHERE asset_no = '900-02-001' AND removed_at IS NULL"))[0].n, 1, "the PWAS stays as it is");

    const list = (await approver.get("/api/admin/transactions").expect(200)).body.data;
    assert.equal(list.counts.pending, pendingBefore, "not in the approval queue");
    const id = (await q("SELECT id FROM transactions WHERE reference = $1", [pw.reference]))[0].id;
    const detail = (await approver.get(`/api/admin/transactions/${id}`).expect(200)).body.data;
    assert.deepEqual([detail.status, detail.recordedWithoutApproval, detail.operationLabel, detail.decidedBy], ["approved", true, "Maintenance", null]);
    assert.deepEqual(detail.after, [["PWAS", "Maintenance recorded — nothing changes"]]);
    assert.equal((await admin.post(`/api/admin/transactions/${id}/approve`).send({}).expect(409)).body.message, "This operation was already approved");
  });

  test("a PWAS found on a truck but never recorded: Install it (no approval), then its Maintenance straight away", async () => {
    const asset = ids["900-02-003"];
    const blocked = await submit({ assetId: asset, category: "pwas", operation: "mnt" }).expect(400);
    assert.match(blocked.body.errors[0].message, /record its Install first \(no approval needed\)/);

    const inst = (await submit({ assetId: asset, category: "pwas", operation: "new", pwasModel: "ENSCO681" }).expect(201)).body.data;
    assert.equal(inst.recorded, true);
    const mnt = (await submit({ assetId: asset, category: "pwas", operation: "mnt", notes: "Checked the PWAS" }).expect(201)).body.data;
    assert.equal(mnt.recorded, true);
    // Installed only once: a second Install is refused.
    const again = await submit({ assetId: asset, category: "pwas", operation: "new", pwasModel: "ENSCO681" }).expect(400);
    assert.match(again.body.errors[0].message, /already has a PWAS installed/);

    const id = (await q("SELECT id FROM transactions WHERE reference = $1", [inst.reference]))[0].id;
    const detail = (await approver.get(`/api/admin/transactions/${id}`).expect(200)).body.data;
    assert.deepEqual([detail.status, detail.recordedWithoutApproval, detail.operationLabel, detail.decidedBy], ["approved", true, "Install", null]);
    assert.deepEqual(detail.after, [["PWAS", "Installed · ENSCO681"]]);
    const bell = (await q("SELECT title FROM notifications WHERE entity_id = $1", [id])).map((n) => n.title);
    assert.deepEqual(bell, ["Installation recorded: PWAS · 900-02-003"]);
    // The PWAS page lists it as installed by the technician.
    assert.equal((await q("SELECT count(*)::int AS n FROM pwas_units WHERE asset_no = '900-02-003' AND removed_at IS NULL AND installed_source = 'technician'"))[0].n, 1);
  });

  test("the form switch: with TECHNICIAN_SUBMISSION_ENABLED off everything answers 503", async () => {
    const off = makeConfig({ TECHNICIAN_SUBMISSION_ENABLED: "false", UPLOADS_ROOT: uploads });
    const offApp = createApp(off, { sessionMiddleware: createSessionMiddleware(off) });
    const r = await request(offApp).get("/api/technician/session").set("X-Technician-Key", key).expect(503);
    assert.equal(r.body.code, "TECHNICIAN_SUBMISSION_DISABLED");
  });
});
