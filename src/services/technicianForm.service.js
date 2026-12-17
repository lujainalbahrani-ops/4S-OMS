"use strict";

const db = require("../config/db");
const AppError = require("../utils/AppError");
const audit = require("./audit.service");
const notifications = require("./notifications.service");

/**
 * The technician form (Sprint 3; mockup "Technician App", CR-1 / CR-2).
 *
 * Technicians do not sign in: they reach the form through the shared link,
 * pick their name from the Technician List and submit one operation at a time.
 * Nothing changes on the asset until an administrator approves (Sprint 4). The
 * chosen device / SIM / AI camera are reserved at once so nobody else can pick
 * them. After submitting, the technician only sees the transaction reference.
 *
 * The rules below are checked again on the server; the form only mirrors them:
 *   - GPS / Dashcam: New installation (none installed yet; a Dashcam needs a
 *     GPS), SIM replacement, Device replacement, Removal (a GPS cannot be
 *     removed while a Dashcam or a weight sensor is on the asset),
 *     Configuration, Maintenance; Dashcam also Replace AI camera.
 *   - Weight sensor: Installation (needs a GPS), Removal, Maintenance.
 *   - PWAS: Install (with the model), Remove, Maintenance.
 *   - Only Available, unreserved, not-installed items of the right type are
 *     offered; SIMs must be M2MLight. One operation per asset and category may
 *     wait for approval at a time.
 *   - Maintenance changes nothing on the asset, so it does not wait for approval:
 *     it is recorded at once (approved, with no approver) with its photos and notes
 *     (decision 5 Dec 2026).
 *   - A PWAS Install on an asset already in the system does not wait for approval either:
 *     the PWAS is recorded on the asset at once, so technicians who find a PWAS that was
 *     never recorded can record it and then its maintenance (decision 17 Dec 2026). On a
 *     new asset it still waits, because the asset itself is only created on approval.
 */

const CATEGORIES = ["gps", "dashcam", "weight_sensor", "pwas"];
const OPS_BY_CATEGORY = {
  gps: ["new", "sim", "dev", "rem", "cfg", "mnt"],
  dashcam: ["new", "sim", "dev", "rem", "cfg", "mnt", "ai"],
  weight_sensor: ["new", "rem", "mnt"],
  pwas: ["new", "rem", "mnt"],
};
const OP_LABEL = { new: "New installation", sim: "SIM replacement", dev: "Device replacement", rem: "Removal", cfg: "Configuration", mnt: "Maintenance", ai: "Replace AI camera" };
const CAT_LABEL = { gps: "GPS", dashcam: "Dashcam", weight_sensor: "Weight sensor", pwas: "PWAS" };
const DEVICE_GOES_TO = ["available", "maintenance", "defective"];
const SIM_BECOMES = ["available", "defective"];
/** Why a device is removed (decision 9 Dec 2026): required on every Removal; "other" needs the reason typed. */
const REMOVAL_REASONS = {
  inside_plant: "Going inside the plant",
  removal_request: "Removal request received",
  sold_asset: "Sold asset",
  not_operational: "Asset not operational",
  other: "Other",
};

const bad = (message, field = "form") => AppError.validation([{ field, message }]);
const text = (v, max) => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
};
const like = (q) => `%${String(q || "").replace(/[\s%_\\]/g, "")}%`;

// ------------------------------------------------------------------ lookups
async function session() {
  const [techs, models] = await Promise.all([
    db.query("SELECT id, display_name FROM technicians WHERE is_active ORDER BY lower(display_name)"),
    db.query("SELECT DISTINCT model FROM pwas_units ORDER BY model"),
  ]);
  return {
    technicians: techs.rows.map((t) => ({ id: t.id, name: t.display_name })),
    pwasModels: models.rows.map((m) => m.model),
    serverTime: new Date().toISOString(),
  };
}

async function searchAssets({ ownership = "company", q } = {}) {
  const { rows } = await db.query(
    `SELECT id, asset_no, description, maker FROM assets
      WHERE ownership = $1 AND ($2::text = '%%' OR replace(asset_no, ' ', '') ILIKE $2 OR description ILIKE $3 OR maker ILIKE $3)
      ORDER BY (replace(asset_no, ' ', '') ILIKE $4) DESC, asset_no LIMIT 15`,
    [ownership === "rental" ? "rental" : "company", like(q), `%${String(q || "").trim()}%`, `${String(q || "").replace(/\s+/g, "")}%`]
  );
  return rows.map((r) => ({ id: r.id, assetNo: r.asset_no, description: [r.maker, r.description].filter(Boolean).join(" · ") || null }));
}

