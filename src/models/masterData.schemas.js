"use strict";

const { Joi, uuid } = require("./common.schemas");

/** Request validation for departments, employees, assets and the Google / BQ FLEET integration. */

const departmentName = Joi.string().trim().min(1).max(80);
const departmentCreate = Joi.object({ name: departmentName.required(), sortOrder: Joi.number().integer().min(0).max(10000) });
const departmentUpdate = Joi.object({ name: departmentName, isActive: Joi.boolean(), sortOrder: Joi.number().integer().min(0).max(10000) }).min(1);

const page = Joi.number().integer().min(1).default(1);
const pageSize = Joi.number().integer().min(1).max(200).default(50);

const employeeQuery = Joi.object({ q: Joi.string().trim().max(100).allow(""), active: Joi.boolean(), page, pageSize });
const employeeSearch = Joi.object({ q: Joi.string().trim().min(1).max(100).required() });

const assetQuery = Joi.object({
  q: Joi.string().trim().max(100).allow(""),
  departmentId: uuid,
  noDepartment: Joi.boolean(),
  // installed (default): assets with a GPS installed, the Assets module; all: every asset on record.
  scope: Joi.string().valid("installed", "all").default("installed"),
  presence: Joi.string().valid("present", "missing", "all").default("all"),
  dashcam: Joi.string().valid("yes", "no").allow(""),
  expiry: Joi.string().valid("expired", "soon"),
  page,
  pageSize,
});
const assetDepartment = Joi.object({ departmentId: uuid.allow(null).required() });
const driverCreate = Joi.object({
  badge: Joi.string().trim().max(20).required(),
  fullName: Joi.string().trim().max(200).required(),
  idNumber: Joi.string().trim().max(40).allow(""),
  mobile: Joi.string().trim().max(40).allow(""),
  position: Joi.string().trim().max(120).allow(""),
});
const assetDriver =Joi.object({ employeeId: uuid.required(), cancelOthers: Joi.boolean() });

const googleCallback = Joi.object({
  code: Joi.string().max(2048),
  state: Joi.string().max(200),
  error: Joi.string().max(200),
  scope: Joi.string().max(2000),
}).unknown(true);

module.exports = { departmentCreate, departmentUpdate, employeeQuery, employeeSearch, assetQuery, assetDepartment, assetDriver, driverCreate, googleCallback };
