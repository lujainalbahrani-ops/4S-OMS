"use strict";

const express = require("express");
const presence = require("../services/presence.service");

const ok = (res, data) => res.json({ success: true, data });
const body = (req) => (req.body && typeof req.body === "object" ? req.body : {});

/**
 * /api/admin/presence: the platform open in a browser tab (Session started / Session ended
 * in the Audit Log). Every signed-in user, no permission needed; sent by the shell.
 *   POST /        { sessionId?, page }  a page is open (at load and every minute)
 *   POST /leave   { sessionId }         a page is closing (sent with navigator.sendBeacon)
 */
function createPresenceRouter() {
  const r = express.Router();
  r.post("/", async (req, res) => ok(res, await presence.signal(req, body(req))));
  r.post("/leave", async (req, res) => {
    await presence.leave(req, body(req));
    res.status(204).end();
  });
  return r;
}

module.exports = { createPresenceRouter };