/** What is installed on the asset, as the form needs it (no driver, department or history). */
async function loadState(client, assetId) {
  const asset = (await client.query("SELECT id, asset_no, description, maker, ownership FROM assets WHERE id = $1", [assetId])).rows[0];
  if (!asset) return null;
  const inst = (await client.query(
    `SELECT i.id, i.device_type, i.device_id, i.sim_card_id, i.ai_camera_id, v.imei, v.serial_number, v.configuration_status,
            ai.serial_number AS ai_serial, s.iccid, s.msisdn, s.profile
       FROM installations i JOIN devices v ON v.id = i.device_id
       LEFT JOIN devices ai ON ai.id = i.ai_camera_id LEFT JOIN sim_cards s ON s.id = i.sim_card_id
      WHERE i.asset_id = $1 AND i.removed_at IS NULL`,
    [assetId]
  )).rows;
  const ws = (await client.query("SELECT 1 FROM equipment_records WHERE asset_id = $1 AND equipment_type = 'weight_sensor' AND removed_at IS NULL", [assetId])).rows.length > 0;
  const pwas = (await client.query("SELECT model FROM pwas_units WHERE asset_no = upper(replace($1, ' ', '')) AND removed_at IS NULL", [asset.asset_no])).rows[0] || null;
  const pending = (await client.query("SELECT reference, category, operation FROM transactions WHERE asset_id = $1 AND status = 'pending' ORDER BY submitted_at", [assetId])).rows;
  const dto = (x) => x && {
    installationId: x.id, deviceId: x.device_id, simId: x.sim_card_id, aiId: x.ai_camera_id,
    imei: x.imei, serialNumber: x.serial_number, configured: x.configuration_status === "configured",
    aiCamera: x.ai_serial, sim: x.iccid ? { iccid: x.iccid, msisdn: x.msisdn, profile: x.profile } : null,
  };
  return {
    id: asset.id,
    assetNo: asset.asset_no,
    description: [asset.maker, asset.description].filter(Boolean).join(" · ") || null,
    ownership: asset.ownership,
    gps: dto(inst.find((x) => x.device_type === "gps")),
    dashcam: dto(inst.find((x) => x.device_type === "dashcam")),
    weightSensor: ws,
    pwas: pwas ? { model: pwas.model } : null,
    pending: pending.map((p) => ({ reference: p.reference, category: p.category, operation: p.operation })),
  };
}

/** The asset state for the form, without internal ids. */
async function assetState(assetId) {
  const s = await loadState(db, assetId);
  if (!s) throw AppError.notFound("Asset not found");
  const pub = (x) => x && { imei: x.imei, serialNumber: x.serialNumber, configured: x.configured, aiCamera: x.aiCamera, sim: x.sim };
  return { ...s, gps: pub(s.gps), dashcam: pub(s.dashcam) };
}

const FREE_DEVICE = `d.inventory_status = 'available'
  AND NOT EXISTS (SELECT 1 FROM inventory_reservations r WHERE r.device_id = d.id AND r.released_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM installations i WHERE (i.device_id = d.id OR i.ai_camera_id = d.id) AND i.removed_at IS NULL)`;
const FREE_SIM = `s.profile = 'm2mlight' AND s.status = 'available'
  AND NOT EXISTS (SELECT 1 FROM inventory_reservations r WHERE r.sim_card_id = s.id AND r.released_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM installations i WHERE i.sim_card_id = s.id AND i.removed_at IS NULL)`;

