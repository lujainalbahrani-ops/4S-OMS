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

test("Operators (confirmed 30 Nov 2026) edit department/driver, confirm FMS and return operations, but cannot manage inventory or imports", () => {
  const op = resolvePermissions([ROLES.OPERATOR]);
  for (const p of [PERMISSIONS.ASSETS_MANAGE, PERMISSIONS.FMS_CONFIRM, PERMISSIONS.OPERATIONS_RETURN, PERMISSIONS.INVENTORY_VIEW]) {
    assert.ok(op.includes(p), p);
  }
  for (const p of [PERMISSIONS.INVENTORY_MANAGE, PERMISSIONS.CONSUMPTION_IMPORT, PERMISSIONS.CANCELLATION_MANAGE]) {
    assert.ok(!op.includes(p), p);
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

test("password policy rejects short and pre-hashed values", async () => {
  await assert.rejects(hashPassword("short"), (err) => err.code === "VALIDATION_ERROR");
  const hash = await hashPassword("another-long-test-passphrase");
  await assert.rejects(hashPassword(hash), (err) => err.code === "VALIDATION_ERROR" && /pre-hashed/.test(err.details[0].message));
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
