"use strict";

const { unzipSync, zipSync, strFromU8, strToU8 } = require("fflate");

/**
 * Fill the vendor's WASL form template (CR-9) exactly as the approved mockup does:
 * the template file is copied and only these parts are written — the vendor's
 * layout, styles and logo are not changed.
 *   B1           the date inside the title ("Date: Month/DD/YYYY"), keeping the rich-text runs
 *   sheet name   the door number (Asset No.)
 *   C15 C16 C20 C21 C22   Vehicle Sequence Number · Plate · Door Number · IMEI · Registration Type
 *   C25 – C28    driver name, ID number, date of birth, mobile
 *   B30:B39      Istimara picture · C30:C39 Driver ID (Iqama) picture — each fitted in its area
 *   C23, B40 – C57  left empty
 * Port of the mockup's in-browser XL helpers (string edits of the sheet XML).
 */

const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function unzip(buffer) {
  let files;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new Error("This is not an Excel .xlsx file.");
  }
  return { files, order: Object.keys(files) };
}
function zip(z) {
  const out = {};
  for (const name of z.order) out[name] = z.files[name];
  return Buffer.from(zipSync(out, { level: 6 }));
}
const txt = (z, p) => (z.files[p] ? strFromU8(z.files[p]) : null);
function put(z, p, s) {
  if (!z.files[p]) z.order.push(p);
  z.files[p] = typeof s === "string" ? strToU8(s) : s;
}
const xesc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
function colNum(ref) {
  const m = /^([A-Z]+)/.exec(ref)[1];
  let n = 0;
  for (let i = 0; i < m.length; i++) n = n * 26 + m.charCodeAt(i) - 64;
  return n;
}

/** The first sheet's XML path and name. */
function sheetPath(z) {
  const wb = txt(z, "xl/workbook.xml");
  const sh = /<sheet\b[^>]*>/.exec(wb || "");
  if (!sh) throw new Error("The workbook has no sheet");
  const name = unesc(/\bname="([^"]*)"/.exec(sh[0])[1]);
  const rid = /\br:id="([^"]*)"/.exec(sh[0])[1];
  const rels = txt(z, "xl/_rels/workbook.xml.rels") || "";
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => new RegExp(`\\bId="${rid}"`).test(r));
  const t = /\bTarget="([^"]*)"/.exec(rel)[1];
  return { path: t.charAt(0) === "/" ? t.slice(1) : `xl/${t.replace(/^\.\//, "")}`, name };
}

