"use strict";

/**
 * Saudi plate: Arabic -> English (decision 2 Dec 2026: the WASL vendor needs
 * the English plate only; BQ FLEET holds the Arabic plate).
 *
 * Saudi plates use 17 Arabic letters, each with an official Latin letter, and
 * 1-4 digits. The English letters are the Arabic letters in reverse order of
 * how BQ FLEET stores them ("أ ب ح 1234" -> "1234-JBA").
 * Result format: digits, dash, letters, as in the approved mockup.
 */

const LETTERS = {
  "ا": "A", "أ": "A", "إ": "A", "آ": "A",
  "ب": "B",
  "ح": "J",
  "د": "D",
  "ر": "R",
  "س": "S",
  "ص": "X",
  "ط": "T",
  "ع": "E",
  "ق": "G",
  "ك": "K",
  "ل": "L",
  "م": "Z",
  "ن": "N",
  "ه": "H", "ة": "H",
  "و": "U",
  "ى": "V", "ي": "V",
};

function toEnglishPlate(arabic) {
  const s = String(arabic ?? "").replace(/ـ/g, "").replace(/[‎‏‪-‮⁦-⁩]/g, "").trim();
  if (!s) return { value: null, reason: null };
  let letters = "";
  let digits = "";
  for (const ch of s) {
    if (/\s|-|\./.test(ch)) continue;
    if (/[0-9]/.test(ch)) digits += ch;
    else if (/[٠-٩]/.test(ch)) digits += String(ch.charCodeAt(0) - 0x0660);
    else if (/[۰-۹]/.test(ch)) digits += String(ch.charCodeAt(0) - 0x06f0);
    else if (LETTERS[ch]) letters += LETTERS[ch];
    else if (/[A-Za-z]/.test(ch)) letters += ch.toUpperCase();
    else return { value: null, reason: "has a letter that is not used on Saudi plates" };
  }
  if (!letters || !digits) return { value: null, reason: "is not a plate (letters and digits expected)" };
  if (letters.length > 3 || digits.length > 4) return { value: null, reason: "is longer than a Saudi plate" };
  // BQ FLEET stores the Arabic letters in the opposite order to the English letters
  // on the plate (confirmed by the business owner against a real vehicle, 2 Dec 2026).
  return { value: `${digits}-${[...letters].reverse().join("")}`, reason: null };
}

module.exports = { toEnglishPlate, LETTERS };
