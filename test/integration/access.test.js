"use strict";

const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ALL_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS, ROLES } = require("../../src/auth/permissions");
const usersService = require("../../src/services/users.service");

/**
 * Sprint 1 security part, against a real PostgreSQL schema (migrations 001-002)
 * with the real PostgreSQL session store. Test passwords are generated here and
 * exist only for the duration of this file.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const OTHER_PW = "Other-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const RESET_PW = "Reset-pass-" + Math.random().toString(36).slice(2, 12) + "!";

describe("Sprint 1 - access control", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let adminId;

  async function signIn(email, password = PW) {
    const agent = request.agent(app);
    const res = await agent.post("/api/auth/login").send({ email, password });
    return { agent, res };
  }

  before(async () => {
    env = await setupIsolatedDb();
    // Many sign-ins in one file: raise the per-IP sign-in limit for this test only.
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    adminId = await env.createUser({ email: "admin@test.local", displayName: "Test Admin", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR] });
  });
  after(() => env && env.teardown());

  describe("migration 002", () => {
    test("the permission catalogue in the database matches the code", async () => {
      const { rows } = await env.pool.query("SELECT code FROM permissions ORDER BY code");
      assert.deepEqual(rows.map((r) => r.code), [...ALL_PERMISSIONS].sort());
    });

    test("built-in roles carry the confirmed rights (the six user types of migration 021)", async () => {
      const { rows } = await env.pool.query(
        `SELECT r.code, array_agg(rp.permission_code ORDER BY rp.permission_code) AS perms
           FROM roles r JOIN role_permissions rp ON rp.role_id = r.id GROUP BY r.code`
      );
      const byCode = Object.fromEntries(rows.map((r) => [r.code, r.perms]));
      for (const role of ["admin", "approver", "operator", "viewer", "tga_agent"]) {
        assert.deepEqual(byCode[role], [...DEFAULT_ROLE_PERMISSIONS[role]].sort(), role);
      }
      assert.deepEqual(byCode.system_administrator, [...ALL_PERMISSIONS].sort());
      const { rows: system } = await env.pool.query("SELECT code FROM roles WHERE is_system ORDER BY code");
      assert.deepEqual(system.map((r) => r.code), ["admin", "approver", "operator", "system_administrator", "tga_agent", "viewer"]);
    });

    test("no user account is seeded", async () => {
      const { rows } = await env.pool.query("SELECT count(*)::int AS n FROM users WHERE email <> 'admin@test.local'");
      assert.equal(rows[0].n, 0);
    });

    test("the audit log is append-only (update, delete and truncate are refused)", async () => {
      await env.pool.query("INSERT INTO audit_logs (actor_label, action, entity_type) VALUES ('test', 'test.probe', 'probe')");
      await assert.rejects(env.pool.query("UPDATE audit_logs SET reason = 'x'"), /append-only/);
      await assert.rejects(env.pool.query("DELETE FROM audit_logs"), /append-only/);
      await assert.rejects(env.pool.query("TRUNCATE audit_logs"), /append-only/);
    });
  });

  describe("sign-in", () => {
    test("valid credentials sign in; /me returns the user with every permission", async () => {
      const { agent, res } = await signIn("ADMIN@test.local ");
      assert.equal(res.status, 200);
      assert.equal(res.body.data.displayName, "Test Admin");
      assert.deepEqual(res.body.data.permissions, [...ALL_PERMISSIONS].sort());
      assert.ok(res.headers["set-cookie"].some((c) => /^its\.sid=/.test(c) && /HttpOnly/i.test(c)));
      const me = await agent.get("/api/auth/me").expect(200);
      assert.equal(me.body.data.email, "admin@test.local");
      assert.equal(me.body.data.mustChangePassword, false);
      assert.equal(me.body.data.environment, "test", "the screens' environment label comes from the server");
      assert.equal(res.body.data.environment, "test");
    });

    test("the environment label: Live on the published app, Local development on a local copy", () => {
      const base = makeConfig();
      const label = (over) => createApp({ ...base, ...over }).locals.environment;
      assert.equal(label({ isProduction: true, isTest: false }), "production");
      assert.equal(label({ isProduction: false, isTest: false }), "development");
      assert.equal(label({ isProduction: false, isTest: true }), "test");
    });

    test("Remember me: the session cookie lasts 30 days instead of 12 hours, and still ends at sign-out", async () => {
      const expiresInHours = (res) => {
        const cookie = res.headers["set-cookie"].find((c) => /^its\.sid=/.test(c));
        return (Date.parse(/Expires=([^;]+)/i.exec(cookie)[1]) - Date.now()) / 3_600_000;
      };
      const normal = await request(app).post("/api/auth/login").send({ email: "admin@test.local", password: PW }).expect(200);
      assert.ok(Math.abs(expiresInHours(normal) - 12) < 0.1, "12-hour session without Remember me");
      const agent = request.agent(app);
      const remembered = await agent.post("/api/auth/login").send({ email: "admin@test.local", password: PW, remember: true }).expect(200);
      assert.ok(Math.abs(expiresInHours(remembered) - 30 * 24) < 0.1, "30-day session with Remember me");
      // Renewed while in use: a later request keeps the 30-day length.
      const later = await agent.get("/api/auth/me").expect(200);
      assert.ok(Math.abs(expiresInHours(later) - 30 * 24) < 0.1, "renewal keeps 30 days");
      await agent.post("/api/auth/logout").expect(200);
      await agent.get("/api/auth/me").expect(401);
      await request(app).post("/api/auth/login").send({ email: "admin@test.local", password: PW, remember: "yes please" }).expect(400);
    });

    test("wrong password and unknown email give the same generic answer", async () => {
      const a = await request(app).post("/api/auth/login").send({ email: "admin@test.local", password: "wrong-password-123" });
      const b = await request(app).post("/api/auth/login").send({ email: "nobody@test.local", password: "wrong-password-123" });
      assert.equal(a.status, 401);
      assert.equal(b.status, 401);
      assert.equal(a.body.code, "INVALID_CREDENTIALS");
      assert.equal(a.body.message, b.body.message);
      await env.pool.query("UPDATE users SET failed_login_count = 0 WHERE email = 'admin@test.local'");
    });

    test("five wrong passwords lock the account; the right password is refused until the lock ends", async () => {
      await env.createUser({ email: "lock@test.local", password: PW, roles: [ROLES.OPERATOR] });
      for (let i = 0; i < 5; i++) await request(app).post("/api/auth/login").send({ email: "lock@test.local", password: "nope-nope-nope" }).expect(401);
      const { rows } = await env.pool.query("SELECT locked_until FROM users WHERE email = 'lock@test.local'");
      assert.ok(rows[0].locked_until > new Date());
      await request(app).post("/api/auth/login").send({ email: "lock@test.local", password: PW }).expect(401);

      await env.pool.query("UPDATE users SET locked_until = now() - interval '1 minute' WHERE email = 'lock@test.local'");
      // After the lock ends, one more wrong password must not lock again straight away.
      await request(app).post("/api/auth/login").send({ email: "lock@test.local", password: "nope-nope-nope" }).expect(401);
      const again = await env.pool.query("SELECT failed_login_count, locked_until FROM users WHERE email = 'lock@test.local'");
      assert.equal(again.rows[0].failed_login_count, 1);
      assert.equal(again.rows[0].locked_until, null);
      await request(app).post("/api/auth/login").send({ email: "lock@test.local", password: PW }).expect(200);
    });

    test("an inactive user cannot sign in", async () => {
      await env.createUser({ email: "inactive@test.local", password: PW, roles: [ROLES.OPERATOR], isActive: false });
      const res = await request(app).post("/api/auth/login").send({ email: "inactive@test.local", password: PW });
      assert.equal(res.status, 401);
      assert.equal(res.body.code, "INVALID_CREDENTIALS");
    });

    test("sign-out ends the session", async () => {
      const { agent } = await signIn("admin@test.local");
      await agent.post("/api/auth/logout").send({}).expect(200);
      await agent.get("/api/auth/me").expect(401);
    });

    test("sign-ins and failures are in the audit log, and no password ever is", async () => {
      const { rows } = await env.pool.query("SELECT action, reason, before_json::text AS b, after_json::text AS a FROM audit_logs");
      assert.ok(rows.some((r) => r.action === "auth.login"));
      assert.ok(rows.some((r) => r.action === "auth.login_failed" && r.reason === "unknown email"));
      const dump = JSON.stringify(rows);
      assert.ok(!dump.includes(PW), "password must never be written to the audit log");
      assert.ok(!/\$2[aby]\$/.test(dump), "password hashes must never be written to the audit log");
    });
  });

  describe("users, administrator-set passwords and immediate effect", () => {
    let admin;
    before(async () => {
      admin = (await signIn("admin@test.local")).agent;
    });

    test("the administrator sets a new user's password; the account works at once with no forced change", async () => {
      const roles = (await admin.get("/api/admin/roles").expect(200)).body.data;
      const operator = roles.find((r) => r.code === "operator");
      const base = { email: "Sara@Test.local", displayName: "Sara M.", roleIds: [operator.id] };
      // A password is required and must meet the password policy.
      await admin.post("/api/admin/users").send(base).expect(400);
      const short = await admin.post("/api/admin/users").send({ ...base, password: "short" }).expect(400);
      assert.equal(short.body.errors[0].field, "password");
      // The minimum is 8 characters (decision 3 Dec 2026): 7 is refused, 8 is accepted.
      await admin.post("/api/admin/users").send({ ...base, email: "seven@test.local", password: "Ab1-xyz" }).expect(400);
      await admin.post("/api/admin/users").send({ ...base, email: "eight@test.local", password: "Ab1-wxyz" }).expect(201);
      assert.equal((await signIn("eight@test.local", "Ab1-wxyz")).res.status, 200);

      const created = await admin.post("/api/admin/users").send({ ...base, password: OTHER_PW }).expect(201);
      assert.equal(created.body.data.user.email, "sara@test.local");
      assert.equal(created.body.data.user.mustChangePassword, false);
      assert.equal(created.body.data.temporaryPassword, undefined);
      assert.ok(!JSON.stringify(created.body).includes(OTHER_PW), "the password is never sent back");

      const { agent, res } = await signIn("sara@test.local", OTHER_PW);
      assert.equal(res.body.data.mustChangePassword, false);
      await agent.get("/api/auth/me").expect(200);

      // An ordinary Operator: no Technician List, no Users & Roles.
      const forbidden = await agent.get("/api/admin/technicians").expect(403);
      assert.equal(forbidden.body.code, "FORBIDDEN");
      await agent.get("/api/admin/users").expect(403);
      await agent.get("/api/admin/audit").expect(403);
    });

    test("deactivating a user signs them out at once", async () => {
      const { agent } = await signIn("sara@test.local", OTHER_PW);
      await agent.get("/api/auth/me").expect(200);
      const sara = (await admin.get("/api/admin/users").expect(200)).body.data.find((u) => u.email === "sara@test.local");
      await admin.patch(`/api/admin/users/${sara.id}`).send({ isActive: false }).expect(200);
      await agent.get("/api/auth/me").expect(401);
      await admin.patch(`/api/admin/users/${sara.id}`).send({ isActive: true }).expect(200);
    });

    test("a password reset sets the administrator's password, signs the user out everywhere and unlocks them", async () => {
      const { agent } = await signIn("sara@test.local", OTHER_PW);
      const sara = (await admin.get("/api/admin/users").expect(200)).body.data.find((u) => u.email === "sara@test.local");
      await admin.post(`/api/admin/users/${sara.id}/reset-password`).send({}).expect(400);
      await admin.post(`/api/admin/users/${sara.id}/reset-password`).send({ password: "short" }).expect(400);
      await agent.get("/api/auth/me").expect(200); // a refused reset changes nothing

      await env.pool.query("UPDATE users SET locked_until = now() + interval '1 hour', failed_login_count = 9 WHERE id = $1", [sara.id]);
      const reset = await admin.post(`/api/admin/users/${sara.id}/reset-password`).send({ password: RESET_PW }).expect(200);
      assert.equal(reset.body.data.user.mustChangePassword, false);
      assert.equal(reset.body.data.user.lockedUntil, null);
      assert.ok(!JSON.stringify(reset.body).includes(RESET_PW), "the password is never sent back");
      await agent.get("/api/auth/me").expect(401);
      await request(app).post("/api/auth/login").send({ email: "sara@test.local", password: OTHER_PW }).expect(401);
      const fresh = await signIn("sara@test.local", RESET_PW);
      assert.equal(fresh.res.status, 200);
      assert.equal(fresh.res.body.data.mustChangePassword, false);
      await fresh.agent.get("/api/auth/me").expect(200);
    });

    test("safeguards: own account, last System Administrator, admin-only rights, duplicate email", async () => {
      const own = await admin.patch(`/api/admin/users/${adminId}`).send({ isActive: false }).expect(409);
      assert.match(own.body.message, /your own account/);
      const roles = (await admin.get("/api/admin/roles").expect(200)).body.data;
      const operator = roles.find((r) => r.code === "operator");
      const demote = await admin.patch(`/api/admin/users/${adminId}`).send({ roleIds: [operator.id] }).expect(409);
      assert.match(demote.body.message, /own System Administrator role/);

      // Another (inactive) administrator acting on the only active one: still refused.
      const otherId = await env.createUser({ email: "admin2@test.local", password: PW, roles: [ROLES.SYSTEM_ADMINISTRATOR], isActive: false });
      await assert.rejects(
        usersService.update({ userId: otherId, displayName: "Admin 2" }, adminId, { isActive: false }, "t"),
        (err) => err.status === 409 && /last active System Administrator/.test(err.message)
      );

      const adminOnly = await admin.post("/api/admin/users").send({ email: "x@test.local", displayName: "X", password: OTHER_PW, roleIds: [operator.id], extraPermissions: ["integrations.manage"] }).expect(400);
      assert.match(adminOnly.body.errors[0].message, /Only the System Administrator/);
      await admin.post("/api/admin/users").send({ email: "sara@test.local", displayName: "Dup", password: OTHER_PW, roleIds: [operator.id] }).expect(409);
    });
  });

  describe("roles (user types)", () => {
    let admin;
    before(async () => {
      admin = (await signIn("admin@test.local")).agent;
    });

    test("a new role's permissions apply to its users on their next request", async () => {
      const role = await admin.post("/api/admin/roles").send({ code: "inventory_officer", name: "Inventory Officer", permissions: ["devices.view", "devices.manage"] }).expect(201);
      await admin.post("/api/admin/users").send({ email: "inv@test.local", displayName: "Inv", password: OTHER_PW, roleIds: [role.body.data.id] }).expect(201);
      const { agent } = await signIn("inv@test.local", OTHER_PW);
      let me = await agent.get("/api/auth/me").expect(200);
      assert.deepEqual(me.body.data.permissions, ["devices.manage", "devices.view"]);

      await admin.patch(`/api/admin/roles/${role.body.data.id}`).send({ permissions: ["devices.view", "assets.view"] }).expect(200);
      me = await agent.get("/api/auth/me").expect(200);
      assert.deepEqual(me.body.data.permissions, ["assets.view", "devices.view"]);
      await agent.get("/api/admin/assets").expect(200);
      // The Administration section can never be given to another user type (decision 2 Dec 2026).
      const refused = await admin.patch(`/api/admin/roles/${role.body.data.id}`).send({ permissions: ["technicians.manage"] }).expect(400);
      assert.match(refused.body.errors[0].message, /Only the System Administrator/);
      await agent.get("/api/admin/technicians").expect(403);

      const inUse = await admin.delete(`/api/admin/roles/${role.body.data.id}`).expect(409);
      assert.match(inUse.body.message, /given to 1 user/);
    });

    test("protected roles and System-Administrator-only rights", async () => {
      const roles = (await admin.get("/api/admin/roles").expect(200)).body.data;
      const sys = roles.find((r) => r.code === "system_administrator");
      const op = roles.find((r) => r.code === "operator");
      await admin.patch(`/api/admin/roles/${sys.id}`).send({ permissions: ["dashboard.view"] }).expect(409);
      await admin.delete(`/api/admin/roles/${op.id}`).expect(409);
      const bad = await admin.patch(`/api/admin/roles/${op.id}`).send({ permissions: ["operations.edit"] }).expect(400);
      assert.match(bad.body.errors[0].message, /Only the System Administrator/);
      await admin.post("/api/admin/roles").send({ code: "Bad Code", name: "x" }).expect(400);

      const temp = await admin.post("/api/admin/roles").send({ code: "temp_role", name: "Temp" }).expect(201);
      await admin.delete(`/api/admin/roles/${temp.body.data.id}`).expect(200);
    });
  });

  describe("Technician List and audit log", () => {
    let admin;
    before(async () => {
      admin = (await signIn("admin@test.local")).agent;
    });

    test("add, rename, deactivate; names are unique regardless of case", async () => {
      const t = await admin.post("/api/admin/technicians").send({ displayName: "Waleed H." }).expect(201);
      await admin.post("/api/admin/technicians").send({ displayName: "  waleed h. " }).expect(409);
      await admin.patch(`/api/admin/technicians/${t.body.data.id}`).send({ displayName: "Waleed Hassan" }).expect(200);
      await admin.patch(`/api/admin/technicians/${t.body.data.id}`).send({ isActive: false }).expect(200);
      const active = await admin.get("/api/admin/technicians?active=true").expect(200);
      assert.ok(!active.body.data.some((x) => x.displayName === "Waleed Hassan"));
      const all = await admin.get("/api/admin/technicians").expect(200);
      assert.equal(all.body.data.find((x) => x.id === t.body.data.id).isActive, false);
    });

    test("the audit log lists changes with before and after, filterable by record type", async () => {
      const res = await admin.get("/api/admin/audit?entityType=technician").expect(200);
      const actions = res.body.data.items.map((i) => i.action);
      assert.ok(actions.includes("technician.created"));
      const rename = res.body.data.items.find((i) => i.action === "technician.updated" && i.before.displayName !== i.after.displayName);
      assert.equal(rename.after.displayName, "Waleed Hassan");
      assert.equal(rename.before.displayName, "Waleed H.");
      assert.equal(rename.actor.label, "Test Admin");
      assert.ok(res.body.data.items.every((i) => i.entityType === "technician"));
    });

    test("no administrator-set password or hash ever reaches the audit log", async () => {
      const { rows } = await env.pool.query("SELECT action, before_json::text AS b, after_json::text AS a, reason FROM audit_logs");
      assert.ok(rows.some((r) => r.action === "user.created"));
      assert.ok(rows.some((r) => r.action === "user.password_reset"));
      const dump = JSON.stringify(rows);
      assert.ok(!/\$2[aby]\$/.test(dump));
      assert.ok(!dump.includes(OTHER_PW));
      assert.ok(!dump.includes(RESET_PW));
    });
  });
});
