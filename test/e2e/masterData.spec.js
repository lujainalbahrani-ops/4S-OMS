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
    problems.push(`console: ${msg.text()} (${msg.location().url})`);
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

test("Assets, Employees and Google Sheets Sync open from the navigation without errors", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);

  await page.locator("a.nav__item", { hasText: "Assets" }).click();
  await expect(page).toHaveURL(/\/admin\/assets\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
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

test("SIM Cards opens and the import dialog offers the SIM template", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  await page.locator("a.nav__item", { hasText: "SIM Cards" }).click();
  await expect(page).toHaveURL(/\/admin\/sims\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "SIM Cards", exact: true })).toBeVisible();
  await expect(page.locator("[data-count]")).toContainText("SIM");
  await page.getByRole("tab", { name: /Dashcam SIMs/ }).click();
  await expect(page.getByRole("tab", { name: /Dashcam SIMs/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Import Excel" }).click();
  await expect(page.getByRole("heading", { name: "Import SIM cards from Excel" })).toBeVisible();
  await expect(page.locator(".dialog button[type=submit]")).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  const template = await page.request.get("/admin/templates/sim-import-template.xlsx");
  expect(template.ok()).toBe(true);

  // Add SIM: the ICCID is checked while typing.
  await page.getByRole("button", { name: "Add SIM" }).click();
  await expect(page.getByRole("heading", { name: "Add SIM card to inventory" })).toBeVisible();
  await page.locator(".dialog [data-field=iccid]").fill("12345");
  await expect(page.locator(".dialog .field__error")).toContainText("18–20 digits");
  await page.getByRole("button", { name: "Cancel" }).click();

  // Export menu: this view follows the tab; all SIMs covers everything.
  await page.locator("[data-export-menu] summary").click();
  await expect(page.locator("[data-export-view]")).toHaveAttribute("href", /category=dashcam/);
  const exported = await page.request.get("/api/admin/sims/export?category=all");
  expect(exported.headers()["content-type"]).toContain("spreadsheetml");
  expect(problems).toEqual([]);
});

test("Devices: GPS / Dashcam / AI camera tabs with filters, and PWAS with Currently installed and Removed", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  await page.locator("a.nav__item", { hasText: "Devices" }).click();
  await expect(page).toHaveURL(/\/admin\/devices\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("tab", { name: /GPS/ })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("[data-head]")).toContainText("Configuration");
  await page.getByRole("tab", { name: /Dashcam/ }).click();
  await expect(page.locator("[data-device-filters]")).toContainText("Serial to review");
  await page.getByRole("button", { name: "Add device" }).click();
  await page.locator(".dialog [data-field=imei]").fill("123456789012345");
  await expect(page.locator(".dialog .field__error")).toContainText("check digit");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Import Dashcam Excel" }).click();
  await expect(page.getByRole("heading", { name: "Import Dashcam devices from Excel" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("tab", { name: /AI camera/ }).click();
  await expect(page.locator("[data-head]")).toContainText("A.I Camera No.");

  await page.getByRole("tab", { name: /PWAS/ }).click();
  await expect(page.getByRole("button", { name: /Currently installed/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^Removed/ }).click();
  await expect(page.locator("[data-head]")).toContainText("Removed by");
  await page.getByRole("button", { name: "Import PWAS Excel" }).click();
  await expect(page.getByRole("heading", { name: "Import PWAS from Excel" })).toBeVisible();
  const template = await page.request.get("/admin/templates/pwas-import-template.xlsx");
  expect(template.ok()).toBe(true);
  expect(problems).toEqual([]);
});

test("Sprints 3-4: technician link with QR code, Approvals tabs, Operations, FMS Updates and the technician form without a link", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  await page.goto("/admin/technicians.html");
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  const create = page.locator("[data-link-create], [data-link-replace]").first();
  page.once("dialog", (d) => d.accept());
  await create.click();
  await expect(page.locator("[data-link-value]")).toHaveValue(/\/t\/#k=[A-Za-z0-9_-]{20,}$/);
  await expect(page.locator("[data-link-qr] svg")).toBeVisible();

  await page.locator("a.nav__item", { hasText: "Approvals" }).click();
  await expect(page).toHaveURL(/\/admin\/approvals\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "Approvals", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Waiting for review/ })).toHaveAttribute("aria-selected", "true");

  // Sprint 4 part 2: the Returned by Operator and Awaiting BQ FLEET tabs.
  await page.getByRole("tab", { name: /Returned by Operator/ }).click();
  await expect(page.locator('[data-panel="returned"]')).toBeVisible();
  await expect(page.locator('[data-panel="review"]')).toBeHidden();
  await page.getByRole("tab", { name: /Awaiting BQ FLEET/ }).click();
  await expect(page.locator('[data-panel="bq"]')).toContainText("New assets added by technicians");

  await page.locator("a.nav__item", { hasText: "Operations" }).last().click();
  await expect(page).toHaveURL(/\/admin\/operations\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "Operations", exact: true })).toBeVisible();
  await expect(page.locator("[data-kpis] .stat")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "This month" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-export]")).toHaveAttribute("href", /\/api\/admin\/operations\/export\?from=\d{4}-\d{2}-01/);

  await page.locator("a.nav__item", { hasText: "FMS Updates" }).click();
  await expect(page).toHaveURL(/\/admin\/fms\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "FMS Updates", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Waiting", exact: true })).toHaveAttribute("aria-pressed", "true");

  // The technician form opened without the link asks for it and shows nothing else.
  await page.goto("/t/");
  await expect(page.getByRole("heading", { name: "Open the technician link" })).toBeVisible();
  await expect(page.locator("[data-form]")).toBeHidden();
  expect(problems).toEqual([]);
});

test("Sprint 5: SIM Consumption (analysis and imports) and Cancellation Batches open without errors", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  await page.locator("a.nav__item", { hasText: "SIM Consumption" }).click();
  await expect(page).toHaveURL(/\/admin\/consumption\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "SIM Consumption", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /Imports/ }).click();
  await expect(page.locator('[data-panel="imports"]')).toBeVisible();
  await page.getByRole("button", { name: "Import weekly file" }).click();
  await expect(page.getByRole("heading", { name: "Import weekly consumption file" })).toBeVisible();
  await expect(page.locator(".dialog [data-field=usageTill]")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.locator("a.nav__item", { hasText: "Cancellation Batches" }).click();
  await expect(page).toHaveURL(/\/admin\/cancellation\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "Cancellation Batches", exact: true })).toBeVisible();
  await expect(page.locator("[data-stats] .stat")).toHaveCount(4);
  await expect(page.locator("[data-new]")).toContainText("waiting");
  expect(problems).toEqual([]);
});
test("Sprint 6: Dashboard with the department filter, Duplicate Drivers tabs and the notification bell", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  await page.locator("a.nav__item", { hasText: "Dashboard" }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "Fleet installation overview" })).toBeVisible();
  await expect(page.locator("[data-installed] .dash-tile")).toHaveCount(5);
  await expect(page.locator('[data-tile="gps"]')).toContainText("Installed GPS");
  await expect(page.locator("[data-stock] .stock-row")).toHaveCount(5);
  await page.locator("[data-dept]").selectOption({ index: 1 });
  await expect(page.locator("[data-depts]")).toContainText("Choose “All departments / projects”");
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect(page.getByRole("button", { name: "Week", exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.locator("[data-bell]").click();
  await expect(page.locator("#bell-panel")).toBeVisible();
  await page.keyboard.press("Escape");

  await page.locator("a.nav__item", { hasText: "Duplicate Drivers" }).click();
  await expect(page).toHaveURL(/\/admin\/drivers\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "Duplicate Drivers", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /No Driver/ }).click();
  await expect(page.locator('[data-panel="nodriver"]')).toBeVisible();
  await expect(page.locator('[data-panel="duplicates"]')).toBeHidden();
  expect(problems).toEqual([]);
});
test("Sprint 6 part 2: Offline GPS (tabs, import dialog) and AI Lookup (Department / Driver tabs)", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  await page.locator("a.nav__item", { hasText: "Offline GPS" }).click();
  await expect(page).toHaveURL(/\/admin\/offline\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "Offline GPS devices" })).toBeVisible();
  await expect(page.locator("[data-stats] .stat")).toHaveCount(6);
  await page.getByRole("tab", { name: /Completed/ }).click();
  await expect(page.locator("[data-head]")).toContainText("Fixing operation");
  await page.getByRole("button", { name: "Import offline list" }).click();
  await expect(page.getByRole("heading", { name: "Import the offline list" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect((await page.request.get("/admin/templates/offline-gps-import-template.xlsx")).ok()).toBe(true);

  await page.locator("a.nav__item", { hasText: "AI Lookup" }).click();
  await expect(page).toHaveURL(/\/admin\/lookup\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.getByRole("heading", { name: "AI Lookup" })).toBeVisible();
  await expect(page.locator("[data-import]")).toContainText("Import department file");
  await page.getByRole("tab", { name: "Driver Lookup" }).click();
  await expect(page.locator("[data-import]")).toContainText("Import driver file");
  await expect(page.locator("[data-template]")).toHaveAttribute("href", "/admin/templates/driver-lookup-template.xlsx");
  expect(problems).toEqual([]);
});
test("Sprint 7: WASL & TGA tabs, the template check and the 4S-OMS name", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  await expect(page.locator(".sidebar__name")).toContainText("4S-OMS");
  await page.locator("a.nav__item", { hasText: "WASL & TGA" }).click();
  await expect(page).toHaveURL(/\/admin\/wasl\.html$/);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page).toHaveTitle(/WASL & TGA · 4S-OMS/);
  await expect(page.getByRole("heading", { name: "WASL & TGA" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /New GPS installations/ })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /All trucks/ }).click();
  await expect(page.locator("[data-search]")).toBeVisible();
  await page.getByRole("tab", { name: /WASL forms log/ }).click();
  await expect(page.locator("[data-panel-body]")).toContainText("Every exported WASL form stays here");
  await page.getByRole("tab", { name: /WASL drivers/ }).click();
  await page.getByRole("button", { name: "+ Add driver" }).click();
  await expect(page.getByRole("heading", { name: "Add WASL driver" })).toBeVisible();
  await page.locator(".dialog [data-field=idNumber]").fill("3400000001");
  await page.locator(".dialog [data-field=name]").fill("Test Driver E2E");
  await page.getByRole("button", { name: "Save driver" }).click();
  await expect(page.locator(".dialog .form-error")).toContainText("10 digits starting with 1 or 2");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("tab", { name: /WASL template/ }).click();
  await expect(page.locator("[data-panel-body]")).toContainText("Filled by the export");
  expect((await page.request.get("/admin/templates/wasl-drivers-import-template.xlsx")).ok()).toBe(true);
  expect(problems).toEqual([]);
});
test("a department / project can be added", async ({ page }) => {
  const problems = collectProblems(page);
  await signIn(page);
  const name = "E2E Project " + Date.now().toString(36);
  await page.goto("/admin/departments.html");
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
  await expect(page.locator('[data-department-row="4S"]')).toBeVisible();
  await page.getByRole("button", { name: "Add department / project" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(`[data-department-row="${name}"]`)).toBeVisible();
  expect(problems).toEqual([]);
});

test("a driver who is not in BQ EMP can be added and assigned from the asset profile", async ({ page }) => {
  const problems = collectProblems(page);
  const db = require("../../src/config/db");
  const suffix = Date.now().toString(36).slice(-5).toUpperCase();
  const assetNo = "E2E-" + suffix;
  const badge = "E2E" + suffix;
  const { rows } = await db.query("INSERT INTO assets (asset_no, description) VALUES ($1, 'E2E TRUCK') RETURNING id", [assetNo]);
  await db.closePool();
  await signIn(page);
  await page.goto("/admin/asset.html?id=" + rows[0].id);
  await expect(page.locator("html")).toHaveAttribute("data-app-ready", "");
  await page.locator("[data-assign-driver]").click();
  await page.getByLabel("Search employees").fill(badge);
  await expect(page.locator(".dialog .picker__empty")).toContainText("is not in the employee list");
  await page.locator(".dialog [data-add-new-driver]").click();
  await expect(page.locator(".dialog [data-new-driver=badge]")).toHaveValue(badge);
  await page.screenshot({ path: "test-results/new-driver-dialog.png" });
  await page.locator(".dialog [data-new-driver=iqama]").fill("1000000777");
  await page.locator(".dialog [data-new-driver=name]").fill("E2E New Driver");
  await page.locator(".dialog [data-new-driver=mobile]").fill("500000777");
  await page.getByRole("button", { name: "Add driver & assign" }).click();
  await expect(page.locator(".toast").last()).toContainText("E2E New Driver is now the driver");
  await expect(page.locator(".dialog")).toHaveCount(0);
  await expect(page.getByText(badge, { exact: true })).toBeVisible();
  expect(problems).toEqual([]);
});
