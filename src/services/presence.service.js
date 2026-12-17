"use strict";

const db = require("../config/db");
const logger = require("../utils/logger");
const audit = require("./audit.service");

/**
 * Platform sessions: "Session started" / "Session ended" in the Audit Log (migration 037).
 *
 * A session is the platform open in one browser tab, whatever the sign-in ("Remember me"
 * keeps users signed in for 30 days, so sign-ins alone do not show who opens the platform).
 * The tab keeps its session id in sessionStorage, so moving between pages or reloading is
 * the same session, and a new tab is a new one. The tab calls signal() when a page opens and
 * every minute after; leave() when a page closes. endStale() ends the sessions whose tab
 * left and did not come back within LEAVE_GRACE_S (the tab was closed or left the
 * platform), or that sent nothing for NO_SIGNAL_MIN (browser quit, computer asleep,
 * connection lost).
 */

const LEAVE_GRACE_S = 30;
const NO_SIGNAL_MIN = 3;
const SWEEP_EVERY_MS = 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const END_LABEL = {
  closed: "Tab closed or left the platform",
  no_signal: `No signal from the tab for ${NO_SIGNAL_MIN} minutes (browser closed, computer asleep or connection lost)`,
};

/** "Chrome on Windows" from the User-Agent header (enough to tell devices apart). */
function browserOf(ua) {
  const s = String(ua || "");
  if (!s) return null;
  const browser = /Edg\//.test(s) ? "Edge" : /OPR\/|Opera/.test(s) ? "Opera" : /SamsungBrowser/.test(s) ? "Samsung Internet"
    : /Firefox\//.test(s) ? "Firefox" : /Chrome\//.test(s) ? "Chrome" : /Safari\//.test(s) ? "Safari" : "Other browser";
  const os = /iPhone|iPad|iPod/.test(s) ? "iOS" : /Android/.test(s) ? "Android" : /Windows/.test(s) ? "Windows"
    : /Mac OS X|Macintosh/.test(s) ? "macOS" : /Linux/.test(s) ? "Linux" : null;
  return os ? `${browser} on ${os}` : browser;
}

function duration(from, to) {
  const min = Math.max(0, Math.round((new Date(to) - new Date(from)) / 60000));
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min`;
}

const cleanPage = (p) => {
  const s = String(p || "").split("?")[0].split("#")[0].slice(0, 120);
  return /^\/admin\/[\w./-]*$/.test(s) ? s : null;
};

async function userOf(c, userId) {
  const u = (await c.query("SELECT email, display_name FROM users WHERE id = $1", [userId])).rows[0];
  return { actor: { userId, label: (u && (u.display_name || u.email)) || "user" }, email: u ? u.email : null };
}

/** End one session and write its "Session ended" entry (same transaction). */
async function close(c, s, reason) {
  const endedAt = reason === "closed" && s.leaving_at ? s.leaving_at : s.last_seen_at;
  await c.query("UPDATE platform_sessions SET ended_at = $2, end_reason = $3 WHERE id = $1 AND ended_at IS NULL", [s.id, endedAt, reason]);
  const u = await userOf(c, s.user_id);
  await audit.record(c, {
    actor: u.actor,
    action: "session.ended",
    entityType: "session",
    entityId: s.id,
    entityLabel: u.email,
    reason: END_LABEL[reason],
    after: { opened: new Date(s.started_at).toISOString(), closed: new Date(endedAt).toISOString(), duration: duration(s.started_at, endedAt), browser: s.browser },
  });
}

/**
 * A page of the platform is open in a tab (at page load and every minute). `sessionId` is
 * the tab's session, if it has one; a session that has ended, or is not this user's,
 * is not continued: a new one starts. Returns the session id the tab keeps.
 */
async function signal(req, { sessionId, page } = {}) {
  const userId = req.principal.userId;
  return db.withTransaction(async (c) => {
    if (sessionId && UUID.test(String(sessionId))) {
      const s = (await c.query("SELECT id FROM platform_sessions WHERE id = $1 AND user_id = $2 AND ended_at IS NULL FOR UPDATE", [sessionId, userId])).rows[0];
      if (s) {
        await c.query("UPDATE platform_sessions SET last_seen_at = now(), leaving_at = NULL WHERE id = $1", [s.id]);
        return { sessionId: s.id, started: false };
      }
    }
    const ip = req.ip ? String(req.ip).slice(0, 60) : null;
    const browser = browserOf(req.get("user-agent"));
    const first = cleanPage(page);
    const s = (await c.query(
      "INSERT INTO platform_sessions (user_id, first_page, ip, browser) VALUES ($1, $2, $3, $4) RETURNING id",
      [userId, first, ip, browser]
    )).rows[0];
    const u = await userOf(c, userId);
    await audit.record(c, {
      actor: u.actor,
      action: "session.started",
      entityType: "session",
      entityId: s.id,
      entityLabel: u.email,
      reason: "Opened the platform in a browser tab",
      after: { page: first, browser, ip },
      requestId: req.id,
    });
    return { sessionId: s.id, started: true };
  });
}

/** A page of the tab is closing (or the tab is). Ended by endStale unless the tab comes back. */
async function leave(req, { sessionId } = {}) {
  if (!sessionId || !UUID.test(String(sessionId))) return;
  // A late notice from the previous page, after the next page of the tab has signalled, is ignored.
  await db.query(
    "UPDATE platform_sessions SET leaving_at = now() WHERE id = $1 AND user_id = $2 AND ended_at IS NULL AND last_seen_at < now() - interval '2 seconds'",
    [sessionId, req.principal.userId]
  );
}

/** End the sessions whose tab closed or went silent. Returns how many were ended. */
async function endStale() {
  return db.withTransaction(async (c) => {
    const got = (await c.query("SELECT pg_try_advisory_xact_lock(hashtext('presence.end_stale')) AS ok")).rows[0].ok;
    if (!got) return 0;
    const { rows } = await c.query(
      `SELECT * FROM platform_sessions
        WHERE ended_at IS NULL
          AND ((leaving_at IS NOT NULL AND leaving_at < now() - make_interval(secs => $1))
               OR last_seen_at < now() - make_interval(mins => $2))
        ORDER BY coalesce(leaving_at, last_seen_at) FOR UPDATE SKIP LOCKED`,
      [LEAVE_GRACE_S, NO_SIGNAL_MIN]
    );
    for (const s of rows) await close(c, s, s.leaving_at ? "closed" : "no_signal");
    return rows.length;
  });
}

/** Run endStale every minute (not in tests). Returns a function that stops it. */
function startSweep() {
  const tick = () => endStale().catch((err) => logger.warn("presence_sweep_failed", { error: err.message }));
  const timer = setInterval(tick, SWEEP_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}

module.exports = { LEAVE_GRACE_S, NO_SIGNAL_MIN, signal, leave, endStale, startSweep, browserOf };
