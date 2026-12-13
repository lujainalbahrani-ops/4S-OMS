"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const readXlsx = require("read-excel-file/node").default;
const { buildWorkbook } = require("../../src/utils/xlsxWriter");

/** Every export starts with SN: 1, 2, 3… down the rows of that sheet (decision 13 Dec 2026). */
const read = async (sheets, opts) => (await readXlsx(buildWorkbook(sheets, opts))).map((s) => s.data);

test("SN is added first and numbers the exported rows in order", async () => {
  const [data] = await read([{ name: "A", columns: [{ header: "Name" }], rows: [["c"], ["a"], ["b"]] }]);
  assert.deepEqual(data, [["SN", "Name"], [1, "c"], [2, "a"], [3, "b"]]);
});

test("an empty export still has the SN header", async () => {
  const [data] = await read([{ name: "A", columns: [{ header: "Name" }], rows: [] }]);
  assert.deepEqual(data, [["SN", "Name"]]);
});

test("each sheet counts from 1; a total row has no number", async () => {
  const [a, b] = await read([
    { name: "A", columns: [{ header: "Tech" }, { header: "N" }], rows: [["x", 1], ["y", 2], ["Total", 3]], totalRow: true },
    { name: "B", columns: [{ header: "Name" }], rows: [["z"]] },
  ]);
  assert.deepEqual(a, [["SN", "Tech", "N"], [1, "x", 1], [2, "y", 2], [null, "Total", 3]]);
  assert.deepEqual(b, [["SN", "Name"], [1, "z"]]);
});

test("no second SN when the sheet has one already; none on import templates", async () => {
  const [own] = await read([{ name: "A", columns: [{ header: "SN" }, { header: "Name" }], rows: [[1, "a"]] }]);
  assert.deepEqual(own, [["SN", "Name"], [1, "a"]]);
  const [tpl] = await read([{ name: "A", columns: [{ header: "Name" }], rows: [] }], { sn: false });
  assert.deepEqual(tpl, [["Name"]]);
});
