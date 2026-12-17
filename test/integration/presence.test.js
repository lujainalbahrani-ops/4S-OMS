"use strict";

const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");
const { ROLES } = require("../../src/auth/permissions");
const presence = require("../../src/services/presence.service");

/**
 * Session started / Session ended (17 Dec 2026): a session is the platform open in a
 * browser tab, not a sign-in. Same tab across pages = one session; closing the tab or
 * going silent ends it.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

describe("Audit Log - platform sessions", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  let admin;
  let operator;

  async function signIn(email) {
    const agent = request.agent(app);
    await agent.post("/api/auth/login").send({ email, password: PW }).expect(200);
    return agent;
  }
  const entries = async (action) => (await env.pool.query("SELECT actor_label, entity_id, entity_label, reason, after_json FROM audit_logs WHERE action = $1 ORDER BY created_at, id", [action])).rows;
  const signal = (agent, body) => agent.post("/api/admin/presence").set("User-Agent", CHROME).send(body).expect(200).then((r) => r.body.data);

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

  test("signing in is not a session; a tab opening the platform is, and pages of the same tab continue it", async () => {
    assert.equal((await entries("session.started")).length, 0, "sign-in alone starts no session");

    const tab = await signal(operator, { page: "/admin/sims.html" });
    assert.equal(tab.started, true);
    const next = await signal(operator, { sessionId: tab.sessionId, page: "/admin/devices.html" });
    assert.deepEqual(next, { sessionId: tab.sessionId, started: false });

    const started = await entries("session.started");
    assert.equal(started.length, 1);
    assert.deepEqual([started[0].actor_label, started[0].entity_label, started[0].entity_id], ["Test Operator", "operator@test.local", tab.sessionId]);
    assert.deepEqual([started[0].after_json.page, started[0].after_json.browser], ["/admin/sims.html", "Chrome on Windows"]);

    // A second tab is a second session; another user's session id is never continued.
    const second = await signal(operator, {});
    assert.notEqual(second.sessionId, tab.sessionId);
    const stolen = await signal(admin, { sessionId: tab.sessionId, page: "/admin/" });
    assert.equal(stolen.started, true);
    assert.notEqual(stolen.sessionId, tab.sessionId);
    assert.equal((await entries("session.started")).length, 3);
  });

  test("a closed tab ends its session after a short grace; a silent one after a few minutes", async () => {
    const closing = await signal(admin, { page: "/admin/audit.html" });
    const silent = await signal(admin, { page: "/admin/" });
    // Last signals a little while ago (the tab has been open a few minutes).
    await env.pool.query("UPDATE platform_sessions SET started_at = now() - interval '45 minutes', last_seen_at = now() - interval '1 minute' WHERE id = $1", [closing.sessionId]);
    await admin.post("/api/admin/presence/leave").send({ sessionId: closing.sessionId }).expect(204);

    // Still within the grace: the next page of the same tab may yet come.
    await presence.endStale();
    assert.equal((await entries("session.ended")).filter((e) => e.entity_id === closing.sessionId).length, 0);

    await env.pool.query("UPDATE platform_sessions SET leaving_at = now() - interval '1 minute' WHERE id = $1", [closing.sessionId]);
    await env.pool.query("UPDATE platform_sessions SET last_seen_at = now() - interval '10 minutes' WHERE id = $1", [silent.sessionId]);
    // Reading the Audit Log ends the stale sessions first.
    const page = await admin.get("/api/admin/audit?entityType=session").expect(200);
    const ended = await entries("session.ended");
    const byId = Object.fromEntries(ended.map((e) => [e.entity_id, e]));
    assert.match(byId[closing.sessionId].reason, /^Tab closed/);
    assert.equal(byId[closing.sessionId].after_json.duration, "44 min");
    assert.match(byId[silent.sessionId].reason, /^No signal from the tab/);
    assert.ok(page.body.data.items.some((i) => i.action === "session.ended" && i.entityId === closing.sessionId));

    // The tab comes back after its session ended (e.g. the computer woke up): a new session.
    const back = await signal(admin, { sessionId: silent.sessionId, page: "/admin/" });
    assert.equal(back.started, true);
    assert.notEqual(back.sessionId, silent.sessionId);
  });

  test("the next page of the tab cancels the closing; a late closing notice is ignored", async () => {
    const tab = await signal(admin, { page: "/admin/sims.html" });
    await env.pool.query("UPDATE platform_sessions SET last_seen_at = now() - interval '1 minute' WHERE id = $1", [tab.sessionId]);
    await admin.post("/api/admin/presence/leave").send({ sessionId: tab.sessionId }).expect(204);
    await signal(admin, { sessionId: tab.sessionId, page: "/admin/devices.html" });
    await admin.post("/api/admin/presence/leave").send({ sessionId: tab.sessionId }).expect(204); // arrives after the next page signalled
    const row = (await env.pool.query("SELECT leaving_at, ended_at FROM platform_sessions WHERE id = $1", [tab.sessionId])).rows[0];
    assert.deepEqual([row.leaving_at, row.ended_at], [null, null]);
  });

  test("signed-out browsers cannot send signals", async () => {
    await request(app).post("/api/admin/presence").send({}).expect(401);
  });
});
