"use strict";

/**
 * Shared Joi building blocks. "models" here means request-validation schemas
 * (as in DMS), not ORM entities.
 *
 * Identifier rules follow Database Schema v0.2: business identifiers are kept
 * as text so leading zeros and punctuation survive (Asset No. "007-02-250",
 * IMEI, ICCID). They are never coerced to numbers.
 */

const Joi = require("joi");

const uuid = Joi.string().guid({ version: ["uuidv4", "uuidv7"] });

const pagination = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(200).default(50),
});

const assetNo = Joi.string().trim().min(1).max(64);
const imei = Joi.string().trim().pattern(/^\d{14,17}$/, "IMEI digits");
const iccid = Joi.string().trim().pattern(/^\d{18,22}F?$/i, "ICCID digits");

module.exports = { Joi, uuid, pagination, assetNo, imei, iccid };
