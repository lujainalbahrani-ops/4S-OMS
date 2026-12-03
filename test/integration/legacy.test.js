"use strict";

const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { buildXlsxSheets } = require("../helpers/xlsx");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");

/** Sprint 8: legacy data from the old Installations Tracking workbook. A fictional workbook with the same layout. */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const binary = (res, cb) => { const parts = []; res.on("data", (d) => parts.push(d)); res.on("end", () => cb(null, Buffer.concat(parts))); };
const IN_INVENTORY = "8996601100000000001";

function workbook() {
  const n = null;
  return buildXlsxSheets([
    {
      name: "CANCELLED SIMs",
      rows: [
        ["GPS SIM", n, n, n, n, n, n, n, n, n, "DASHCAM SIM"],
        ["#", "SIM Card", "SIM No", "SIM Type", "Service Profile", "SIM Status", "Activated sim card date", "Status", "Comment", n, "#", "SIM Card", "SIM No", "SIM Type", "Service Profile", "SIM Status", "Activated sim card date", "Status"],
        [1, "8996601100000000011", "966500000011", "Public", "10 MB", "INACTIVE", "2025-01-05", "Removed from 006-81-009", "Test note", n, 1, "8996601100000000021", "966500000021", "Public", "10 GB", "INACTIVE", "2025-02-01", "Removed"],
        [2, IN_INVENTORY, n, "Private", n, "INACTIVE"],
        [3, "8996601100000000011", n, "Public"],
        [4, "12345", n, "Public"],
      ],
    },
    {
      name: "GPS Record",
      rows: [
        ["#", "IMEI", "SIM Card", "Installioian Date", "Asset No."],
        [1, "354000000081001", n, "July 26 , 2026", "006-81-001"],
        [2, "354000000081099", n, "2026-01-01", "006-81-050"],
      ],
    },
    {
      name: "Dashcam Record",
      rows: [
        ["#", "D_IMEI", "Installioian Date", "Asset No"],
        [1, "354000000081002", "2026-06-01", "006-81-002"],
      ],
    },
    {
      name: "Repetitive Installations",
      rows: [
        ["#", "Asset No.", "Model", "1st GPS Installation Date", "2nd GPS Installation Date"],
        [1, "006-81-003", "Test model", "2026-01-29", "2026-05-21"],
        [2, "006-81-404", "Test model", "2026-02-02", n],
      ],
    },
    {
      name: "SIM Data Consumption",
      rows: [
        [n, "Usage till 14-Nov-2026", n, n, "WEEK 1"],
        [n, "ICCID", "Package", "Sum of Total Volume Data (MB)", "ICCID", "Service Profile"],
        [n, IN_INVENTORY, "10 MB", 4.5, IN_INVENTORY, "10 MB"],
        [n, "8996601100000000077", "10 MB", 1, n, n],
      ],
    },
    {
      name: "Old Private GPS SIMs",
      rows: [
        ["#", "SIM Serial", "SIM NO", "SIM Type"],
        [1, IN_INVENTORY, n, "Private"],
        [2, "8996601100000000099", n, "Private"],
      ],
    },
  ]);
}

