"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const logger = require("../utils/logger");
const departments = require("../services/departments.service");
const employees = require("../services/employees.service");
const assets = require("../services/assets.service");
const googleAuth = require("../services/googleAuth.service");
const fleetSync = require("../services/fleetSync.service");
const { buildWorkbook } = require("../utils/xlsxWriter");
const audit = require("../services/audit.service");

/** Departments, employees (BQ EMP import), assets and the Google / BQ FLEET integration. */

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const INTEGRATIONS_PAGE = "/admin/integrations.html";

// Assets "Export to Excel": the columns of the old installation sheet, section by section
// (decision 5 Dec 2026). What is not installed leaves its section empty apart from "No".
const yesNo = (v) => (v ? "Yes" : "No");
const CONFIG = { configured: "Configured", requires_configuration: "Requires configuration" };
const PROFILE = { m2mlight: "M2MLight", public: "Public", private_individual: "Private individual" };
const SECTION = { fleet: "FF1F4E79", dept: "FF5B3A8C", driver: "FF385723", gps: "FF0B5563", weight: "FF7F6000", pwas: "FF843C0C", dashcam: "FF7A1F3D" };
const xcol = (section, header, width, value, kind) => ({ col: { header, width, kind, headerFill: SECTION[section] }, value });
const ASSET_EXPORT = [
  // Row number of this export (1, 2, 3… in the exported order, also when filtered), not BQ FLEET's SN.
  xcol("fleet", "SN", 7, (r, i) => i + 1),
  xcol("fleet", "Asset No.", 14, (r) => r.asset_no, "text"),
  xcol("fleet", "Maker", 14, (r) => r.maker),
  xcol("fleet", "Description", 24, (r) => r.description),
  xcol("fleet", "Use", 16, (r) => r.use_text),
  xcol("fleet", "Chassis No.", 22, (r) => r.chassis_full, "text"),
  xcol("fleet", "M. Year", 8, (r) => r.model_year),
  xcol("fleet", "Color", 10, (r) => r.color),
  xcol("fleet", "Serial Reg. No.", 14, (r) => r.serial_registration_no, "text"),
  xcol("fleet", "Plate No. (AR)", 14, (r) => r.plate_no_ar),
  xcol("fleet", "Plate No. (EN)", 14, (r) => r.plate_no_en),
  xcol("fleet", "Registration Expiry", 14, (r) => r.registration_expiry, "date"),
  xcol("fleet", "MVPI Expiry", 12, (r) => r.mvpi_expiry, "date"),
  xcol("fleet", "Operation Card Expiry", 14, (r) => r.operation_card_expiry, "date"),
  xcol("dept", "Location/Dept", 24, (r) => r.department_name),
  xcol("driver", "Badge No", 10, (r) => r.driver_badge, "text"),
  xcol("driver", "Driver Name", 26, (r) => r.driver_name),
  xcol("driver", "Position", 18, (r) => r.driver_position),
  xcol("driver", "ID (Iqama) No", 13, (r) => r.driver_id_number, "text"),
  xcol("driver", "Mobile", 13, (r) => r.driver_mobile, "text"),
  xcol("gps", "GPS Device", 8, (r) => yesNo(r.gps_installed)),
  xcol("gps", "GPS Installation Date", 13, (r) => r.gps_installed_on, "date"),
  xcol("gps", "GPS IMEI No", 17, (r) => r.gps_imei, "text"),
  xcol("gps", "GPS Configuration", 14, (r) => CONFIG[r.gps_configuration]),
  xcol("gps", "GPS SIM Serial", 22, (r) => r.gps_iccid, "text"),
  xcol("gps", "GPS SIM No", 14, (r) => r.gps_msisdn, "text"),
  xcol("gps", "GPS SIM Profile", 12, (r) => PROFILE[r.gps_sim_profile]),
  xcol("gps", "GPS Technician Name", 20, (r) => r.gps_technician),
  xcol("weight", "Weight Sensor", 9, (r) => yesNo(r.weight_installed)),
  xcol("weight", "Weight Sensor Installed On", 13, (r) => r.weight_installed_on, "date"),
  xcol("weight", "Weight Sensor Technician Name", 20, (r) => r.weight_technician),
  xcol("pwas", "PWAS", 7, (r) => yesNo(r.pwas_installed)),
  xcol("pwas", "PWAS Model", 14, (r) => r.pwas_model),
  xcol("pwas", "PWAS Installed On", 13, (r) => r.pwas_installed_on, "date"),
  xcol("pwas", "PWAS Technician Name", 20, (r) => r.pwas_technician),
  xcol("dashcam", "Dashcam", 9, (r) => yesNo(r.dashcam_installed)),
  xcol("dashcam", "Dashcam Installation Date", 13, (r) => r.dashcam_installed_on, "date"),
  xcol("dashcam", "Dashcam_IMEI No", 17, (r) => r.dashcam_imei, "text"),
  xcol("dashcam", "Dashcam_Serial", 16, (r) => r.dashcam_serial, "text"),
  xcol("dashcam", "Dashcam Configuration", 14, (r) => CONFIG[r.dashcam_configuration]),
  xcol("dashcam", "A.I Camera No.", 16, (r) => r.ai_camera_no, "text"),
  xcol("dashcam", "D_Sim ICCID", 22, (r) => r.dashcam_iccid, "text"),
  xcol("dashcam", "D_Sim MSISDN", 14, (r) => r.dashcam_msisdn, "text"),
  xcol("dashcam", "Dashcam Technician Name", 20, (r) => r.dashcam_technician),
];

