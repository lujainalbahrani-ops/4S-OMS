"use strict";

const AppError = require("../utils/AppError");

const SOURCES = new Set(["body", "query", "params"]);

/**
 * Joi validation middleware (same contract as DMS: abortEarly false,
 * stripUnknown true). Validated values are stored on req.validated[source]
 * because Express 5 makes req.query a read-only getter.
 *
 *   router.post("/x", validate(schema, "body"), controller.create)
 */
module.exports = function validate(schema, source = "body") {
  if (!SOURCES.has(source)) throw new Error(`validate: unknown source "${source}"`);
  return function validateRequest(req, res, next) {
    const { value, error } = schema.validate(req[source] ?? {}, {
      abortEarly: false,
      stripUnknown: true,
      convert: true,
    });
    if (error) {
      const details = error.details.map((d) => ({ field: d.path.join("."), message: d.message.replace(/"/g, "") }));
      return next(AppError.validation(details));
    }
    req.validated = { ...(req.validated || {}), [source]: value };
    if (source === "body") req.body = value;
    return next();
  };
};
