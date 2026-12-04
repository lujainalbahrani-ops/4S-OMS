"use strict";

const { test, expect } = require("@playwright/test");
const { buildXlsxSheets } = require("../helpers/xlsx");

const EMAIL = process.env.E2E_ADMIN_EMAIL;
const PASSWORD = process.env.E2E_ADMIN_PASSWORD;

function collectProblems(page) {
  const problems = [];
  page.on("pageerror", (err) => problems.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    // Expected: /api/auth/me is 401 before sign-in; a wrong password is a 401 too.
    if (/Failed to load resource: the server responded with a status of (401|503)/.test(text)) return;
    problems.push(`console: ${text}`);
  });
  return problems;
}

async function signIn(page) {
  await page.goto("/admin/login.html");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin\/$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
}

test.beforeEach(() => {
  test.skip(process.env.E2E_NO_DB === "1" || !PASSWORD, "needs the local test database");
});

test("signed-out visitors are sent to the sign-in page, without script or CSP errors", async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/admin\/login\.html\?next=%2Fadmin%2F$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("Home is for System Administrators only: an Operator starts on the Dashboard", async ({ page, browser }) => {
  await signIn(page); // the administrator lands on Home, with System status
  await expect(page.locator("[data-system-status]")).toBeVisible();
  // The administrator adds the Operator in Users & Roles and chooses the password.
  const email = `e2e-operator-${Date.now()}@test.local`;
  let password = "E2e-operator-pass-" + Date.now() + "!";
  await page.goto("/admin/users.html");
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", "");
  await page.locator("[data-add]").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByLabel("Name").fill("E2E Operator");
  await dialog.getByLabel(/^Password/).fill(password);
  await dialog.getByLabel("Repeat password").fill(password + "x");
  await dialog.getByRole("checkbox", { name: /^Operator/ }).check();
  await dialog.getByRole("button", { name: "Create user" }).click();
  await expect(dialog.getByRole("alert")).toContainText("do not match");
  await dialog.getByLabel("Repeat password").fill(password);
  await dialog.getByRole("button", { name: "Create user" }).click();
  await expect(page.locator(`[data-user-row="${email}"]`)).toBeVisible();
  await expect(page.locator(`[data-user-row="${email}"]`)).not.toContainText("Must change password");
  // Reset password: the administrator types the new one too.
  const first = password;
  password = "E2e-reset-pass-" + Date.now() + "!";
  await page.locator(`[data-user-row="${email}"]`).getByRole("button", { name: "Reset password" }).click();
  const reset = page.getByRole("dialog");
  await reset.getByLabel(/^New password/).fill(password);
  await reset.getByLabel("Repeat password").fill(password);
  await reset.getByRole("button", { name: "Set password" }).click();
  await expect(reset).toBeHidden();

  const ctx = await browser.newContext();
  expect((await ctx.request.post("/api/auth/login", { data: { email, password: first } })).status()).toBe(401); // the old password no longer works
  const op = await ctx.newPage();
  // Sign-in with the administrator's password goes straight to the Dashboard, with no change step.
  await op.goto("/admin/login.html");
  await op.getByLabel("Email").fill(email);
  await op.getByLabel("Password", { exact: true }).fill(password);
  await op.getByRole("button", { name: "Sign in" }).click();
  await expect(op).toHaveURL(/\/admin\/dashboard\.html$/);
  await expect(op.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(op.locator('[data-nav-id="home"]')).toHaveCount(0);
  // Opening Home directly also leads to the Dashboard.
  await op.goto("/admin/");
  await expect(op).toHaveURL(/\/admin\/dashboard\.html$/);
  await expect(op.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await ctx.close();
});

test("a wrong password shows a generic message", async ({ page }) => {
  await page.goto("/admin/login.html");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill("definitely-not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("[data-login-error]")).toContainText("Sign-in failed");
});

test("after sign-in the shell shows status, the user and only permitted modules", async ({ page, isMobile }) => {
  const problems = collectProblems(page);
  await signIn(page);
  await expect(page.locator("[data-greeting]")).toContainText("E2E");
  await expect(page.locator('[data-status="api"]')).toHaveText("Connected");
  await expect(page.locator('[data-status="database"]')).toHaveText("Connected");
  await expect(page.locator('[data-module="users"]')).toBeVisible();
  // The environment label comes from the server (this test server runs as "test"; the published app shows Live).
  if (!isMobile) await expect(page.locator("[data-env]")).toHaveText("Test");
  await expect(page.locator("[data-env-footer]")).toHaveText("Test");
  await expect(page.locator("[data-env-footer]")).toHaveAttribute("data-env-footer", "local");
  if (isMobile) await page.getByRole("button", { name: "Open navigation" }).click();
  else await page.locator("[data-user-menu]").click();
  // Wide window: sign-out in the user menu. Narrow window: inside the slide-out menu.
  await expect(page.locator("[data-sign-out]:visible")).toHaveCount(1);
  await expect(page.locator("a.nav__item", { hasText: "Users & Roles" })).toBeVisible();
  // Every module of Sprints 1–6 is open (Offline GPS and AI Lookup in Sprint 6 part 2).
  await expect(page.locator("a.nav__item", { hasText: "Offline GPS" })).toBeVisible();
  await expect(page.locator("a.nav__item", { hasText: "AI Lookup" })).toBeVisible();
  await expect(page.locator("a.nav__item", { hasText: "Dashboard" })).toBeVisible();
  await expect(page.locator("[data-bell]")).toBeVisible();
  await expect(page.locator("a.nav__item", { hasText: "SIM Consumption" })).toBeVisible();
  await expect(page.locator("a.nav__item", { hasText: "Approvals" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("Users & Roles, Technician List and Audit Log work end to end", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);

  await page.goto("/admin/users.html");
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.locator(`[data-user-row="${EMAIL}"]`)).toBeVisible();
  await page.getByRole("tab", { name: "Roles (user types)" }).click();
  await expect(page.locator('[data-role-row="operator"]')).toBeVisible();

  const name = "E2E Tech " + Date.now().toString(36);
  await page.goto("/admin/technicians.html");
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await page.getByRole("button", { name: "Add technician" }).click();
  await page.getByLabel("Name as shown in the technician form").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(`[data-technician-row="${name}"]`)).toBeVisible();

  await page.goto("/admin/audit.html");
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  // Desktop and mobile runs add technicians at the same time: look for this run's entry.
  await expect(page.locator('[data-audit-row="technician.created"]', { hasText: name })).toBeVisible();
  expect(problems).toEqual([]);
});

test("signing out returns to the sign-in page", async ({ page, isMobile }) => {
  await signIn(page);
  if (isMobile) await page.getByRole("button", { name: "Open navigation" }).click();
  else await page.locator("[data-user-menu]").click();
  await page.locator("[data-sign-out]:visible").click();
  await expect(page).toHaveURL(/\/admin\/login\.html/);
  await page.goto("/admin/users.html");
  await expect(page).toHaveURL(/\/admin\/login\.html\?next=/);
});

test("unknown pages show the 404 page", async ({ page }) => {
  const response = await page.goto("/admin/not-a-page");
  expect(response.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
});

test("Sprint 8: Legacy Data checks a workbook without importing; no legacy card while there is nothing", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  await page.locator("a.nav__item", { hasText: "Legacy Data" }).click();
  await expect(page).toHaveURL(/\/admin\/legacy\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page).toHaveTitle(/Legacy Data · 4S-OMS/);
  await expect(page.locator("[data-check]")).toBeDisabled();
  const n = null;
  const wb = buildXlsxSheets([
    { name: "CANCELLED SIMs", rows: [["GPS SIM"], ["#", "SIM Card", "SIM No", "SIM Type"], [1, "8996601100000000911", n, "Public"], [2, "12345", n, "Public"]] },
    { name: "SIM Data Consumption", rows: [[n, "Usage till 14-Nov-2026"], [n, "ICCID", "Package", "Sum of Total Volume Data (MB)"], [n, "8996601100000000911", "10 MB", 1]] },
  ]);
  await page.locator("[data-file]").setInputFiles({ name: "Legacy (e2e).xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: wb });
  await page.locator("[data-check]").click();
  await expect(page.locator('[data-legacy-section="cancelled_sims"]')).toContainText("To add (GPS 1 · Dashcam 0)");
  await expect(page.locator('[data-legacy-section="installation_dates"]')).toContainText("Sheet not found");
  await expect(page.locator('[data-block-till="1"]')).toHaveValue("2026-11-14");
  await expect(page.locator(".problem-list")).toContainText("ICCID must be 18–20 digits");
  await page.locator("a.nav__item", { hasText: "Cancellation Batches" }).click();
  await expect(page.locator("[data-legacy-card]")).toBeHidden();
  expect(problems).toEqual([]);
});
