"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { buildXlsx } = require("../helpers/xlsx");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");
const { parseWorkbook } = require("../../src/services/pwas.service");

/**
 * Sprint 2 PWAS (layout of the real PWAS inventory file, decisions 2 Dec 2026):
 * asset number + model, one per asset, last row wins, unknown assets imported
 * as written, removals only by hand (or the technician app later). Fictional data.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const HEADER = ["Asset Number", "Model"];

describe("Sprint 2 - PWAS", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }
  const upload = (agent, url, rows) =>
    agent.post(url).set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent("PWAS test.xlsx")).send(buildXlsx(rows));
  const installed = async () =>
    (await env.pool.query("SELECT asset_no, model, installed_source FROM pwas_units WHERE removed_at IS NULL ORDER BY asset_no")).rows.map((r) => `${r.asset_no}:${r.model}`);

  before(async () => {
    env = await setupIsolatedDb();
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
    const dept = (await env.pool.query("SELECT id FROM departments WHERE name = 'Logistics'")).rows[0].id;
    for (const n of ["900-01-001", "900-01-002", "900-01-003", "900-01-004"]) {
      await env.pool.query("INSERT INTO assets (asset_no, maker, description, department_id) VALUES ($1, 'TESTMAKER', 'TEST TRUCK', $2)", [n, dept]);
    }
  });
  after(async () => {
    if (env) await env.teardown();
  });

  test("the parser keeps each asset's last row and rejects empty cells", async () => {
    const p = await parseWorkbook(buildXlsx([
      HEADER,
      ["900-01-001", "HQ-YX924"],
      [" 900-01-002 ", "ensco681"],
      ["900-01-001", "ENSCO681"], // later row for the same asset wins
      ["", "HQ-YX924"],
      ["900-01-003", ""],
      ["TEST 1234", "HQ-YX924"], // not an asset number: imported as written (spaces removed)
      [null, null],
    ]));
    assert.deepEqual(p.rows.map((r) => `${r.row}:${r.assetNo}:${r.model}`), ["3:900-01-002:ENSCO681", "4:900-01-001:ENSCO681", "7:TEST1234:HQ-YX924"]);
    assert.deepEqual(p.superseded.map((r) => [r.row, r.byRow]), [[2, 4]]);
    assert.deepEqual(p.rejected.map((r) => [r.row, r.reason]), [[5, "Asset Number is empty"], [6, "Model is empty"]]);
  });

  test("the downloadable template has the agreed columns and no data", async () => {
    const p = await parseWorkbook(fs.readFileSync(path.join(__dirname, "../../src/public/admin/templates/pwas-import-template.xlsx")));
    assert.equal(p.rows.length + p.rejected.length, 0);
  });

  test("preview writes nothing; import adds PWAS, including assets not in BQ FLEET", async () => {
    const rows = [HEADER, ["900-01-001", "HQ-YX924"], ["900-01-002", "HQ-YX924"], ["900-01-002", "ENSCO681"], ["900-01-003", "ENSCO681"], ["999-99-999", "HQ-YX924"]];
    await upload(operator, "/api/admin/pwas/import/preview", rows).expect(403);
    const pre = await upload(admin, "/api/admin/pwas/import/preview", rows).expect(200);
    assert.deepEqual([pre.body.data.assets, pre.body.data.added, pre.body.data.superseded, pre.body.data.notInFleet], [4, 4, 1, 1]);
    assert.deepEqual(pre.body.data.notInFleetRows.map((r) => r.values[0]), ["999-99-999"]);
    assert.deepEqual(await installed(), [], "preview must not save");

    const res = await upload(admin, "/api/admin/pwas/import", rows).expect(201);
    assert.deepEqual([res.body.data.added, res.body.data.replaced, res.body.data.unchanged], [4, 0, 0]);
    assert.deepEqual(await installed(), ["900-01-001:HQ-YX924", "900-01-002:ENSCO681", "900-01-003:ENSCO681", "999-99-999:HQ-YX924"]);

    const list = await operator.get("/api/admin/pwas").expect(200);
    assert.deepEqual(list.body.data.counts, { installed: 4, removed: 0 });
    assert.deepEqual(list.body.data.models, [{ model: "ENSCO681", installed: 2 }, { model: "HQ-YX924", installed: 2 }]);
    const first = list.body.data.items[0];
    assert.deepEqual([first.assetNo, first.inFleet, first.department, first.vehicle], ["900-01-001", true, "Logistics", "TESTMAKER · TEST TRUCK"]);
    const unknown = list.body.data.items.find((i) => i.assetNo === "999-99-999");
    assert.deepEqual([unknown.inFleet, unknown.assetId], [false, null]);
    const byModel = await operator.get("/api/admin/pwas?model=ENSCO681").expect(200);
    assert.equal(byModel.body.data.total, 2);
    const audit = await env.pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'pwas.imported'");
    assert.equal(audit.rows[0].n, 1);
  });

  test("Mark as removed: needs a reason, moves the PWAS to Removed and is audited", async () => {
    const list = await admin.get("/api/admin/pwas?q=900-01-003").expect(200);
    const id = list.body.data.items[0].id;
    await operator.post(`/api/admin/pwas/${id}/remove`).send({ reason: "Faulty unit" }).expect(403);
    const noReason = await admin.post(`/api/admin/pwas/${id}/remove`).send({ reason: "" }).expect(400);
    assert.equal(noReason.body.errors[0].field, "reason");
    await admin.post(`/api/admin/pwas/${id}/remove`).send({ reason: "Faulty", removalDate: "2999-01-01" }).expect(400);
    const ok = await admin.post(`/api/admin/pwas/${id}/remove`).send({ reason: "Faulty unit", removalDate: "2026-11-30" }).expect(200);
    assert.deepEqual([ok.body.data.status, ok.body.data.removalDate], ["removed", "2026-11-30"]);
    await admin.post(`/api/admin/pwas/${id}/remove`).send({ reason: "Again" }).expect(409);

    const removed = await operator.get("/api/admin/pwas?status=removed").expect(200);
    assert.equal(removed.body.data.total, 1);
    const r = removed.body.data.items[0];
    assert.deepEqual([r.assetNo, r.removalDate, r.removalSource, r.removalReason, r.removedBy], ["900-01-003", "2026-11-30", "manual", "Faulty unit", "Test Admin"]);
    const audit = await env.pool.query("SELECT reason, after_json FROM audit_logs WHERE action = 'pwas.removed'");
    assert.deepEqual([audit.rows[0].reason, audit.rows[0].after_json.status], ["Faulty unit", "Removed"]);
  });

  test("a later file only adds: same model unchanged, new model replaces, missing PWAS stay installed", async () => {
    const rows = [HEADER, ["900-01-001", "HQ-YX924"], ["900-01-002", "HQ-YX924"], ["900-01-003", "HQ-YX924"], ["900-01-004", "ENSCO681"]];
    const pre = await upload(admin, "/api/admin/pwas/import/preview", rows).expect(200);
    assert.deepEqual([pre.body.data.added, pre.body.data.replaced, pre.body.data.unchanged, pre.body.data.reinstalled], [2, 1, 1, 1]);
    await upload(admin, "/api/admin/pwas/import", rows).expect(201);
    // 999-99-999 is not in the file and stays installed; 900-01-002 changed model; 900-01-003 got a PWAS again.
    assert.deepEqual(await installed(), ["900-01-001:HQ-YX924", "900-01-002:HQ-YX924", "900-01-003:HQ-YX924", "900-01-004:ENSCO681", "999-99-999:HQ-YX924"]);
    const old = (await env.pool.query("SELECT removal_source, removal_reason FROM pwas_units WHERE asset_no = '900-01-002' AND removed_at IS NOT NULL")).rows[0];
    assert.equal(old.removal_source, "import");
    assert.match(old.removal_reason, /Replaced by HQ-YX924/);
    const counts = (await admin.get("/api/admin/pwas").expect(200)).body.data.counts;
    assert.deepEqual(counts, { installed: 5, removed: 2 });
  });
});
