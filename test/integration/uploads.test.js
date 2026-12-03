"use strict";

const { makeConfig, hasTestDatabase, NO_DB_REASON } = require("../helpers/testEnv");
const { setupIsolatedDb } = require("../helpers/isolatedDb");
const { test, describe, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const request = require("supertest");
const { createUploadMiddleware } = require("../../src/middleware/uploads");
const { errorHandler } = require("../../src/middleware/errorHandler");
const { ensureUploadDirectories } = require("../../src/utils/uploadStorage");
const fixtures = require("../helpers/fixtures");

let root;
let app;
let env;

/** What the uploads left behind: files kept in the database and temp files on disk. */
async function snapshot() {
  const n = (await env.pool.query("SELECT count(*)::int AS n FROM stored_files")).rows[0].n;
  return { stored: n, tmp: await fs.readdir(path.join(root, "tmp")) };
}

before(async () => {
  if (!hasTestDatabase) return;
  env = await setupIsolatedDb();
  root = await fs.mkdtemp(path.join(os.tmpdir(), "its-uploads-"));
  const config = makeConfig({ UPLOADS_ROOT: root, UPLOAD_MAX_FILE_MB: "1", UPLOAD_MAX_FILES_PER_REQUEST: "3" });
  await ensureUploadDirectories(config.uploads.root);
  app = express();
  app.post("/upload", createUploadMiddleware(config, { category: "operations", fieldName: "photos" }), (req, res) => {
    res.json({ success: true, data: { fields: req.body, files: req.uploadedFiles } });
  });
  app.use(errorHandler);
});

after(async () => {
  if (env) await env.teardown();
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe("multipart upload foundation", { skip: !hasTestDatabase && NO_DB_REASON }, () => {
  test("streams valid images, checks them and keeps them in the database with metadata and checksum", async () => {
    const png = fixtures.png();
    const res = await request(app)
      .post("/upload")
      .field("note", "front view")
      .attach("photos", png, { filename: "../../front.png", contentType: "image/png" })
      .attach("photos", fixtures.jpeg(), { filename: "side.jpg", contentType: "image/jpeg" })
      .expect(200);

    const [first, second] = res.body.data.files;
    assert.equal(res.body.data.fields.note, "front view");
    assert.equal(first.originalName, "front.png");
    assert.equal(first.mimeType, "image/png");
    assert.equal(first.sizeBytes, png.length);
    assert.equal(first.sha256, crypto.createHash("sha256").update(png).digest("hex"));
    assert.match(first.storageKey, /^operations\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.png$/);
    assert.equal(second.mimeType, "image/jpeg");

    const row = (await env.pool.query("SELECT content, mime_type, size_bytes, sha256 FROM stored_files WHERE storage_key = $1", [first.storageKey])).rows[0];
    assert.ok(row.content.equals(png));
    assert.deepEqual([row.mime_type, row.size_bytes, row.sha256], ["image/png", png.length, first.sha256]);
    assert.deepEqual(await fs.readdir(path.join(root, "tmp")), [], "no temp files left behind");
  });

  test("rejects files whose content is not an allowed type, whatever the name says", async () => {
    const before = await snapshot();
    const res = await request(app)
      .post("/upload")
      .attach("photos", fixtures.textPretendingToBeImage(), { filename: "photo.jpg", contentType: "image/jpeg" })
      .expect(415);
    assert.equal(res.body.code, "UNSUPPORTED_FILE_TYPE");
    assert.deepEqual(await snapshot(), before, "rejected file must be removed");
  });

  test("rejects oversized files and cleans up every file from the request", async () => {
    const before = await snapshot();
    const big = Buffer.concat([fixtures.png(), Buffer.alloc(1024 * 1024 + 100)]);
    const res = await request(app)
      .post("/upload")
      .attach("photos", fixtures.png(), "ok.png")
      .attach("photos", big, "big.png")
      .expect(413);
    assert.equal(res.body.code, "FILE_TOO_LARGE");
    assert.deepEqual(await snapshot(), before, "every file of the refused request is removed, including the one already stored");
  });

  test("enforces the maximum number of files per request", async () => {
    const req = request(app).post("/upload");
    for (let i = 0; i < 4; i++) req.attach("photos", fixtures.png(), `p${i}.png`);
    const res = await req.expect(413);
    assert.equal(res.body.code, "TOO_MANY_FILES");
  });

  test("rejects non-multipart requests, empty uploads and unexpected fields", async () => {
    await request(app).post("/upload").send({ a: 1 }).expect(415);
    await request(app).post("/upload").field("note", "no files").expect(400);
    await request(app).post("/upload").attach("other", fixtures.png(), "x.png").expect(400);
  });
});
