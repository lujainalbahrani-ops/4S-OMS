"use strict";

const morgan = require("morgan");
const logger = require("../utils/logger");

/** Strip query strings from logged URLs so tokens or identifiers in queries never reach logs. */
function safeUrl(req) {
  const url = req.originalUrl || req.url || "";
  const q = url.indexOf("?");
  return q === -1 ? url : `${url.slice(0, q)}?[REDACTED]`;
}

/**
 * HTTP access log through morgan, emitted as structured JSON via the shared logger.
 */
module.exports = function requestLogger() {
  return morgan(
    (tokens, req, res) =>
      JSON.stringify({
        requestId: req.id,
        method: req.method,
        url: safeUrl(req),
        status: Number(tokens.status(req, res)) || res.statusCode,
        durationMs: Number(tokens["response-time"](req, res)) || 0,
        contentLength: Number(tokens.res(req, res, "content-length")) || 0,
        userId: req.session && req.session.principal ? req.session.principal.userId : undefined,
      }),
    {
      stream: {
        write(line) {
          logger.info("http_request", JSON.parse(line));
        },
      },
    }
  );
};

module.exports.safeUrl = safeUrl;
