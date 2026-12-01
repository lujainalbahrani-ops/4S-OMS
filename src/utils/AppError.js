"use strict";

/**
 * Operational error with an HTTP status and a stable machine-readable code.
 * The central error handler turns it into the standard error envelope.
 */
class AppError extends Error {
  constructor(status, code, message, { details, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = status < 500;
  }

  static badRequest(message = "Bad request", details) {
    return new AppError(400, "BAD_REQUEST", message, { details });
  }

  static validation(details, message = "Request validation failed") {
    return new AppError(400, "VALIDATION_ERROR", message, { details });
  }

  static unauthorized(message = "Authentication required") {
    return new AppError(401, "AUTH_REQUIRED", message);
  }

  static forbidden(message = "You do not have permission to perform this action") {
    return new AppError(403, "FORBIDDEN", message);
  }

  static notFound(message = "Resource not found") {
    return new AppError(404, "NOT_FOUND", message);
  }

  static conflict(message = "Conflict", details) {
    return new AppError(409, "CONFLICT", message, { details });
  }

  static payloadTooLarge(message = "Payload too large", code = "PAYLOAD_TOO_LARGE") {
    return new AppError(413, code, message);
  }

  static unsupportedMediaType(message = "Unsupported media type", code = "UNSUPPORTED_MEDIA_TYPE") {
    return new AppError(415, code, message);
  }

  static serviceUnavailable(message = "Service unavailable", code = "SERVICE_UNAVAILABLE") {
    return new AppError(503, code, message);
  }
}

module.exports = AppError;
