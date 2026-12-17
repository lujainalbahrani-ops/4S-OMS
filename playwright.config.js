"use strict";

const { defineConfig, devices } = require("@playwright/test");

/**
 * Browser tests run against a local server on loopback only.
 * PW_CHANNEL=msedge uses the installed Microsoft Edge instead of the bundled
 * Chromium (useful on locked-down Windows workstations).
 */
const PORT = Number(process.env.E2E_PORT || 3199);
const channel = process.env.PW_CHANNEL || undefined;

module.exports = defineConfig({
  testDir: "test/e2e",
  globalSetup: "./test/e2e/global-setup.js",
  timeout: 30_000,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  // The admin application is used on computers only (confirmed 1 Dec 2026); only the
  // technician app is used on phones. Admin tests run on desktop; technician tests
  // (technician*.spec.js, Sprint 3) run on a phone.
  projects: [
    { name: "desktop", testIgnore: /technician.*\.spec\.js$/, use: { ...devices["Desktop Chrome"], channel } },
    { name: "mobile", testMatch: /technician.*\.spec\.js$/, use: { ...devices["Pixel 7"], channel } },
  ],
  webServer: {
    command: "node server.js",
    url: `http://127.0.0.1:${PORT}/api/health/live`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      NODE_ENV: "test",
      HOST: "127.0.0.1",
      PORT: String(PORT),
      LOG_LEVEL: "warn",
      // The technician form (mobile project) needs submissions switched on.
      TECHNICIAN_SUBMISSION_ENABLED: "true",
      // The suite signs in more than the live limit (20 per 15 minutes, successful ones
      // included) allows from one address; as in the integration tests, the limit is
      // raised for this test server only. The live setting is unchanged.
      LOGIN_RATE_LIMIT_MAX: "1000",
    },
  },
});