/** Shared strings (rich-text runs joined; phonetic runs left out). */
function shared(z) {
  const s = txt(z, "xl/sharedStrings.xml");
  if (!s) return [];
  return (s.match(/<si>[\s\S]*?<\/si>|<si\/>/g) || []).map((si) => {
    const noPh = si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
    return (noPh.match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map((t) => unesc(t.replace(/<[^>]+>/g, ""))).join("");
  });
}

/** Text of every non-empty cell of the first sheet: { "B6": "Customer Name …", … } (as the mockup's reader: trimmed). */
function cellMap(z) {
  const sp = sheetPath(z);
  const x = txt(z, sp.path);
  const ss = shared(z);
  const out = {};
  for (const m of x.matchAll(/<c r="([A-Z]+\d+)"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[2];
    const inner = m[3] || "";
    let s = "";
    const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
    if (/\bt="s"/.test(attrs)) s = v ? ss[+v[1]] || "" : "";
    else if (/\bt="inlineStr"/.test(attrs)) s = (inner.match(/<t(?:\s[^>]*)?>[\s\S]*?<\/t>/g) || []).map((t) => unesc(t.replace(/<[^>]+>/g, ""))).join("");
    else s = v ? unesc(v[1]) : "";
    s = String(s).replace(/\u00a0/g, " ").trim();
    if (s) out[m[1]] = s;
  }
  return { sheet: sp.name, cells: out };
}

function cellXml(ref, attrs, val) {
  return `<c r="${ref}"${attrs} t="inlineStr"><is><t xml:space="preserve">${xesc(val)}</t></is></c>`;
}
/** Write a text value into a cell, keeping its style (the mockup's setCell). */
function setCell(x, ref, val) {
  const re = new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`);
  const m = re.exec(x);
  if (m) return x.slice(0, m.index) + cellXml(ref, m[1].replace(/\s+t="[^"]*"/, ""), val) + x.slice(m.index + m[0].length);
  const rn = /\d+/.exec(ref)[0];
  const rre = new RegExp(`<row r="${rn}"([^>]*?)(/>|>([\\s\\S]*?)</row>)`);
  const rm = rre.exec(x);
  const cell = cellXml(ref, "", val);
  if (!rm) throw new Error(`Row ${rn} is missing in the template`);
  if (rm[2] === "/>") return `${x.slice(0, rm.index)}<row r="${rn}"${rm[1]}>${cell}</row>${x.slice(rm.index + rm[0].length)}`;
  const inner = rm[3];
  const cn = colNum(ref);
  let pos = inner.length;
  const cr = /<c r="([A-Z]+)\d+"/g;
  let k;
  while ((k = cr.exec(inner))) {
    if (colNum(k[1]) > cn) {
      pos = k.index;
      break;
    }
  }
  return `${x.slice(0, rm.index)}<row r="${rn}"${rm[1]}>${inner.slice(0, pos)}${cell}${inner.slice(pos)}</row>${x.slice(rm.index + rm[0].length)}`;
}
function cellText(x, ref, ss) {
  const m = new RegExp(`<c r="${ref}"([^>]*?)(/>|>([\\s\\S]*?)</c>)`).exec(x);
  if (!m || !m[3]) return "";
  if (/t="s"/.test(m[1])) return ss[+/<v>(\d+)<\/v>/.exec(m[3])[1]] || "";
  const t = /<t[^>]*>([\s\S]*?)<\/t>/.exec(m[3]) || /<v>([\s\S]*?)<\/v>/.exec(m[3]);
  return t ? unesc(t[1]) : "";
}
/** Column width in pixels and row height in points, as Excel computes them (for fitting pictures). */
function colPx(x, n) {
  const re = /<col [^>]*>/g;
  let m;
  let w = null;
  while ((m = re.exec(x))) {
    const a = m[0];
    const mn = +/min="(\d+)"/.exec(a)[1];
    const mx = +/max="(\d+)"/.exec(a)[1];
    if (n >= mn && n <= mx) {
      const ww = /width="([\d.]+)"/.exec(a);
      w = ww ? +ww[1] : null;
      break;
    }
  }
  if (w === null) {
    const d = /defaultColWidth="([\d.]+)"/.exec(x);
    w = d ? +d[1] : 8.43;
  }
  return Math.trunc(((256 * w + Math.trunc(128 / 7)) / 256) * 7);
}
function rowPt(x, r) {
  const m = new RegExp(`<row r="${r}"[^>]*?\\sht="([\\d.]+)"`).exec(x);
  if (m) return +m[1];
  const d = /defaultRowHeight="([\d.]+)"/.exec(x);
  return d ? +d[1] : 15;
}

/** pics: [{ key, name, jpeg: Buffer, w, h, area: "B30:B39" }] — each picture is fitted inside its merged area. */
function addPics(z, sheetPathStr, x, pics) {
  const rp = sheetPathStr.replace(/worksheets\/([^/]+)$/, "worksheets/_rels/$1.rels");
  const dm = /Target="(?:\.\.\/drawings\/|\/xl\/drawings\/)([^"]+)"/.exec(txt(z, rp) || "");
  if (!dm) throw new Error("The template has no drawing layer for pictures");
  const dp = `xl/drawings/${dm[1]}`;
  const drp = `xl/drawings/_rels/${dm[1]}.rels`;
  let dx = txt(z, dp);
  let dr = txt(z, drp) || '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
  let maxId = 1;
  (dx.match(/ id="(\d+)"/g) || []).forEach((s) => { maxId = Math.max(maxId, +/\d+/.exec(s)[0]); });
  pics.forEach((p, i) => {
    const rid = `rIdWasl${i + 1}`;
    const media = `wasl_${p.key}.jpeg`;
    put(z, `xl/media/${media}`, new Uint8Array(p.jpeg));
    dr = dr.replace("</Relationships>", `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${media}"/></Relationships>`);
    const a = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(p.area);
    const c1 = colNum(a[1]);
    const r1 = +a[2];
    const r2 = +a[4];
    const c2 = colNum(a[3]);
    let W = 0;
    let H = 0;
    const hs = [];
    for (let c = c1; c <= c2; c++) W += colPx(x, c) * 9525;
    for (let r = r1; r <= r2; r++) {
      const h = rowPt(x, r) * 12700;
      hs.push(h);
      H += h;
    }
    const pad = 76200;
    const s = Math.min((W - 2 * pad) / p.w, (H - 2 * pad) / p.h);
    const cx = Math.round(p.w * s);
    const cy = Math.round(p.h * s);
    const ox = Math.round((W - cx) / 2);
    const oy = Math.round((H - cy) / 2);
    let row = r1;
    let acc = 0;
    for (let j = 0; j < hs.length; j++) {
      if (oy < acc + hs[j]) {
        row = r1 + j;
        break;
      }
      acc += hs[j];
    }
    let col = c1;
    let cacc = 0;
    for (let cc = c1; cc <= c2; cc++) {
      const cw = colPx(x, cc) * 9525;
      if (ox < cacc + cw) {
        col = cc;
        break;
      }
      cacc += cw;
    }
    dx = dx.replace("</xdr:wsDr>", `<xdr:oneCellAnchor><xdr:from><xdr:col>${col - 1}</xdr:col><xdr:colOff>${ox - cacc}</xdr:colOff><xdr:row>${row - 1}</xdr:row><xdr:rowOff>${oy - acc}</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${++maxId}" name="${xesc(p.name)}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>`);
  });
  put(z, dp, dx);
  put(z, drp, dr);
  const ct = txt(z, "[Content_Types].xml");
  if (!/Extension="jpeg"/i.test(ct)) put(z, "[Content_Types].xml", ct.replace("<Default ", '<Default Extension="jpeg" ContentType="image/jpeg"/><Default '));
}

