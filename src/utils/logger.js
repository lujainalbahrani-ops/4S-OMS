"use strict";

/**
 * Structured JSON-lines logger (one JSON object per line on stdout/stderr),
 * following the DMS logger pattern. PM2 or any log collector can ingest it.
 * Sensitive keys are redacted recursively before writing.
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
const SENSITIVE_KEY = /pass(word)?|secret|token|authorization|cookie|session_?id|api_?key|credential/i;
const MAX_DEPTH = 6;

let currentLevel = LEVELS.info;

function setLevel(level) {
  if (!(level in LEVELS)) throw new Error(`Unknown log level "${level}"`);
  currentLevel = LEVELS[level];
}

function redact(value, depth = 0) {
  if (value === null || typeof value !== "object") return value;
  if (depth > MAX_DEPTH) return "[Truncated]";
  if (value instanceof Error) {
    return { name: value.name, message: value.message, code: value.code, stack: value.stack };
  }
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  const out = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? "[REDACTED]" : redact(v, depth + 1);
  }
  return out;
}

function write(level, message, meta) {
  if (LEVELS[level] < currentLevel) return;
  const entry = { timestamp: new Date().toISOString(), level, message, ...redact(meta || {}) };
  let line;
  try {
    line = JSON.stringify(entry);
  } catch {
    line = JSON.stringify({ timestamp: entry.timestamp, level, message, note: "meta not serialisable" });
  }
  (LEVELS[level] >= LEVELS.warn ? process.stderr : process.stdout).write(line + "\n");
}

module.exports = {
  setLevel,
  redact,
  debug: (message, meta) => write("debug", message, meta),
  info: (message, meta) => write("info", message, meta),
  warn: (message, meta) => write("warn", message, meta),
  error: (message, meta) => write("error", message, meta),
};
