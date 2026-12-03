"use strict";

const express = require("express");
const validate = require("../middleware/validate");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const { idParam } = require("../models/access.schemas");
const schemas = require("../models/inventory.schemas");
const c = require("../controllers/inventory.controller");

/** /api/admin/devices, /api/admin/sims and /api/admin/pwas. Mounted behind requireAuth.
    Devices (incl. PWAS) use devices.view / devices.manage; SIM Cards use sims.view / sims.manage (migration 021). */
function createInventoryRouters() {
  const id = validate(idParam, "params");
  const manageSims = requirePermission(PERMISSIONS.SIMS_MANAGE);
  const manage = requirePermission(PERMISSIONS.DEVICES_MANAGE);
  const excel = express.raw({ type: ["application/octet-stream", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], limit: "15mb" });

  const sims = express.Router();
  sims.use(requirePermission(PERMISSIONS.SIMS_VIEW));
  sims.get("/", validate(schemas.simQuery, "query"), c.listSims);
  sims.get("/export", validate(schemas.simExportQuery, "query"), c.exportSims);
  sims.get("/imports", c.listSimImports);
  sims.post("/", manageSims, validate(schemas.simCreate), c.createSim);
  sims.patch("/:id/status", manageSims, id, validate(schemas.simStatusUpdate), c.updateSimStatus);
  // Preview checks the file and writes nothing; import writes.
  sims.post("/import/preview", manageSims, excel, c.previewSimImport);
  sims.post("/import", manageSims, excel, c.applySimImport);

  const pwas = express.Router();
  pwas.use(requirePermission(PERMISSIONS.DEVICES_VIEW));
  pwas.get("/", validate(schemas.pwasQuery, "query"), c.listPwas);
  pwas.get("/imports", c.listPwasImports);
  pwas.post("/:id/remove", manage, id, validate(schemas.pwasRemove), c.removePwas);
  pwas.post("/import/preview", manage, excel, c.previewPwasImport);
  pwas.post("/import", manage, excel, c.applyPwasImport);

  const devices = express.Router();
  const type = validate(schemas.deviceTypeParam, "params");
  devices.use(requirePermission(PERMISSIONS.DEVICES_VIEW));
  devices.get("/", validate(schemas.deviceQuery, "query"), c.listDevices);
  devices.get("/export", validate(schemas.deviceExportQuery, "query"), c.exportDevices);
  devices.get("/imports", validate(schemas.deviceImportsQuery, "query"), c.listDeviceImports);
  devices.post("/", manage, validate(schemas.deviceCreate), c.createDevice);
  devices.patch("/:id/status", manage, id, validate(schemas.deviceStatusUpdate), c.updateDeviceStatus);
  // Transport to another site / project (e.g. Yanbu, MGS): location only, devices that are not installed.
  devices.get("/locations", c.deviceLocations);
  devices.post("/location", manage, validate(schemas.deviceLocationMove), c.moveDevices);
  devices.post("/import/:type/preview", manage, type, excel, c.previewDeviceImport);
  devices.post("/import/:type", manage, type, excel, c.applyDeviceImport);

  // Installation sheet: links assets to their GPS / Dashcam / SIMs (brings assets into the Assets module).
  const installations = express.Router();
  installations.use(requirePermission(PERMISSIONS.DEVICES_MANAGE));
  installations.get("/imports", c.listInstallationImports);
  installations.post("/import/preview", express.raw({ type: ["application/octet-stream", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], limit: "25mb" }), c.previewInstallationImport);
  installations.post("/import", express.raw({ type: ["application/octet-stream", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], limit: "25mb" }), c.applyInstallationImport);

  return { sims, pwas, devices, installations };
}

module.exports = { createInventoryRouters };