/** Items a technician may pick: Available, unreserved, not installed, of the right type. */
async function stock({ category, kind, q }) {
  if (!["gps", "dashcam"].includes(category)) throw bad("Choose GPS or Dashcam");
  if (kind === "sim") {
    const { rows } = await db.query(
      `SELECT s.id, s.iccid, s.msisdn, s.provider_status FROM sim_cards s
        WHERE s.sim_category = $1 AND ${FREE_SIM} AND (s.iccid ILIKE $2 OR coalesce(s.msisdn, '') ILIKE $2)
        ORDER BY s.iccid LIMIT 20`,
      [category, like(q)]
    );
    return rows.map((r) => ({ id: r.id, label: r.iccid, detail: [r.msisdn, r.provider_status === "active" ? "Active" : "Inactive"].filter(Boolean).join(" · ") }));
  }
  const type = kind === "ai" ? "ai_camera" : category;
  if (kind === "ai" && category !== "dashcam") throw bad("AI cameras go with a Dashcam");
  const { rows } = await db.query(
    `SELECT d.id, d.imei, d.serial_number, d.configuration_status FROM devices d
      WHERE d.device_type = $1 AND ${FREE_DEVICE} AND (coalesce(d.imei, '') ILIKE $2 OR coalesce(d.serial_number, '') ILIKE $2)
      ORDER BY coalesce(d.imei, d.serial_number) LIMIT 20`,
    [type, like(q)]
  );
  return rows.map((r) => ({
    id: r.id,
    label: r.imei || r.serial_number,
    detail: type === "ai_camera" ? "AI camera" : [r.configuration_status === "configured" ? "Configured" : "Requires configuration", r.serial_number ? `Serial ${r.serial_number}` : null].filter(Boolean).join(" · "),
  }));
}

/**
 * Everything the form needs to work without signal (offline mode, 3 Dec 2026): technicians,
 * PWAS models, every asset with what is installed and what is waiting, and the stock a
 * technician may pick. Kept on the phone and refreshed when there is signal. The server
 * checks everything again when a queued operation is sent.
 */
async function offlinePack() {
  const [base, assets, inst, ws, pwas, pending, devices, sims] = await Promise.all([
    session(),
    db.query("SELECT id, asset_no, description, maker, ownership FROM assets ORDER BY asset_no"),
    db.query(
      `SELECT i.asset_id, i.device_type, v.imei, v.serial_number, v.configuration_status, ai.serial_number AS ai_serial, s.iccid, s.msisdn, s.profile
         FROM installations i JOIN devices v ON v.id = i.device_id
         LEFT JOIN devices ai ON ai.id = i.ai_camera_id LEFT JOIN sim_cards s ON s.id = i.sim_card_id
        WHERE i.removed_at IS NULL`
    ),
    db.query("SELECT DISTINCT asset_id FROM equipment_records WHERE equipment_type = 'weight_sensor' AND removed_at IS NULL"),
    db.query("SELECT asset_no, model FROM pwas_units WHERE removed_at IS NULL"),
    db.query("SELECT asset_id, reference, category, operation FROM transactions WHERE status = 'pending' AND asset_id IS NOT NULL ORDER BY submitted_at"),
    db.query(`SELECT d.id, d.device_type, d.imei, d.serial_number, d.configuration_status FROM devices d WHERE d.device_type IN ('gps', 'dashcam', 'ai_camera') AND ${FREE_DEVICE} ORDER BY coalesce(d.imei, d.serial_number)`),
    db.query(`SELECT s.id, s.sim_category, s.iccid, s.msisdn, s.provider_status FROM sim_cards s WHERE s.sim_category IN ('gps', 'dashcam') AND ${FREE_SIM} ORDER BY s.iccid`),
  ]);
  const key = (no) => String(no || "").replace(/\s+/g, "").toUpperCase();
  const pub = (x) => x && { imei: x.imei, serialNumber: x.serial_number, configured: x.configuration_status === "configured", aiCamera: x.ai_serial, sim: x.iccid ? { iccid: x.iccid, msisdn: x.msisdn, profile: x.profile } : null };
  const byAsset = new Map();
  for (const x of inst.rows) {
    if (!byAsset.has(x.asset_id)) byAsset.set(x.asset_id, {});
    byAsset.get(x.asset_id)[x.device_type] = pub(x);
  }
  const wsSet = new Set(ws.rows.map((r) => r.asset_id));
  const pwasBy = new Map(pwas.rows.map((r) => [key(r.asset_no), r.model]));
  const pendingBy = new Map();
  for (const p of pending.rows) {
    if (!pendingBy.has(p.asset_id)) pendingBy.set(p.asset_id, []);
    pendingBy.get(p.asset_id).push({ reference: p.reference, category: p.category, operation: p.operation });
  }
  const stock = { gps: { device: [], sim: [] }, dashcam: { device: [], sim: [], ai: [] } };
  for (const d of devices.rows) {
    const item = {
      id: d.id,
      label: d.imei || d.serial_number,
      detail: d.device_type === "ai_camera" ? "AI camera" : [d.configuration_status === "configured" ? "Configured" : "Requires configuration", d.serial_number ? `Serial ${d.serial_number}` : null].filter(Boolean).join(" · "),
      search: [d.imei, d.serial_number].filter(Boolean).join(" "),
    };
    if (d.device_type === "ai_camera") stock.dashcam.ai.push(item);
    else stock[d.device_type].device.push(item);
  }
  for (const s of sims.rows) {
    stock[s.sim_category].sim.push({ id: s.id, label: s.iccid, detail: [s.msisdn, s.provider_status === "active" ? "Active" : "Inactive"].filter(Boolean).join(" · "), search: [s.iccid, s.msisdn].filter(Boolean).join(" ") });
  }
  return {
    ...base,
    generatedAt: new Date().toISOString(),
    assets: assets.rows.map((a) => {
      const i = byAsset.get(a.id) || {};
      const model = pwasBy.get(key(a.asset_no));
      return {
        id: a.id, assetNo: a.asset_no, description: [a.maker, a.description].filter(Boolean).join(" · ") || null, ownership: a.ownership,
        gps: i.gps || null, dashcam: i.dashcam || null, weightSensor: wsSet.has(a.id), pwas: model ? { model } : null, pending: pendingBy.get(a.id) || [],
      };
    }),
    stock,
  };
}

