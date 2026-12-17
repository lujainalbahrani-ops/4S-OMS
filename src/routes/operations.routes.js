"use strict";

const express = require("express");
const AppError = require("../utils/AppError");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const { buildWorkbook } = require("../utils/xlsxWriter");
const audit = require("../services/audit.service");
const operations = require("../services/operations.service");

const ok = (res, data) => res.status(200).json({ success: true, data });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CATEGORIES = ["gps", "dashcam", "weight_sensor", "pwas"];
const OPS = ["new", "sim", "dev", "rem", "cfg", "mnt", "ai"];
const STATUSES = ["pending", "approved", "rejected"];

/** Read and check the report filters from the query string. */
function filters(q) {
  const s = (v, max = 80) => String(v ?? "").trim().slice(0, max);
  const f = {
    technician: s(q.technician) || null,
    departmentId: s(q.departmentId) || null,
    category: s(q.category) || null,
    operation: s(q.operation) || null,
    from: s(q.from, 10) || null,
    to: s(q.to, 10) || null,
    status: s(q.status) || null,
    q: s(q.q, 60) || null,
    drillTechnician: s(q.drillTechnician) || null,
    drillOperation: s(q.drillOperation) || null,
  };
  const errors = [];
  if (f.departmentId && !UUID.test(f.departmentId)) errors.push({ field: "departmentId", message: "Unknown department / project" });
  if (f.category && !CATEGORIES.includes(f.category)) errors.push({ field: "category", message: "Unknown device" });
  if (f.operation && !OPS.includes(f.operation)) errors.push({ field: "operation", message: "Unknown operation type" });
  if (f.drillOperation && !OPS.includes(f.drillOperation)) errors.push({ field: "drillOperation", message: "Unknown operation type" });
  if (f.status && !STATUSES.includes(f.status)) errors.push({ field: "status", message: "Unknown status" });
  ["from", "to"].forEach((k) => {
    if (f[k] && (!DAY.test(f[k]) || Number.isNaN(Date.parse(`${f[k]}T00:00:00Z`)))) errors.push({ field: k, message: "Use a date (YYYY-MM-DD)" });
  });
  if (errors.length) throw AppError.validation(errors);
  return f;
}

/** /api/admin/operations: the Operations page and its Excel report (operations.view). */
function createOperationsRouter() {
  const r = express.Router();
  r.use(requirePermission(PERMISSIONS.OPERATIONS_VIEW));
  r.get("/", async (req, res) => ok(res, await operations.report(filters(req.query))));
  r.get("/export", async (req, res) => {
    const f = filters(req.query);
    const { summary, items } = await operations.exportRows(f);
    const period = f.from || f.to ? `${f.from || "start"} to ${f.to || "today"}` : "All dates";
    const notes = [
      "Technician Operations Report — 4S-OMS : Operations & Maintenance System",
      `Period: ${period}`,
      `Filters: ${[f.technician || "All technicians", f.category || "All devices", f.operation || "All operation types", f.status ? operations.STATUS_LABEL[f.status] : "All statuses"].join(" · ")}`,
      `Generated ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC by ${req.principal.displayName || req.principal.email}`,
      "",
      `Operations: ${summary.kpis.total} · Approved: ${summary.kpis.approved} · Pending approval: ${summary.kpis.pending} · Rejected: ${summary.kpis.rejected}`,
    ];
    const sumCols = [{ header: "Technician", width: 24 }]
      .concat(operations.TYPE_COLS.map(([, label]) => ({ header: label, width: 14 })))
      .concat([{ header: "Total", width: 10 }, { header: "Approved", width: 11 }, { header: "Rejected", width: 11 }, { header: "Pending", width: 10 }]);
    const sumRow = (t) => [t.technician, ...operations.TYPE_COLS.map(([k]) => t[k]), t.total, t.approved, t.rejected, t.pending];
    const buf = buildWorkbook([
      { name: "Report", notes },
      { name: "Summary", columns: sumCols, rows: summary.technicians.map(sumRow).concat(summary.technicians.length > 1 ? [sumRow(summary.total)] : []), totalRow: summary.technicians.length > 1 },
      {
        name: "Operations",
        columns: [
          { header: "Transaction", width: 16, kind: "text" }, { header: "Asset No.", width: 14, kind: "text" }, { header: "Department / Project", width: 24 },
          { header: "Device", width: 14 }, { header: "Operation", width: 20 }, { header: "Technician", width: 20 }, { header: "Performed", width: 18 },
          { header: "Reviewer", width: 20 }, { header: "Status", width: 18 },
        ],
        rows: items.map((o) => [
          o.reference, o.assetNo, o.department || "", o.categoryLabel, o.operationLabel, o.technician,
          new Date(o.performedAt).toLocaleString("en-GB", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }),
          o.reviewer || "", operations.STATUS_LABEL[o.status] + (o.returned ? " (returned)" : ""),
        ]),
      },
    ]);
    const name = `operations-report-${new Date().toISOString().slice(0, 10)}.xlsx`;
    await audit.recordExport(req, { what: "Operations report", fileName: name, rows: items.length, filters: f });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(buf);
  });
  return r;
}

module.exports = { createOperationsRouter };
