"use strict";

const db = require("../config/db");
const tx = require("./transactions.service");

/**
 * Operations (CR-15; mockup "Operations"): every submitted operation and its
 * decision, with the technician report. Filters: technician, department / project
 * (the asset's department at the time of the work), device, operation type and the
 * performed date (Riyadh). KPIs, per-day and per-technician figures and the
 * technician summary use the filters; the list also filters by status and search.
 */

// Technician summary columns (mockup order).
const TYPE_COLS = [
  ["new", "Installations"], ["dev", "Device repl."], ["sim", "SIM repl."], ["rem", "Removals"],
  ["cfg", "Configuration"], ["mnt", "Maintenance"], ["ai", "AI camera repl."],
];
const STATUS_LABEL = { pending: "Pending approval", approved: "Approved", rejected: "Rejected" };

/** All operations matching the filters (the report's base set), newest first. */
async function base({ technician, departmentId, category, operation, from, to } = {}) {
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace("?", `$${params.length}`)); };
  if (technician) add("t.technician_name = ?", technician);
  if (category) add("t.category = ?", category);
  if (operation) add("t.operation = ?", operation);
  if (from) add("(t.performed_at AT TIME ZONE 'Asia/Riyadh')::date >= ?::date", from);
  if (to) add("(t.performed_at AT TIME ZONE 'Asia/Riyadh')::date <= ?::date", to);
  if (departmentId) add("dep.id = ?", departmentId);
  const { rows } = await db.query(
    `SELECT t.id, t.reference, t.status, t.category, t.operation, t.technician_name, t.performed_at, t.submitted_at, t.decided_at,
            to_char(t.performed_at AT TIME ZONE 'Asia/Riyadh', 'YYYY-MM-DD') AS day,
            coalesce(a.asset_no, t.new_asset_no) AS asset_no, t.asset_id, dep.name AS department, du.display_name AS reviewer,
            EXISTS (SELECT 1 FROM operation_returns r WHERE r.transaction_id = t.id AND r.decision IS NULL) AS is_returned
       FROM transactions t
       LEFT JOIN assets a ON a.id = t.asset_id
       LEFT JOIN users du ON du.id = t.decided_by_user_id
       LEFT JOIN LATERAL (SELECT h.department_id FROM asset_department_history h
                           WHERE h.asset_id = t.asset_id AND h.valid_from <= t.performed_at ORDER BY h.valid_from DESC LIMIT 1) dh ON true
       LEFT JOIN departments dep ON dep.id = coalesce(dh.department_id, a.department_id)
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY t.performed_at DESC, t.reference DESC
      LIMIT 50000`,
    params
  );
  return rows;
}

function itemDto(r) {
  return {
    id: r.id,
    reference: r.reference,
    assetId: r.asset_id,
    assetNo: r.asset_no,
    department: r.department,
    category: r.category,
    categoryLabel: tx.CAT_LABEL[r.category],
    operation: r.operation,
    operationLabel: tx.opLabel(r.category, r.operation),
    technician: r.technician_name,
    performedAt: r.performed_at,
    // Maintenance and a PWAS Install on an existing asset are recorded without approval (no reviewer).
    reviewer: r.status === "pending" ? null : r.reviewer || (r.status === "approved" && (r.operation === "mnt" || (r.category === "pwas" && r.operation === "new")) ? "No approval needed" : null),
    status: r.status,
    returned: r.is_returned,
  };
}

function summarize(rows) {
  const row = (name, list) => {
    const out = { technician: name, total: list.length, approved: 0, rejected: 0, pending: 0 };
    TYPE_COLS.forEach(([op]) => { out[op] = 0; });
    list.forEach((r) => { out[r.operation] += 1; out[r.status] += 1; });
    return out;
  };
  const by = new Map();
  rows.forEach((r) => { if (!by.has(r.technician_name)) by.set(r.technician_name, []); by.get(r.technician_name).push(r); });
  const techs = [...by.entries()].map(([name, list]) => row(name, list)).sort((a, b) => b.total - a.total || a.technician.localeCompare(b.technician));
  const perDay = {};
  rows.forEach((r) => { perDay[r.day] = (perDay[r.day] || 0) + 1; });
  return {
    kpis: { total: rows.length, approved: rows.filter((r) => r.status === "approved").length, pending: rows.filter((r) => r.status === "pending").length, rejected: rows.filter((r) => r.status === "rejected").length },
    perDay,
    technicians: techs,
    total: row("Total", rows),
  };
}

/** Narrow the base set to what the list shows (status chip, search, click-through). */
function narrow(rows, { status, q, drillTechnician, drillOperation }) {
  const needle = q ? q.toLowerCase() : null;
  return rows.filter((r) => (!status || r.status === status)
    && (!needle || `${r.reference} ${r.asset_no || ""}`.toLowerCase().includes(needle))
    && (!drillTechnician || r.technician_name === drillTechnician)
    && (!drillOperation || r.operation === drillOperation));
}

async function report(filters, { limit = 100 } = {}) {
  const rows = await base(filters);
  const list = narrow(rows, filters);
  const techList = (await db.query("SELECT DISTINCT technician_name FROM transactions ORDER BY 1")).rows.map((r) => r.technician_name);
  return { ...summarize(rows), listTotal: list.length, items: list.slice(0, limit).map(itemDto), technicianNames: techList, typeColumns: TYPE_COLS.map(([key, label]) => ({ key, label })) };
}

/** Rows for the Excel report: the summary and every listed operation. */
async function exportRows(filters) {
  const rows = await base(filters);
  const list = narrow(rows, filters);
  return { summary: summarize(list), items: list.map(itemDto) };
}

module.exports = { report, exportRows, TYPE_COLS, STATUS_LABEL };
