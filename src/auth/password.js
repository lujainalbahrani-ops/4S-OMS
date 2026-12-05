"use strict";

const bcrypt = require("bcryptjs");
const { getConfig } = require("../config/env");
const AppError = require("../utils/AppError");

const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

/**
 * No password rules (decision 5 Dec 2026): any password is accepted, only an empty one
 * is refused. (Requests still cap text fields at 1,024 characters.)
 */
function checkPasswordPolicy(plain) {
  if (typeof plain !== "string" || plain === "") throw AppError.validation([{ field: "password", message: "Password is required" }]);
}

async function hashPassword(plain) {
  checkPasswordPolicy(plain);
  return bcrypt.hash(plain, getConfig().auth.bcryptCost);
}

/** Constant-time comparison via bcrypt. Returns false for malformed hashes. */
async function verifyPassword(plain, hash) {
  if (typeof plain !== "string" || typeof hash !== "string" || !BCRYPT_HASH.test(hash)) return false;
  return bcrypt.compare(plain, hash);
}

module.exports = { hashPassword, verifyPassword, checkPasswordPolicy };
