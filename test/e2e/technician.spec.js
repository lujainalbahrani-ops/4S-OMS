"use strict";

const crypto = require("node:crypto");
const { test, expect } = require("@playwright/test");

/**
 * Technician form offline mode (3 Dec 2026), on a phone: the form opens without signal,
 * an operation is saved on the phone and sent when the signal comes back. Uses the
 * browser's own offline switch. Fictional data, removed afterwards.
 */
const EMAIL = process.env.E2E_ADMIN_EMAIL;
const PASSWORD = process.env.E2E_ADMIN_PASSWORD;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function database() {
  process.env.NODE_ENV = "test";
  return require("../../src/config/db");
}

test.beforeEach(() => {
  test.skip(process.env.E2E_NO_DB === "1" || !PASSWORD, "needs the local test database");
});
// Each test makes the (one) technician link, which replaces the other's: one after the other.
test.describe.configure({ mode: "serial" });

test("offline mode: the form opens without signal, keeps the operation on the phone and sends it later", async ({ page, context }) => {
  const db = database();
  const tag = crypto.randomBytes(3).toString("hex").toUpperCase();
  const n = String(Date.now()).slice(-7);
  const made = {};
  try {
    made.tech = (await db.query("INSERT INTO technicians (display_name) VALUES ($1) RETURNING id", [`E2E Offline ${tag}`])).rows[0].id;
    made.asset = (await db.query("INSERT INTO assets (asset_no, description) VALUES ($1, 'E2E TRUCK') RETURNING id", [`E2E-${tag}`])).rows[0].id;
    made.device = (await db.query("INSERT INTO devices (device_type, imei, configuration_status) VALUES ('gps', $1, 'configured') RETURNING id", [`35499${n}000`.slice(0, 15)])).rows[0].id;
    made.sim = (await db.query("INSERT INTO sim_cards (iccid, sim_category, profile, status) VALUES ($1, 'gps', 'm2mlight', 'available') RETURNING id", [`89966099${n}0000`.slice(0, 19)])).rows[0].id;

    // The administrator makes the technician link.
    await page.goto("/admin/login.html");
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/admin\/$/);
    await expect(page.locator("html")).toHaveAttribute("data-app-ready", ""); // page scripts are ready
    const link = await page.request.post("/api/admin/technician-link", { data: {} });
    expect(link.ok()).toBe(true);
    const key = (await link.json()).data.key;

    // First opening with signal: the form's files and the lists are saved on the phone.
    await page.goto(`/t/#k=${key}`);
    await expect(page.locator("[data-status-text]")).toContainText("Online");
    await expect(page.locator("[data-status-text]")).toContainText("Lists on this phone: just now");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); // now controlled by the service worker
    await expect(page.locator("[data-status-text]")).toContainText("Online");

    // No signal: the form still opens and works from the phone.
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator("[data-status-text]")).toContainText("No signal");
    await page.locator("[data-tech]").selectOption({ label: `E2E Offline ${tag}` });
    await page.locator("[data-asset-q]").fill(`E2E-${tag}`);
    await page.locator("[data-asset-results] button", { hasText: `E2E-${tag}` }).dispatchEvent("mousedown");
    await expect(page.locator("[data-asset-chosen]")).toContainText("From the list on this phone");
    await page.locator("[data-ops] button", { hasText: "New installation" }).click();
    await page.locator('[data-pick="device"] input').fill(`35499${n}`.slice(0, 12));
    await expect(page.locator('[data-pick="device"] .tresults__offline')).toBeVisible();
    await page.locator('[data-pick="device"] .tresults button').first().dispatchEvent("mousedown");
    await page.locator('[data-pick="sim"] input').fill(`89966099${n}`.slice(0, 12));
    await page.locator('[data-pick="sim"] .tresults button').first().dispatchEvent("mousedown");
    await page.locator("[data-photo-input]").setInputFiles({ name: "site.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await expect(page.getByRole("heading", { name: "Saved on this phone" })).toBeVisible();
    await expect(page.locator("[data-outbox]")).toContainText("Waiting to send");

    // Signal again: it is sent by itself (the "online" event) and gets its reference.
    await context.setOffline(false);
    await expect(page.locator("[data-outbox]")).toContainText(/Sent · TX-\d{4}-\d{6}/, { timeout: 15_000 });
    const tx = (await db.query("SELECT reference, captured_offline FROM transactions WHERE asset_id = $1", [made.asset])).rows;
    expect(tx.length).toBe(1);
    expect(tx[0].captured_offline).toBe(true);
  } finally {
    await context.setOffline(false);
    const txIds = (await db.query("SELECT id FROM transactions WHERE asset_id = $1", [made.asset || null])).rows.map((r) => r.id);
    if (txIds.length) {
      await db.query("DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])", [txIds]).catch(() => {});
      await db.query("DELETE FROM inventory_reservations WHERE transaction_id = ANY($1::uuid[])", [txIds]);
      await db.query("DELETE FROM attachments WHERE transaction_id = ANY($1::uuid[])", [txIds]);
      await db.query("DELETE FROM transactions WHERE id = ANY($1::uuid[])", [txIds]);
    }
    if (made.device) await db.query("DELETE FROM devices WHERE id = $1", [made.device]);
    if (made.sim) await db.query("DELETE FROM sim_cards WHERE id = $1", [made.sim]);
    if (made.asset) await db.query("DELETE FROM assets WHERE id = $1", [made.asset]);
    if (made.tech) await db.query("DELETE FROM technicians WHERE id = $1", [made.tech]);
  }
});

