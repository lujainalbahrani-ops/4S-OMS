"use strict";

const { Joi } = require("./common.schemas");

/** Request validation for inventory (SIM cards; devices and PWAS follow). */

const category = Joi.string().valid("gps", "dashcam");
const status = Joi.string().valid("available", "public", "private", "defective");
const provider = Joi.string().valid("active", "inactive");
const profile = Joi.string().valid("m2mlight", "public", "private_individual");
const isoDate = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).message("Use the date format YYYY-MM-DD");
const q = Joi.string().trim().max(100).allow("");

const simQuery = Joi.object({
  category: category.default("gps"),
  status,
  provider,
  q,
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(200).default(50),
});

// Export: the current view (same filters as the list) or every SIM (category "all").
const simExportQuery = Joi.object({ category: Joi.string().valid("gps", "dashcam", "all").default("all"), status, provider, q });

// Digits are checked in the service (spaces and dashes are allowed and removed).
const digitsText = (max) => Joi.string().trim().max(max).allow("", null);

const simCreate = Joi.object({
  category: category.required(),
  iccid: Joi.string().trim().max(40).required(),
  msisdn: digitsText(30),
  imsi: digitsText(30),
  profile: profile.required(),
  providerStatus: provider.required(),
  activationDate: isoDate.allow("", null),
  location: Joi.string().trim().max(120).allow("", null),
  notes: Joi.string().trim().max(500).allow("", null),
});

const simStatusUpdate = Joi.object({
  providerStatus: provider,
  activationDate: isoDate.allow("", null),
  profile,
  status: Joi.string().valid("available", "defective"),
  location: Joi.string().trim().max(120).allow("", null),
}).min(1);

const pwasQuery = Joi.object({
  status: Joi.string().valid("installed", "removed").default("installed"),
  model: Joi.string().trim().max(40).allow(""),
  q,
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(200).default(50),
});

const pwasRemove = Joi.object({
  removalDate: isoDate.allow("", null),
  reason: Joi.string().trim().max(300).allow(""),
});

const deviceType = Joi.string().valid("gps", "dashcam", "ai_camera");
const deviceFilter = Joi.string().valid("installed", "stock", "reserved", "other", "cfg", "review");

const deviceQuery = Joi.object({
  type: deviceType.default("gps"),
  filter: deviceFilter.allow(""),
  q,
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(200).default(50),
});
const deviceExportQuery = Joi.object({ type: deviceType.default("gps"), filter: deviceFilter.allow(""), q });
const deviceTypeParam = Joi.object({ type: deviceType.required() });
const deviceImportsQuery = Joi.object({ type: deviceType.default("gps") });

const deviceCreate = Joi.object({
  deviceType: deviceType.required(),
  imei: Joi.string().trim().max(30).allow("", null),
  serialNumber: Joi.string().trim().max(60).allow("", null),
  configurationStatus: Joi.string().valid("configured", "requires_configuration"),
  location: Joi.string().trim().max(120).allow("", null),
  notes: Joi.string().trim().max(500).allow("", null),
});

const deviceStatusUpdate = Joi.object({
  configurationStatus: Joi.string().valid("configured", "requires_configuration"),
  inventoryStatus: Joi.string().valid("available", "maintenance", "defective", "retired"),
  location: Joi.string().trim().max(120).allow("", null),
  serialNumber: Joi.string().trim().max(60).allow("", null),
  reason: Joi.string().trim().max(300).allow(""),
}).min(1);

/** Move devices to another location (not installed ones only): one or many at once. */
const deviceLocationMove = Joi.object({
  ids: Joi.array().items(Joi.string().guid()).min(1).max(500).unique().required(),
  location: Joi.string().trim().min(2).max(120).required(),
  note: Joi.string().trim().max(300).allow("", null),
});

module.exports = {
  deviceLocationMove,
  simQuery, simExportQuery, simCreate, simStatusUpdate, pwasQuery, pwasRemove,
  deviceQuery, deviceExportQuery, deviceTypeParam, deviceImportsQuery, deviceCreate, deviceStatusUpdate,
};
