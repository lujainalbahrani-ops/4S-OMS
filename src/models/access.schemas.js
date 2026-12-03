"use strict";

const { Joi, uuid } = require("./common.schemas");

/** Request validation for sign-in, users, roles, technicians and the audit log. */

const email = Joi.string().trim().lowercase().max(254).email({ tlds: { allow: false } });
const name = Joi.string().trim().min(1).max(100);
const permissionCode = Joi.string().trim().pattern(/^[a-z]+(\.[a-z_]+)+$/, "permission code");

const login = Joi.object({
  email: Joi.string().trim().max(254).required(),
  // Length is not checked here so the error never hints at the policy; the service rejects bad credentials.
  password: Joi.string().max(1024).required(),
  // "Remember me for 30 days on this device": a longer session for this browser only.
  remember: Joi.boolean().default(false),
});

const changePassword = Joi.object({
  currentPassword: Joi.string().max(1024).required(),
  newPassword: Joi.string().max(1024).required(),
});

const idParam = Joi.object({ id: uuid.required() });

// The administrator chooses the password; the service checks it against the password policy.
const adminPassword = Joi.string().max(1024).required();

const createUser = Joi.object({
  email: email.required(),
  displayName: name.required(),
  password: adminPassword,
  roleIds: Joi.array().items(uuid).min(1).max(10).required(),
  extraPermissions: Joi.array().items(permissionCode).max(50).default([]),
});

const resetPassword = Joi.object({ password: adminPassword });

const updateUser = Joi.object({
  displayName: name,
  isActive: Joi.boolean(),
  roleIds: Joi.array().items(uuid).min(1).max(10),
  extraPermissions: Joi.array().items(permissionCode).max(50),
}).min(1);

const createRole = Joi.object({
  code: Joi.string().trim().lowercase().pattern(/^[a-z][a-z0-9_]{1,49}$/, "role code (lowercase letters, digits, _)").required(),
  name: name.required(),
  description: Joi.string().trim().max(500).allow("").default(""),
  permissions: Joi.array().items(permissionCode).max(100).default([]),
});

const updateRole = Joi.object({
  name,
  description: Joi.string().trim().max(500).allow(""),
  permissions: Joi.array().items(permissionCode).max(100),
}).min(1);

const technicianCreate = Joi.object({ displayName: name.required() });
const technicianUpdate = Joi.object({ displayName: name, isActive: Joi.boolean() }).min(1);
const technicianQuery = Joi.object({ active: Joi.boolean() });

const auditQuery = Joi.object({
  entityType: Joi.string().trim().max(50),
  action: Joi.string().trim().max(80),
  actorUserId: uuid,
  from: Joi.date().iso(),
  to: Joi.date().iso(),
  q: Joi.string().trim().max(100),
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(200).default(50),
});

module.exports = { login, changePassword, idParam, createUser, resetPassword, updateUser, createRole, updateRole, technicianCreate, technicianUpdate, technicianQuery, auditQuery };
