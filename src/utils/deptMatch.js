"use strict";

/**
 * Smart department / project matching for lookup files (13 Dec 2026).
 *
 * A name in a file is matched, in this order:
 *   1. a fixed alias (department_aliases), e.g. "Fabrication" → Salasil-FAB;
 *   2. the exact name (case, spaces and spaces around "-" ignored);
 *   3. the same name without filler words ("Project", "Dept", "Department"), e.g. "MGS" → MGS Project,
 *      "Jafurah" → Jafurah Project;
 *   4. a close spelling (typos) of a name or of an alias, e.g. "Jafura Projct" → Jafurah Project,
 *      "Fabrocation" → Salasil-FAB (through the alias "fabrication").
 * Steps 3 and 4 only pick active departments, and only when exactly one department is the closest:
 * two equally close departments are reported, never guessed.
 */

const key = (v) => String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\s*-\s*/g, "-");
const FILLER = ["project", "projects", "dept", "department", "departments"];

/** Damerau-Levenshtein distance (optimal string alignment), stopping early above max. */
function distance(a, b, max = Infinity) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

/** Typos allowed for a word of this length: none up to 3 letters, 1 up to 7, then 2. */
const allowed = (len) => (len <= 3 ? 0 : len <= 7 ? 1 : 2);

/** The name without punctuation and filler words (also misspelt ones, e.g. "Projct"). */
function core(v) {
  const words = String(v ?? "").toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, " ").trim().split(" ").filter(Boolean);
  const kept = words.filter((w) => !FILLER.some((f) => distance(w, f, 1) <= (w.length >= 6 ? 1 : 0)));
  return (kept.length ? kept : words).join(" ");
}

/**
 * departments: [{ id, name, is_active }]; aliases: [[aliasKey, canonicalName]].
 * Returns match(value) → { department, how: "alias" | "exact" | "smart" } | { ambiguous: [names] } | null.
 */
function createMatcher(departments, aliases) {
  const byKey = new Map(departments.map((d) => [key(d.name), d]));
  const aliasTo = new Map();
  for (const [a, canonical] of aliases) {
    const d = byKey.get(key(canonical));
    if (d) aliasTo.set(key(a), d);
  }
  // Smart targets: each active department under its own name and its aliases. An alias overrides a
  // department of the same name (e.g. "Fabrication" means Salasil-FAB, not the Fabrication department).
  const targets = [];
  const aliasCores = new Set([...aliasTo.keys()].map(core));
  for (const d of departments) if (d.is_active && !aliasCores.has(core(d.name))) targets.push({ core: core(d.name), d });
  for (const [a, d] of aliasTo) if (d.is_active) targets.push({ core: core(a), d });

  return function match(value) {
    const k = key(value);
    if (!k) return null;
    if (aliasTo.has(k)) return { department: aliasTo.get(k), how: "alias" };
    if (byKey.has(k)) return { department: byKey.get(k), how: "exact" };
    const c = core(value);
    if (!c) return null;
    let best = Infinity;
    let found = new Map();
    for (const t of targets) {
      const max = allowed(Math.min(c.length, t.core.length));
      const dist = c === t.core ? 0 : distance(c, t.core, max);
      if (dist > max || dist > best) continue;
      if (dist < best) {
        best = dist;
        found = new Map();
      }
      found.set(t.d.id, t.d);
    }
    if (!found.size) return null;
    if (found.size > 1) return { ambiguous: [...found.values()].map((d) => d.name).sort() };
    return { department: [...found.values()][0], how: "smart" };
  };
}

module.exports = { createMatcher, core, distance };
