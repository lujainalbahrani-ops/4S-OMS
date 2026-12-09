"use strict";

const express = require("express");
const validate = require("../middleware/validate");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const { idParam } = require("../models/access.schemas");
const schemas = require("../models/masterData.schemas");
const c = require("../controllers/masterData.controller");

/** /api/admin/departments, /employees, /assets, /integrations. Mounted behind requireAuth. */
function createMasterDataRouters() {
  const id = validate(idParam, "params");

  const departments = express.Router();
  departments.get("/", requirePermission(PERMISSIONS.ASSETS_VIEW), c.listDepartments);
  departments.post("/", requirePermission(PERMISSIONS.SETTINGS_MANAGE), validate(schemas.departmentCreate), c.createDepartment);
  departments.patch("/:id", requirePermission(PERMISSIONS.SETTINGS_MANAGE), id, validate(schemas.departmentUpdate), c.updateDepartment);

  const employees = express.Router();
  employees.get("/", requirePermission(PERMISSIONS.EMPLOYEES_VIEW), validate(schemas.employeeQuery, "query"), c.listEmployees);
  // Driver picker on the asset profile: badge, name and position only (no personal data).
  employees.get("/search", requirePermission(PERMISSIONS.ASSETS_MANAGE), validate(schemas.employeeSearch, "query"), c.searchEmployees);
  // Add a driver whose badge is not in BQ EMP: whoever may assign a driver.
  employees.post("/drivers", requirePermission(PERMISSIONS.ASSETS_MANAGE), validate(schemas.driverCreate), c.addDriver);
  employees.get("/imports", requirePermission(PERMISSIONS.EMPLOYEES_IMPORT), c.listEmployeeImports);
  employees.post(
    "/import",
    requirePermission(PERMISSIONS.EMPLOYEES_IMPORT),
    express.raw({ type: ["application/octet-stream", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"], limit: "15mb" }),
    c.importEmployees
  );

  const assets = express.Router();
  assets.use(requirePermission(PERMISSIONS.ASSETS_VIEW));
  assets.get("/", validate(schemas.assetQuery, "query"), c.listAssets);
  assets.get("/export", validate(schemas.assetQuery, "query"), c.exportAssets);
  assets.get("/:id", id, c.getAsset);
  assets.put("/:id/department", requirePermission(PERMISSIONS.ASSETS_MANAGE), id, validate(schemas.assetDepartment), c.setAssetDepartment);
  assets.put("/:id/driver", requirePermission(PERMISSIONS.ASSETS_MANAGE), id, validate(schemas.assetDriver), c.assignAssetDriver);
  assets.delete("/:id/driver", requirePermission(PERMISSIONS.ASSETS_MANAGE), id, c.unassignAssetDriver);

  const integrations = express.Router();
  integrations.use(requirePermission(PERMISSIONS.INTEGRATIONS_MANAGE));
  integrations.get("/google", c.googleStatus);
  integrations.post("/google/connect", c.googleConnect);
  integrations.get("/google/callback", validate(schemas.googleCallback, "query"), c.googleCallback);
  integrations.post("/google/disconnect", c.googleDisconnect);
  integrations.post("/bq-fleet/sync", c.fleetSyncNow);
  integrations.get("/bq-fleet/runs", c.fleetRuns);

  return { departments, employees, assets, integrations };
}

module.exports = { createMasterDataRouters };
