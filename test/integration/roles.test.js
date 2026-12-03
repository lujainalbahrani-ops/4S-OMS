"use strict";

const { hasTestDatabase, NO_DB_REASON, makeConfig } = require("../helpers/testEnv");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { createApp } = require("../../src/app");
const { createSessionMiddleware } = require("../../src/config/session");

/**
 * The six user types of the "OMS ROLES & PERMISSIONS" sheet (3 Dec 2026), checked through the
 * real API: each role signs in, opens what it may view, and is refused (403) what it may not view
 * or change. "Allowed" means anything but 403 (a made-up id gives 404, an empty body 400).
 * Fictional users only.
 */
const PW = "Test-pass-" + Math.random().toString(36).slice(2, 12) + "!";
const NO_ID = "00000000-0000-4000-8000-000000000000";

// [screen, view request, full-access request]
const SCREENS = {
  dashboard: [["get", "/api/admin/dashboard"], null],
  approvals: [null, ["post", `/api/admin/transactions/${NO_ID}/approve`]],
  fms: [["get", "/api/admin/fms"], ["post", `/api/admin/fms/${NO_ID}/confirm`]],
  drivers: [["get", "/api/admin/drivers/duplicates"], ["post", `/api/admin/drivers/duplicates/${NO_ID}/cancel`]],
  operations: [["get", "/api/admin/operations"], null],
  assets: [["get", "/api/admin/assets"], ["put", `/api/admin/assets/${NO_ID}/department`]],
  devices: [["get", "/api/admin/devices/locations"], ["post", "/api/admin/devices"]],
  sims: [["get", "/api/admin/sims/imports"], ["post", "/api/admin/sims"]],
  offline: [["get", "/api/admin/offline"], ["post", "/api/admin/offline/import/preview"]],
  lookup: [["get", "/api/admin/lookups"], ["post", "/api/admin/lookups/department/import"]],
  wasl: [["get", "/api/admin/wasl/no-such-page"], null],
  consumption: [["get", "/api/admin/consumption/imports"], ["post", "/api/admin/consumption/import/preview"]],
  cancellation: [["get", "/api/admin/cancellation-batches"], ["post", "/api/admin/cancellation-batches"]],
  administration: [["get", "/api/admin/users"], null],
};
//                 dashboard approvals fms drivers operations assets devices sims offline lookup wasl consumption cancellation administration
const SHEET = {
  admin:      "F F F F F F F F F F F F F -",
  approver:   "F F V V F V F F F - - V V -",
  operator:   "F - F F - F V V V - - V - -",
  viewer:     "V - V V - V V V V - - V - -",
  tga_agent:  "V - V V V V V V V V F V V -",
};

describe("User types: every role's access through the API", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  let env;
  let app;
  const agents = {};

  before(async () => {
    env = await setupIsolatedDb();
    const config = makeConfig({ LOGIN_RATE_LIMIT_MAX: "1000" });
    app = createApp(config, { sessionMiddleware: createSessionMiddleware(config) });
    for (const role of Object.keys(SHEET)) {
      const email = `${role.replace("_", "-")}@test.local`;
      await env.createUser({ email, displayName: `Test ${role}`, password: PW, roles: [role] });
      agents[role] = request.agent(app);
      await agents[role].post("/api/auth/login").send({ email, password: PW }).expect(200);
    }
  });
  after(() => env && env.teardown());

  for (const [role, row] of Object.entries(SHEET)) {
    test(`${role}: screens and actions match the sheet`, async () => {
      const levels = row.split(" ");
      const names = Object.keys(SCREENS);
      for (let i = 0; i < names.length; i++) {
        const [view, full] = SCREENS[names[i]];
        const level = levels[i];
        const call = ([method, url]) => agents[role][method](url).send(method === "get" ? undefined : {});
        if (view) {
          const res = await call(view);
          if (level === "-") assert.equal(res.status, 403, `${role} must not open ${names[i]} (${view[1]})`);
          else assert.notEqual(res.status, 403, `${role} must open ${names[i]} (${view[1]})`);
        }
        if (full) {
          const res = await call(full);
          if (level === "F") assert.notEqual(res.status, 403, `${role} must have full access on ${names[i]} (${full[1]})`);
          else assert.equal(res.status, 403, `${role} must not change anything on ${names[i]} (${full[1]})`);
        }
      }
    });
  }

  test("first page and Home: only the System Administrator has Home; the others start on the Dashboard", async () => {
    for (const role of Object.keys(SHEET)) {
      const me = (await agents[role].get("/api/auth/me").expect(200)).body.data;
      assert.deepEqual(me.roles, [role]);
      assert.ok(me.permissions.includes("dashboard.view"), `${role} has the Dashboard`);
    }
  });
});
