"use strict";

const { hasTestDatabase, makeConfig } = require("../helpers/testEnv");
const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const { createApp } = require("../../src/app");
const { errorHandler } = require("../../src/middleware/errorHandler");
const { createRateLimiters } = require("../../src/middleware/rateLimiters");
const AppError = require("../../src/utils/AppError");

// Sprint 0 style: a principal placed in the session is trusted (loadPrincipal: null), no database lookup.
function fakeSession(principal) {
  return (req, res, next) => {
    req.session = principal ? { principal } : {};
    next();
  };
}

const config = makeConfig();
const app = createApp(config, { loadPrincipal: null, sessionMiddleware: fakeSession(null) });

describe("health endpoints", () => {
  test("GET /api/health/live returns the standard success envelope", async () => {
    const res = await request(app).get("/api/health/live").expect(200).expect("content-type", /json/);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.status, "ok");
    assert.equal(res.body.data.service, "installations-tracking-system");
    assert.match(res.headers["x-request-id"], /^[0-9a-f-]{36}$/);
  });

  test("GET /api/health/ready reports database state without leaking details", { skip: hasTestDatabase && "covered by db.test.js" }, async () => {
    const res = await request(app).get("/api/health/ready").expect(503);
    assert.equal(res.body.success, false);
    assert.equal(res.body.data.status, "not_ready");
    assert.equal(res.body.data.database, "not_configured");
    assert.ok(!JSON.stringify(res.body).includes("postgres://"));
  });
});

describe("error handling", () => {
  test("unknown API routes return a JSON 404 envelope", async () => {
    const res = await request(app).get("/api/does-not-exist").expect(404).expect("content-type", /json/);
    assert.deepEqual(Object.keys(res.body).sort(), ["code", "message", "requestId", "success"]);
    assert.equal(res.body.code, "NOT_FOUND");
  });

  test("unknown pages return the HTML 404 page", async () => {
    const res = await request(app).get("/no-such-page").set("Accept", "text/html").expect(404);
    assert.match(res.text, /Page not found/);
  });

  test("malformed JSON is a 400, not a 500", async () => {
    const res = await request(app)
      .post("/api/auth/me")
      .set("Content-Type", "application/json")
      .send("{ not json")
      .expect(400);
    assert.equal(res.body.code, "BAD_REQUEST");
  });

  test("oversized JSON bodies are rejected with 413", async () => {
    const res = await request(app)
      .post("/api/auth/me")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ x: "a".repeat(1024 * 1024 + 10) }))
      .expect(413);
    assert.equal(res.body.code, "PAYLOAD_TOO_LARGE");
  });

  test("unexpected errors return a generic 500 without internals", async () => {
    const mini = express();
    mini.get("/boom", () => {
      throw new Error("secret internal detail: password=hunter2");
    });
    mini.get("/known", () => {
      throw AppError.conflict("Already exists", [{ field: "imei" }]);
    });
    mini.use(errorHandler);
    const res = await request(mini).get("/boom").expect(500);
    assert.equal(res.body.message, "Internal server error");
    assert.ok(!JSON.stringify(res.body).includes("hunter2"));
    const known = await request(mini).get("/known").expect(409);
    assert.equal(known.body.code, "CONFLICT");
    assert.deepEqual(known.body.errors, [{ field: "imei" }]);
  });
});

describe("security behaviour", () => {
  test("strict security headers are set", async () => {
    const res = await request(app).get("/admin/").expect(200);
    const csp = res.headers["content-security-policy"];
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.ok(!csp.includes("unsafe-inline"), "CSP must not allow inline code");
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.equal(res.headers["x-frame-options"], "DENY");
    assert.equal(res.headers["referrer-policy"], "no-referrer");
    assert.equal(res.headers["x-powered-by"], undefined);
    assert.equal(res.headers["strict-transport-security"], undefined, "no HSTS outside production");
  });

  test("CORS headers are not granted to unknown origins", async () => {
    const res = await request(app).get("/api/health/live").set("Origin", "https://evil.example").expect(200);
    assert.equal(res.headers["access-control-allow-origin"], undefined);
  });

  test("CORS allow-list is honoured when configured", async () => {
    const allowedApp = createApp(makeConfig({ CORS_ORIGIN: "http://localhost:5173" }), { loadPrincipal: null, sessionMiddleware: fakeSession(null) });
    const res = await request(allowedApp).get("/api/health/live").set("Origin", "http://localhost:5173").expect(200);
    assert.equal(res.headers["access-control-allow-origin"], "http://localhost:5173");
  });

  test("cross-site state-changing requests are blocked", async () => {
    await request(app).post("/api/auth/me").set("Sec-Fetch-Site", "cross-site").send({}).expect(403);
    const res = await request(app).post("/api/auth/me").set("Origin", "https://evil.example").send({}).expect(403);
    assert.equal(res.body.code, "CROSS_SITE_REQUEST");
  });

  test("admin APIs require authentication", async () => {
    const res = await request(app).get("/api/admin/anything").expect(401);
    assert.equal(res.body.code, "AUTH_REQUIRED");
    await request(app).get("/api/auth/me").expect(401);
  });

  test("an authenticated principal can read /api/auth/me", async () => {
    const principal = { userId: "u-1", displayName: "Local Test Admin", roles: ["system_administrator"], permissions: ["dashboard.view"] };
    const authed = createApp(config, { loadPrincipal: null, sessionMiddleware: fakeSession(principal) });
    const res = await request(authed).get("/api/auth/me").expect(200);
    assert.equal(res.body.data.displayName, "Local Test Admin");
    await request(authed).get("/api/admin/not-built-yet").expect(404);
  });

  test("technician submission surface is disabled (fail closed) by default", async () => {
    const res = await request(app).post("/api/technician/operations").send({}).expect(503);
    assert.equal(res.body.code, "TECHNICIAN_SUBMISSION_DISABLED");
  });

  test("API rate limiting returns 429 with the standard envelope", async () => {
    const limited = makeConfig({ API_RATE_LIMIT_MAX: "2" });
    const limitedApp = createApp(limited, { loadPrincipal: null, sessionMiddleware: fakeSession(null), rateLimiters: createRateLimiters(limited) });
    await request(limitedApp).get("/api/auth/me").expect(401);
    await request(limitedApp).get("/api/auth/me").expect(401);
    const res = await request(limitedApp).get("/api/auth/me").expect(429);
    assert.equal(res.body.code, "RATE_LIMITED");
    assert.ok(res.headers["ratelimit-policy"] || res.headers["ratelimit"]);
  });

  test("private storage and dotfiles are never served statically", async () => {
    await request(app).get("/storage/uploads/.gitkeep").expect(404);
    await request(app).get("/.env").expect(404);
    await request(app).get("/../package.json").expect(404);
  });
});

describe("frontend shell", () => {
  test("root redirects to the admin shell, which is served as HTML", async () => {
    await request(app).get("/").expect(302).expect("location", "/admin/");
    const res = await request(app).get("/admin/").expect(200).expect("content-type", /html/);
    assert.match(res.text, /4S-OMS : Operations &amp; Maintenance System/);
    assert.ok(!/<script>(?!<\/script>)/.test(res.text), "no inline scripts");
  });

  test("shared assets are served with correct types", async () => {
    await request(app).get("/shared/css/tokens.css").expect(200).expect("content-type", /css/);
    await request(app).get("/shared/js/shell.js").expect(200).expect("content-type", /javascript/);
  });
});
