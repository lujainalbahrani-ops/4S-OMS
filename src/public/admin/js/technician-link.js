/* Technician link card on the Technician List page (decision R-02, 2 Dec 2026).
   One shared link for all technicians. It is shown once when created; only its hash is kept,
   so a lost link cannot be shown again: replace it instead (the old one stops working at once). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var fresh = null; // the link just created, shown until the page is left

  function linkUrl(key) {
    return global.location.origin + "/t/#k=" + key;
  }

  async function copy(text) {
    try {
      await global.navigator.clipboard.writeText(text);
      ui.toast("Link copied");
    } catch (e) {
      ui.toast("Select the link and copy it", "danger");
    }
  }

  function render(status) {
    var body = ui.clear(document.querySelector("[data-link-body]"));
    var actions = ui.clear(document.querySelector("[data-link-actions]"));
    if (status.active) {
      actions.appendChild(ui.iconButton("refresh-cw", "Replace link", "btn btn--secondary btn--small", replace, { "data-link-replace": "" }));
      actions.appendChild(ui.iconButton("unlink", "Revoke", "btn btn--ghost btn--small", revoke, { "data-link-revoke": "" }));
    } else {
      actions.appendChild(ui.iconButton("link", "Create link", "btn btn--primary btn--small", replace, { "data-link-create": "" }));
    }
    if (fresh) {
      var input = el("input", { className: "input mono", readonly: true, value: fresh, "aria-label": "Technician link", "data-link-value": "" });
      input.addEventListener("focus", function () { input.select(); });
      body.appendChild(el("div", { className: "inline-alert inline-alert--success" }, [ui.icon("circle-check"), el("p", { text: "Share this link with your technicians now (for example in the technicians' group). It is shown only once; if it is lost, replace it." })]));
      body.appendChild(el("div", { className: "tech-link__value" }, [input, ui.iconButton("copy", "Copy", "btn btn--secondary", function () { copy(fresh); }, { "data-link-copy": "" })]));
      // QR code for the same link: technicians scan it with the phone camera instead of typing.
      if (global.ItsQr) {
        try {
          body.appendChild(el("div", { className: "tech-link__qr", "data-link-qr": "" }, [
            global.ItsQr.svg(fresh, { size: 200 }),
            el("p", { className: "field__hint", text: "Technicians can scan this QR code with the phone camera. Like the link, it is shown only now." }),
          ]));
        } catch (e) { /* the link alone still works */ }
      }
    }
    var facts = status.active
      ? [
        el("span", { className: "dot-badge dot-badge--ok", text: "Active" }),
        el("span", { className: "muted", text: "Created " + ui.formatDateTime(status.createdAt) + (status.createdBy ? " by " + status.createdBy : "") + " · " + (status.lastUsedAt ? "last used " + ui.relativeTime(status.lastUsedAt).toLowerCase() : "not used yet") }),
      ]
      : [el("span", { className: "dot-badge dot-badge--none", text: "No link" }), el("span", { className: "muted", text: "Technicians cannot open the form until you create a link." })];
    body.appendChild(el("div", { className: "tech-link__status" }, facts));
    body.appendChild(el("p", { className: "field__hint", text: "Technicians open the link on their phone and add the page to the home screen. They pick their name from this list; there is no sign-in. Replacing or revoking the link cuts off everyone who has the old one." }));
  }

  async function load() {
    try {
      render(await global.ItsApi.get("/api/admin/technician-link"));
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
  }

  async function replace() {
    var had = document.querySelector("[data-link-replace]");
    if (had && !global.confirm("Replace the technician link? The current link stops working at once, and you will need to share the new one.")) return;
    try {
      var r = await global.ItsApi.post("/api/admin/technician-link", {});
      fresh = linkUrl(r.key);
      await load();
      ui.toast(had ? "New link created — the old one no longer works" : "Technician link created");
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
  }

  async function revoke() {
    if (!global.confirm("Revoke the technician link? Technicians will not be able to submit until you create a new one.")) return;
    try {
      fresh = null;
      render(await global.ItsApi.del("/api/admin/technician-link"));
      ui.toast("Technician link revoked");
    } catch (err) {
      ui.toast(ui.errorText(err), "danger");
    }
  }

  global.addEventListener("its:ready", load);
})(window, document);
