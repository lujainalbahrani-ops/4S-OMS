/* Shared Excel import dialog (inventory imports; mockup CR-6):
   choose or drop the file -> the server checks it and returns a preview (nothing saved)
   -> the user presses "Import N valid rows". Rejected rows can be downloaded with the reason.

   ItsImport.open({
     title, inputId, dropTitle, columnsText, intro: [nodes],
     previewUrl, importUrl,
     tiles(p)      -> [[value, label, tone]]      summary tiles
     notes(p)      -> [text]                       bullet notes under the tiles
     sections(p)   -> [{ title, text, rows, headers, extra, download }]  extra tables
     toImport(p)   -> number of rows the import will write
     submitText(p) -> optional label for the Import button
     sampleExtra   -> [{ header, value(row) }]     extra columns for the valid-rows sample
     onImported(r) -> after a successful import
     fields        -> [nodes] shown above the drop zone (e.g. a date)
     previewUrl / importUrl may be functions (called with the preview for importUrl)
     onPreview(p)  -> after each preview
   }) -> dialog with refresh(): check the chosen file again (e.g. after a field changed) */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;

  function tile(value, label, tone) {
    return el("div", { className: "result-tile" + (tone ? " result-tile--" + tone : "") }, [
      el("div", { className: "result-tile__value", text: Number(value).toLocaleString() }),
      el("div", { className: "result-tile__label", text: label }),
    ]);
  }

  /** Preview table. The reason (and extra columns) come right after the row number, so they show without scrolling sideways. */
  function table(headers, rows, opts) {
    var o = opts || {};
    var extra = o.extra || [];
    var head = el("tr", {}, [el("th", { text: "Row" })]
      .concat(o.withReason ? [el("th", { text: "Reason" })] : [])
      .concat(extra.map(function (x) { return el("th", { text: x.header }); }))
      .concat(headers.map(function (h) { return el("th", { text: h }); })));
    var body = rows.map(function (r) {
      return el("tr", {}, [el("td", { className: "mono", text: String(r.row) })]
        .concat(o.withReason ? [el("td", { className: "preview-table__reason", text: r.reason })] : [])
        .concat(extra.map(function (x) { return el("td", { text: x.value(r) || "–" }); }))
        .concat(r.values.map(function (v) { return el("td", { className: "mono", text: v || "–" }); })));
    });
    return el("div", { className: "preview-table-wrap" }, [el("table", { className: "preview-table" }, [el("thead", {}, [head]), el("tbody", {}, body)])]);
  }

  /** Rows as a CSV that opens in Excel (UTF-8 with BOM; long numbers kept as text; never a formula). */
  function downloadRows(fileName, headers, rows, lastHeader, lastValue) {
    var cell = function (v) {
      var s = v === null || v === undefined ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      if (/^\d{10,}$/.test(s)) s = "=\"" + s + "\"";
      return /[",\n\r]/.test(s) && s.charAt(0) !== "=" ? "\"" + s.replace(/"/g, "\"\"") + "\"" : s;
    };
    // SN numbers the rows of this download (1, 2, 3…); Row is the row in the imported file.
    var lines = [["SN", "Row"].concat(headers, lastHeader ? [lastHeader] : []).map(cell).join(",")];
    rows.forEach(function (r, i) { lines.push([i + 1, r.row].concat(r.values, lastHeader ? [lastValue(r)] : []).map(cell).join(",")); });
    var blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    var a = el("a", { href: URL.createObjectURL(blob), download: fileName });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  function section(box, title, text, button) {
    box.appendChild(el("div", { className: "dialog__section", text: title }));
    box.appendChild(el("div", { className: "section-actions" }, [el("p", { className: "muted small", text: text }), button || null]));
  }

  function renderPreview(box, file, p, o) {
    var base = file.name.replace(/\.xlsx$/i, "");
    ui.clear(box);
    box.appendChild(el("div", { className: "import-file" }, [ui.icon("file-spreadsheet"), el("div", {}, [
      el("strong", { text: file.name }),
      el("div", { className: "muted small", text: p.rowsRead.toLocaleString() + " rows read · sheet " + p.sheet }),
    ])]));
    box.appendChild(el("div", { className: "import-tiles" }, o.tiles(p).map(function (t) { return tile(t[0], t[1], t[2]); })));
    var notes = o.notes ? o.notes(p) : [];
    if (notes.length) box.appendChild(el("ul", { className: "import-notes" }, notes.map(function (n) { return el("li", { text: n }); })));

    if (p.rejectedRows.length) {
      var dl = el("button", { type: "button", className: "btn btn--secondary btn--small" }, [ui.icon("cloud-download", "icon--sm"), "Download rejected rows (" + p.rejectedRows.length + ")"]);
      dl.addEventListener("click", function () { downloadRows("Rejected rows - " + base + ".csv", p.headers, p.rejectedRows, "Reason", function (r) { return r.reason; }); });
      section(box, "Rejected rows", "These rows are not imported. Fix them in the file and import it again.", dl);
      box.appendChild(table(p.headers, p.rejectedRows.slice(0, 200), { withReason: true }));
    }
    (o.sections ? o.sections(p) : []).forEach(function (s) {
      if (!s.rows.length) return;
      var btn = null;
      if (s.download) {
        btn = el("button", { type: "button", className: "btn btn--secondary btn--small" }, [ui.icon("cloud-download", "icon--sm"), "Download (" + s.rows.length + ")"]);
        btn.addEventListener("click", function () { downloadRows(s.download + " - " + base + ".csv", p.headers, s.rows, s.lastHeader, s.lastValue); });
      }
      section(box, s.title, s.text, btn);
      box.appendChild(table(p.headers, s.rows.slice(0, 200), { extra: s.extra }));
    });
    if (p.validSample.length) {
      var n = o.toImport(p);
      box.appendChild(el("div", { className: "dialog__section", text: "Valid rows" + (n > p.validSample.length ? " (first " + p.validSample.length + ")" : "") }));
      box.appendChild(table(p.headers, p.validSample, { extra: o.sampleExtra }));
    }
  }

  function open(o) {
    var file = null;
    var preview = null;
    var input = el("input", { type: "file", accept: ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", className: "visually-hidden", id: o.inputId });
    var zone = el("div", { className: "dropzone" }, [
      el("span", { className: "dropzone__icon" }, [ui.icon("file-spreadsheet")]),
      el("div", { className: "dropzone__title", text: o.dropTitle }),
      el("div", { className: "muted small", text: o.columnsText }),
      el("label", { className: "btn btn--secondary btn--small", for: o.inputId }, [ui.icon("upload", "icon--sm"), "Choose file"]),
      input,
    ]);
    var result = el("div", { "data-preview": "" });

    var d = ui.openDialog({
      title: o.title,
      icon: "upload",
      submitLabel: "Import",
      onSubmit: async function () {
        if (!file || !preview) throw new Error("Choose the Excel file first.");
        if (!o.toImport(preview)) throw new Error("There is nothing to import: no new or changed rows.");
        var r = await global.ItsApi.uploadFile(typeof o.importUrl === "function" ? o.importUrl(preview) : o.importUrl, file);
        o.onImported(r);
      },
    });
    d.dialog.classList.add("dialog--wide");
    var submit = d.dialog.querySelector("button[type=submit]");
    submit.disabled = true;
    new MutationObserver(function () {
      if ((!preview || !o.toImport(preview)) && !submit.disabled) submit.disabled = true;
    }).observe(submit, { attributes: true, attributeFilter: ["disabled"] });

    async function pick(f) {
      if (!f) return;
      file = f;
      preview = null;
      submit.disabled = true;
      submit.textContent = "Import";
      d.error.hidden = true;
      if (!/\.xlsx$/i.test(f.name)) {
        ui.clear(result).appendChild(el("div", { className: "inline-alert inline-alert--danger" }, [ui.icon("triangle-alert"), el("p", { text: "The file must be an Excel .xlsx workbook." })]));
        return;
      }
      ui.clear(result).appendChild(el("p", { className: "muted", text: "Reading " + f.name + "…" }));
      try {
        var p = await global.ItsApi.uploadFile(typeof o.previewUrl === "function" ? o.previewUrl() : o.previewUrl, f);
        if (file !== f) return;
        preview = p;
        renderPreview(result, f, p, o);
        if (o.onPreview) o.onPreview(p);
        var n = o.toImport(p);
        submit.textContent = n ? (o.submitText ? o.submitText(p) : "Import " + n.toLocaleString() + " valid row" + (n === 1 ? "" : "s")) : "Nothing to import";
        submit.disabled = !n;
      } catch (err) {
        ui.clear(result).appendChild(el("div", { className: "inline-alert inline-alert--danger" }, [ui.icon("triangle-alert"), el("p", {}, [el("strong", { text: f.name }), " — " + ui.errorText(err)])]));
      }
    }
    input.addEventListener("change", function () { pick(input.files[0]); input.value = ""; });
    ["dragenter", "dragover"].forEach(function (t) { zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add("dropzone--over"); }); });
    ["dragleave", "drop"].forEach(function (t) { zone.addEventListener(t, function () { zone.classList.remove("dropzone--over"); }); });
    zone.addEventListener("drop", function (e) {
      e.preventDefault();
      pick(e.dataTransfer.files[0]);
    });

    d.body.appendChild(el("div", { className: "inline-alert inline-alert--info" }, [ui.icon("info"), el("p", {}, o.intro)]));
    (o.fields || []).forEach(function (n) { d.body.appendChild(n); });
    d.body.appendChild(zone);
    d.body.appendChild(result);
    d.refresh = function () { if (file) pick(file); };
    return d;
  }

  global.ItsImport = { open: open, table: table, downloadRows: downloadRows };
})(window, document);
