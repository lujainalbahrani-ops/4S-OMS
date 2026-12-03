"use strict";

const { zipSync, strToU8 } = require("fflate");

/**
 * A fictional WASL form template with the vendor layout (tests only; the real vendor
 * file holds a contact's details and is never committed): rich-text title in B1,
 * labels in column B, a fictional customer block in C6:C13, the merged attachment
 * areas and a drawing layer with one picture (the "logo").
 */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function buildWaslTemplate() {
  const strings = [];
  const si = (s) => { strings.push(`<si><t xml:space="preserve">${esc(s)}</t></si>`); return strings.length - 1; };
  // B1: rich text, as in the vendor file (two runs with their own font sizes).
  strings.push('<si><r><rPr><b/><sz val="20"/></rPr><t xml:space="preserve">                      (Wasl Form)    </t></r><r><rPr><sz val="12"/></rPr><t xml:space="preserve">Date: November/30/2026               </t></r></si>');
  const cells = {
    B5: "Customer's Details (This information is required for one-time use only)",
    B6: "Customer Name  / اسم الشركة", C6: "Test Company Ltd.",
    B7: "ID Number / رقم الهوية ", C7: "7000000000",
    B8: "CR Number / رقم السجل التجاري ", C8: "2050000000",
    B9: "CR issue date in Hijri / تاريخ اصدار السجل التجاري الهجري", C9: "01/01/1430",
    B10: "Contact Name / أسم المسؤول", C10: "Test Contact",
    B11: " Email Addres /الايميل", C11: "contact@example.test",
    B12: "Mobile Number / رقم الجوال ", C12: "500000000",
    B13: "Activity / النشاط", C13: "Test activity",
    B14: "Vehicle's Details",
    B15: "Vehicle Sequence Number/الرقم التسلسلي للمركبة ",
    B16: "Plate Number /رقم اللوحة",
    B20: "رقم الباب/ Door Number",
    B21: "Tracking Device Number (IMEI) / رقم جهاز الملاحة",
    B22: "Registration Type Public Transport / Private Transport",
    B23: "Wasl Activity / نوع التسجيل في وصل",
    B24: "Driver's Details",
    B25: "Driver Name/اسم السائق", B26: "Driver ID Number/رقم الهوية ", B27: "Driver Date of Birth/تاريخ الميلاد ", B28: "Driver Mobile Number/رقم الجوال",
    B29: "Required Attachments / المرفقات المطلوبة",
    B30: "Please attach copy of the Istimara here", C30: "Please attach copy of the Driver ID here",
    B40: "Please attach a picture of the truck and trailer",
    B49: "Please attach a copy of C.R here",
  };
  const rows = [];
  for (let r = 1; r <= 57; r++) {
    const cs = [];
    if (r === 1) cs.push('<c r="B1" s="1" t="s"><v>0</v></c>');
    for (const col of ["B", "C"]) {
      const v = cells[`${col}${r}`];
      if (v !== undefined) cs.push(`<c r="${col}${r}" s="2" t="s"><v>${si(v)}</v></c>`);
      else if (r >= 15 && r <= 28 && col === "C") cs.push(`<c r="C${r}" s="2"/>`);
    }
    rows.push(`<row r="${r}" ht="${r >= 30 ? 18 : 22}" customHeight="1">${cs.join("")}</row>`);
  }
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><cols><col min="1" max="1" width="9" customWidth="1"/><col min="2" max="2" width="57.46" customWidth="1"/><col min="3" max="3" width="49.53" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData><mergeCells count="9"><mergeCell ref="B1:C4"/><mergeCell ref="B5:C5"/><mergeCell ref="B14:C14"/><mergeCell ref="B16:B19"/><mergeCell ref="C16:C19"/><mergeCell ref="B24:C24"/><mergeCell ref="B29:C29"/><mergeCell ref="B30:B39"/><mergeCell ref="C30:C39"/></mergeCells><drawing r:id="rId1"/></worksheet>`;
  const files = {
    "[Content_Types].xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>',
    "docProps/app.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><TitlesOfParts><vt:vector size="1" baseType="lpstr"><vt:lpstr>xxx-xx-xxx</vt:lpstr></vt:vector></TitlesOfParts></Properties>',
    "xl/workbook.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="xxx-xx-xxx" sheetId="34" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    "xl/styles.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="12"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>',
    "xl/sharedStrings.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings.join("")}</sst>`,
    "xl/worksheets/sheet1.xml": sheet,
    "xl/worksheets/_rels/sheet1.xml.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>',
    "xl/drawings/drawing1.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:oneCellAnchor><xdr:from><xdr:col>1</xdr:col><xdr:colOff>104775</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>104775</xdr:rowOff></xdr:from><xdr:ext cx="952500" cy="476250"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>',
    "xl/drawings/_rels/drawing1.xml.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>',
  };
  const out = {};
  for (const [k, v] of Object.entries(files)) out[k] = strToU8(v);
  out["xl/media/image1.png"] = new Uint8Array(PNG);
  return Buffer.from(zipSync(out));
}

// A 1x1 JPEG (fictional picture for the Istimara and Iqama).
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=", "base64");

module.exports = { buildWaslTemplate, JPEG };
