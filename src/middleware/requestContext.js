"use strict";

const crypto = require("node:crypto");

const INCOMING_ID = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Attach a request ID (reused from a trusted proxy's X-Request-Id when it is
 * well-formed) so logs and error responses can be correlated.
 */
module.exports = function requestContext(req, res, next) {
  const incoming = req.get("x-request-id");
  req.id = incoming && INCOMING_ID.test(incoming) ? incoming : crypto.randomUUID();
  res.set("X-Request-Id", req.id);
  next();
};
