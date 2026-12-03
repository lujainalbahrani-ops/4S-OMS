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
 * Build one WASL form from the template (the mockup's buildWasl).
 * v: { day, assetNo, serialReg, plateEn, imei, use, driver: { name, id, dob, mobile }, istimara: {jpeg,w,h}, iqama: {jpeg,w,h} }
 */
function buildWasl(templateBuffer, v) {
  const z = unzip(templateBuffer);
  const sp = sheetPath(z);
  let x = txt(z, sp.path);
  const ss = shared(z);
  const date = titleDate(v.day);
  const b1 = cellText(x, "B1", ss);
  // B1 is rich text (each part has its own font size): change only the date inside the shared string, keep every run as it is.
  const b1m = /<c r="B1"([^>]*?)>\s*<v>(\d+)<\/v>/.exec(x);
  const sx = txt(z, "xl/sharedStrings.xml");
  let done = false;
  if (b1m && /t="s"/.test(b1m[1]) && sx) {
    const idx = +b1m[2];
    const re = /<si>[\s\S]*?<\/si>|<si\/>/g;
    let m;
    let k = 0;
    while ((m = re.exec(sx))) {
      if (k++ === idx) {
        const si = m[0];
        if (/Date:\s*[^<\s]+/.test(si)) {
          put(z, "xl/sharedStrings.xml", sx.slice(0, m.index) + si.replace(/Date:\s*[^<\s]+/, date) + sx.slice(m.index + si.length));
          done = true;
        }
        break;
      }
    }
  }
  if (!done) x = setCell(x, "B1", /Date:\s*\S+/.test(b1) ? b1.replace(/Date:\s*\S+/, date) : `${b1}   ${date}`);
  const vals = { C15: v.serialReg, C16: v.plateEn, C20: v.assetNo, C21: v.imei, C22: v.use, C25: v.driver.name, C26: v.driver.id, C27: v.driver.dob, C28: v.driver.mobile || "" };
  Object.keys(vals).forEach((r) => { x = setCell(x, r, vals[r] === null || vals[r] === undefined ? "" : vals[r]); });
  addPics(z, sp.path, x, [
    { key: "istimara", name: "Istimara", jpeg: v.istimara.jpeg, w: v.istimara.w, h: v.istimara.h, area: "B30:B39" },
    { key: "iqama", name: "Driver ID", jpeg: v.iqama.jpeg, w: v.iqama.w, h: v.iqama.h, area: "C30:C39" },
  ]);
  put(z, sp.path, x);
  const old = xesc(sp.name);
  const nw = xesc(v.assetNo.replace(/[[\]:*?/\\]/g, "-").slice(0, 31));
  ["xl/workbook.xml", "docProps/app.xml"].forEach((p) => {
    const t = txt(z, p);
    if (t) put(z, p, t.split(`name="${old}"`).join(`name="${nw}"`).split(`>${old}<`).join(`>${nw}<`).split(`'${old}'!`).join(`'${nw}'!`));
  });
  return { buffer: zip(z), values: { ...vals, B1: date, sheet: nw } };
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

module.exports = { readTemplate, buildWasl, jpegSize, titleDate, unzip, cellMap, MONTH_FULL };