describe("Sprint 8 - legacy data", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;
  let approver; // Approver (roles sheet, 3 Dec 2026)
  const ids = {};
  const q = async (sql, p) => (await env.pool.query(sql, p)).rows;
  const one = async (sql, p) => (await q(sql, p))[0];
  const send = (agent, url, opts) => {
    let r = agent.post(url).set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent("Installations Tracking (test).xlsx"));
    if (opts) r = r.set("X-Import-Options", encodeURIComponent(JSON.stringify(opts)));
    return r.send(workbook());
  };

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }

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
    const asset = async (no) => (await one("INSERT INTO assets (asset_no, source_present) VALUES ($1, true) RETURNING id", [no])).id;
    const install = async (assetId, type, imei, on) => {
      const d = (await one("INSERT INTO devices (device_type, imei, configuration_status, inventory_status) VALUES ($1, $2, 'configured', 'installed') RETURNING id", [type, imei])).id;
      return (await one("INSERT INTO installations (asset_id, device_type, device_id, installed_on, source) VALUES ($1, $2, $3, $4, 'import') RETURNING id", [assetId, type, d, on])).id;
    };
    ids.a1 = await asset("006-81-001");
    ids.a2 = await asset("006-81-002");
    ids.a3 = await asset("006-81-003");
    ids.i1 = await install(ids.a1, "gps", "354000000081001", null);
    ids.i2 = await install(ids.a2, "dashcam", "354000000081002", "2026-05-01");
    await q("INSERT INTO sim_cards (iccid, sim_category, profile, status) VALUES ($1, 'gps', 'm2mlight', 'available')", [IN_INVENTORY]);
  });
  after(async () => {
    if (env) await env.teardown();
  });

  test("importing is System Administrator only; the cancelled list is read with cancellation.view", async () => {
    await operator.get("/api/admin/legacy").expect(403);
    await send(operator, "/api/admin/legacy/preview").expect(403);
    await send(operator, "/api/admin/legacy/import", { sections: ["cancelled_sims"] }).expect(403);
    await operator.get("/api/admin/legacy/cancelled-sims").expect(403); // Operators: no Cancellation Batches (roles sheet)
    const list = (await approver.get("/api/admin/legacy/cancelled-sims").expect(200)).body.data;
    assert.equal(list.total, 0);
    const perm = await one("SELECT system_admin_only FROM permissions WHERE code = 'legacy.import'");
    assert.equal(perm.system_admin_only, true);
  });

  test("the check reads every part and writes nothing", async () => {
    const c = (await send(admin, "/api/admin/legacy/preview").expect(200)).body.data;
    assert.deepEqual(
      [c.cancelled_sims.rows, c.cancelled_sims.toAdd, c.cancelled_sims.byCategory, c.cancelled_sims.inInventory, c.cancelled_sims.duplicates, c.cancelled_sims.invalid],
      [5, 2, { gps: 1, dashcam: 1 }, 1, 1, 1]
    );
    assert.deepEqual([c.installation_dates.gps.toFill, c.installation_dates.gps.unknownDevices, c.installation_dates.dashcam.conflicts], [1, 1, 1]);
    assert.deepEqual([c.repeat_installations.assets, c.repeat_installations.toAdd, c.repeat_installations.unknownAssets], [2, 3, 1]);
    const [b1, b2] = c.consumption.blocks;
    assert.deepEqual([b1.index, b1.importable, b1.proposedTill, b1.rows, b1.matched, b1.unmatched], [1, true, "2026-11-14", 2, 1, 1]);
    assert.deepEqual([b2.index, b2.importable, b2.reason], [4, false, "No usage (MB) column"]);
    assert.deepEqual([c.old_private_sims.inInventory, c.old_private_sims.notInInventory], [1, 1]);
    assert.ok(c.exceptions.some((e) => e.section === "installation_dates" && /system date 2026-05-01 is kept; the workbook says 2026-06-01/.test(e.reason)));
    assert.ok(c.exceptions.some((e) => e.section === "cancelled_sims" && e.key === IN_INVENTORY && /In the SIM inventory/.test(e.reason)));
    assert.equal((await one("SELECT count(*)::int AS n FROM legacy_cancelled_sims")).n, 0);
    assert.equal((await one("SELECT installed_on FROM installations WHERE id = $1", [ids.i1])).installed_on, null);
    const report = await send(admin, "/api/admin/legacy/preview/report").buffer(true).parse(binary).expect(200);
    assert.equal(report.body.subarray(0, 2).toString(), "PK");
  });

  test("choices are checked before anything is imported", async () => {
    const none = await send(admin, "/api/admin/legacy/import", { sections: [] }).expect(400);
    assert.match(none.body.errors[0].message, /Choose at least one thing/);
    const noDate = await send(admin, "/api/admin/legacy/import", { sections: ["consumption"], blocks: [{ index: 1, usageTill: "" }] }).expect(400);
    assert.match(noDate.body.errors[0].message, /usage till/);
  });

  test("the import adds the history, fills blank dates only and logs the run; a second import adds nothing", async () => {
    const opts = { sections: ["cancelled_sims", "installation_dates", "repeat_installations"], blocks: [{ index: 1, usageTill: "2026-11-14" }] };
    const run = (await send(admin, "/api/admin/legacy/import", opts).expect(201)).body.data;
    assert.deepEqual([run.applied.cancelled_sims.added, run.applied.installation_dates.filled, run.applied.repeat_installations.added, run.applied.consumption.imported], [2, 1, 3, 1]);
    const sims = await q("SELECT iccid, sim_category, msisdn, to_char(activated_on, 'YYYY-MM-DD') AS act, removal_note FROM legacy_cancelled_sims ORDER BY iccid");
    assert.deepEqual(sims.map((s) => [s.iccid, s.sim_category, s.msisdn, s.act]), [["8996601100000000011", "gps", "966500000011", "2025-01-05"], ["8996601100000000021", "dashcam", "966500000021", "2025-02-01"]]);
    assert.equal(sims[0].removal_note, "Removed from 006-81-009");
    assert.equal((await one("SELECT to_char(installed_on, 'YYYY-MM-DD') AS d FROM installations WHERE id = $1", [ids.i1])).d, "2026-07-26");
    assert.equal((await one("SELECT to_char(installed_on, 'YYYY-MM-DD') AS d FROM installations WHERE id = $1", [ids.i2])).d, "2026-05-01");
    assert.deepEqual(await q("SELECT asset_no, seq, to_char(installed_on, 'YYYY-MM-DD') AS d, asset_id IS NOT NULL AS known FROM legacy_installation_dates ORDER BY asset_no, seq"), [
      { asset_no: "006-81-003", seq: 1, d: "2026-01-29", known: true },
      { asset_no: "006-81-003", seq: 2, d: "2026-05-21", known: true },
      { asset_no: "006-81-404", seq: 1, d: "2026-02-02", known: false },
    ]);
    const imp = await one("SELECT usage_till::text AS till, file_name, rows_matched, rows_unmatched FROM sim_consumption_imports WHERE status = 'active'");
    assert.deepEqual([imp.till, imp.file_name, imp.rows_matched, imp.rows_unmatched], ["2026-11-14", "Legacy workbook · Usage till 14-Nov-2026", 1, 1]);
    assert.equal((await one("SELECT count(*)::int AS n FROM audit_logs WHERE action = 'legacy.imported'")).n, 1);
    assert.equal((await one("SELECT count(*)::int AS n FROM notifications WHERE type = 'consumption.warnings'")).n, 0);

    const report = await admin.get(`/api/admin/legacy/runs/${run.id}/report`).buffer(true).parse(binary).expect(200);
    assert.equal(report.body.subarray(0, 2).toString(), "PK");
    const runs = (await admin.get("/api/admin/legacy").expect(200)).body.data;
    assert.deepEqual([runs.runs.length, runs.totals.cancelledGps, runs.totals.cancelledDashcam, runs.totals.repeatDates, runs.totals.repeatAssets], [1, 1, 1, 3, 2]);

    const again = (await send(admin, "/api/admin/legacy/preview").expect(200)).body.data;
    assert.deepEqual([again.cancelled_sims.toAdd, again.cancelled_sims.alreadyImported, again.installation_dates.gps.toFill, again.installation_dates.gps.sameDate, again.repeat_installations.alreadyImported, again.consumption.blocks[0].alreadyImported], [0, 2, 0, 1, 3, true]);
    const second = (await send(admin, "/api/admin/legacy/import", opts).expect(201)).body.data;
    assert.deepEqual([second.applied.cancelled_sims.added, second.applied.installation_dates.filled, second.applied.repeat_installations.added, second.applied.consumption.imported], [0, 0, 0, 0]);
    assert.equal((await one("SELECT count(*)::int AS n FROM sim_consumption_imports")).n, 1);
  });

  test("cancelled SIMs before 4S-OMS: search and export; earlier installation dates on the asset profile", async () => {
    const found = (await approver.get("/api/admin/legacy/cancelled-sims?q=0000000021").expect(200)).body.data;
    assert.deepEqual([found.total, found.items[0].category, found.items[0].simType], [1, "dashcam", "Public"]);
    const gps = (await approver.get("/api/admin/legacy/cancelled-sims?category=gps").expect(200)).body.data;
    assert.deepEqual(gps.items.map((x) => x.iccid), ["8996601100000000011"]);
    const file = await approver.get("/api/admin/legacy/cancelled-sims/export").buffer(true).parse(binary).expect(200);
    assert.equal(file.body.subarray(0, 2).toString(), "PK");
    const a = (await admin.get(`/api/admin/assets/${ids.a3}`).expect(200)).body.data;
    assert.deepEqual(a.equipment.legacyDates, [{ type: "gps", seq: 1, installedOn: "2026-01-29" }, { type: "gps", seq: 2, installedOn: "2026-05-21" }]);
  });
});
