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
const { billingStart, cycleOf, periodFromName } = require("../../src/services/consumption.service");

/**
 * Sprint 5: weekly SIM consumption (CR-8) and Public SIM cancellation batches.
 * File layout as the provider's weekly file; all data fictional.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const HEAD = ["IMSI", "MSISDN", "ICCID", "Service Profile", "Staus SIM", "Sum of Total Volume Data (MB)", null];
const iccid = (n) => "899660110000" + String(n).padStart(6, "0");
const row = (n, mb, pkg = "10 MB") => ["42001" + String(n).padStart(10, "0"), "96683" + String(n).padStart(10, "0"), iccid(n), pkg, "ACTIVE", mb, typeof mb === "number" ? mb / 10 : null];

describe("Sprint 5 - SIM consumption and cancellation batches", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  let approver; // Approver (roles sheet, 3 Dec 2026)
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const one = async (sql, p) => (await q(sql, p))[0];

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }
  const upload = (agent, url, file, name) => agent.post(url).set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent(name)).send(file);

  before(async () => {
    env = await setupIsolatedDb();
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    await env.createUser({ email: "approver@test.local", displayName: "Test Approver", password: PW, roles: ["approver"] });
    approver = await signIn("approver@test.local");
    const sim = async (n, cat, profile = "m2mlight") => (await one(
      "INSERT INTO sim_cards (iccid, sim_category, profile, status, provider_status) VALUES ($1, $2, $3, $4, 'active') RETURNING id",
      [iccid(n), cat, profile, profile === "public" ? "public" : "available"]
    )).id;
    for (const n of [1, 2, 3]) ids["s" + n] = await sim(n, "gps");
    ids.s5 = await sim(5, "dashcam");
    for (const n of [11, 12, 13]) ids["p" + n] = await sim(n, "gps", "public");
    ids.asset = (await one("INSERT INTO assets (asset_no) VALUES ('903-01-001') RETURNING id")).id;
    ids.asset2 = (await one("INSERT INTO assets (asset_no) VALUES ('903-01-002') RETURNING id")).id;
    const dev = async (imei) => (await one("INSERT INTO devices (device_type, imei, configuration_status, inventory_status) VALUES ('gps', $1, 'configured', 'installed') RETURNING id", [imei])).id;
    // SIM 3 is installed (for "installed with 0 %"); Public SIM 11 was removed, 12 is still installed, 13 never installed.
    await q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, source) VALUES ($1, 'gps', $2, $3, 'import')", [ids.asset, await dev("351000000000013"), ids.s3]);
    await q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, source, removed_at, removed_on, removal_source) VALUES ($1, 'gps', $2, $3, 'import', now(), '2026-11-01', 'import')", [ids.asset2, await dev("351000000000021"), ids.p11]);
    await q("INSERT INTO installations (asset_id, device_type, device_id, sim_card_id, source) VALUES ($1, 'gps', $2, $3, 'import')", [ids.asset2, await dev("351000000000039"), ids.p12]);
  });
  after(async () => {
    if (env) await env.teardown();
  });

  test("billing month from the 28th; the period is read from the provider's file name", () => {
    assert.equal(billingStart("2026-11-14"), "2026-10-28");
    assert.equal(billingStart("2026-11-28"), "2026-11-28");
    assert.equal(billingStart("2026-01-05"), "2025-12-28");
    assert.deepEqual(cycleOf("2026-10-28"), { start: "2026-10-28", end: "2026-11-27", label: "Nov 2026 billing month" });
    assert.deepEqual(periodFromName("Bin Quraya - 28-10-2026 TO 14-11-2026.xlsx"), { from: "2026-10-28", till: "2026-11-14" });
    assert.equal(periodFromName("consumption.xlsx"), null);
  });

  test("weekly import: preview, matching by ICCID, exceptions, duplicates and permissions", async () => {
    const w1 = buildXlsx([HEAD, row(1, 5), row(2, 9), row(3, "no data usage during the week"), row(5, 11000, "10 GB"), row(99, 1), row(2, 9), ["", "", "12345", "10 MB", "ACTIVE", 1, null]]);
    const name = "Bin Quraya - 28-10-2026 TO 03-11-2026.xlsx";
    await upload(operator, "/api/admin/consumption/import/preview", w1, name).expect(403);
    const p = (await upload(admin, "/api/admin/consumption/import/preview", w1, name).expect(200)).body.data;
    assert.equal(p.usageTill, "2026-11-03", "taken from the file name");
    assert.deepEqual([p.matched, p.matchedGps, p.matchedDashcam, p.unmatched, p.duplicates, p.invalid, p.noUsageAsZero], [4, 3, 1, 1, 1, 1, 1]);
    assert.deepEqual([p.over100, p.over80, p.billingMonth.label], [1, 1, "Nov 2026 billing month"]);
    assert.equal(p.mapping.usage, "Sum of Total Volume Data (MB)");
    const r = (await upload(admin, "/api/admin/consumption/import", w1, name).expect(201)).body.data;
    assert.deepEqual([r.week, r.matched], [1, 4]);
    // The same file again is refused; no date and no period in the name is refused too.
    await upload(admin, "/api/admin/consumption/import", w1, name).expect(409);
    await upload(admin, "/api/admin/consumption/import/preview", w1, "consumption.xlsx").expect(400);
    const hist = (await operator.get("/api/admin/consumption/imports").expect(200)).body.data;
    assert.deepEqual([hist[0].usageTill, hist[0].unmatched, hist[0].exceptions], ["2026-11-03", 1, 3]);
    // The SIM type filter: matched counts that type only; unmatched rows have no type and stay the file's total.
    const histDash = (await operator.get("/api/admin/consumption/imports?category=dashcam").expect(200)).body.data;
    assert.deepEqual([histDash[0].matched, histDash[0].unmatched, histDash[0].category], [1, 1, "dashcam"]);
    const histGps = (await operator.get("/api/admin/consumption/imports?category=gps").expect(200)).body.data;
    assert.equal(histGps[0].matched, 3);
    const histAll = (await operator.get("/api/admin/consumption/imports?category=other").expect(200)).body.data;
    assert.deepEqual([histAll[0].matched, histAll[0].category], [4, null], "an unknown type is no filter");
    const ex = (await operator.get(`/api/admin/consumption/imports/${hist[0].id}/exceptions`).expect(200)).body.data;
    assert.deepEqual(ex.rows.map((x) => x.reason), ["Unmatched — not in the SIM inventory", "Duplicate of row 3", "ICCID must be 18–20 digits"]);
    assert.ok(await one("SELECT 1 AS ok FROM audit_logs WHERE action = 'consumption.imported'"));
  });

  test("week 2: weekly usage from the difference, warnings, review flag and re-import of a date", async () => {
    const w2 = buildXlsx([HEAD, row(1, 12), row(2, 8), row(3, 0), row(5, 12000, "10 GB")]);
    await upload(admin, "/api/admin/consumption/import?usageTill=2026-11-10", w2, "week 2.xlsx").expect(201);
    const a = (await operator.get("/api/admin/consumption/analysis").expect(200)).body.data;
    assert.equal(a.month.start, "2026-10-28");
    assert.deepEqual(a.weeks.map((w) => [w.week, w.usageTill, w.gpsMb, w.dashcamMb]), [[1, "2026-11-03", 14, 11000], [2, "2026-11-10", 7, 1000]]);
    assert.deepEqual(a.warnings.over100.map((w) => [w.iccid, w.reached100InWeek]), [[iccid(5), 1], [iccid(1), 2]], "first-week SIMs first");
    assert.deepEqual(a.warnings.over80.map((w) => w.iccid), [iccid(2)]);
    assert.deepEqual(a.warnings.installedZero.map((w) => [w.iccid, w.installed.assetNo]), [[iccid(3), "903-01-001"]]);
    assert.deepEqual(a.warnings.review.map((w) => w.iccid), [iccid(2)], "lower than the previous file: review, no negative week");
    assert.deepEqual(a.bands.gps, { zero: 1, low: 0, high: 1, over: 1 });
    assert.deepEqual([a.kpis.over100, a.kpis.over100FirstWeek, a.kpis.installedZero], [2, 1, 1]);
    assert.equal(a.top[0].iccid, iccid(1));

    // The SIM type filter applies to every part of the analysis.
    const g = (await operator.get("/api/admin/consumption/analysis?category=gps").expect(200)).body.data;
    assert.equal(g.category, "gps");
    assert.deepEqual(g.weeks.map((w) => [w.sims, w.gpsMb, w.dashcamMb]), [[3, 14, 0], [3, 7, 0]]);
    assert.deepEqual(g.warnings.over100.map((w) => w.iccid), [iccid(1)]);
    assert.deepEqual([g.kpis.sims, g.kpis.over100, g.kpis.dashcamMb], [3, 1, 0]);
    assert.deepEqual(g.bands.dashcam, { zero: 0, low: 0, high: 0, over: 0 });
    assert.ok(g.top.every((t) => t.category === "gps"));
    assert.deepEqual(g.history.map((h) => [h.gpsSims, h.dashcamSims, h.over100]), [[3, 0, 1]]);
    const dc = (await operator.get("/api/admin/consumption/analysis?category=dashcam").expect(200)).body.data;
    assert.deepEqual([dc.kpis.sims, dc.kpis.over100, dc.warnings.over80.length, dc.warnings.installedZero.length, dc.weeks[0].gpsMb], [1, 1, 0, 0, 0]);
    assert.deepEqual(dc.top.map((t) => t.iccid), [iccid(5)]);

    // A second file for 10 Nov replaces the first only when confirmed.
    const w2b = buildXlsx([HEAD, row(1, 12.5), row(2, 9.5), row(3, 0.2), row(5, 12000, "10 GB")]);
    const pre = (await upload(admin, "/api/admin/consumption/import/preview?usageTill=2026-11-10", w2b, "week 2 fixed.xlsx").expect(200)).body.data;
    assert.equal(pre.replaces.fileName, "week 2.xlsx");
    await upload(admin, "/api/admin/consumption/import?usageTill=2026-11-10", w2b, "week 2 fixed.xlsx").expect(409);
    await upload(admin, "/api/admin/consumption/import?usageTill=2026-11-10&replace=1", w2b, "week 2 fixed.xlsx").expect(201);
    const statuses = await q("SELECT file_name, status FROM sim_consumption_imports WHERE usage_till = '2026-11-10' ORDER BY uploaded_at");
    assert.deepEqual(statuses.map((s) => s.status), ["superseded", "active"]);
    const a2 = (await operator.get("/api/admin/consumption/analysis").expect(200)).body.data;
    assert.deepEqual([a2.warnings.review.length, a2.warnings.installedZero.length, a2.weeks[1].gpsMb], [0, 0, 8.2]);

    // The next billing month; earlier months stay in the comparison.
    await upload(admin, "/api/admin/consumption/import?usageTill=2026-12-02", buildXlsx([HEAD, row(1, 2), row(5, 500, "10 GB")]), "dec w1.xlsx").expect(201);
    const a3 = (await operator.get("/api/admin/consumption/analysis").expect(200)).body.data;
    assert.equal(a3.month.label, "Dec 2026 billing month");
    assert.deepEqual(a3.history.map((h) => [h.label, h.gpsMb, h.dashcamMb]), [["Nov 2026 billing month", 22.2, 12000], ["Dec 2026 billing month", 2, 500]]);
    const nov = (await operator.get("/api/admin/consumption/analysis?month=2026-10-28").expect(200)).body.data;
    assert.equal(nov.weeks.length, 2);
    // The SIM list and asset profile show the latest usage as a % of the allowance.
    const sims = (await operator.get("/api/admin/sims?category=gps&q=" + iccid(1)).expect(200)).body.data.items;
    assert.deepEqual(sims[0].usage, { mb: 2, pct: 20, usageTill: "2026-12-02" });
  });

  test("cancellation batches: removed Public SIMs only, frozen on export, confirmed without changing the SIM", async () => {
    await operator.get("/api/admin/cancellation-batches").expect(403); // Operators: no Cancellation Batches (roles sheet)
    const ov = (await approver.get("/api/admin/cancellation-batches").expect(200)).body.data;
    assert.deepEqual([ov.stats.waiting, ov.stats.still_installed], [2, 1]);
    await approver.post("/api/admin/cancellation-batches").send({}).expect(403); // View Only
    const b = (await admin.post("/api/admin/cancellation-batches").send({}).expect(201)).body.data;
    assert.match(b.batchNo, /^CB-\d{4}-\d{3}$/);
    assert.deepEqual(b.items.map((i) => i.iccid).sort(), [iccid(11), iccid(13)]);
    assert.equal(b.items.find((i) => i.iccid === iccid(11)).lastAsset, "903-01-002");
    await admin.post("/api/admin/cancellation-batches").send({}).expect(409);

    // Draft: take one out; export freezes the batch.
    await admin.delete(`/api/admin/cancellation-batches/${b.id}/sims/${ids.p13}`).expect(200);
    await admin.post(`/api/admin/cancellation-batches/${b.id}/sent`).send({}).expect(409);
    const file = await admin.post(`/api/admin/cancellation-batches/${b.id}/export`).buffer(true).parse((res, cb) => { const parts = []; res.on("data", (d) => parts.push(d)); res.on("end", () => cb(null, Buffer.concat(parts))); }).expect(200);
    assert.match(file.headers["content-disposition"], /CB-\d{4}-\d{3} - Public SIMs for cancellation\.xlsx/);
    assert.equal(file.body.subarray(0, 2).toString(), "PK");
    assert.equal((await one("SELECT status FROM cancellation_batches WHERE id = $1", [b.id])).status, "exported");
    await admin.delete(`/api/admin/cancellation-batches/${b.id}/sims/${ids.p11}`).expect(409);
    await admin.post(`/api/admin/cancellation-batches/${b.id}/sims`).send({}).expect(409);

    const sent = (await admin.post(`/api/admin/cancellation-batches/${b.id}/sent`).send({}).expect(200)).body.data;
    assert.equal(sent.status, "sent_to_iot");
    await admin.post(`/api/admin/cancellation-batches/${b.id}/cancel`).send({ reason: "Wrong batch" }).expect(409);
    const done = (await admin.post(`/api/admin/cancellation-batches/${b.id}/confirm`).send({ iotReference: "IOT-TEST-1" }).expect(200)).body.data;
    assert.deepEqual([done.status, done.iotReference], ["confirmed", "IOT-TEST-1"]);
    assert.equal((await one("SELECT status FROM sim_cards WHERE id = $1", [ids.p11])).status, "public", "the SIM status does not change");
    const list = (await operator.get("/api/admin/sims?category=gps&q=" + iccid(11)).expect(200)).body.data.items;
    assert.deepEqual(list[0].cancellation, { batchNo: b.batchNo, status: "confirmed", statusLabel: "Confirmed" });

    // A cancelled batch frees its SIMs.
    const b2 = (await admin.post("/api/admin/cancellation-batches").send({}).expect(201)).body.data;
    assert.deepEqual(b2.items.map((i) => i.iccid), [iccid(13)]);
    await admin.post(`/api/admin/cancellation-batches/${b2.id}/cancel`).send({ reason: "" }).expect(400);
    await admin.post(`/api/admin/cancellation-batches/${b2.id}/cancel`).send({ reason: "Prepared by mistake" }).expect(200);
    assert.equal((await approver.get("/api/admin/cancellation-batches").expect(200)).body.data.stats.waiting, 1);
    const actions = (await q("SELECT action FROM audit_logs WHERE action LIKE 'cancellation.%' ORDER BY created_at")).map((r) => r.action);
    assert.deepEqual(actions, ["cancellation.batch_created", "cancellation.sim_removed", "cancellation.batch_exported", "cancellation.batch_sent", "cancellation.batch_confirmed", "cancellation.batch_created", "cancellation.batch_cancelled"]);
  });
});
