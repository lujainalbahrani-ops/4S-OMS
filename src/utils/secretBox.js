"use strict";

const crypto = require("node:crypto");
const { getConfig } = require("../config/env");
const AppError = require("./AppError");

/**
 * AES-256-GCM encryption for secrets the application must store (the Google
 * refresh token). Key: INTEGRATION_SECRET_KEY (64 hex characters) in .env.
 * Format: v1.<iv base64url>.<tag base64url>.<ciphertext base64url>
 */

function key() {
  const hex = getConfig().integrationSecretKey;
  if (!hex) throw AppError.serviceUnavailable("INTEGRATION_SECRET_KEY is not set (see docs/GOOGLE_SHEETS_SETUP.md)", "INTEGRATION_KEY_MISSING");
  return Buffer.from(hex, "hex");
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

function decrypt(box) {
  const [v, iv, tag, data] = String(box).split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unrecognised encrypted value");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

module.exports = { encrypt, decrypt };