/** "Date: November/30/2026" for a YYYY-MM-DD day (the mockup's title format). */
function titleDate(day) {
  const [y, m, d] = day.split("-");
  return `Date: ${MONTH_FULL[+m - 1]}/${d}/${y}`;
}

/** Check that a file is laid out like the vendor WASL form; returns the customer details (B6:C13). */
function readTemplate(buffer) {
  const z = unzip(buffer);
  if (!z.files["xl/workbook.xml"]) throw new Error("This is not an Excel .xlsx file.");
  const { sheet, cells } = cellMap(z);
  const norm = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
  const chk = [["B6", "customer name"], ["B15", "vehicle sequence"], ["B21", "imei"], ["B25", "driver name"], ["B30", "istimara"], ["C30", "driver id"]].filter((c) => norm(cells[c[0]]).indexOf(c[1]) < 0);
  if (chk.length) throw new Error(`This file is not laid out like the vendor WASL form (check cell ${chk[0][0]})`);
  const sp = sheetPath(z);
  if (!/Target="(?:\.\.\/drawings\/|\/xl\/drawings\/)/.test(txt(z, sp.path.replace(/worksheets\/([^/]+)$/, "worksheets/_rels/$1.rels")) || "")) {
    throw new Error("This file has no picture layer (the vendor logo), so the Istimara and Iqama pictures cannot be placed");
  }
  return { sheet, customer: [6, 7, 8, 9, 10, 11, 12, 13].map((r) => [cells[`B${r}`] || "", cells[`C${r}`] || ""]) };
}

/**
 * B1 is rich text (each part has its own font size): change only the date inside the shared
 * string, keep every run as it is. Returns false when B1 is not such a shared string.
 */
function setTitleDate(z, x, date) {
  const b1m = /<c r="B1"([^>]*?)>\s*<v>(\d+)<\/v>/.exec(x);
  const sx = txt(z, "xl/sharedStrings.xml");
  if (!b1m || !/t="s"/.test(b1m[1]) || !sx) return false;
  const idx = +b1m[2];
  const re = /<si>[\s\S]*?<\/si>|<si\/>/g;
  let m;
  let k = 0;
  while ((m = re.exec(sx))) {
    if (k++ === idx) {
      const si = m[0];
      if (!/Date:\s*[^<\s]+/.test(si)) return false;
      put(z, "xl/sharedStrings.xml", sx.slice(0, m.index) + si.replace(/Date:\s*[^<\s]+/, date) + sx.slice(m.index + si.length));
      return true;
    }
  }
  return false;
}

