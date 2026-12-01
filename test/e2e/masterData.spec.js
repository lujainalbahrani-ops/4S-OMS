"use strict";

const { test, expect } = require("@playwright/test");

/** Sprint 1 master-data screens: load cleanly, show their empty / setup states and the department list works. */
const EMAIL = process.env.E2E_ADMIN_EMAIL;
const PASSWORD = process.env.E2E_ADMIN_PASSWORD;

function collectProblems(page) {
  const problems = [];
  page.on("pageerror", (err) => problems.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    if (/Failed to load resource: the server responded with a status of (401|503)/.test(msg.text())) return;
    problems.push(`console: ${msg.text()}`);
  });
  return problems;
}

async function signIn(page) {
  await page.goto("/admin/login.html");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin\/$/);
}

test.beforeEach(() => {
  test.skip(process.env.E2E_NO_DB === "1" || !PASSWORD, "needs the local test database");
});

test("Assets, Employees and Google Sheets Sync open from the navigation without errors", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);

  await page.locator("a.nav__item", { hasText: "Assets" }).click();
  await expect(page).toHaveURL(/\/admin\/assets\.html$/);
  await expect(page.getByRole("heading", { name: "Assets", exact: true })).toBeVisible();
  await expect(page.locator("[data-count]")).toContainText("assets");

  await page.locator("a.nav__item", { hasText: "Employees" }).click();
  await expect(page.getByRole("heading", { name: "Employees", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import BQ EMP file" })).toBeVisible();

  await page.locator("a.nav__item", { hasText: "Google Sheets Sync" }).click();
  await expect(page.getByRole("heading", { name: "Google Sheets Sync" })).toBeVisible();
  await expect(page.locator("[data-setup]")).toContainText("Authorised redirect URI");
  expect(problems).toEqual([]);
});

test("a department / project can be added", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  const name = "E2E Project " + Date.now().toString(36);
  await page.goto("/admin/departments.html");
  await expect(page.locator('[data-department-row="4S"]')).toBeVisible();
  await page.getByRole("button", { name: "Add department / project" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(`[data-department-row="${name}"]`)).toBeVisible();
  expect(problems).toEqual([]);
});