// ------------------------------------------------------------------- submit
function parse(fields) {
  const f = {
    technicianId: text(fields.technicianId, 40),
    ownership: fields.ownership === "rental" ? "rental" : "company",
    assetId: text(fields.assetId, 40),
    category: fields.category,
    operation: fields.operation,
    newDeviceId: text(fields.newDeviceId, 40),
    newSimId: text(fields.newSimId, 40),
    newAiId: text(fields.newAiId, 40),
    oldDeviceGoesTo: text(fields.oldDeviceGoesTo, 20),
    oldSimBecomes: text(fields.oldSimBecomes, 20),
    oldAiGoesTo: text(fields.oldAiGoesTo, 20),
    pwasModel: text(fields.pwasModel, 40),
    performedAt: text(fields.performedAt, 40),
    notes: text(fields.notes, 1000),
    removalReason: text(fields.removalReason, 40),
    removalReasonOther: text(fields.removalReasonOther, 200),
    clientId: text(fields.clientId, 40),
    capturedOffline: ["1", "true", "yes"].includes(String(fields.capturedOffline || "").toLowerCase()),
  };
  if (fields.newAssetNo) {
    f.newAsset = {
      reason: fields.newAssetReason === "rental_asset" ? "rental_asset" : "new_asset",
      no: String(fields.newAssetNo).trim().toUpperCase(),
      type: text(fields.newAssetType, 80),
      chassis5: String(fields.newAssetChassis5 || "").trim().toUpperCase(),
      plate: text(fields.newAssetPlate, 30),
    };
  }
  return f;
}

/** Recorded at once (approved, no approver): Maintenance, and a PWAS Install on an asset already in the system. */
const recordsAtOnce = (cat, op, isNewAsset) => op === "mnt" || (cat === "pwas" && op === "new" && !isNewAsset);

const uuidOk = (v) => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
/** The GPS New installation waiting for approval on this asset, if any (Dashcam / weight sensor may follow it). */
const gpsNewWaiting = (state) => state.pending.find((p) => p.category === "gps" && p.operation === "new") || null;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Check one submission against the rules and what is in the system, inside the
 * caller's transaction (rows are locked so two technicians cannot take the same
 * item). Returns what to store.
 */