/** Fill one sheet (cells and the two pictures); keys name the pictures' media files. */
function fillSheet(z, path, v, date, titleDone, ss, picSuffix) {
  let x = txt(z, path);
  if (!titleDone) {
    const b1 = cellText(x, "B1", ss);
    x = setCell(x, "B1", /Date:\s*\S+/.test(b1) ? b1.replace(/Date:\s*\S+/, date) : `${b1}   ${date}`);
  }
  const vals = { C15: v.serialReg, C16: v.plateEn, C20: v.assetNo, C21: v.imei, C22: v.use, C25: v.driver.name, C26: v.driver.id, C27: v.driver.dob, C28: v.driver.mobile || "" };
  Object.keys(vals).forEach((r) => { x = setCell(x, r, vals[r] === null || vals[r] === undefined ? "" : vals[r]); });
  addPics(z, path, x, [
    { key: `istimara${picSuffix}`, name: "Istimara", jpeg: v.istimara.jpeg, w: v.istimara.w, h: v.istimara.h, area: "B30:B39" },
    { key: `iqama${picSuffix}`, name: "Driver ID", jpeg: v.iqama.jpeg, w: v.iqama.w, h: v.iqama.h, area: "C30:C39" },
  ]);
  put(z, path, x);
  return vals;
}

const relsOf = (p) => p.replace(/([^/]+)$/, "_rels/$1.rels");
const RELS_EMPTY = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
/** Resolve a relationship Target against the folder of the part that has the relationship. */
function resolveTarget(fromPart, target) {
  if (target.charAt(0) === "/") return target.slice(1);
  const parts = fromPart.split("/").slice(0, -1);
  target.split("/").forEach((s) => { if (s === "..") parts.pop(); else if (s && s !== ".") parts.push(s); });
  return parts.join("/");
}
const sheetNameOf = (assetNo) => assetNo.replace(/[[\]:*?/\\]/g, "-").slice(0, 31);

/**
 * Build WASL forms from the template: one sheet per form, each named with its door number
 * (one form = the single-sheet file; several = one file with a tab per truck). The template's
 * sheet is copied with its own drawing layer (vendor logo) for every further form.
 * v: { day, assetNo, serialReg, plateEn, imei, use, driver: { name, id, dob, mobile }, istimara: {jpeg,w,h}, iqama: {jpeg,w,h} }
 */
