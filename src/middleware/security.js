"use strict";

const helmet = require("helmet");
const cors = require("cors");

/**
 * Security headers. The CSP is stricter than DMS: no 'unsafe-inline' scripts
 * or styles, so pages must load JS/CSS from files only.
 * HSTS is sent only in production (it is meaningless over local http and can
 * pin localhost to https in a developer's browser).
 */
function securityHeaders(config) {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        "default-src": ["'self'"],
        "script-src": ["'self'"],
        "style-src": ["'self'"],
        "img-src": ["'self'", "data:", "blob:"],
        "font-src": ["'self'"],
        "connect-src": ["'self'"],
        "manifest-src": ["'self'"],
        "worker-src": ["'self'"],
        "object-src": ["'none'"],
        "base-uri": ["'self'"],
        "form-action": ["'self'"],
        "frame-ancestors": ["'none'"],
        ...(config.isProduction ? { "upgrade-insecure-requests": [] } : {}),
      },
    },
    strictTransportSecurity: config.isProduction ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: "no-referrer" },
    crossOriginOpenerPolicy: { policy: "same-origin" },
    crossOriginResourcePolicy: { policy: "same-origin" },
    xFrameOptions: { action: "deny" },
  });
}

/**
 * CORS with an explicit allow-list. Requests without an Origin header
 * (same-origin navigation, curl) pass; unknown origins receive no CORS headers,
 * so browsers block them.
 */
function corsPolicy(config) {
  const allowed = new Set(config.corsOrigins);
  return cors({
    origin(origin, callback) {
      callback(null, !origin ? false : allowed.has(origin));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "X-Request-Id"],
    maxAge: 600,
  });
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence for state-changing API calls (same approach as DMS):
 * reject cross-site requests using Sec-Fetch-Site, falling back to an
 * Origin-vs-Host comparison. Allow-listed CORS origins are accepted.
 */
function sameOriginMutations(config) {
  const allowed = new Set(config.corsOrigins);
  return function sameOriginGuard(req, res, next) {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get("origin");
    if (origin && allowed.has(origin)) return next();

    const site = req.get("sec-fetch-site");
    if (site && !["same-origin", "none"].includes(site)) {
      return res.status(403).json({ success: false, code: "CROSS_SITE_REQUEST", message: "Cross-site request blocked" });
    }
    if (origin) {
      let originHost;
      try {
        originHost = new URL(origin).host;
      } catch {
        originHost = null;
      }
      if (!originHost || originHost !== req.get("host")) {
        return res.status(403).json({ success: false, code: "CROSS_SITE_REQUEST", message: "Cross-site request blocked" });
      }
    }
    return next();
  };
}

module.exports = { securityHeaders, corsPolicy, sameOriginMutations };
