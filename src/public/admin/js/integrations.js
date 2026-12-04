/* Google Sheets Sync (BQ FLEET). Requires integrations.manage (checked by the server). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var status = null;
  var busy = false;

  /** Where the settings live: Replit's Production app secrets on the live app, .env on a local copy. */
  function isLive() {
    return Boolean(global.ItsSession && global.ItsSession.principal.environment === "production");
  }
  function settingsPlace() {
    return isLive() ? "the Replit Production app secrets" : ".env";
  }
  function applyStep() {
    return isLive() ? "then publish again" : "then restart";
  }

  var ERRORS = {
    GOOGLE_STATE_INVALID: function () { return "The Google sign-in expired or did not match this session. Click Connect Google again."; },
    GOOGLE_CONSENT_DENIED: function () { return "Google sign-in was cancelled."; },
    GOOGLE_SCOPE_MISSING: function () { return "Read access to Google Sheets was not granted. Connect again and allow the Sheets permission."; },
    GOOGLE_NO_REFRESH_TOKEN: function () { return "Google did not return a long-term token. Remove this app's access in your Google account, then connect again."; },
    GOOGLE_TOKEN_FAILED: function () { return "Google refused the sign-in. Check the client ID, secret and redirect URI in " + settingsPlace() + "."; },
    GOOGLE_NOT_CONFIGURED: function () { return "Google is not set up in " + settingsPlace() + " yet."; },
    INTEGRATION_KEY_MISSING: function () { return "INTEGRATION_SECRET_KEY is missing in " + settingsPlace() + "."; },
  };

  function flash(tone, iconName, text) {
    var box = ui.clear(document.querySelector("[data-flash]"));
    box.appendChild(el("div", { className: "inline-alert inline-alert--" + tone, role: tone === "danger" ? "alert" : "status" }, [ui.icon(iconName), el("p", { text: text })]));
  }

  function readRedirect() {
    var p = new URLSearchParams(global.location.search);
    if (p.get("google") === "connected") flash("success", "circle-check", "Google is connected. You can now sync BQ FLEET.");
    if (p.get("google") === "error") flash("danger", "triangle-alert", (ERRORS[p.get("code")] && ERRORS[p.get("code")]()) || "Google could not be connected (" + (p.get("code") || "unknown error") + ").");
    if (p.has("google")) global.history.replaceState(null, "", global.location.pathname);
  }

  function setupItem(done, title, detail) {
    return el("li", {}, [ui.icon(done ? "circle-check" : "circle-dashed", done ? "is-done" : "is-todo"), el("span", {}, [title, detail ? el("small", { text: detail }) : null])]);
  }

  function renderSetup() {
    var s = status;
    var place = settingsPlace();
    // Google only accepts the redirect address of the site it is used from: on the live app it must
    // be this site's own https address, not the local default.
    var expectedRedirect = global.location.origin + "/api/admin/integrations/google/callback";
    var redirectOk = !isLive() || s.redirectUri === expectedRedirect;
    var box = ui.clear(document.querySelector("[data-setup]"));
    box.appendChild(el("div", { className: "card__head" }, [el("div", { className: "card__title" }, [ui.icon("list-checks"), "Setup"]), el("span", { className: "card__note" }, [ui.icon("info"), "docs/GOOGLE_SHEETS_SETUP.md"])]));
    box.appendChild(el("div", { className: "card__body" }, [
      el("ul", { className: "setup-list" }, [
        setupItem(s.clientConfigured, "Google client ID and secret in " + place, s.clientConfigured ? null : "Create a Web application OAuth client, then fill GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in " + place + ", " + applyStep() + "."),
        setupItem(redirectOk, "Authorised redirect URI", redirectOk ? s.redirectUri
          : "Set GOOGLE_REDIRECT_URI to " + expectedRedirect + " in " + place + " and add the same address to the OAuth client in Google Cloud, " + applyStep() + "."),
        setupItem(s.keyConfigured, "Encryption key (INTEGRATION_SECRET_KEY)", s.keyConfigured ? null : "64 hex characters in " + place + "."),
        setupItem(s.spreadsheetConfigured, "BQ FLEET spreadsheet ID", s.spreadsheetConfigured ? "Tab: " + s.sheetName : "Fill BQ_FLEET_SPREADSHEET_ID in " + place + ", " + applyStep() + ". Tab: " + s.sheetName),
        setupItem(s.connected, "Google account connected", s.connected ? s.accountEmail : "Use Connect Google."),
      ]),
      el("div", { className: "dialog__section", text: "Columns read from BQ FLEET" }),
      el("dl", { className: "mapping" }, [
        el("dt", { text: "Asset" }), el("dd", { text: "SN, Asset No., Maker, Description, Use, Chassis (Full), M.Year, Color, Serial Reg. No." }),
        el("dt", { text: "Plate No." }), el("dd", { text: "Arabic, as written in BQ FLEET; English converted for WASL" }),
        el("dt", { text: "Expiry dates" }), el("dd", { text: "Registration · MVPI · Operation card (M · Y · EXP. Date)" }),
        el("dt", { text: "Ignored" }), el("dd", { text: "The “Registration” column" }),
      ]),
    ]));
  }

  function renderConnection() {
    var s = status;
    var box = ui.clear(document.querySelector("[data-connection]"));
    var actions = [];
    if (s.connected) {
      actions.push(ui.iconButton("refresh-cw", busy ? "Syncing…" : "Sync BQ FLEET now", "btn btn--primary", syncNow, { disabled: busy || !s.spreadsheetConfigured, "data-sync": "" }));
      actions.push(ui.iconButton("unlink", "Disconnect", "btn btn--ghost", disconnect));
    } else {
      actions.push(ui.iconButton("link", "Connect Google", "btn btn--primary", connect, { disabled: !s.configured, "data-connect": "" }));
    }
    var last = s.runs[0];
    box.appendChild(el("div", { className: "card__head" }, [el("div", { className: "card__title" }, [ui.icon("database"), "BQ FLEET connection"])]));
    box.appendChild(el("div", { className: "card__body" }, [
      el("div", { className: "connection" }, [
        el("span", { className: "connection__dot" + (s.connected ? " connection__dot--on" : "") }),
        el("div", {}, [
          el("div", { className: "connection__title", text: s.connected ? "Connected" : s.configured ? "Not connected" : "Setup needed" }),
          el("div", { className: "connection__meta", text: s.connected
            ? s.accountEmail + " · connected " + ui.relativeTime(s.connectedAt) + (s.connectedBy ? " by " + s.connectedBy : "")
            : s.configured ? "Connect the Google account that can open the BQ FLEET sheet. Access is read-only." : "Complete the setup steps, then connect." }),
          last ? el("div", { className: "connection__meta", text: "Last sync: " + ui.relativeTime(last.startedAt) + " · " + runLabel(last.status) }) : null,
        ]),
      ]),
      el("div", { className: "connection__actions" }, actions),
    ]));
  }

  function runLabel(st) {
    return { succeeded: "Succeeded", partial: "Done with problems", failed: "Failed", running: "Running" }[st] || st;
  }

  function runBadge(r) {
    var tone = { succeeded: "success", partial: "warning", failed: "danger", running: "info" }[r.status] || "neutral";
    return ui.badge(runLabel(r.status), tone);
  }

  function showProblems(r) {
    var d = ui.openDialog({ title: "Sync problems · " + ui.formatDateTime(r.startedAt), icon: "triangle-alert" });
    if (r.error) d.body.appendChild(el("p", { text: r.error }));
    if (r.problems && r.problems.length) {
      d.body.appendChild(el("ul", { className: "problem-list" }, r.problems.map(function (p) {
        return el("li", {}, [el("span", { className: "problem-list__row", text: "Row " + p.row }), el("span", { text: (p.assetNo ? p.assetNo + " · " : "") + p.issue })]);
      })));
    }
  }

  function renderRuns() {
    var body = ui.clear(document.querySelector("[data-runs]"));
    if (!status.runs.length) return void body.appendChild(ui.emptyState("history", status.connected ? "No sync yet. Click Sync BQ FLEET now." : "No sync yet. Connect Google first.", 8));
    status.runs.forEach(function (r) {
      var issues = r.error ? 1 : r.problemCount;
      body.appendChild(el("tr", {}, [
        el("td", { className: "nowrap" }, [el("span", { className: "cell-title", text: ui.formatDateTime(r.startedAt) }), el("span", { className: "cell-sub", text: r.startedBy ? "by " + r.startedBy : "" })]),
        el("td", {}, [runBadge(r)]),
        el("td", { className: "mono", text: String(r.rowsRead) }),
        el("td", { className: "mono", text: String(r.inserted) }),
        el("td", { className: "mono", text: String(r.updated) }),
        el("td", { className: "mono", text: String(r.unchanged) }),
        el("td", { className: "mono", text: String(r.missingFlagged) }),
        el("td", {}, [issues ? ui.iconButton("triangle-alert", r.error ? "Why it failed" : issues + " to check", "btn btn--ghost btn--small", function () { showProblems(r); }) : el("span", { className: "muted", text: "None" })]),
      ]));
    });
  }

  function renderAll() {
    renderConnection();
    renderSetup();
    renderRuns();
  }

  async function load() {
    status = await global.ItsApi.get("/api/admin/integrations/google");
    renderAll();
  }

  async function connect() {
    try {
      var r = await global.ItsApi.post("/api/admin/integrations/google/connect", {});
      global.location.assign(r.url);
    } catch (err) {
      flash("danger", "triangle-alert", ui.errorText(err));
    }
  }

  async function syncNow() {
    busy = true;
    renderConnection();
    try {
      var r = await global.ItsApi.post("/api/admin/integrations/bq-fleet/sync", {});
      flash(r.status === "succeeded" ? "success" : "info", r.status === "succeeded" ? "circle-check" : "triangle-alert",
        "BQ FLEET sync finished: " + r.rowsRead + " rows read, " + r.inserted + " new, " + r.updated + " updated, " + r.missingFlagged + " no longer in BQ FLEET" + (r.rejected ? ", " + r.rejected + " rows rejected." : "."));
    } catch (err) {
      flash("danger", "triangle-alert", ui.errorText(err));
    } finally {
      busy = false;
      await load().catch(function () {});
    }
  }

  function disconnect() {
    var d = ui.openDialog({
      title: "Disconnect Google?",
      icon: "unlink",
      submitLabel: "Disconnect",
      onSubmit: async function () {
        await global.ItsApi.post("/api/admin/integrations/google/disconnect", {});
        await load();
        ui.toast("Google disconnected");
      },
    });
    d.body.appendChild(el("p", { text: "The BQ FLEET sync stops until Google is connected again. Assets and their history stay as they are." }));
  }

  global.addEventListener("its:ready", function () {
    readRedirect();
    load().catch(function (err) { flash("danger", "triangle-alert", ui.errorText(err)); });
  });
})(window, document);