test("PWAS Maintenance is offered when a PWAS is installed and is recorded at once, without approval", async ({ page }) => {
  const db = database();
  const tag = crypto.randomBytes(3).toString("hex").toUpperCase();
  const assetNo = `E2E-P${tag}`;
  const made = {};
  try {
    made.tech = (await db.query("INSERT INTO technicians (display_name) VALUES ($1) RETURNING id", [`E2E PWAS ${tag}`])).rows[0].id;
    made.asset = (await db.query("INSERT INTO assets (asset_no, description) VALUES ($1, 'E2E TRUCK') RETURNING id", [assetNo])).rows[0].id;
    await db.query("INSERT INTO pwas_units (asset_no, model, installed_source) VALUES ($1, 'E2E-PWAS', 'import')", [assetNo]);

    await page.goto("/admin/login.html");
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/admin\/$/);
    const key = (await (await page.request.post("/api/admin/technician-link", { data: {} })).json()).data.key;

    await page.goto(`/t/#k=${key}`);
    await page.locator("[data-tech]").selectOption({ label: `E2E PWAS ${tag}` });
    await page.locator("[data-asset-q]").fill(assetNo);
    await page.locator("[data-asset-results] button", { hasText: assetNo }).dispatchEvent("mousedown");
    await expect(page.locator("[data-asset-chosen]")).toContainText(assetNo); // loaded (choosing an asset resets the operation)
    await page.locator("[data-category] button", { hasText: "PWAS" }).click();
    await expect(page.locator("[data-ops] button")).toHaveText(["Install", "Remove", "Maintenance"]);
    await page.locator("[data-ops] button", { hasText: "Maintenance" }).click();
    await expect(page.locator("[data-dyn]")).toContainText(`Maintenance on the PWAS of ${assetNo} (E2E-PWAS). Nothing changes on the asset, so no approval is needed`);
    await page.locator("[data-photo-input]").setInputFiles({ name: "site.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Record maintenance" }).click();
    await expect(page.getByRole("heading", { name: "Maintenance recorded" })).toBeVisible();
    await expect(page.locator("[data-summary]")).toHaveText(`Maintenance · PWAS · Asset ${assetNo}`);
    const tx = (await db.query("SELECT status, decided_by_user_id FROM transactions WHERE asset_id = $1", [made.asset])).rows;
    expect(tx).toEqual([{ status: "approved", decided_by_user_id: null }]);
  } finally {
    const txIds = (await db.query("SELECT id FROM transactions WHERE asset_id = $1", [made.asset || null])).rows.map((r) => r.id);
    if (txIds.length) {
      await db.query("DELETE FROM attachments WHERE transaction_id = ANY($1::uuid[])", [txIds]);
      await db.query("DELETE FROM transactions WHERE id = ANY($1::uuid[])", [txIds]);
    }
    await db.query("DELETE FROM pwas_units WHERE asset_no = $1", [assetNo]);
    if (made.asset) await db.query("DELETE FROM assets WHERE id = $1", [made.asset]);
    if (made.tech) await db.query("DELETE FROM technicians WHERE id = $1", [made.tech]);
  }
});

