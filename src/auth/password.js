"use strict";

const bcrypt = require("bcryptjs");
const { getConfig } = require("../config/env");
const AppError = require("../utils/AppError");

const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const MAX_LENGTH = 128;

/** Validate a plain-text password against the configured policy. */
function checkPasswordPolicy(plain) {
  const min = getConfig().auth.passwordMinLength;
  if (typeof plain !== "string") throw AppError.validation([{ field: "password", message: "Password is required" }]);
  if (BCRYPT_HASH.test(plain)) {
    // Mirrors the DMS safeguard: never store a value that is already a hash.
    throw AppError.validation([{ field: "password", message: "Password must not be a pre-hashed value" }]);
  }
  if (plain.length < min || plain.length > MAX_LENGTH) {
    throw AppError.validation([
      { field: "password", message: `Password must be between ${min} and ${MAX_LENGTH} characters` },
    ]);
  }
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
