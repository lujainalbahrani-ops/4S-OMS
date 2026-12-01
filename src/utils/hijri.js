"use strict";

/**
 * Hijri (Umm al-Qura, the official Saudi calendar) -> Gregorian, using the
 * calendar built into Node's ICU. Used for BQ FLEET expiry dates written in
 * Hijri (most Registration / Istimara dates).
 */

const FORMAT = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { timeZone: "UTC", day: "numeric", month: "numeric", year: "numeric" });
const DAY = 86400000;
// 1 Muharram 1 AH is about 16 July 622 (proleptic Gregorian 19 July 622); the search window absorbs the error.
const EPOCH = Date.UTC(622, 6, 19);

function partsOf(ms) {
  const p = {};
  for (const x of FORMAT.formatToParts(new Date(ms))) if (x.type !== "literal") p[x.type] = x.value;
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day) };
}

/** Returns "YYYY-MM-DD", or null when the Hijri date does not exist (e.g. 30th of a 29-day month). */
function hijriToGregorian(y, m, d) {
  if (!(y >= 1300 && y <= 1600 && m >= 1 && m <= 12 && d >= 1 && d <= 30)) return null;
  const estimate = EPOCH + Math.round(((y - 1) * 354.36707 + (m - 1) * 29.530589 + (d - 1)) * DAY);
  for (let off = 0; off <= 45; off += 1) {
    for (const ms of off ? [estimate + off * DAY, estimate - off * DAY] : [estimate]) {
      const p = partsOf(ms);
      if (p.y === y && p.m === m && p.d === d) return new Date(ms).toISOString().slice(0, 10);
    }
  }
  return null;
}

module.exports = { hijriToGregorian };
