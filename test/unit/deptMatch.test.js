"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createMatcher, core } = require("../../src/utils/deptMatch");

const NAMES = [
  "4S", "Logistics", "Facility", "MGS Project", "Jafurah Project", "Ras Tanura Project", "Yanbu Project", "Aramco Emergency Job", "CEO Office",
  "Construction", "Fabrication", "Finance", "HR", "IT", "Jeera", "Khurais", "Medical Division", "Medical Division - Jafurah", "Medical Division - MGS",
  "Medical Division - RT", "Medical Division - Sanad 1212", "Procurement", "Rig Move", "RMD LV", "Safaniya", "Safety", "Salasil-FAB", "Salasil RMD",
  "Salasil RMD Yard", "Salasil Staging Yard", "Sanad 1212", "Shared Services", "Transportation", "Warehouse", "Workshop", "Workshop Administration",
  "Yanbu - Emergency", "Zuluf", "Old Site",
];
const DEPTS = NAMES.map((name, i) => ({ id: `d${i}`, name, is_active: name !== "Old Site" }));
const ALIASES = [["jafurah", "Jafurah Project"], ["mgs riyadh", "MGS Project"], ["transport", "Transportation"], ["fabrication", "Salasil-FAB"], ["missing", "No Such Dept"],
  ["yanbu-emergency", "Yanbu Project"], ["medical division-jafurah", "Jafurah Project"], ["medical devision-jafurah", "Jafurah Project"],
  ["medical division-mgs", "MGS Project"], ["medical devision-mgs", "MGS Project"], ["medical division-rt", "Ras Tanura Project"],
  ["medical devision-rt", "Ras Tanura Project"], ["medical division-sanad 1212", "Sanad 1212"], ["medical devision-sanad 1212", "Sanad 1212"]];
const match = createMatcher(DEPTS, ALIASES);
const to = (v) => {
  const m = match(v);
  return m && (m.department ? [m.department.name, m.how] : m);
};

test("short names without Project match the project", () => {
  assert.deepEqual(to("MGS"), ["MGS Project", "smart"]);
  assert.deepEqual(to("mgs project"), ["MGS Project", "exact"]);
  assert.deepEqual(to("Jafurah"), ["Jafurah Project", "alias"]);
  assert.deepEqual(to("Ras Tanura"), ["Ras Tanura Project", "smart"]);
  assert.deepEqual(to("Yanbu Dept."), ["Yanbu Project", "smart"]);
});

test("Fabrication and its typos mean Salasil-FAB", () => {
  assert.deepEqual(to("Fabrication"), ["Salasil-FAB", "alias"]);
  assert.deepEqual(to("Fabrocation"), ["Salasil-FAB", "smart"]);
  assert.deepEqual(to("fabricaton"), ["Salasil-FAB", "smart"]);
  assert.deepEqual(to("Salasil FAB"), ["Salasil-FAB", "smart"]);
});

test("typos match the closest name, punctuation and spacing are ignored", () => {
  assert.deepEqual(to("Jafura Projct"), ["Jafurah Project", "smart"]);
  assert.deepEqual(to("Logistic"), ["Logistics", "smart"]);
  assert.deepEqual(to("Procurment"), ["Procurement", "smart"]);
  assert.deepEqual(to("Workshop Adminstration"), ["Workshop Administration", "smart"]);
  assert.deepEqual(to("Salasil RMD Yrd"), ["Salasil RMD Yard", "smart"]);
  assert.deepEqual(to("Transport"), ["Transportation", "alias"]);
});

test("no guess: unknown, too short to correct, or equally close to two departments", () => {
  assert.equal(to("Nowhere Project"), null);
  assert.equal(to("HT"), null); // 2 letters: no typo allowed
  assert.equal(to("MSG"), null);
  assert.equal(to(""), null);
  assert.deepEqual(to("Workshops"), ["Workshop", "smart"]);
  const two = createMatcher([{ id: "a", name: "Site North", is_active: true }, { id: "b", name: "Site South", is_active: true }], []);
  assert.deepEqual(two("Site"), null);
  const close = createMatcher([{ id: "a", name: "Zone Alpha", is_active: true }, { id: "b", name: "Zone Alpho", is_active: true }], []);
  assert.deepEqual(close("Zone Alphu"), { ambiguous: ["Zone Alpha", "Zone Alpho"] });
});

test("Yanbu - Emergency is Yanbu Project; each Medical Division site is its site (also misspelt)", () => {
  assert.deepEqual(to("Yanbu - Emergency"), ["Yanbu Project", "alias"]);
  assert.deepEqual(to("Yanbu Emergency"), ["Yanbu Project", "smart"]);
  assert.deepEqual(to("Yanbu Emergancy"), ["Yanbu Project", "smart"]);
  assert.deepEqual(to("Medical Division - Jafurah"), ["Jafurah Project", "alias"]);
  assert.deepEqual(to("Medical Devision-Jafurah"), ["Jafurah Project", "alias"]);
  assert.deepEqual(to("Medical Division Jafura"), ["Jafurah Project", "smart"]);
  assert.deepEqual(to("Medical Division - MGS"), ["MGS Project", "alias"]);
  assert.deepEqual(to("Medical Devision-MGS"), ["MGS Project", "alias"]);
  assert.deepEqual(to("Medical Division - RT"), ["Ras Tanura Project", "alias"]);
  assert.deepEqual(to("Medical Division RT"), ["Ras Tanura Project", "smart"]);
  assert.deepEqual(to("Medical Division - Sanad 1212"), ["Sanad 1212", "alias"]);
  assert.deepEqual(to("Medical Divison Sanad 1212"), ["Sanad 1212", "smart"]);
  assert.deepEqual(to("Medical Division"), ["Medical Division", "exact"]);
});

test("inactive departments: exact name still found (reported as inactive), never picked by a guess", () => {
  assert.deepEqual(to("Old Site"), ["Old Site", "exact"]);
  assert.equal(to("Old Sight"), null);
});

test("core drops filler words, also misspelt", () => {
  assert.equal(core("Jafurah Projct"), "jafurah");
  assert.equal(core("Medical Division - MGS"), "medical division mgs");
  assert.equal(core("Project"), "project");
});
