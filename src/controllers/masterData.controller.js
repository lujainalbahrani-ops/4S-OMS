"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const logger = require("../utils/logger");
const departments = require("../services/departments.service");
const employees = require("../services/employees.service");
const assets = require("../services/assets.service");
const googleAuth = require("../services/googleAuth.service");
const fleetSync = require("../services/fleetSync.service");

/** Departments, employees (BQ EMP import), assets and the Google / BQ FLEET integration. */

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });
const INTEGRATIONS_PAGE = "/admin/integrations.html";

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
  /** Export to Excel: UTF-8 CSV with a byte-order mark, so Excel shows Arabic correctly. */
  async exportAssets(req, res) {
    const items = await assets.list({ ...req.validated.query, all: true });
    const cell = (v) => {
      let s = v === null || v === undefined ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // never let a cell run as a formula in Excel
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ["Asset Door No.", "Model", "Brand", "Department / Project", "Plate No. (EN)", "Plate No. (AR)", "GPS installed", "Dashcam installed", "Weight sensor"];
    const lines = [header.map(cell).join(",")];
    for (const a of items) {
      const yn = (v) => (v ? "Yes" : "No");
      lines.push([a.assetNo, a.description, a.maker, a.department ? a.department.name : "", a.plateNoEn, a.plateNoAr, yn(a.gpsInstalled), yn(a.dashcamInstalled), yn(a.weightSensor)].map(cell).join(","));
    }
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="assets-${stamp}.csv"`);
    res.send("﻿" + lines.join("\r\n") + "\r\n");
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