function decodeFileName(req) {
  const raw = req.get("x-file-name") || "";
  try {
    return decodeURIComponent(raw).replace(/[\\/\r\n]/g, "_").slice(0, 200) || "BQ EMP.xlsx";
  } catch {
    return "BQ EMP.xlsx";
  }
}

module.exports = {
  // ---- departments
  async listDepartments(req, res) {
    ok(res, await departments.list());
  },
  async createDepartment(req, res) {
    ok(res, await departments.create(req.principal, req.body, req.id), 201);
  },
  async updateDepartment(req, res) {
    ok(res, await departments.update(req.principal, req.validated.params.id, req.body, req.id));
  },

  // ---- employees
  async listEmployees(req, res) {
    ok(res, await employees.list(req.principal, req.validated.query));
  },
  async searchEmployees(req, res) {
    ok(res, await employees.search(req.validated.query.q));
  },
  async addDriver(req, res) {
    ok(res, await employees.addDriver(req.principal, req.body, req.id), 201);
  },
  async importEmployees(req, res) {
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      throw AppError.validation([{ field: "file", message: "Choose the BQ EMP Excel file (.xlsx) to upload" }]);
    }
    ok(res, await employees.importFile(req.principal, { buffer: req.body, fileName: decodeFileName(req) }, req.id), 201);
  },
  async listEmployeeImports(req, res) {
    const { rows } = await db.query(
      `SELECT b.id, b.file_name, b.uploaded_at, b.rows_total, b.rows_valid, b.rows_rejected, b.summary, b.status, u.display_name AS uploaded_by
         FROM import_batches b LEFT JOIN users u ON u.id = b.uploaded_by_user_id
        WHERE b.import_type = 'employees' ORDER BY b.uploaded_at DESC LIMIT 20`
    );
    ok(res, rows.map((r) => ({ id: r.id, fileName: r.file_name, uploadedAt: r.uploaded_at, uploadedBy: r.uploaded_by, rowsTotal: r.rows_total, rowsValid: r.rows_valid, rowsRejected: r.rows_rejected, summary: r.summary, status: r.status })));
  },

  // ---- assets
  async listAssets(req, res) {
    ok(res, await assets.list(req.validated.query));
  },
  /** Export to Excel: every asset detail (ASSET_EXPORT), following the list's filters. */
  async exportAssets(req, res) {
    const rows = await assets.exportRows(req.validated.query);
    const buf = buildWorkbook([{ name: "Assets", columns: ASSET_EXPORT.map((c) => c.col), rows: rows.map((r, i) => ASSET_EXPORT.map((c) => c.value(r, i) ?? "")) }]);
    const name = `assets-${new Date().toISOString().slice(0, 10)}.xlsx`;
    await audit.recordExport(req, { what: "Assets", fileName: name, rows: rows.length, filters: req.validated.query });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buf);
  },
  async getAsset(req, res) {
    ok(res, await assets.get(req.validated.params.id, req.principal));
  },
  async setAssetDepartment(req, res) {
    ok(res, await assets.setDepartment(req.principal, req.validated.params.id, req.body, req.id));
  },
  async assignAssetDriver(req, res) {
    ok(res, await assets.assignDriver(req.principal, req.validated.params.id, req.body, req.id));
  },
  async unassignAssetDriver(req, res) {
    ok(res, await assets.unassignDriver(req.principal, req.validated.params.id, req.id));
  },

  // ---- Google / BQ FLEET
  async googleStatus(req, res) {
    const [status, runs] = await Promise.all([googleAuth.status(), fleetSync.listRuns(10)]);
    ok(res, { ...status, runs });
  },
  async googleConnect(req, res) {
    ok(res, googleAuth.startConnect(req.session));
  },
  /** Google redirects the browser here, so answer with a redirect back to the page, never JSON. */
  async googleCallback(req, res) {
    try {
      await googleAuth.completeConnect(req.principal, req.session, req.validated.query, req.id);
      res.redirect(303, `${INTEGRATIONS_PAGE}?google=connected`);
    } catch (err) {
      const code = err instanceof AppError ? err.code : "GOOGLE_CONNECT_FAILED";
      if (!(err instanceof AppError)) logger.error("google_callback_failed", { requestId: req.id, error: err });
      res.redirect(303, `${INTEGRATIONS_PAGE}?google=error&code=${encodeURIComponent(code)}`);
    }
  },
  async googleDisconnect(req, res) {
    ok(res, await googleAuth.disconnect(req.principal, req.id));
  },
  async fleetSyncNow(req, res) {
    ok(res, await fleetSync.runSync(req.principal, req.id));
  },
  async fleetRuns(req, res) {
    ok(res, await fleetSync.listRuns(20));
  },
};
