"use strict";

const AppError = require("../utils/AppError");
const { buildWorkbook } = require("../utils/xlsxWriter");
const audit = require("../services/audit.service");
const inventory = require("../services/inventory.service");
const simImport = require("../services/simImport.service");
const pwas = require("../services/pwas.service");
const deviceImport = require("../services/deviceImport.service");
const installationImport = require("../services/installationImport.service");

/** Inventory: devices (GPS, Dashcam, AI camera), SIM cards and PWAS. */

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

function fileName(req, fallback) {
  const raw = req.get("x-file-name") || "";
  try {
    return decodeURIComponent(raw).replace(/[\\/\r\n]/g, "_").slice(0, 200) || fallback;
  } catch {
    return fallback;
  }
}

function fileBody(req, what = "SIM") {
  if (!Buffer.isBuffer(req.body) || !req.body.length) {
    throw AppError.validation([{ field: "file", message: `Choose the ${what} Excel file (.xlsx) to upload` }]);
  }
  return req.body;
}

const LABEL = {
  category: { gps: "GPS", dashcam: "Dashcam" },
  profile: { m2mlight: "M2MLight", public: "Public", private_individual: "Private individual" },
  status: { available: "Available", public: "Public", private: "Private", defective: "Defective" },
};

module.exports = {
  async listSims(req, res) {
    ok(res, await inventory.listSims(req.validated.query));
  },
  async createSim(req, res) {
    ok(res, await inventory.createSim(req.principal, req.body, req.id), 201);
  },
  async updateSimStatus(req, res) {
    ok(res, await inventory.updateSimStatus(req.principal, req.validated.params.id, req.body, req.id));
  },
  /**
   * Export to Excel (.xlsx): the current view or every SIM. Identifiers are
   * written as text so Excel keeps all 18-20 digits of an ICCID.
   */
  async exportSims(req, res) {
    const f = req.validated.query;
    const items = await inventory.listSims({ ...f, all: true });
    const columns = [
      { header: "ICCID", width: 24, kind: "text" },
      { header: "MSISDN", width: 18, kind: "text" },
      { header: "IMSI", width: 18, kind: "text" },
      { header: "SIM", width: 10 },
      { header: "SIM TYPE", width: 18 },
      { header: "Status", width: 12 },
      { header: "SIM Status", width: 12 },
      { header: "Activation Date", width: 16, kind: "date" },
      { header: "Installed on", width: 16 },
      { header: "Location", width: 28 },
    ];
    const rows = items.map((s) => [
      s.iccid, s.msisdn, s.imsi, LABEL.category[s.category], LABEL.profile[s.profile], LABEL.status[s.status],
      s.providerStatus === "active" ? "ACTIVE" : "INACTIVE", s.activationDate, s.assetNo, s.location,
    ]);
    const parts = ["SIM cards", f.category === "all" ? "All" : LABEL.category[f.category]];
    if (f.status) parts.push(LABEL.status[f.status]);
    if (f.provider) parts.push(f.provider === "active" ? "Active" : "Inactive");
    if (f.q) parts.push("search");
    parts.push(new Date().toISOString().slice(0, 10));
    const name = `${parts.join(" - ")}.xlsx`;
    const buf = buildWorkbook([{ name: "SIM cards", columns, rows }]);
    await audit.recordExport(req, { what: "SIM cards", fileName: name, rows: rows.length, filters: f });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${name.replace(/[^\w .-]/g, "_")}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buf);
  },
  async previewSimImport(req, res) {
    ok(res, await simImport.preview({ buffer: fileBody(req) }));
  },
  async applySimImport(req, res) {
    ok(res, await simImport.apply(req.principal, { buffer: fileBody(req), fileName: fileName(req, "SIM import.xlsx") }, req.id), 201);
  },
  async listSimImports(req, res) {
    ok(res, await simImport.listImports());
  },

  // ---- devices (GPS, Dashcam, AI camera)
  async listDevices(req, res) {
    ok(res, await inventory.listDevices(req.validated.query));
  },
  async createDevice(req, res) {
    ok(res, await inventory.createDevice(req.principal, req.body, req.id), 201);
  },
  async moveDevices(req, res) {
    ok(res, await inventory.moveDevices(req.principal, req.body, req.id));
  },
  async deviceLocations(req, res) {
    ok(res, await inventory.deviceLocations());
  },
  async updateDeviceStatus(req, res) {
    ok(res, await inventory.updateDeviceStatus(req.principal, req.validated.params.id, req.body, req.id));
  },
  /** Export to Excel (.xlsx): the current view or every device of the type; IMEIs written as text. */
  async exportDevices(req, res) {
    const f = req.validated.query;
    const items = await inventory.listDevices({ ...f, all: true });
    const ai = f.type === "ai_camera";
    const columns = [
      ...(ai ? [] : [{ header: "IMEI", width: 20, kind: "text" }]),
      ...(f.type === "gps" ? [] : [{ header: ai ? "A.I Camera No." : "Serial number", width: 20, kind: "text" }]),
      ...(ai ? [] : [{ header: "Configuration", width: 22 }]),
      { header: "Inventory status", width: 18 },
      { header: "Asset No.", width: 14 },
      { header: "Location", width: 26 },
      { header: "Since", width: 14, kind: "date" },
    ];
    const rows = items.map((d) => [
      ...(ai ? [] : [d.imei]),
      ...(f.type === "gps" ? [] : [d.serialNumber || (d.serialNeedsReview ? "TO REVIEW" : "")]),
      ...(ai ? [] : [inventory.LABEL[d.configurationStatus] || ""]),
      inventory.LABEL[d.inventoryStatus], d.assetNo, d.location, new Date(d.since).toISOString().slice(0, 10),
    ]);
    const FILTER_LABEL = { installed: "Installed", stock: "In stock", reserved: "Reserved", other: "Maintenance-Defective-Retired", cfg: "Requires configuration", review: "Serial to review" };
    const parts = [inventory.LABEL[f.type] + " devices"];
    if (f.filter) parts.push(FILTER_LABEL[f.filter]);
    if (f.q) parts.push("search");
    parts.push(new Date().toISOString().slice(0, 10));
    const name = `${parts.join(" - ")}.xlsx`;
    const buf = buildWorkbook([{ name: inventory.LABEL[f.type], columns, rows }]);
    await audit.recordExport(req, { what: `${inventory.LABEL[f.type]} devices`, fileName: name, rows: rows.length, filters: f });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${name.replace(/[^\w .-]/g, "_")}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buf);
  },
  async previewDeviceImport(req, res) {
    ok(res, await deviceImport.preview(req.validated.params.type, { buffer: fileBody(req, "device") }));
  },
  async applyDeviceImport(req, res) {
    const type = req.validated.params.type;
    ok(res, await deviceImport.apply(req.principal, type, { buffer: fileBody(req, "device"), fileName: fileName(req, `${deviceImport.TYPES[type].label} import.xlsx`) }, req.id), 201);
  },
  async listDeviceImports(req, res) {
    ok(res, await deviceImport.listImports(req.validated.query.type));
  },

  // ---- installation sheet
  async previewInstallationImport(req, res) {
    ok(res, await installationImport.preview({ buffer: fileBody(req, "installation") }));
  },
  async applyInstallationImport(req, res) {
    ok(res, await installationImport.apply(req.principal, { buffer: fileBody(req, "installation"), fileName: fileName(req, "Installation sheet.xlsx") }, req.id), 201);
  },
  async listInstallationImports(req, res) {
    ok(res, await installationImport.listImports());
  },

  // ---- PWAS
  async listPwas(req, res) {
    ok(res, await pwas.list(req.validated.query));
  },
  async removePwas(req, res) {
    ok(res, await pwas.markRemoved(req.principal, req.validated.params.id, req.body, req.id));
  },
  async previewPwasImport(req, res) {
    ok(res, await pwas.preview({ buffer: fileBody(req, "PWAS") }));
  },
  async applyPwasImport(req, res) {
    ok(res, await pwas.apply(req.principal, { buffer: fileBody(req, "PWAS"), fileName: fileName(req, "PWAS import.xlsx") }, req.id), 201);
  },
  async listPwasImports(req, res) {
    ok(res, await pwas.listImports());
  },
};