async function check(c, f) {
  if (!uuidOk(f.technicianId)) throw bad("Select your name", "technicianId");
  const tech = (await c.query("SELECT id, display_name FROM technicians WHERE id = $1 AND is_active", [f.technicianId])).rows[0];
  if (!tech) throw bad("Select your name from the list", "technicianId");
  if (!CATEGORIES.includes(f.category)) throw bad("Choose the device category", "category");
  if (!OPS_BY_CATEGORY[f.category].includes(f.operation)) throw bad("Choose the operation", "operation");
  const performed = f.performedAt ? new Date(f.performedAt) : null;
  if (!performed || Number.isNaN(performed.getTime())) throw bad("Enter the date performed", "performedAt");
  if (performed.getTime() > Date.now() + 10 * 60 * 1000) throw bad("Date performed cannot be in the future", "performedAt");
  if (performed.getFullYear() < 2015) throw bad("Date performed is not valid", "performedAt");

  // Asset: an existing one, or a new / rental asset created only when approved.
  let state = null;
  let newAsset = null;
  if (f.newAsset) {
    const a = f.newAsset;
    if (!/^[A-Z0-9-]{1,10}$/.test(a.no)) throw bad("Asset Number: letters, digits and “-” only (max 10 characters)", "newAssetNo");
    if (!/^[A-Z0-9]{5}$/.test(a.chassis5)) throw bad("Chassis — last 5: exactly 5 letters or digits", "newAssetChassis5");
    const exists = (await c.query("SELECT asset_no FROM assets WHERE upper(replace(asset_no, ' ', '')) = $1", [a.no])).rows[0];
    if (exists) throw bad(`Asset ${exists.asset_no} already exists — select it from the list`, "newAssetNo");
    // Operations already waiting on this new asset (it is created when its first operation is approved).
    const waiting = (await c.query("SELECT reference, category, operation FROM transactions WHERE status = 'pending' AND new_asset_no = $1 ORDER BY submitted_at", [a.no])).rows;
    const gpsWaiting = waiting.find((w) => w.category === "gps" && w.operation === "new");
    // Installed together: a Dashcam or weight sensor may follow the GPS installation that is waiting for approval.
    const follows = gpsWaiting && f.operation === "new" && (f.category === "dashcam" || f.category === "weight_sensor");
    if (waiting.length && !follows && !waiting.some((w) => w.category === f.category)) {
      throw bad(`Asset ${a.no} is already waiting for approval (${waiting[0].reference}). Only a Dashcam or weight sensor installation can be added after its GPS installation.`, "newAssetNo");
    }
    if (!waiting.length && !(f.operation === "new" && (f.category === "gps" || f.category === "pwas"))) {
      throw bad("A new asset has nothing installed yet: start with a GPS New installation (or a PWAS Install)", "operation");
    }
    newAsset = a;
    state = { gps: null, dashcam: null, weightSensor: false, pwas: null, pending: waiting.map((w) => ({ reference: w.reference, category: w.category, operation: w.operation })) };
  } else {
    if (!uuidOk(f.assetId)) throw bad("Select the asset (or add it)", "assetId");
    await c.query("SELECT id FROM assets WHERE id = $1 FOR UPDATE", [f.assetId]);
    state = await loadState(c, f.assetId);
    if (!state) throw bad("Select the asset (or add it)", "assetId");
  }
  const sameWaiting = state.pending.find((p) => p.category === f.category);
  if (sameWaiting) throw new AppError(409, "OPERATION_PENDING", `${CAT_LABEL[f.category]} on this asset already has an operation waiting for approval (${sameWaiting.reference}).`);

  const cat = f.category;
  const op = f.operation;
  const out = { tech, newAsset, state, cat, op, performed, reserve: [], store: {} };
  if (op === "rem") {
    if (!Object.hasOwn(REMOVAL_REASONS, f.removalReason)) throw bad("Choose the reason for the removal", "removalReason");
    out.store.removalReason = f.removalReason;
    if (f.removalReason === "other") {
      if (!f.removalReasonOther) throw bad("Type the reason for the removal", "removalReasonOther");
      out.store.removalReasonOther = f.removalReasonOther;
    }
  }
  const name = state.assetNo || newAsset.no;

  // Weight sensor and PWAS: installed / not installed only.
  if (cat === "weight_sensor") {
    if (op === "new" && state.weightSensor) throw bad(`${name} already has a weight sensor. Use Removal if it has been taken off.`);
    if (op === "new" && !state.gps && !gpsNewWaiting(state)) throw bad(`${name} has no GPS installed. A weight sensor can only be recorded on an asset that has a GPS (installed, or its GPS installation waiting for approval).`);
    if ((op === "rem" || op === "mnt") && !state.weightSensor) throw bad(`${name} has no weight sensor recorded.`);
    return out;
  }
  if (cat === "pwas") {
    if (op === "new" && state.pwas) throw bad(`${name} already has a PWAS installed. Use Remove if it has been taken off.`);
    if (op === "rem" && !state.pwas) throw bad(`${name} has no PWAS recorded. Use Install instead.`);
    if (op === "mnt" && !state.pwas) throw bad(`${name} has no PWAS recorded. Maintenance needs an installed PWAS: if there is one on the asset, record its Install first (no approval needed), then its Maintenance.`);
    if (op === "new") {
      if (!f.pwasModel) throw bad("Choose the PWAS model", "pwasModel");
      out.store.pwasModel = f.pwasModel.toUpperCase();
    }
    return out;
  }

  // GPS / Dashcam
  const cur = state[cat];
  if (op === "new" && cur) throw bad(`${name} already has a ${CAT_LABEL[cat]} installed (${cur.imei}). Use Device replacement or Removal instead.`);
  if (op !== "new" && !cur) throw bad(`No ${CAT_LABEL[cat]} is installed on ${name}. ${OP_LABEL[op]} needs an installed ${CAT_LABEL[cat]}.`);
  if (cat === "dashcam" && op === "new" && !state.gps && !gpsNewWaiting(state)) {
    const gpsWaiting = state.pending.find((p) => p.category === "gps");
    throw bad(`${name} has no GPS installed. A Dashcam can only be installed on an asset that has a GPS (installed, or its GPS installation waiting for approval)${gpsWaiting ? `; the waiting GPS operation ${gpsWaiting.reference} is not a New installation` : ""}.`);
  }
  if (cat === "gps" && op === "rem" && state.dashcam) throw bad(`${name} also has a Dashcam installed. A Dashcam cannot stay on an asset without a GPS. Remove the Dashcam first, or use Device replacement to swap the GPS.`);
  if (cat === "gps" && op === "rem" && state.weightSensor) throw bad(`${name} also has a weight sensor recorded. A weight sensor cannot stay on an asset without a GPS. Remove the weight sensor first, or use Device replacement to swap the GPS.`);
  if (op === "ai" && !cur.aiId) throw bad(`No AI camera is recorded on the Dashcam of ${name}. Replace AI camera needs an existing AI camera.`);

  const takeDevice = async (id, type, label, field) => {
    if (!uuidOk(id)) throw bad(`Select the ${label}`, field);
    const d = (await c.query(
      `SELECT d.id, d.imei, d.serial_number FROM devices d WHERE d.id = $1 AND d.device_type = $2 AND ${FREE_DEVICE} FOR UPDATE OF d`,
      [id, type]
    )).rows[0];
    if (!d) throw bad(`The ${label} you chose is no longer available. Choose another one.`, field);
    out.reserve.push({ deviceId: d.id });
    return d;
  };
  const takeSim = async (id, field) => {
    if (!uuidOk(id)) throw bad(`Select the new ${CAT_LABEL[cat]} SIM`, field);
    const s = (await c.query(`SELECT s.id, s.iccid FROM sim_cards s WHERE s.id = $1 AND s.sim_category = $2 AND ${FREE_SIM} FOR UPDATE OF s`, [id, cat])).rows[0];
    if (!s) throw bad(`The SIM you chose is no longer available. Choose another one.`, field);
    out.reserve.push({ simId: s.id });
    return s;
  };
  const deviceDisposition = (v, label, field) => {
    if (!DEVICE_GOES_TO.includes(v)) throw bad(`${label}: choose Available stock, Maintenance or Defective`, field);
    return v;
  };
  const simDisposition = (v, field) => {
    if (!cur.sim) return null;
    if (cur.sim.profile === "public") return "public"; // a Public SIM always stays Public
    if (!SIM_BECOMES.includes(v)) throw bad("Old SIM: choose Available or Defective", field);
    return v;
  };

  if (op === "new") {
    out.store.newDeviceId = (await takeDevice(f.newDeviceId, cat, `new ${CAT_LABEL[cat]} device`, "newDeviceId")).id;
    out.store.newSimId = (await takeSim(f.newSimId, "newSimId")).id;
    if (cat === "dashcam" && f.newAiId) out.store.newAiId = (await takeDevice(f.newAiId, "ai_camera", "AI camera", "newAiId")).id;
  }
  if (op === "sim") {
    out.store.newSimId = (await takeSim(f.newSimId, "newSimId")).id;
    out.store.oldSimBecomes = simDisposition(f.oldSimBecomes, "oldSimBecomes");
  }
  if (op === "dev") {
    out.store.newDeviceId = (await takeDevice(f.newDeviceId, cat, `new ${CAT_LABEL[cat]} device`, "newDeviceId")).id;
    out.store.newSimId = (await takeSim(f.newSimId, "newSimId")).id;
    out.store.oldDeviceGoesTo = deviceDisposition(f.oldDeviceGoesTo, "Old device", "oldDeviceGoesTo");
    out.store.oldSimBecomes = simDisposition(f.oldSimBecomes, "oldSimBecomes");
  }
  if (op === "rem") {
    out.store.oldDeviceGoesTo = deviceDisposition(f.oldDeviceGoesTo, "Removed device", "oldDeviceGoesTo");
    out.store.oldSimBecomes = simDisposition(f.oldSimBecomes, "oldSimBecomes");
    if (cat === "dashcam" && cur.aiId) out.store.oldAiGoesTo = deviceDisposition(f.oldAiGoesTo, "Removed AI camera", "oldAiGoesTo");
  }
  if (op === "ai") {
    out.store.newAiId = (await takeDevice(f.newAiId, "ai_camera", "new AI camera", "newAiId")).id;
    out.store.oldAiGoesTo = deviceDisposition(f.oldAiGoesTo, "Old AI camera", "oldAiGoesTo");
  }
  return out;
}

