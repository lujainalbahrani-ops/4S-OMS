#!/usr/bin/env node
"use strict";

/**
 * Cross-version test launcher for the Node.js built-in test runner.
 * Collects *.test.js files from the given directories and runs them
 * sequentially (database tests share one disposable test database).
 *   node scripts/run-tests.js test/unit test/integration
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function collect(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collect(full));
    else if (entry.name.endsWith(".test.js")) out.push(full);
  }
  return out;
}

const dirs = process.argv.slice(2);
const files = dirs.flatMap((d) => collect(path.resolve(d))).sort();
if (!files.length) {
  console.error(`No test files found in: ${dirs.join(", ")}`);
  process.exit(1);
}

const result = spawnSync(process.execPath, ["--test", "--test-concurrency=1", ...files], {
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "test" },
});
process.exit(result.status ?? 1);
