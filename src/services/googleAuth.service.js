"use strict";

const crypto = require("node:crypto");
const db = require("../config/db");
const { getConfig } = require("../config/env");
const AppError = require("../utils/AppError");
const secretBox = require("../utils/secretBox");
const audit = require("./audit.service");

/**
 * Google connection used by the BQ FLEET sync (decision 1 Dec 2026: read the
 * sheet with the business owner's own Google account, read-only).
 *
 * OAuth 2.0 authorization-code flow for a web application:
 *   connect  -> URL to Google's consent page (state kept in the session)
 *   callback -> exchange the code, keep only the refresh token (AES-256-GCM)
 *   sync     -> refresh token -> short-lived access token -> Sheets API
 * Tokens are never logged, returned to the browser or written to the audit log.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const SCOPES = ["openid", "email", SHEETS_SCOPE];
const STATE_TTL_MS = 10 * 60 * 1000;

let httpFetch = (...args) => globalThis.fetch(...args);

/** Tests only: replace the HTTP client (no request ever leaves the machine in tests). */
function setFetchForTesting(fn) {
  if (!getConfig().isTest) throw new Error("setFetchForTesting is only available in tests");
  httpFetch = fn || ((...args) => globalThis.fetch(...args));
}

function fetcher() {
  return httpFetch;
}

function requireConfigured() {
  const { google, integrationSecretKey } = getConfig();
  if (!google.configured) {
    throw AppError.serviceUnavailable("Google is not set up yet: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env (docs/GOOGLE_SHEETS_SETUP.md)", "GOOGLE_NOT_CONFIGURED");
  }
  if (!integrationSecretKey) {
    throw AppError.serviceUnavailable("INTEGRATION_SECRET_KEY is not set in .env (docs/GOOGLE_SHEETS_SETUP.md)", "INTEGRATION_KEY_MISSING");
  }
  return google;
}

async function activeCredential(client = db) {
  const { rows } = await client.query(
    `SELECT c.*, u.display_name AS connected_by FROM integration_credentials c LEFT JOIN users u ON u.id = c.connected_by_user_id
      WHERE c.provider = 'google' AND c.revoked_at IS NULL`
  );
  return rows[0] || null;
}

async function status() {
  const { google, integrationSecretKey } = getConfig();
  const cred = await activeCredential();
  return {
    configured: google.configured && Boolean(integrationSecretKey),
    clientConfigured: google.configured,
    keyConfigured: Boolean(integrationSecretKey),
    redirectUri: google.redirectUri,
    spreadsheetConfigured: Boolean(google.spreadsheetId) && !/CHANGE_ME/i.test(google.spreadsheetId),
    sheetName: google.sheetName,
    connected: Boolean(cred),
    accountEmail: cred ? cred.account_email : null,
    connectedAt: cred ? cred.connected_at : null,
    connectedBy: cred ? cred.connected_by : null,
  };
}

/** Build the consent-page URL and remember a one-time state value in the session. */
function startConnect(session) {
  const google = requireConfigured();
  const state = crypto.randomBytes(24).toString("base64url");
  session.googleOAuth = { state, at: Date.now() };
  const params = new URLSearchParams({
    client_id: google.clientId,
    redirect_uri: google.redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
    state,
  });
  return { url: `${AUTH_URL}?${params}` };
}

function decodeIdTokenEmail(idToken) {
  // The ID token comes straight from Google's token endpoint over TLS, so its
  // claims can be read without re-verifying the signature (OpenID Connect 3.1.3.7).
  try {
    const payload = JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8"));
    return payload.email_verified === false ? null : payload.email || null;
  } catch {
    return null;
  }
}

