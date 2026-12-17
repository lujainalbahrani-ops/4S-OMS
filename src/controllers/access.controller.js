"use strict";

const usersService = require("../services/users.service");
const rolesService = require("../services/roles.service");
const techniciansService = require("../services/technicians.service");
const auditService = require("../services/audit.service");

/** Users & Roles, Technician List and Audit Log administration endpoints. */

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data });

module.exports = {
  // ---- users
  async listUsers(req, res) {
    ok(res, await usersService.list());
  },
  async createUser(req, res) {
    ok(res, await usersService.create(req.principal, req.body, req.id), 201);
  },
  async updateUser(req, res) {
    ok(res, await usersService.update(req.principal, req.validated.params.id, req.body, req.id));
  },
  async resetPassword(req, res) {
    ok(res, await usersService.resetPassword(req.principal, req.validated.params.id, req.body, req.id));
  },

  // ---- roles
  async listPermissions(req, res) {
    ok(res, await rolesService.listPermissions());
  },
  async listRoles(req, res) {
    ok(res, await rolesService.list());
  },
  async createRole(req, res) {
    ok(res, await rolesService.create(req.principal, req.body, req.id), 201);
  },
  async updateRole(req, res) {
    ok(res, await rolesService.update(req.principal, req.validated.params.id, req.body, req.id));
  },
  async deleteRole(req, res) {
    await rolesService.remove(req.principal, req.validated.params.id, req.id);
    ok(res, { deleted: true });
  },

  // ---- technicians
  async listTechnicians(req, res) {
    ok(res, await techniciansService.list(req.validated.query));
  },
  async createTechnician(req, res) {
    ok(res, await techniciansService.create(req.principal, req.body, req.id), 201);
  },
  async updateTechnician(req, res) {
    ok(res, await techniciansService.update(req.principal, req.validated.params.id, req.body, req.id));
  },

  // ---- audit
  async searchAudit(req, res) {
    const q = req.validated.query;
    const iso = (d) => (d ? d.toISOString().slice(0, 10) : undefined);
    // Sessions whose tab has closed are ended first, so the list is up to date.
    await require("../services/presence.service").endStale();
    ok(res, await auditService.search({ ...q, from: iso(q.from), to: iso(q.to) }));
  },
};
