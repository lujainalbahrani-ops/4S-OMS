"use strict";

const { test, expect } = require("@playwright/test");

function collectProblems(page) {
  const problems = [];
  page.on("pageerror", (err) => problems.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    // Expected in Sprint 0: /api/auth/me is 401 (no login yet) and readiness may be 503 without a database.
    if (/Failed to load resource: the server responded with a status of (401|503)/.test(text)) return;
    problems.push(`console: ${text}`);
  });
  return problems;
}

test("admin shell loads with navigation, status card and no script/CSP errors", async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/admin\/$/);
  await expect(page).toHaveTitle(/Installations Tracking/);
  await expect(page.getByRole("heading", { level: 1, name: "Installations Tracking System" })).toBeVisible();

  // Live API check rendered by home.js (proves external scripts run under the strict CSP).
  await expect(page.locator('[data-status="api"]')).toHaveText("Connected");
  await expect(page.locator('[data-status="database"]')).not.toHaveText("Checking…");
  await expect(page.locator("[data-user]")).toHaveText("Not signed in");

  expect(problems).toEqual([]);
});

test("planned modules are shown as unavailable placeholders", async ({ page, isMobile }) => {
  await page.goto("/admin/");
  if (isMobile) await page.getByRole("button", { name: "Open navigation" }).click();
  const nav = page.getByRole("navigation", { name: "Main navigation" }).or(page.locator("[data-nav]"));
  await expect(nav.getByText("Home")).toBeVisible();
  const approvals = page.locator(".nav__item", { hasText: "Approvals" });
  await expect(approvals).toHaveAttribute("aria-disabled", "true");
});

test("mobile layout uses an off-canvas menu", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile-only behaviour");
  await page.goto("/admin/");
  const shell = page.locator(".shell");
  await expect(shell).toHaveAttribute("data-nav-open", "false");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(shell).toHaveAttribute("data-nav-open", "true");
  await page.keyboard.press("Escape");
  await expect(shell).toHaveAttribute("data-nav-open", "false");
});

test("unknown pages show the 404 page", async ({ page }) => {
  const response = await page.goto("/admin/not-a-page");
  expect(response.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});
