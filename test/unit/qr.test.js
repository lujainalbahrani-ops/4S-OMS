"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

/**
 * The browser QR generator (src/public/shared/js/qr.js) used for the technician
 * link. No decoder library is installed, so the symbol is checked against the
 * QR specification by independent means:
 *  - format and version information against the published constants;
 *  - every Reed-Solomon block by its syndromes (evaluation at alpha^i, not division);
 *  - a full read-back: format read from the symbol, unmask, zig-zag read, de-interleave,
 *    byte-mode decode -> the original text.
 */
const ctx = { window: {}, document: {}, unescape, encodeURIComponent, Math, Array };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../src/public/shared/js/qr.js"), "utf8"), ctx);
const { build } = ctx.window.ItsQr;

// Published format information for error correction level M, masks 0..7.
const FORMAT_M = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
// Published version information for versions 7..10.
const VERSION_INFO = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };
const EC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const NUM_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];

// GF(256) with exp/log tables (independent of the generator's bitwise multiply).
const EXP = new Array(512);
const LOG = new Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function syndromesZero(block, ecLen) {
  for (let i = 0; i < ecLen; i++) {
    let s = 0;
    for (const c of block) s = mul(s, EXP[i]) ^ c;
    if (s !== 0) return false;
  }
  return true;
}

function readFormat(m) {
  let bits = 0;
  // First copy: around the top-left finder (bit 14 first, as placed).
  const pos = [];
  for (let i = 0; i <= 5; i++) pos.push([8, i]);
  pos.push([8, 7], [8, 8], [7, 8]);
  for (let i = 9; i < 15; i++) pos.push([14 - i, 8]);
  pos.forEach(([x, y], i) => { if (m[y][x]) bits |= 1 << i; });
  return bits;
}
function functionMask(size, ver) {
  const f = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y) => { if (x >= 0 && y >= 0 && x < size && y < size) f[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i); set(i, 6); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) set(cx + dx, cy + dy);
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2;
    const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
    const p = [6];
    for (let q = size - 7; p.length < n; q -= step) p.splice(1, 0, q);
    p.forEach((ay, i) => p.forEach((ax, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy);
    }));
  }
  for (let i = 0; i <= 8; i++) { set(8, i); set(i, 8); }
  for (let i = 0; i < 8; i++) { set(size - 1 - i, 8); set(8, size - 1 - i); }
  if (ver >= 7) for (let i = 0; i < 18; i++) { set(size - 11 + (i % 3), Math.floor(i / 3)); set(Math.floor(i / 3), size - 11 + (i % 3)); }
  return f;
}
const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function decode(text) {
  const { size, modules } = build(text);
  const ver = (size - 17) / 4;
  const format = readFormat(modules);
  assert.ok(FORMAT_M.includes(format), `format information is a valid level-M code (${format.toString(16)})`);
  const mask = FORMAT_M.indexOf(format);
  if (ver >= 7) {
    let v = 0;
    for (let i = 0; i < 18; i++) if (modules[Math.floor(i / 3)][size - 11 + (i % 3)]) v |= 1 << i;
    assert.equal(v, VERSION_INFO[ver], `version ${ver} information`);
  }
  const fn = functionMask(size, ver);
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
        if (!fn[y][x]) bits.push(modules[y][x] !== MASKS[mask](x, y) ? 1 : 0);
      }
    }
  }
  const raw = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) raw.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  // De-interleave into blocks and check each block's error correction.
  const nb = NUM_BLOCKS[ver];
  const ec = EC_PER_BLOCK[ver];
  const total = raw.length;
  const shortLen = Math.floor(total / nb);
  const numShort = nb - (total % nb);
  const blocks = Array.from({ length: nb }, (_, i) => ({ data: [], ecc: [], dataLen: shortLen - ec + (i < numShort ? 0 : 1) }));
  let k = 0;
  const maxData = Math.max(...blocks.map((b) => b.dataLen));
  for (let i = 0; i < maxData; i++) for (const b of blocks) if (i < b.dataLen) b.data.push(raw[k++]);
  for (let i = 0; i < ec; i++) for (const b of blocks) b.ecc.push(raw[k++]);
  blocks.forEach((b, i) => assert.ok(syndromesZero([...b.data, ...b.ecc], ec), `block ${i} error correction`));
  // Byte-mode decode.
  const data = blocks.flatMap((b) => b.data);
  const dbits = data.flatMap((c) => [7, 6, 5, 4, 3, 2, 1, 0].map((s) => (c >> s) & 1));
  const take = (n) => dbits.splice(0, n).reduce((a, b) => (a << 1) | b, 0);
  assert.equal(take(4), 4, "byte mode");
  const len = take(ver < 10 ? 8 : 16);
  const out = [];
  for (let i = 0; i < len; i++) out.push(take(8));
  return { text: Buffer.from(out).toString("utf8"), ver };
}

test("QR codes read back to the same text, with valid format, version and error correction", () => {
  const key = "kgQcMoAyB8T6U6gBOq_qnt6mP1uQrnth";
  const cases = [
    "A",
    "https://example.test/t/#k=" + key,
    "http://127.0.0.1:3100/t/#k=" + key,
    "https://installations.binquraya.example/t/#k=" + key + key, // a longer production-like address
    "x".repeat(150), // version 7+ (version information present)
    "y".repeat(210), // version 10 (16-bit length)
  ];
  const versions = new Set();
  for (const text of cases) {
    const r = decode(text);
    assert.equal(r.text, text);
    versions.add(r.ver);
  }
  assert.ok(versions.has(1) && [...versions].some((v) => v >= 7) && versions.has(10), `covers versions ${[...versions].join(", ")}`);
});

test("text longer than version 10 holds is refused", () => {
  assert.throws(() => build("z".repeat(400)), /too long/);
});
