"use strict";

const { test, expect } = require("@playwright/test");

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
  await expect(page.getByRole("heading", { level: 1, name: "Installations Tracking System" })).toBeVisible();
  await expect(page.locator('[data-status="api"]')).toHaveText("Connected");
  await expect(page.locator('[data-status="database"]')).toHaveText("Connected");
  if (isMobile) await page.getByRole("button", { name: "Open navigation" }).click();
  // Wide screens: sign-out in the top bar. Phones: inside the slide-out menu.
  await expect(page.locator("[data-sign-out]:visible")).toHaveCount(1);
  await expect(page.locator("a.nav__item", { hasText: "Users & Roles" })).toBeVisible();
  await expect(page.locator(".nav__item", { hasText: "Approvals" })).toHaveAttribute("aria-disabled", "true");
  expect(problems).toEqual([]);
});

test("Users & Roles, Technician List and Audit Log work end to end", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);

  await page.goto("/admin/users.html");
  await expect(page.locator(`[data-user-row="${EMAIL}"]`)).toBeVisible();
  await page.getByRole("tab", { name: "Roles (user types)" }).click();
  await expect(page.locator('[data-role-row="operator"]')).toBeVisible();

  const name = "E2E Tech " + Date.now().toString(36);
  await page.goto("/admin/technicians.html");
  await page.getByRole("button", { name: "+ Add technician" }).click();
  await page.getByLabel("Name as shown in the technician form").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(`[data-technician-row="${name}"]`)).toBeVisible();

  await page.goto("/admin/audit.html");
  // Desktop and mobile runs add technicians at the same time: look for this run's entry.
  await expect(page.locator('[data-audit-row="technician.created"]', { hasText: name })).toBeVisible();
  expect(problems).toEqual([]);
});

test("mobile layout uses an off-canvas menu", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile-only behaviour");
  await signIn(page);
  const shell = page.locator(".shell");
  await expect(shell).toHaveAttribute("data-nav-open", "false");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(shell).toHaveAttribute("data-nav-open", "true");
  await page.keyboard.press("Escape");
  await expect(shell).toHaveAttribute("data-nav-open", "false");
});

test("signing out returns to the sign-in page", async ({ page, isMobile }) => {
  await signIn(page);
  if (isMobile) await page.getByRole("button", { name: "Open navigation" }).click();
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
