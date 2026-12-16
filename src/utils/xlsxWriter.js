"use strict";

const { zipSync, strToU8 } = require("fflate");

/**
 * Minimal .xlsx writer for exports and import templates.
 *
 * buildWorkbook([{ name, columns: [{ header, width, kind, list }], rows, notes, totalRow }], { sn })
 *   an SN column is added first on every table sheet (see withSn)
 *   kind "text"  -> cells stored as text, column formatted as Text (identifiers keep every digit)
 *   kind "date"  -> "YYYY-MM-DD" values stored as real Excel dates
 *   kind "datetime" -> "YYYY-MM-DD HH:MM[:SS]" (or a date alone) stored as Excel date-times, shown DD/MM/YYYY HH:MM
 *   kind "general" (default) -> text or numbers as given
 *   list         -> drop-down of allowed values on the column
 *   headerFill   -> header colour of the column, "FFRRGGBB" (default dark grey)
 *   notes        -> a sheet with one line of text per row instead of a table
 * Cells are inline strings, so no value ever becomes a formula.
 */

const esc = (s) =>
  String(s)
    // Characters XML 1.0 cannot carry (the control-character range is intended here).
    // eslint-disable-next-line no-control-regex
    .replace(/[^\u0009\u000A\u000D -퟿-�]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function colName(i) {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// Style ids in cellXfs below; header colours of their own (column.headerFill) follow from id 6.
const S = { header: 1, text: 2, date: 3, wrap: 4, datetime: 5 };
const solid = (rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
const headerXf = (fillId) => `<xf numFmtId="49" fontId="1" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>`;
function stylesXml(headerFills) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="${3 + headerFills.length}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${solid("FF2F3437")}${headerFills.map(solid).join("")}</fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="${6 + headerFills.length}">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
${headerXf(2)}
<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>${headerFills.map((_, i) => headerXf(3 + i)).join("")}
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
function excelDate(v) {
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? (Date.UTC(+m[1], +m[2] - 1, +m[3]) - EXCEL_EPOCH) / 86400000 : null;
}
function excelDateTime(v) {
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  return m ? (Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) - EXCEL_EPOCH) / 86400000 : null;
}

function cellXml(ref, v, kind) {
  if (v === null || v === undefined || v === "") return "";
  if (kind === "date") {
    const serial = excelDate(v);
    if (serial !== null) return `<c r="${ref}" s="${S.date}"><v>${serial}</v></c>`;
  }
  if (kind === "datetime") {
    const serial = excelDateTime(v);
    if (serial !== null) return `<c r="${ref}" s="${S.datetime}"><v>${serial}</v></c>`;
  }
  if (kind !== "text" && typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
  const style = kind === "text" ? ` s="${S.text}"` : "";
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

function tableSheet({ columns, rows = [] }, headerStyle = () => S.header) {
  const cols = columns
    .map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 16}" customWidth="1" style="${c.kind === "text" ? S.text : c.kind === "date" ? S.date : c.kind === "datetime" ? S.datetime : 0}"/>`)
    .join("");
  const head = columns.map((c, i) => `<c r="${colName(i)}1" s="${headerStyle(c)}" t="inlineStr"><is><t>${esc(c.header)}</t></is></c>`).join("");
  const body = rows
    .map((row, r) => `<row r="${r + 2}">${columns.map((c, i) => cellXml(`${colName(i)}${r + 2}`, row[i], c.kind)).join("")}</row>`)
    .join("");
  const lists = columns
    .map((c, i) =>
      c.list
        ? `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${colName(i)}2:${colName(i)}20000"><formula1>"${esc(c.list.join(","))}"</formula1></dataValidation>`
        : ""
    )
    .filter(Boolean);
  const lastRef = `${colName(columns.length - 1)}${rows.length + 1}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${cols}</cols>
<sheetData><row r="1">${head}</row>${body}</sheetData>
${rows.length ? `<autoFilter ref="A1:${lastRef}"/>` : ""}
${lists.length ? `<dataValidations count="${lists.length}">${lists.join("")}</dataValidations>` : ""}
</worksheet>`;
}

function notesSheet(lines) {
  const rows = lines.map((t, i) => `<row r="${i + 1}"><c r="A${i + 1}" s="${S.wrap}" t="inlineStr"><is><t xml:space="preserve">${esc(t)}</t></is></c></row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="110" customWidth="1"/></cols><sheetData>${rows}</sheetData></worksheet>`;
}

/**
 * Every export starts with an SN column (decision 13 Dec 2026): 1, 2, 3… down the rows of
 * that sheet as exported, so it always follows the export's own filter and order.
 * Not added to notes sheets, to sheets that already number their rows ("SN" first),
 * or when the call passes { sn: false } (import templates). A sheet with totalRow: true
 * leaves its last row (a total) without a number.
 */
const SN_HEADERS = new Set(["SN"]);
function withSn(sheet) {
  if (sheet.notes || !sheet.columns || SN_HEADERS.has(String((sheet.columns[0] || {}).header).trim())) return sheet;
  const rows = sheet.rows || [];
  const numbered = sheet.totalRow && rows.length ? rows.length - 1 : rows.length;
  return {
    ...sheet,
    columns: [{ header: "SN", width: 7, headerFill: (sheet.columns[0] || {}).headerFill }, ...sheet.columns],
    rows: rows.map((row, i) => [i < numbered ? i + 1 : "", ...row]),
  };
}

/** Returns the workbook as a Buffer. `mtime` fixes the zip dates (identical template builds). */
function buildWorkbook(sheets, { mtime, sn = true } = {}) {
  if (sn) sheets = sheets.map(withSn);
  const ct = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const sheetName = (n) => esc(String(n).replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  const headerFills = [...new Set(sheets.flatMap((s) => (s.columns || []).map((c) => c.headerFill).filter((f) => /^FF[0-9A-F]{6}$/.test(f || ""))))];
  const headerStyle = (c) => (headerFills.includes(c.headerFill) ? 6 + headerFills.indexOf(c.headerFill) : S.header);
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${ct}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${ct}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${ct}.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${sheets.map((s, i) => `<sheet name="${sheetName(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${sheets.some((s) => s.rows && s.rows.length) ? `<definedNames>${sheets.map((s, i) => (s.rows && s.rows.length ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${sheetName(s.name)}'!$A$1:$${colName(s.columns.length - 1)}$${s.rows.length + 1}</definedName>` : "")).join("")}</definedNames>` : ""}</workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": stylesXml(headerFills),
  };
  sheets.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = s.notes ? notesSheet(s.notes) : tableSheet(s, headerStyle);
  });
  const opts = mtime ? { mtime } : {};
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [strToU8(v), opts]]))));
}

module.exports = { buildWorkbook };