/**
 * Store a submission with its photos. files: [{ storageKey, originalName, mimeType, sizeBytes, sha256 }]
 * (already saved privately by the upload middleware; the caller deletes them if this fails).
 */
const summaryText = (cat, op, assetLabel) =>
  `${cat === "pwas" && op === "new" ? "Install" : cat === "pwas" && op === "rem" ? "Remove" : cat === "weight_sensor" && op === "new" ? "Installation" : OP_LABEL[op]} · ${CAT_LABEL[cat]} · Asset ${assetLabel}`;

/** An operation already stored with this phone-made id (sent twice): its receipt, or null. */
async function earlierSubmission(c, clientId) {
  const r = (await c.query(
    `SELECT t.reference, t.category, t.operation, t.status, t.decided_by_user_id, coalesce(a.asset_no, t.new_asset_no || ' (new asset)') AS asset_label
       FROM transactions t LEFT JOIN assets a ON a.id = t.asset_id WHERE t.client_submission_id = $1`,
    [clientId]
  )).rows[0];
  if (!r) return null;
  const recorded = r.status === "approved" && !r.decided_by_user_id && (r.operation === "mnt" || (r.category === "pwas" && r.operation === "new"));
  return { reference: r.reference, summary: summaryText(r.category, r.operation, r.asset_label), recorded, duplicate: true };
}

