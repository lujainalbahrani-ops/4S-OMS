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
const { parseWorkbook } = require("../../src/services/simImport.service");

/**
 * Sprint 2 inventory: SIM import (layout of the real SIM inventory file,
 * decisions 2 Dec 2026). All numbers here are fictional: ICCIDs start 89000,
 * IMSIs use the 00101 test network.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const HEADER = ["IMSI", "MSISDN", "ICCID", "SIM TYPE", "Package", "SIM Status", "Activation Date"];
const iccid = (n) => "8900000000000" + String(n).padStart(5, "0");
const msisdn = (n) => "96680000" + String(n).padStart(7, "0");
const imsi = (n) => "00101" + String(n).padStart(10, "0");
const GPS = "10 MB - GPS";
const DC = "10 GB - Dashcam";

function sim(n, { type = "M2MLight", pkg = GPS, status = "ACTIVE", date = "2025-06-01", withImsi = true } = {}) {
  return [withImsi ? imsi(n) : "", msisdn(n), iccid(n), type, pkg, status, date];
}

describe("Sprint 2 - SIM import", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }
  const upload = (agent, url, rows, name = "SIMs test.xlsx") =>
    agent.post(url).set("Content-Type", "application/octet-stream").set("X-File-Name", encodeURIComponent(name)).send(buildXlsx(rows, "ALL SIMS"));
  const simRow = async (n) => (await env.pool.query("SELECT *, to_char(activation_date, 'YYYY-MM-DD') AS d FROM sim_cards WHERE iccid = $1", [iccid(n)])).rows[0];

  before(async () => {
    env = await setupIsolatedDb();
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
    await env.createUser({ email: "operator@test.local", displayName: "Test Operator", password: PW, roles: [ROLES.OPERATOR] });
    admin = await signIn("admin@test.local");
    operator = await signIn("operator@test.local");
  });
  after(async () => {
    if (env) await env.teardown();
  });

  test("the parser reads the real layout and rejects what cannot be trusted", async () => {
    const p = await parseWorkbook(buildXlsx([
      HEADER,
      sim(1),
      ["-", "830000000002", iccid(2), "Private individual", DC, "ACTIVE", ""], // "-" IMSI = empty; 12-digit MSISDN gets 966
      ["", msisdn(3), iccid(3), "M2MLight", GPS, "INACTIVE", 0], // Excel zero date = no date
      [imsi(4), msisdn(4), iccid(4), "Public", GPS, "active", 45000], // Excel serial date
      [imsi(5), msisdn(5), 8.9e17, "M2MLight", GPS, "ACTIVE", ""], // number cell: an 18-digit ICCID Excel stored as a number
      [imsi(6), msisdn(6), iccid(6), "0", GPS, "INACTIVE", ""],
      [imsi(7), msisdn(7), iccid(7), "M2MLight", "10 MB", "ACTIVE", ""],
      [imsi(8), msisdn(8), iccid(8), "M2MLight", GPS, "ACTIVE", "2999-01-01"],
      [imsi(9), msisdn(9), iccid(1), "M2MLight", GPS, "ACTIVE", ""], // repeated ICCID
      ["123", msisdn(10), iccid(10), "M2MLight", GPS, "ACTIVE", ""],
      ["", "", "", "0", "", "", ""], // filler row below the data
      ["", "", "", "0", "", "", ""],
    ], "ALL SIMS"));
    assert.equal(p.sheet, "ALL SIMS");
    assert.deepEqual(p.rows.map((r) => r.iccid), [iccid(1), iccid(2), iccid(3), iccid(4)]);
    const [a, b, c, d] = p.rows;
    assert.deepEqual([a.profile, a.category, a.providerStatus, a.activationDate, a.imsi], ["m2mlight", "gps", "active", "2025-06-01", imsi(1)]);
    assert.deepEqual([b.imsi, b.msisdn, b.profile, b.category, b.activationDate], [null, "966830000000002", "private_individual", "dashcam", null]);
    assert.equal(c.activationDate, null);
    assert.deepEqual([d.profile, d.providerStatus, d.activationDate], ["public", "active", "2023-03-15"]);
    assert.equal(p.msisdnFixed, 1);
    const reasons = Object.fromEntries(p.rejected.map((r) => [r.row, r.reason]));
    assert.deepEqual(Object.keys(reasons).map(Number), [6, 7, 8, 9, 10, 11]);
    assert.match(reasons[6], /lost digits/);
    assert.match(reasons[7], /SIM TYPE is empty/);
    assert.match(reasons[8], /Package must say GPS or Dashcam/);
    assert.match(reasons[9], /future/);
    assert.match(reasons[10], /ICCID repeated \(first on row 2\)/);
    assert.match(reasons[11], /IMSI must be 15 digits/);
    assert.equal(p.rejected[0].values[2], "890000000000000000"); // what Excel kept, shown back to the user
  });

  test("the downloadable template has the agreed columns and no data", async () => {
    const buf = fs.readFileSync(path.join(__dirname, "../../src/public/admin/templates/sim-import-template.xlsx"));
    const p = await parseWorkbook(buf);
    assert.equal(p.sheet, "ALL SIMS");
    assert.equal(p.rows.length + p.rejected.length, 0);
  });

  test("preview writes nothing; import adds SIMs with the status their type gives", async () => {
    const rows = [HEADER, sim(1), sim(2, { pkg: DC }), sim(3, { type: "Public" }), sim(4, { type: "Private individual", pkg: DC }), sim(5, { status: "INACTIVE", date: "", withImsi: false }), sim(6, { type: "bad" })];
    await upload(operator, "/api/admin/sims/import/preview", rows).expect(403);
    await upload(operator, "/api/admin/sims/import", rows).expect(403);

    const pre = await upload(admin, "/api/admin/sims/import/preview", rows).expect(200);
    assert.deepEqual([pre.body.data.added, pre.body.data.updated, pre.body.data.rejected], [5, 0, 1]);
    assert.deepEqual(pre.body.data.addedByCategory, { gps: 3, dashcam: 2 });
    assert.equal(pre.body.data.withoutImsi, 1);
    assert.equal(pre.body.data.rejectedRows[0].row, 7);
    assert.equal((await env.pool.query("SELECT count(*)::int AS n FROM sim_cards")).rows[0].n, 0, "preview must not save");
    assert.equal((await env.pool.query("SELECT count(*)::int AS n FROM import_batches")).rows[0].n, 0);

    const res = await upload(admin, "/api/admin/sims/import", rows).expect(201);
    assert.deepEqual([res.body.data.added, res.body.data.updated, res.body.data.rejected], [5, 0, 1]);
    const { rows: saved } = await env.pool.query("SELECT iccid, sim_category, profile, status, provider_status FROM sim_cards ORDER BY iccid");
    assert.deepEqual(saved.map((s) => [s.sim_category, s.profile, s.status, s.provider_status]), [
      ["gps", "m2mlight", "available", "active"],
      ["dashcam", "m2mlight", "available", "active"],
      ["gps", "public", "public", "active"],
      ["dashcam", "private_individual", "private", "active"],
      ["gps", "m2mlight", "available", "inactive"],
    ]);
    const batch = (await env.pool.query("SELECT import_type, rows_total, rows_valid, rows_rejected FROM import_batches")).rows[0];
    assert.deepEqual(batch, { import_type: "sim", rows_total: 6, rows_valid: 5, rows_rejected: 1 });
    const audit = await env.pool.query("SELECT after_json FROM audit_logs WHERE action = 'sims.imported'");
    assert.equal(audit.rows.length, 1);
    assert.ok(!new RegExp(`${iccid(1)}|${msisdn(1)}|${imsi(1)}`).test(JSON.stringify(audit.rows)), "audit log must hold counts only");

    // Operators view the inventory (CR-7) but do not import.
    const list = await operator.get("/api/admin/sims?category=dashcam").expect(200);
    assert.equal(list.body.data.total, 2);
    assert.deepEqual(list.body.data.counts.gps, { total: 3, available: 2, public: 1, private: 0, defective: 0, active: 2, inactive: 1 });
    const priv = await operator.get("/api/admin/sims?category=dashcam&status=private").expect(200);
    assert.deepEqual(priv.body.data.items.map((s) => s.iccid), [iccid(4)]);
    const found = await operator.get(`/api/admin/sims?q=${imsi(1)}`).expect(200);
    assert.deepEqual(found.body.data.items.map((s) => s.iccid), [iccid(1)]);
  });

  test("a later file with only some SIMs fills in, converts and never erases", async () => {
    await env.pool.query("UPDATE sim_cards SET status = 'defective' WHERE iccid = $1", [iccid(2)]);
    const rows = [
      HEADER,
      sim(5, { status: "ACTIVE", date: "2026-11-30" }), // IMSI and date now received
      sim(4, { type: "M2MLight", pkg: DC }), // converted to M2MLight
      [imsi(2), msisdn(2), iccid(2), "M2MLight", DC, "ACTIVE", ""], // blank date must not erase; Defective kept
      sim(1), // unchanged
      sim(7, { pkg: DC }), // new
    ];
    const pre = await upload(admin, "/api/admin/sims/import/preview", rows).expect(200);
    assert.deepEqual([pre.body.data.added, pre.body.data.updated, pre.body.data.unchanged, pre.body.data.convertedToM2MLight], [1, 2, 2, 1]);
    const res = await upload(admin, "/api/admin/sims/import", rows).expect(201);
    assert.deepEqual([res.body.data.added, res.body.data.updated, res.body.data.unchanged], [1, 2, 2]);

    const s5 = await simRow(5);
    assert.deepEqual([s5.imsi, s5.d, s5.provider_status], [imsi(5), "2026-11-30", "active"]);
    const s4 = await simRow(4);
    assert.deepEqual([s4.profile, s4.status], ["m2mlight", "available"]);
    const s2 = await simRow(2);
    assert.deepEqual([s2.status, s2.d], ["defective", "2025-06-01"]);
    // SIM 3 (Public) was not in the file and is left as it was.
    const s3 = await simRow(3);
    assert.deepEqual([s3.profile, s3.status], ["public", "public"]);
    assert.equal((await env.pool.query("SELECT count(*)::int AS n FROM sim_cards")).rows[0].n, 6);
  });

  test("an MSISDN or IMSI already on another SIM is rejected", async () => {
    const rows = [
      HEADER,
      [imsi(8), msisdn(1), iccid(8), "M2MLight", GPS, "ACTIVE", ""],
      [imsi(1), msisdn(9), iccid(9), "M2MLight", GPS, "ACTIVE", ""],
    ];
    const pre = await upload(admin, "/api/admin/sims/import/preview", rows).expect(200);
    assert.equal(pre.body.data.added, 0);
    assert.deepEqual(pre.body.data.rejectedRows.map((r) => r.reason), [`MSISDN is already on SIM ${iccid(1)}`, `IMSI is already on SIM ${iccid(1)}`]);
    const res = await upload(admin, "/api/admin/sims/import", rows).expect(400);
    assert.match(JSON.stringify(res.body), /No valid SIM rows/);
  });

  test("a SIM can be added by hand; duplicates and bad numbers are refused", async () => {
    const body = { category: "dashcam", iccid: iccid(30), msisdn: "830000000030", imsi: "", profile: "private_individual", providerStatus: "active", activationDate: null, location: "Test warehouse" };
    await operator.post("/api/admin/sims").send(body).expect(403);
    const res = await admin.post("/api/admin/sims").send(body).expect(201);
    assert.deepEqual(
      [res.body.data.category, res.body.data.profile, res.body.data.status, res.body.data.providerStatus, res.body.data.msisdn, res.body.data.activationDate, res.body.data.location],
      ["dashcam", "private_individual", "private", "active", "966830000000030", null, "Test warehouse"]
    );
    const again = await admin.post("/api/admin/sims").send(body).expect(409);
    assert.match(again.body.message, /ICCID is already registered/);
    const sameMsisdn = await admin.post("/api/admin/sims").send({ ...body, iccid: iccid(31) }).expect(409);
    assert.match(sameMsisdn.body.message, /MSISDN is already on another SIM/);
    const bad = await admin.post("/api/admin/sims").send({ ...body, iccid: "12345", msisdn: "", activationDate: "2999-01-01" }).expect(400);
    assert.deepEqual(bad.body.errors.map((d) => d.field).sort(), ["activationDate", "iccid"]);
    const audit = await env.pool.query("SELECT after_json FROM audit_logs WHERE action = 'sim.created'");
    assert.equal(audit.rows.length, 1);
  });

  test("Update SIM status: activation, Available / Defective, type conversion and location, all audited", async () => {
    const id = async (n) => (await simRow(n)).id;
    const patch = (agent, n, body) => id(n).then((x) => agent.patch(`/api/admin/sims/${x}/status`).send(body));
    assert.equal((await patch(operator, 1, { status: "defective" })).status, 403);

    // M2MLight: Available -> Defective, with a location.
    let r = await patch(admin, 1, { status: "defective", location: "Returned to supplier" });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.data.status, r.body.data.location], ["defective", "Returned to supplier"]);
    // Inactive keeps the activation date it had.
    r = await patch(admin, 1, { providerStatus: "inactive" });
    assert.deepEqual([r.body.data.providerStatus, r.body.data.activationDate], ["inactive", "2025-06-01"]);
    // Active with a new date; the future is refused.
    assert.equal((await patch(admin, 1, { providerStatus: "active", activationDate: "2999-01-01" })).status, 400);
    r = await patch(admin, 1, { providerStatus: "active", activationDate: "2026-01-10" });
    assert.deepEqual([r.body.data.providerStatus, r.body.data.activationDate], ["active", "2026-01-10"]);

    // A Public SIM's status is fixed by its type.
    const pub = await patch(admin, 3, { status: "defective" });
    assert.equal(pub.status, 400);
    assert.match(pub.body.errors[0].message, /always Public/);
    // A Private individual SIM is converted to M2MLight and becomes Available.
    const priv = await admin.post("/api/admin/sims").send({ category: "gps", iccid: iccid(40), profile: "private_individual", providerStatus: "inactive" }).expect(201);
    assert.equal((await admin.patch(`/api/admin/sims/${priv.body.data.id}/status`).send({ status: "available" })).status, 400);
    const conv = await admin.patch(`/api/admin/sims/${priv.body.data.id}/status`).send({ profile: "m2mlight" }).expect(200);
    assert.deepEqual([conv.body.data.profile, conv.body.data.status], ["m2mlight", "available"]);

    const audit = await env.pool.query("SELECT before_json, after_json FROM audit_logs WHERE action = 'sim.status_updated' ORDER BY created_at");
    assert.equal(audit.rows.length, 4);
    assert.deepEqual([audit.rows[3].before_json.profile, audit.rows[3].after_json.profile, audit.rows[3].after_json.status], ["Private individual", "M2MLight", "Available"]);
  });

  test("Export to Excel: the current view or every SIM, ICCIDs kept as full text", async () => {
    const readXlsx = require("read-excel-file/node").default;
    const download = async (agent, query) => {
      const res = await agent.get(`/api/admin/sims/export${query}`).buffer(true).parse((r, cb) => {
        const chunks = [];
        r.on("data", (c) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      }).expect(200);
      assert.match(res.headers["content-type"], /spreadsheetml/);
      const [sheet] = await readXlsx(res.body);
      // Every export starts with SN, numbering its own rows 1, 2, 3…
      assert.deepEqual(sheet.data.map((r) => r[0]), ["SN", ...sheet.data.slice(1).map((_, i) => i + 1)]);
      return { name: res.headers["content-disposition"], rows: sheet.data.map((r) => r.slice(1)) };
    };
    // Operators may export (they view the inventory).
    const all = await download(operator, "?category=all");
    assert.deepEqual(all.rows[0], ["ICCID", "MSISDN", "IMSI", "SIM", "SIM TYPE", "Status", "SIM Status", "Activation Date", "Installed on", "Location"]);
    const total = (await env.pool.query("SELECT count(*)::int AS n FROM sim_cards")).rows[0].n;
    assert.equal(all.rows.length - 1, total);
    assert.match(all.name, /SIM cards - All - \d{4}-\d{2}-\d{2}\.xlsx/);
    const first = all.rows.find((r) => r[0] === iccid(1));
    assert.ok(first, "ICCID exported as full 18-digit text");
    assert.deepEqual(first.slice(1, 7), [msisdn(1), imsi(1), "GPS", "M2MLight", "Defective", "ACTIVE"]);
    assert.ok(first[7] instanceof Date && first[7].toISOString().startsWith("2026-01-10"), "activation date is a real Excel date");

    const view = await download(admin, "?category=gps&status=defective");
    assert.deepEqual(view.rows.slice(1).map((r) => r[0]), [iccid(1)]);
    assert.match(view.name, /SIM cards - GPS - Defective - /);
    const searched = await download(admin, `?category=dashcam&q=${msisdn(7)}`);
    assert.deepEqual(searched.rows.slice(1).map((r) => r[0]), [iccid(7)]);

    // Every download is in the Audit Log: who, what, how many rows and which filters.
    const logged = await env.pool.query("SELECT actor_label, entity_type, entity_label, after_json FROM audit_logs WHERE action = 'data.exported' ORDER BY created_at, id");
    assert.equal(logged.rows.length, 3);
    assert.deepEqual([logged.rows[0].entity_type, logged.rows[0].entity_label, logged.rows[0].after_json.rows], ["export", "SIM cards", total]);
    assert.match(logged.rows[0].after_json.file, /^SIM cards - All - /);
    assert.deepEqual([logged.rows[1].after_json.category, logged.rows[1].after_json.status, logged.rows[1].after_json.rows], ["gps", "defective", 1]);
    assert.equal(logged.rows[2].after_json.search, msisdn(7));
    const page = await admin.get("/api/admin/audit?entityType=export").expect(200);
    assert.equal(page.body.data.total, 3);
  });

  test("files that are not SIM workbooks are refused with a clear message", async () => {
    const notXlsx = await admin.post("/api/admin/sims/import/preview").set("Content-Type", "application/octet-stream").send(Buffer.from("hello")).expect(400);
    assert.match(JSON.stringify(notXlsx.body), /not an Excel workbook/);
    const noIccid = await upload(admin, "/api/admin/sims/import/preview", [["Asset No.", "Plate"], ["T-1", "X"]]).expect(400);
    assert.match(JSON.stringify(noIccid.body), /No sheet has an ICCID column/);
    const missing = await upload(admin, "/api/admin/sims/import/preview", [["ICCID", "SIM TYPE"], [iccid(1), "M2MLight"]]).expect(400);
    assert.match(JSON.stringify(missing.body), /Missing column\(s\): Package, SIM Status/);
  });
});
