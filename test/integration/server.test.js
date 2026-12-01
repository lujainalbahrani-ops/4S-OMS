"use strict";

require("../helpers/testEnv");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { start } = require("../../src/server");

test("server starts on loopback, serves health and shuts down gracefully", async () => {
  const instance = await start({ port: 0, host: "127.0.0.1" });
  try {
    const address = instance.server.address();
    assert.equal(address.address, "127.0.0.1");
    const res = await fetch(`http://127.0.0.1:${instance.port}/api/health/live`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.status, "ok");
  } finally {
    await instance.stop("test");
  }
  assert.equal(instance.server.listening, false);
  // Calling stop twice is safe.
  await instance.stop("again");
});