async function submit(link, fields, files, requestId) {
  const f = parse(fields);
  if (f.clientId && !UUID_RE.test(f.clientId)) throw bad("The operation id from the phone is not valid", "clientId");
  // Sent again by the phone (e.g. the first answer was lost): return the first receipt, store nothing.
  if (f.clientId) {
    const earlier = await earlierSubmission(db, f.clientId);
    if (earlier) return earlier;
  }
  if (!files || !files.length) throw bad("Add at least one photo", "photos");
  return db.withTransaction(async (c) => {
    if (f.clientId) {
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [f.clientId]);
      const earlier = await earlierSubmission(c, f.clientId);
      if (earlier) return earlier;
    }
    const v = await check(c, f);
    const year = new Date().getFullYear();
    const seq = (await c.query("SELECT nextval('transaction_reference_seq') AS n")).rows[0].n;
    const reference = `TX-${year}-${String(seq).padStart(6, "0")}`;
    const s = v.state;
    const snap = (x) => x && { imei: x.imei, serialNumber: x.serialNumber, configured: x.configured, aiCamera: x.aiCamera, sim: x.sim };
    const before = { assetNo: s.assetNo || null, gps: snap(s.gps), dashcam: snap(s.dashcam), weightSensor: s.weightSensor, pwas: s.pwas };
    // Maintenance and a PWAS Install on an existing asset: recorded at once (no approver; nothing reserved).
    const recorded = recordsAtOnce(v.cat, v.op, Boolean(v.newAsset));
    const { rows } = await c.query(
      `INSERT INTO transactions (reference, technician_id, technician_name, ownership, asset_id,
              new_asset_reason, new_asset_no, new_asset_type, new_asset_chassis5, new_asset_plate,
              category, operation, new_device_id, new_sim_card_id, new_ai_camera_id,
              old_device_goes_to, old_sim_becomes, old_ai_goes_to, pwas_model, before_state, performed_at, notes, access_link_id,
              client_submission_id, captured_offline,
              status, decided_at, applied_changes, removal_reason, removal_reason_other)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25,
               CASE WHEN $26::boolean THEN 'approved' ELSE 'pending' END, CASE WHEN $26::boolean THEN now() END,
               CASE WHEN $26::boolean THEN '{"devices":[],"sims":[],"configured":[],"opened":[],"closed":[]}'::jsonb END, $27, $28)
       RETURNING id`,
      [
        reference, v.tech.id, v.tech.display_name, f.ownership, v.newAsset ? null : s.id,
        v.newAsset ? v.newAsset.reason : null, v.newAsset ? v.newAsset.no : null, v.newAsset ? v.newAsset.type : null,
        v.newAsset ? v.newAsset.chassis5 : null, v.newAsset ? v.newAsset.plate : null,
        v.cat, v.op, v.store.newDeviceId || null, v.store.newSimId || null, v.store.newAiId || null,
        v.store.oldDeviceGoesTo || null, v.store.oldSimBecomes || null, v.store.oldAiGoesTo || null, v.store.pwasModel || null,
        before, v.performed.toISOString(), f.notes, link ? link.id : null,
        f.clientId || null, f.capturedOffline, recorded,
        v.store.removalReason || null, v.store.removalReasonOther || null,
      ]
    );
    const txId = rows[0].id;
    if (recorded && v.cat === "pwas" && v.op === "new") {
      // The PWAS is on the asset from now on (one installed per asset: a PWAS import in between wins).
      const added = await c.query(
        `INSERT INTO pwas_units (asset_no, model, installed_at, installed_source, transaction_id, technician_name)
         VALUES (upper(replace($1, ' ', '')), $2, $3, 'technician', $4, $5)
         ON CONFLICT (asset_no) WHERE removed_at IS NULL DO NOTHING`,
        [s.assetNo, v.store.pwasModel, v.performed.toISOString(), txId, v.tech.display_name]
      );
      if (!added.rowCount) throw bad(`${s.assetNo} already has a PWAS installed. Use Remove if it has been taken off.`);
    }
    for (const r of v.reserve) {
      await c.query("INSERT INTO inventory_reservations (transaction_id, device_id, sim_card_id) VALUES ($1, $2, $3)", [txId, r.deviceId || null, r.simId || null]);
      if (r.deviceId) await c.query("UPDATE devices SET inventory_status = 'reserved', status_changed_at = now(), updated_at = now() WHERE id = $1", [r.deviceId]);
    }
    for (const file of files) {
      await c.query(
        "INSERT INTO attachments (transaction_id, storage_key, original_name, mime_type, size_bytes, sha256) VALUES ($1, $2, $3, $4, $5, $6)",
        [txId, file.storageKey, file.originalName || null, file.mimeType, file.sizeBytes, file.sha256]
      );
    }
    const assetLabel = s.assetNo || `${v.newAsset.no} (new asset)`;
    await audit.record(c, {
      actor: { userId: null, label: `Technician ${v.tech.display_name}` }, action: recorded ? "transaction.recorded" : "transaction.submitted", entityType: "transaction", entityId: txId,
      entityLabel: reference,
      after: { asset: assetLabel, category: CAT_LABEL[v.cat], operation: OP_LABEL[v.op], photos: files.length, ...(v.store.removalReason ? { removalReason: REMOVAL_REASONS[v.store.removalReason] + (v.store.removalReasonOther ? `: ${v.store.removalReasonOther}` : "") } : {}), reserved: v.reserve.length, capturedOffline: f.capturedOffline, ...(recorded ? { approval: v.op === "mnt" ? "not needed (maintenance)" : "not needed (PWAS installation)" } : {}) },
      requestId,
    });
    if (!recorded) {
      await notifications.create(c, {
        type: "operation.submitted", permission: "operations.approve", link: `/admin/approvals.html?tx=${txId}`, entityType: "transaction", entityId: txId,
        title: `New operation to review: ${OP_LABEL[v.op]} · ${CAT_LABEL[v.cat]} · ${assetLabel}`,
        body: `${reference} submitted by ${v.tech.display_name}${f.capturedOffline ? " (recorded offline, sent later)" : ""}.`,
      });
    }
    return { reference, summary: summaryText(v.cat, v.op, assetLabel), recorded };
  });
}

module.exports = { FREE_DEVICE, FREE_SIM, REMOVAL_REASONS, session, searchAssets, assetState, stock, offlinePack, submit, loadState, OPS_BY_CATEGORY };