async function postForm(url, form) {
  const res = await fetcher()(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  let body = {};
  try {
    body = await res.json();
  } catch {
    body = {};
  }
  return { ok: res.ok, status: res.status, body };
}

/** Handle Google's redirect back to the app. */
async function completeConnect(principal, session, { code, state, error }, requestId) {
  const google = requireConfigured();
  const expected = session.googleOAuth;
  delete session.googleOAuth;
  if (error) throw new AppError(400, "GOOGLE_CONSENT_DENIED", "Google sign-in was cancelled or refused");
  if (!expected || !state || Date.now() - expected.at > STATE_TTL_MS) {
    throw new AppError(400, "GOOGLE_STATE_INVALID", "The Google sign-in link has expired. Start again from Google Sheets Sync.");
  }
  const a = Buffer.from(String(state));
  const b = Buffer.from(String(expected.state));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError(400, "GOOGLE_STATE_INVALID", "The Google sign-in response did not match this session. Start again.");
  }
  if (!code) throw new AppError(400, "GOOGLE_CODE_MISSING", "Google did not return an authorization code");

  const token = await postForm(TOKEN_URL, {
    code,
    client_id: google.clientId,
    client_secret: google.clientSecret,
    redirect_uri: google.redirectUri,
    grant_type: "authorization_code",
  });
  if (!token.ok) throw new AppError(502, "GOOGLE_TOKEN_FAILED", "Google refused the sign-in. Check the client ID, secret and redirect URI.");
  const granted = String(token.body.scope || "").split(/\s+/);
  if (!granted.includes(SHEETS_SCOPE)) {
    throw new AppError(400, "GOOGLE_SCOPE_MISSING", "Read access to Google Sheets was not granted. Connect again and tick the Sheets permission.");
  }
  if (!token.body.refresh_token) {
    throw new AppError(400, "GOOGLE_NO_REFRESH_TOKEN", "Google did not return a long-term token. Remove the app's access in your Google account, then connect again.");
  }
  const email = decodeIdTokenEmail(token.body.id_token);
  const encrypted = secretBox.encrypt(token.body.refresh_token);

  return db.withTransaction(async (c) => {
    await c.query("UPDATE integration_credentials SET revoked_at = now() WHERE provider = 'google' AND revoked_at IS NULL");
    const { rows } = await c.query(
      `INSERT INTO integration_credentials (provider, account_email, encrypted_refresh_token, scopes, connected_by_user_id)
       VALUES ('google', $1, $2, $3, $4) RETURNING id`,
      [email, encrypted, granted.join(" "), principal.userId]
    );
    await audit.record(c, { actor: audit.actorOf(principal), action: "integration.google_connected", entityType: "integration", entityId: rows[0].id, entityLabel: "Google (BQ FLEET)", after: { accountEmail: email, scopes: granted }, requestId });
    return { connected: true, accountEmail: email };
  });
}

/** Short-lived access token for the Sheets API. */
async function getAccessToken() {
  const google = requireConfigured();
  const cred = await activeCredential();
  if (!cred) throw new AppError(409, "GOOGLE_NOT_CONNECTED", "Google is not connected. Connect it in Google Sheets Sync first.");
  let refreshToken;
  try {
    refreshToken = secretBox.decrypt(cred.encrypted_refresh_token);
  } catch {
    await require("./alerts.service").googleBroken("The saved Google connection cannot be read (the encryption key changed).").catch(() => {});
    throw new AppError(409, "GOOGLE_RECONNECT_REQUIRED", "The saved Google connection cannot be read (the encryption key changed). Connect Google again.");
  }
  const token = await postForm(TOKEN_URL, {
    client_id: google.clientId,
    client_secret: google.clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (!token.ok || !token.body.access_token) {
    if (token.body && token.body.error === "invalid_grant") {
      await db.query("UPDATE integration_credentials SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL", [cred.id]);
      await require("./alerts.service").googleBroken("Google access was removed or has expired.").catch(() => {});
      throw new AppError(409, "GOOGLE_RECONNECT_REQUIRED", "Google access was removed or has expired. Connect Google again.");
    }
    throw new AppError(502, "GOOGLE_TOKEN_FAILED", "Google did not issue an access token. Try again later.");
  }
  return token.body.access_token;
}

async function disconnect(principal, requestId) {
  const cred = await activeCredential();
  if (!cred) return { connected: false };
  // Best effort: ask Google to revoke the token too. The local record is removed either way.
  try {
    await postForm(REVOKE_URL, { token: secretBox.decrypt(cred.encrypted_refresh_token) });
  } catch {
    /* revocation is optional; the user can also remove access in their Google account */
  }
  return db.withTransaction(async (c) => {
    await c.query("UPDATE integration_credentials SET revoked_at = now() WHERE id = $1", [cred.id]);
    await audit.record(c, { actor: audit.actorOf(principal), action: "integration.google_disconnected", entityType: "integration", entityId: cred.id, entityLabel: "Google (BQ FLEET)", before: { accountEmail: cred.account_email }, requestId });
    return { connected: false };
  });
}

module.exports = { status, startConnect, completeConnect, getAccessToken, disconnect, fetcher, setFetchForTesting, SHEETS_SCOPE };
