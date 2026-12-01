"use strict";

require("../helpers/testEnv");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { detectFileType } = require("../../src/utils/fileSignatures");
const { resolveContainedPath, sanitizeOriginalName, buildStorageKey } = require("../../src/utils/uploadStorage");
const fixtures = require("../helpers/fixtures");

test("detectFileType recognises real signatures and ignores names/extensions", () => {
  assert.equal(detectFileType(fixtures.png()).mime, "image/png");
  assert.equal(detectFileType(fixtures.jpeg()).mime, "image/jpeg");
  assert.equal(detectFileType(fixtures.webp()).mime, "image/webp");
  assert.equal(detectFileType(Buffer.from("%PDF-1.7\n")).mime, "application/pdf");
  assert.equal(detectFileType(Buffer.from("<script>alert(1)</script>")), null);
  assert.equal(detectFileType(Buffer.alloc(0)), null);
  assert.equal(detectFileType("not a buffer"), null);
});

test("resolveContainedPath refuses traversal and absolute keys", () => {
  const root = path.resolve("/srv/its/uploads");
  assert.equal(resolveContainedPath(root, "operations/2026/11/a.jpg"), path.join(root, "operations", "2026", "11", "a.jpg"));
  for (const bad of ["../etc/passwd", "operations/../../x", "/etc/passwd", "C:\\Windows\\x", "a\\..\\b", "a//b", "a/./b", "", "a\0b", null]) {
    assert.throws(() => resolveContainedPath(root, bad), /Invalid storage key/, String(bad));
  }
});

test("sanitizeOriginalName strips paths and control characters", () => {
  assert.equal(sanitizeOriginalName("../../evil.jpg"), "evil.jpg");
  assert.equal(sanitizeOriginalName("C:\\Users\\x\\photo 1.png"), "photo 1.png");
  assert.equal(sanitizeOriginalName("a\u0000b<c>.jpg"), "abc.jpg");
  assert.equal(sanitizeOriginalName(""), "file");
  assert.equal(sanitizeOriginalName("x".repeat(500)).length, 200);
});

test("buildStorageKey produces a random, dated, extension-safe key", () => {
  const key = buildStorageKey("operations", ".png", new Date(Date.UTC(2026, 10, 26)));
  assert.match(key, /^operations\/2026\/11\/[0-9a-f-]{36}\.png$/);
  assert.notEqual(key, buildStorageKey("operations", ".png", new Date(Date.UTC(2026, 10, 26))));
  assert.throws(() => buildStorageKey("../x", ".png"), /Invalid upload category/);
});
