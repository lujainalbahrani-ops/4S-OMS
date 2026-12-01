"use strict";

/**
 * Detect a file's real type from its leading bytes ("magic bytes").
 * The client-supplied MIME type and file extension are never trusted.
 */

const SIGNATURES = [
  { mime: "image/jpeg", ext: ".jpg", test: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: "image/png",
    ext: ".png",
    test: (b) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mime: "image/webp",
    ext: ".webp",
    test: (b) => b.length >= 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP",
  },
  {
    // HEIC/HEIF (iPhone camera default). Supported by detection; not allowed unless configured.
    mime: "image/heic",
    ext: ".heic",
    test: (b) =>
      b.length >= 12 && b.toString("latin1", 4, 8) === "ftyp" && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(b.toString("latin1", 8, 12)),
  },
  { mime: "application/pdf", ext: ".pdf", test: (b) => b.length >= 5 && b.toString("latin1", 0, 5) === "%PDF-" },
];

/** Number of leading bytes needed to detect every supported type. */
const SNIFF_BYTES = 16;

function detectFileType(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  const sig = SIGNATURES.find((s) => s.test(buffer));
  return sig ? { mime: sig.mime, ext: sig.ext } : null;
}

const SUPPORTED_TYPES = Object.freeze(SIGNATURES.map((s) => s.mime));

module.exports = { detectFileType, SNIFF_BYTES, SUPPORTED_TYPES };
