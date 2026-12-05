"use strict";

require("../helpers/testEnv");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ROLES, PERMISSIONS, ALL_PERMISSIONS, resolvePermissions } = require("../../src/auth/permissions");
const { hashPassword, verifyPassword } = require("../../src/auth/password");
const { redact } = require("../../src/utils/logger");

test("System Administrator has every permission", () => {
  assert.deepEqual(resolvePermissions([ROLES.SYSTEM_ADMINISTRATOR]), [...ALL_PERMISSIONS].sort());
});

test("Operator defaults exclude approval, integrations, user management and transaction edits", () => {
  const op = resolvePermissions([ROLES.OPERATOR]);
  for (const p of [PERMISSIONS.OPERATIONS_APPROVE, PERMISSIONS.INTEGRATIONS_MANAGE, PERMISSIONS.USERS_MANAGE, PERMISSIONS.OPERATIONS_EDIT]) {
    assert.ok(!op.includes(p), p);
  }
});

test("Operators (sheet 3 Dec 2026) edit department/driver, confirm FMS and return operations; view devices, SIMs, offline and consumption", () => {
  const op = resolvePermissions([ROLES.OPERATOR]);
  for (const p of [PERMISSIONS.ASSETS_MANAGE, PERMISSIONS.FMS_CONFIRM, PERMISSIONS.OPERATIONS_RETURN, PERMISSIONS.DEVICES_VIEW, PERMISSIONS.SIMS_VIEW, PERMISSIONS.OFFLINE_VIEW, PERMISSIONS.CONSUMPTION_VIEW]) {
    assert.ok(op.includes(p), p);
  }
  for (const p of [PERMISSIONS.DEVICES_MANAGE, PERMISSIONS.SIMS_MANAGE, PERMISSIONS.OFFLINE_MANAGE, PERMISSIONS.CONSUMPTION_IMPORT, PERMISSIONS.CANCELLATION_VIEW, PERMISSIONS.OPERATIONS_VIEW, PERMISSIONS.WASL_MANAGE, PERMISSIONS.LOOKUP_VIEW]) {
    assert.ok(!op.includes(p), p);
  }
});

// The "OMS ROLES & PERMISSIONS" sheet (3 Dec 2026): F = Full Access, V = View Only, - = No access.
const SHEET = {
  //               Dash Appr FMS  Drv  Ops  Ast  Dev  SIM  Off  Look WASL Cons Canc
  admin:          "F    F    F    F    F    F    F    F    F    F    F    F    F",
  approver:       "F    F    V    V    F    V    F    F    F    -    -    V    V",
  operator:       "F    -    F    F    -    F    V    V    V    -    -    V    -",
  viewer:         "V    -    V    V    -    V    V    V    V    -    -    V    -",
  tga_agent:      "V    -    V    V    V    V    V    V    V    V    F    V    V",
};
// Per screen: [view permission, full-access permission] (Dashboard and Operations have nothing to edit).
const SCREENS = [
  ["dashboard.view", "dashboard.view"], ["operations.approve", "operations.approve"], ["fms.view", "fms.confirm"],
  ["assets.view", "assets.manage"], ["operations.view", "operations.view"], ["assets.view", "assets.manage"],
  ["devices.view", "devices.manage"], ["sims.view", "sims.manage"], ["offline.view", "offline.manage"],
  ["lookup.view", "lookup.run"], ["wasl.manage", "wasl.manage"], ["consumption.view", "consumption.import"],
  ["cancellation.view", "cancellation.manage"],
];
test("every role gets exactly the access of the roles sheet, screen by screen", () => {
  for (const [role, row] of Object.entries(SHEET)) {
    const perms = resolvePermissions([role]);
    row.split(/\s+/).forEach((level, i) => {
      const [view, full] = SCREENS[i];
      if (level === "-") assert.ok(!perms.includes(view) && !perms.includes(full), `${role} must not have ${view} / ${full}`);
      if (level === "V") assert.ok(perms.includes(view) && (view === full || !perms.includes(full)), `${role}: view only on ${view}`);
      if (level === "F") assert.ok(perms.includes(view) && perms.includes(full), `${role}: full access ${full}`);
    });
  }
  // Return to Approval lives on FMS Updates: whoever confirms FMS updates there may return (Admin, Operator).
  assert.ok(resolvePermissions(["operator"]).includes("operations.return") && !resolvePermissions(["approver"]).includes("operations.return"));
  // Nobody but the System Administrator has anything from the Administration section.
  for (const role of Object.keys(SHEET)) for (const p of ["users.manage", "technicians.manage", "audit.view", "employees.view", "employees.personal", "settings.manage", "integrations.manage", "legacy.import", "operations.edit"]) {
    assert.ok(!resolvePermissions([role]).includes(p), `${role} must not have ${p}`);
  }
});

test("Operator approval can be explicitly granted, System-Administrator-only permissions cannot", () => {
  const granted = resolvePermissions([ROLES.OPERATOR], [PERMISSIONS.OPERATIONS_APPROVE, PERMISSIONS.INTEGRATIONS_MANAGE, "made.up"]);
  assert.ok(granted.includes(PERMISSIONS.OPERATIONS_APPROVE));
  assert.ok(!granted.includes(PERMISSIONS.INTEGRATIONS_MANAGE));
  assert.ok(!granted.includes("made.up"));
});

test("there is no technician role: technicians are not authenticated users", () => {
  assert.ok(!Object.values(ROLES).includes("technician"));
  assert.deepEqual(resolvePermissions(["technician"]), []);
});

test("passwords are hashed with bcrypt cost 12 and verified", async () => {
  const hash = await hashPassword("a-long-local-test-passphrase");
  assert.match(hash, /^\$2[aby]\$12\$/);
  assert.equal(await verifyPassword("a-long-local-test-passphrase", hash), true);
  assert.equal(await verifyPassword("wrong-passphrase-value", hash), false);
  assert.equal(await verifyPassword("anything", "not-a-hash"), false);
});

test("no password rules: any non-empty password is accepted, an empty one is refused", async () => {
  await assert.rejects(hashPassword(""), (err) => err.code === "VALIDATION_ERROR");
  await assert.rejects(hashPassword(undefined), (err) => err.code === "VALIDATION_ERROR");
  assert.equal(await verifyPassword("1", await hashPassword("1")), true);
  assert.equal(await verifyPassword("abc", await hashPassword("abc")), true);
});

test("logger redacts secrets recursively", () => {
  const out = redact({ user: "a", password: "p", nested: { sessionSecret: "s", apiKey: "k", ok: 1 }, list: [{ token: "t" }] });
  assert.equal(out.password, "[REDACTED]");
  assert.equal(out.nested.sessionSecret, "[REDACTED]");
  assert.equal(out.nested.apiKey, "[REDACTED]");
  assert.equal(out.nested.ok, 1);
  assert.equal(out.list[0].token, "[REDACTED]");
  assert.equal(out.user, "a");
});
