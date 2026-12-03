"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");

/** Technician form offline mode (3 Dec 2026): lists for the phone, operations sent later and twice. Fictional data. */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function filesUnder(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? filesUnder(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}

describe("Technician form - offline mode", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let key;
  let uploads;
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const tech = (method, url) => request(app)[method](`/api/technician${url}`).set("X-Technician-Key", key);
  function submit(fields, { photos = 1 } = {}) {
    let r = tech("post", "/operations");
    const base = { technicianId: ids.tech, ownership: "company", performedAt: new Date(Date.now() - 6 * 3600_000).toISOString() };
    for (const [k, v] of Object.entries({ ...base, ...fields })) if (v !== undefined && v !== null) r = r.field(k, String(v));
    for (let i = 0; i < photos; i++) r = r.attach("photos", PNG, { filename: `photo${i}.png`, contentType: "image/png" });
    return r;
  }

  before(async () => {
    env = await setupIsolatedDb();
    uploads = fs.mkdtempSync(path.join(os.tmpdir(), "its-offline-"));
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000", TECHNICIAN_RATE_LIMIT_MAX: "1000", TECHNICIAN_SUBMISSION_ENABLED: "true", UPLOADS_ROOT: uploads });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    admin = request.agent(app);
    await admin.post("/api/auth/login").send({ email: "admin@test.local", password: PW }).expect(200);
    key = (await admin.post("/api/admin/technician-link").send({}).expect(201)).body.data.key;
    ids.tech = (await q("INSERT INTO technicians (display_name) VALUES ('Test Tech Offline') RETURNING id"))[0].id;
    ids.a1 = (await q("INSERT INTO assets (asset_no, description) VALUES ('900-07-001', 'TEST TRUCK') RETURNING id"))[0].id;
    ids.a2 = (await q("INSERT INTO assets (asset_no, description) VALUES ('900-07-002', 'TEST TRUCK') RETURNING id"))[0].id;
    const dev = async (im, status = "available") => (await q("INSERT INTO devices (device_type, imei, configuration_status, inventory_status) VALUES ('gps', $1, 'configured', $2) RETURNING id", [im, status]))[0].id;
    const sim = async (ic) => (await q("INSERT INTO sim_cards (iccid, sim_category, profile, status) VALUES ($1, 'gps', 'm2mlight', 'available') RETURNING id", [ic]))[0].id;
    ids.gpsOn = await dev("354000000071001", "installed");
    ids.simOn = await sim("8900000000000071001");
    await q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, source) VALUES ($1, 'gps', $2, $3, 'import')", [ids.a1, ids.gpsOn, ids.simOn]);
    ids.gpsFree = await dev("354000000071002");
    ids.simFree = await sim("8900000000000071002");
    ids.simFree2 = await sim("8900000000000071003");
  });
  after(async () => {
    if (env) await env.teardown();
    if (uploads) fs.rmSync(uploads, { recursive: true, force: true });
  });

  test("the lists for offline use need the link and carry only what the form needs", async () => {
    await request(app).get("/api/technician/offline-pack").expect(401);
    const res = await tech("get", "/offline-pack").expect(200);
    assert.equal(res.headers["cache-control"], "no-store");
    const p = res.body.data;
    assert.deepEqual(p.technicians.map((t) => t.name), ["Test Tech Offline"]);
    assert.ok(p.generatedAt);
    const a1 = p.assets.find((a) => a.assetNo === "900-07-001");
    assert.deepEqual([a1.gps.imei, a1.gps.sim.iccid, a1.dashcam, a1.weightSensor, a1.pending], ["354000000071001", "8900000000000071001", null, false, []]);
    assert.ok(!("deviceId" in a1.gps) && !("installationId" in a1.gps), "no internal ids of installed items");
    assert.deepEqual(p.stock.gps.device.map((d) => d.label), ["354000000071002"]);
    assert.deepEqual(p.stock.gps.sim.map((s) => s.label), ["8900000000000071002", "8900000000000071003"]);
    assert.deepEqual([p.stock.dashcam.device, p.stock.dashcam.sim, p.stock.dashcam.ai], [[], [], []]);
  });

  test("an operation sent twice with the same phone id is stored once; the offline flag reaches the approver", async () => {
    const clientId = crypto.randomUUID();
    const fields = { clientId, capturedOffline: "1", assetId: ids.a2, category: "gps", operation: "new", newDeviceId: ids.gpsFree, newSimId: ids.simFree };
    const first = await submit(fields).expect(201);
    const before = filesUnder(uploads).length;
    const again = await submit(fields, { photos: 2 }).expect(200);
    assert.deepEqual([again.body.data.reference, again.body.data.summary, again.body.data.duplicate], [first.body.data.reference, first.body.data.summary, true]);
    assert.equal(filesUnder(uploads).length, before, "the second copy's photos are deleted");
    const rows = await q("SELECT id, captured_offline FROM transactions WHERE client_submission_id = $1", [clientId]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].captured_offline, true);
    const tx = (await admin.get(`/api/admin/transactions/${rows[0].id}`).expect(200)).body.data;
    assert.equal(tx.capturedOffline, true);
    const note = await q("SELECT body FROM notifications WHERE entity_id = $1", [rows[0].id]);
    assert.match(note[0].body, /recorded offline, sent later/);

    // The lists now show the operation as waiting and the reserved items are gone.
    const p = (await tech("get", "/offline-pack").expect(200)).body.data;
    assert.deepEqual(p.assets.find((a) => a.assetNo === "900-07-002").pending.map((x) => x.reference), [first.body.data.reference]);
    assert.deepEqual([p.stock.gps.device.length, p.stock.gps.sim.map((s) => s.label)], [0, ["8900000000000071003"]]);
  });

  test("an operation recorded offline on stock someone else took is refused when sent, and can be fixed", async () => {
    const res = await submit({ clientId: crypto.randomUUID(), capturedOffline: "1", assetId: ids.a1, category: "gps", operation: "sim", newSimId: ids.simFree, oldSimBecomes: "available" }).expect(400);
    assert.match(res.body.errors[0].message, /no longer available/);
    // Fixed on the phone (another SIM), sent again with the same id: accepted.
    const fixedId = crypto.randomUUID();
    await submit({ clientId: fixedId, capturedOffline: "1", assetId: ids.a1, category: "gps", operation: "sim", newSimId: ids.simFree, oldSimBecomes: "available" }).expect(400);
    await submit({ clientId: fixedId, capturedOffline: "1", assetId: ids.a1, category: "gps", operation: "sim", newSimId: ids.simFree2, oldSimBecomes: "available" }).expect(201);
    const bad = await submit({ clientId: "not-a-uuid", assetId: ids.a1, category: "gps", operation: "cfg" }).expect(400);
    assert.match(bad.body.errors[0].message, /operation id from the phone/);
    const plain = await submit({ assetId: ids.a1, category: "dashcam", operation: "new" }).expect(400);
    assert.ok(plain.body.errors.length, "without a phone id the form works as before");
  });

  test("the form's offline files are served", async () => {
    const sw = await request(app).get("/t/sw.js").expect(200);
    assert.match(sw.headers["content-type"], /javascript/);
    assert.match(sw.text, /importScripts\("\/t\/outbox\.js"\)/);
    await request(app).get("/t/outbox.js").expect(200);
    const page = await request(app).get("/t/").expect(200);
    assert.match(page.text, /<script src="\/t\/outbox\.js"><\/script>/);
  });
});