test("a PWAS never recorded: the technician records its Install at once, then its Maintenance (17 Dec 2026)", async ({ page }) => {
  const db = database();
  const tag = crypto.randomBytes(3).toString("hex").toUpperCase();
  const assetNo = `E2E-Q${tag}`;
  const made = {};
  try {
    made.tech = (await db.query("INSERT INTO technicians (display_name) VALUES ($1) RETURNING id", [`E2E PWAS2 ${tag}`])).rows[0].id;
    made.asset = (await db.query("INSERT INTO assets (asset_no, description) VALUES ($1, 'E2E TRUCK') RETURNING id", [assetNo])).rows[0].id;

    await page.goto("/admin/login.html");
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/admin\/$/);
    const key = (await (await page.request.post("/api/admin/technician-link", { data: {} })).json()).data.key;

    await page.goto(`/t/#k=${key}`);
    await page.locator("[data-tech]").selectOption({ label: `E2E PWAS2 ${tag}` });
    await page.locator("[data-asset-q]").fill(assetNo);
    await page.locator("[data-asset-results] button", { hasText: assetNo }).dispatchEvent("mousedown");
    await expect(page.locator("[data-asset-chosen]")).toContainText(assetNo);
    await page.locator("[data-category] button", { hasText: "PWAS" }).click();
    // Maintenance first: not possible yet, and the form says what to do.
    await page.locator("[data-ops] button", { hasText: "Maintenance" }).click();
    await expect(page.locator("[data-dyn]")).toContainText("record its Install first (no approval needed)");

    await page.locator("[data-ops] button", { hasText: "Install" }).click();
    await expect(page.locator("[data-dyn]")).toContainText(`No approval is needed: as soon as it is sent, ${assetNo} is recorded as having this PWAS installed`);
    await page.locator("[data-pwas-model]").selectOption("__other");
    await page.locator("[data-dyn] input[placeholder='Type the model']").fill("E2E-MODEL");
    await page.locator("[data-photo-input]").setInputFiles({ name: "site.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Record installation" }).click();
    await expect(page.getByRole("heading", { name: "PWAS installation recorded" })).toBeVisible();
    await expect(page.locator("[data-summary]")).toHaveText(`Install · PWAS · Asset ${assetNo}`);

    // Same asset, straight on to its Maintenance.
    await page.locator("[data-same-asset]").click();
    await page.locator("[data-ops] button", { hasText: "Maintenance" }).click();
    await expect(page.locator("[data-dyn]")).toContainText(`Maintenance on the PWAS of ${assetNo} (E2E-MODEL)`);
    await page.locator("[data-photo-input]").setInputFiles({ name: "site.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Record maintenance" }).click();
    await expect(page.getByRole("heading", { name: "Maintenance recorded" })).toBeVisible();

    const tx = (await db.query("SELECT operation, status, decided_by_user_id FROM transactions WHERE asset_id = $1 ORDER BY submitted_at", [made.asset])).rows;
    expect(tx).toEqual([{ operation: "new", status: "approved", decided_by_user_id: null }, { operation: "mnt", status: "approved", decided_by_user_id: null }]);
    const unit = (await db.query("SELECT model, installed_source FROM pwas_units WHERE asset_no = $1 AND removed_at IS NULL", [assetNo])).rows;
    expect(unit).toEqual([{ model: "E2E-MODEL", installed_source: "technician" }]);
  } finally {
    await db.query("DELETE FROM pwas_units WHERE asset_no = $1", [assetNo]);
    const txIds = (await db.query("SELECT id FROM transactions WHERE asset_id = $1", [made.asset || null])).rows.map((r) => r.id);
    if (txIds.length) {
      await db.query("DELETE FROM notifications WHERE entity_id = ANY($1::uuid[])", [txIds]).catch(() => {});
      await db.query("DELETE FROM attachments WHERE transaction_id = ANY($1::uuid[])", [txIds]);
      await db.query("DELETE FROM transactions WHERE id = ANY($1::uuid[])", [txIds]);
    }
    if (made.asset) await db.query("DELETE FROM assets WHERE id = $1", [made.asset]);
    if (made.tech) await db.query("DELETE FROM technicians WHERE id = $1", [made.tech]);
  }
});
