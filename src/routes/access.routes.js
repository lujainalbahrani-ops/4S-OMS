"use strict";

const express = require("express");
const validate = require("../middleware/validate");
const { requirePermission } = require("../middleware/auth");
const { PERMISSIONS } = require("../auth/permissions");
const schemas = require("../models/access.schemas");
const c = require("../controllers/access.controller");

/** /api/admin/users, /roles, /technicians, /audit. Mounted behind requireAuth. */
function createAccessRouters() {
  const users = express.Router();
  users.use(requirePermission(PERMISSIONS.USERS_MANAGE));
  users.get("/", c.listUsers);
  users.post("/", validate(schemas.createUser), c.createUser);
  users.patch("/:id", validate(schemas.idParam, "params"), validate(schemas.updateUser), c.updateUser);
  users.post("/:id/reset-password", validate(schemas.idParam, "params"), validate(schemas.resetPassword), c.resetPassword);

  const roles = express.Router();
  roles.use(requirePermission(PERMISSIONS.USERS_MANAGE));
  roles.get("/", c.listRoles);
  roles.get("/permissions", c.listPermissions);
  roles.post("/", validate(schemas.createRole), c.createRole);
  roles.patch("/:id", validate(schemas.idParam, "params"), validate(schemas.updateRole), c.updateRole);
  roles.delete("/:id", validate(schemas.idParam, "params"), c.deleteRole);

  const technicians = express.Router();
  technicians.use(requirePermission(PERMISSIONS.TECHNICIANS_MANAGE));
  technicians.get("/", validate(schemas.technicianQuery, "query"), c.listTechnicians);
  technicians.post("/", validate(schemas.technicianCreate), c.createTechnician);
  technicians.patch("/:id", validate(schemas.idParam, "params"), validate(schemas.technicianUpdate), c.updateTechnician);

  const audit = express.Router();
  audit.use(requirePermission(PERMISSIONS.AUDIT_VIEW));
  audit.get("/", validate(schemas.auditQuery, "query"), c.searchAudit);

  return { users, roles, technicians, audit };
}

module.exports = { createAccessRouters };