function buildWaslBook(templateBuffer, list) {
  if (!list.length) throw new Error("No WASL form to build");
  const z = unzip(templateBuffer);
  const sp = sheetPath(z);
  const ss = shared(z);
  const date = titleDate(list[0].day);
  // The untouched template sheet, its relationships and its drawing layer, copied for forms 2…n.
  const sheet0 = txt(z, sp.path);
  const sheetRels0 = txt(z, relsOf(sp.path)) || RELS_EMPTY;
  const titleDone = setTitleDate(z, sheet0, date);

  // Unique sheet names (the door numbers).
  const names = [];
  list.forEach((v) => {
    const base = sheetNameOf(v.assetNo);
    let n = base;
    for (let i = 2; names.includes(n); i++) n = `${base.slice(0, 27)} (${i})`;
    names.push(n);
  });

  // The copies are taken before any sheet is filled, so each starts from the clean template.
  let ct = txt(z, "[Content_Types].xml");
  const overrideType = (part) => {
    const m = new RegExp(`<Override[^>]*PartName="/${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>`).exec(ct);
    return m ? /ContentType="([^"]*)"/.exec(m[0])[1] : null;
  };
  const sheetType = overrideType(sp.path) || "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml";
  let wbRels = txt(z, "xl/_rels/workbook.xml.rels");
  let wb = txt(z, "xl/workbook.xml");
  const sheetIds = [...wb.matchAll(/<sheet\b[^>]*\bsheetId="(\d+)"/g)].map((m) => +m[1]);
  let nextSheetId = Math.max(0, ...sheetIds) + 1;
  const newSheets = [];
  for (let k = 1; k < list.length; k++) {
    const n = k + 1;
    const path = `xl/worksheets/wasl${n}.xml`;
    // Sheet relationships: the drawing gets its own copy (the pictures differ); other parts (printer settings) are copied too.
    let rels = sheetRels0;
    for (const rm of [...sheetRels0.matchAll(/<Relationship\b[^>]*>/g)]) {
      const r = rm[0];
      if (/TargetMode="External"/.test(r)) continue;
      const target = /\bTarget="([^"]*)"/.exec(r)[1];
      const src = resolveTarget(sp.path, target);
      if (!z.files[src]) continue;
      // xl/drawings/drawing1.xml → xl/drawings/drawing1_wasl2.xml
      const copy = src.replace(/(\.[^./]+)?$/, (ext) => `_wasl${n}${ext || ""}`);
      put(z, copy, z.files[src]);
      const type = overrideType(src);
      if (type && !ct.includes(`PartName="/${copy}"`)) ct = ct.replace("</Types>", `<Override PartName="/${copy}" ContentType="${type}"/></Types>`);
      if (/\/drawing"/.test(r)) {
        const dr = txt(z, relsOf(src));
        if (dr) put(z, relsOf(copy), dr);
      }
      // Target relative to xl/worksheets/ (every copied part is under xl/).
      rels = rels.replace(r, r.replace(`Target="${target}"`, `Target="../${copy.replace(/^xl\//, "")}"`));
    }
    // The copy is not the selected tab (only the first sheet is).
    put(z, path, sheet0.replace(/\s+tabSelected="1"/g, ""));
    put(z, relsOf(path), rels);
    ct = ct.replace("</Types>", `<Override PartName="/${path}" ContentType="${sheetType}"/></Types>`);
    const rid = `rIdWaslSheet${n}`;
    wbRels = wbRels.replace("</Relationships>", `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/wasl${n}.xml"/></Relationships>`);
    newSheets.push(`<sheet name="${xesc(names[k])}" sheetId="${nextSheetId++}" r:id="${rid}"/>`);
  }
  put(z, "[Content_Types].xml", ct);
  const values = [fillSheet(z, sp.path, list[0], date, titleDone, ss, "")];
  for (let k = 1; k < list.length; k++) values.push(fillSheet(z, `xl/worksheets/wasl${k + 1}.xml`, list[k], date, titleDone, ss, `_${k + 1}`));

  // Workbook: the first sheet takes the first door number; the copies follow it; the first
  // sheet's own names (print area) are copied for every sheet.
  const old = xesc(sp.name);
  const ref = (name) => (/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`);
  const rename = (s, from, to) => s.split(`'${from}'!`).join(`${ref(to)}!`).split(`${from}!`).join(`${ref(to)}!`);
  const firstSheetIndex = 0;
  const local = [...wb.matchAll(new RegExp(`<definedName\\b[^>]*\\blocalSheetId="${firstSheetIndex}"[^>]*>[\\s\\S]*?</definedName>`, "g"))].map((m) => m[0]);
  wb = wb.replace(new RegExp(`(<sheet\\b[^>]*\\bname=")${old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`), `$1${xesc(names[0])}"`);
  wb = rename(wb, old, xesc(names[0]));
  if (newSheets.length) {
    wb = wb.replace("</sheets>", `${newSheets.join("")}</sheets>`);
    const copies = [];
    for (let k = 1; k < list.length; k++) local.forEach((d) => copies.push(rename(d.replace(`localSheetId="${firstSheetIndex}"`, `localSheetId="${k}"`), old, xesc(names[k]))));
    if (copies.length) wb = wb.replace("</definedNames>", `${copies.join("")}</definedNames>`);
  }
  put(z, "xl/workbook.xml", wb);
  put(z, "xl/_rels/workbook.xml.rels", wbRels);

  // docProps/app.xml lists the sheet names (Excel reads them for the file's properties only).
  let app = txt(z, "docProps/app.xml");
  if (app) {
    app = app.split(`>${old}<`).join(`>${xesc(names[0])}<`);
    if (newSheets.length) {
      const added = names.slice(1).map((n) => `<vt:lpstr>${xesc(n)}</vt:lpstr>`).join("");
      app = app.replace(/(<vt:lpstr>Worksheets<\/vt:lpstr><\/vt:variant>\s*<vt:variant>\s*<vt:i4>)(\d+)(<\/vt:i4>)/, (m, a, c, b) => `${a}${+c + newSheets.length}${b}`);
      app = app.replace(/(<TitlesOfParts>\s*<vt:vector size=")(\d+)("[^>]*>)([\s\S]*?<vt:lpstr>[\s\S]*?<\/vt:lpstr>)/, (m, a, c, b, first) => `${a}${+c + newSheets.length}${b}${first}${added}`);
    }
    put(z, "docProps/app.xml", app);
  }
  return { buffer: zip(z), values: values.map((vals, i) => ({ ...vals, B1: date, sheet: xesc(names[i]) })) };
}

/** Build one WASL form from the template (the mockup's buildWasl). */
function buildWasl(templateBuffer, v) {
  const r = buildWaslBook(templateBuffer, [v]);
  return { buffer: r.buffer, values: r.values[0] };
}

/** Width and height of a JPEG (from its SOF marker); null when the bytes are not a JPEG. */
function jpegSize(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

module.exports = { readTemplate, buildWasl, buildWaslBook, jpegSize, titleDate, unzip, cellMap, MONTH_FULL };
