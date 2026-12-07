"use strict";
/* Assets, Devices, SIM Cards, Offline GPS, SIM Consumption, Cancellation Batches, WASL & TGA, AI Lookup.
   Written for the reader only (R.can.*): a control the reader does not have is simply not described. */
module.exports = (L, R) => {
  const { figure, steps, card, fields, dots, chip, ui, chain } = L;
  const c = R.can;

  /* ---------------- Assets & profile ---------------- */
  const assets = () => ({
    title: "Assets", osd: "FLEET", art: "truck",
    intro: "Every asset with a GPS installed, and a profile for each one: fleet details, documents, department, driver, devices, SIMs and the full history of work done on it.",
    pages: [
      { toc: "The asset list", kicker: "Assets", title: "The asset list", lede: "Assets appear here once they have a GPS installed. Search, filter, then select a row to open the asset's profile.",
        body: (ctx) => figure(ctx, { shot: "assets", title: "Assets · 4S-OMS", caption: "The asset list", marks: [{ key: "search" }, { key: "dept" }, { key: "seg" }, { key: "export" }, ...(c.assetsImport ? [{ key: "import" }] : []), { key: "row" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "Search by door number, model or department / project. The search also finds plate, chassis, driver, IMEI and serial." },
            { m: 2, t: "Choose a department / project." },
            { m: 3, t: "Show <b>All</b>, <b>With Dashcam</b> or <b>GPS only</b>." },
          ])}</div><div>${steps([
            { m: 4, t: `${ui("Export to Excel")} downloads the assets in the current view with their fleet, department, driver, GPS, weight sensor, PWAS and Dashcam details.` },
            ...(c.assetsImport ? [{ m: 5, t: `${ui("Import installation sheet")} loads an installation sheet (see the next page).` }] : []),
            { m: c.assetsImport ? 6 : 5, t: "Select a row to open the profile. <span class='chip amber'>Not in BQ FLEET</span> marks an asset not yet linked to the fleet register." },
          ])}${card("warn", "Exported files", "<p>The Excel file holds drivers' personal details. Keep it on your work computer and do not forward it.</p>")}</div></div>` },
      ...(c.assetsImport ? [{ toc: "Import an installation sheet", kicker: "Assets", title: "Import an installation sheet", lede: "An installation sheet records which devices are on which assets. 4S-OMS reads it, shows you what it found, and imports only when you confirm.",
        body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "assets-import", title: "Import installation sheet", width: 92, bar: false, caption: "The import dialog", marks: [] })}</div><div>${steps([
            { t: `Select ${ui("Import installation sheet")}.` },
            { t: "Drop the Excel file in the box, or select it.", sub: "Expected columns start with <b>Asset No.</b>, <b>Location/Dept</b>, <b>Badge No</b>, <b>Technician Name</b>, then the GPS, weight sensor and Dashcam columns." },
            { t: "Read the preview tiles: <b>Assets with a GPS</b>, <b>With a Dashcam</b>, <b>Notes — imported, check these</b> and <b>Rejected — not imported</b>." },
            { t: `Select ${ui("Import N assets")}.` },
          ])}${card("note", "Nothing is saved early", "<p>Until you press the import button, nothing changes. Rows that are rejected are listed with the reason.</p>")}${card("note", "Personal columns", "<p>Personal columns in the sheet are not read.</p>")}</div></div>` }] : []),
      { toc: "The asset profile", kicker: "Assets", title: "The asset profile", lede: "The profile brings together everything about one asset. Fleet details come from BQ FLEET and cannot be edited here.",
        body: (ctx) => figure(ctx, { shot: "asset-profile", title: "Asset profile · 4S-OMS", caption: "The top of an asset profile", marks: [{ key: "head" }, { key: "fleet" }, { key: "dept" }, { key: "driver" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "Asset number, plate and badges: <b>GPS</b>, <b>Dashcam</b>, <b>Weight sensor</b>, <b>PWAS</b>, operations waiting for approval, <b>Added by technician</b>, <b>Rental</b>." },
            { m: 2, t: "<b>Fleet details</b>: brand, model, use, chassis, model year, plate, colour and documents with their expiry status." },
          ])}</div><div>${steps([
            { m: 3, t: "<b>Department / project</b>, with the previous one." },
            { m: 4, t: "<b>Driver</b>: badge, ID and mobile (partly hidden), other assets of the same driver." },
          ])}<h4>Document status</h4><p>${chip("Valid", "green")} ${chip("Expires in N days", "amber")} ${chip("Expired", "red")} ${chip("No date", "grey")} ${chip("Not required (20+ years)", "grey")}</p></div></div>` },
      ...(c.assetsManage ? [{ toc: "Change department or driver", kicker: "Assets", title: "Change the department or the driver", lede: "Both changes are made from the asset profile. Each one also creates an FMS Updates task, so the FMS is kept in step.",
        body: (ctx) => `<div class="cols"><div>${figure(ctx, { shot: "asset-driver", title: "Assign driver", width: 87, bar: false, caption: "Assign a driver", marks: [{ key: "search", n: "D" }] })}</div><div>
          <h3>Driver</h3>${steps([
            { t: `On the <b>Driver</b> card, select ${ui("Assign driver")} (or ${ui("Edit")}).` },
            { m: "D", t: "Type at least 2 characters of the badge or name and choose the employee." },
            { t: `Select ${ui("Assign")}.` },
          ])}<h3>Department / project</h3>${steps([
            { t: `On the <b>Department / project</b> card, select ${ui("Edit")}, choose the new one (or <b>— No department —</b>) and select ${ui("Save")}.` },
          ])}</div></div>
          <div class="cols"><div>${card("note", "Driver already on another asset", `<p>4S-OMS asks what to do: <b>Move the driver to</b> this asset, or <b>Keep both</b>. Choose, then ${ui("Continue")}. Keeping both makes a duplicate driver.</p>`)}</div><div>${card("tip", "Remove a driver", `<p>${ui("Remove")} on the Driver card takes the driver off this asset after you confirm. Only active employees from the latest BQ EMP file can be assigned.</p>`)}</div></div>` }] : []),
      { toc: "Devices, SIMs and history", kicker: "Assets", title: "Devices, SIMs and history", lede: "Lower on the profile: the installed GPS and Dashcam with their SIMs, the weight sensor and PWAS, and every operation done on the asset.",
        body: (ctx) => figure(ctx, { shot: "asset-profile-lower", title: "Asset profile · devices", caption: "Device cards and operations history", marks: [{ key: "device" }, { key: "history" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "Each device card shows the IMEI, serial, AI camera, SIM ICCID and MSISDN, SIM profile and status, when it was installed and the SIM's <b>usage this month</b>." },
          ])}${card("caution", "Public SIM", "<p>A Public SIM shows the note <i>replace with an M2MLight SIM</i>.</p>")}</div><div>${steps([
            { m: 2, t: "<b>Operations history</b>: every operation on the asset, newest first, including older migrated records." },
          ])}${card("note", "Devices history", "<p>The table at the bottom lists each device that was ever on the asset, with the SIM (last 4 digits), from and to.</p>")}</div></div>` },
    ],
  });

  /* ---------------- Devices ---------------- */
  const devices = () => ({
    title: "Devices", osd: "INVENTORY", art: "sim",
    intro: c.devicesManage ? "The device inventory: GPS units, Dashcams, AI cameras and PWAS. Add devices, import them, move them and keep their status right." : "The device inventory: GPS units, Dashcams, AI cameras and PWAS, with where each one is and its status.",
    pages: [
      { toc: "The device inventory", kicker: "Devices", title: "The device inventory", lede: "One tab per device type. Filters split the list by status; each shows a count.",
        body: (ctx) => figure(ctx, { shot: "devices", title: "Devices · 4S-OMS", caption: "Devices, GPS tab", marks: [{ key: "tabs" }, { key: "filters" }, { key: "search" }, { key: "export" }, ...(c.devicesManage ? [{ key: "add" }, { key: "update" }] : [])] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "<b>GPS</b>, <b>Dashcam</b>, <b>AI camera</b> and <b>PWAS</b>.", sub: `Dashcam adds the serial number; AI camera lists the <b>A.I Camera No.</b>; PWAS lists by asset and model, <b>Currently installed</b> or <b>Removed</b>${c.devicesManage ? ` (${ui("Mark as removed")} asks for the date and a reason)` : ""}.` },
            { m: 2, t: "<b>All</b>, <b>Installed</b>, <b>In stock</b>, <b>Reserved</b>, <b>Maintenance / Defective / Retired</b>, <b>Requires configuration</b>; on Dashcam also <b>Serial to review</b>." },
            { m: 3, t: "Search the list." },
            { m: 4, t: `Export: ${ui("This view")} or all devices of the type.` },
          ])}</div><div>${c.devicesManage ? steps([{ m: 5, t: `${ui("Add device")}, and beside it the tab's template and import buttons, for example ${ui("GPS template")} and ${ui("Import GPS Excel")}.` }, { m: 6, t: `On each row: ${ui("Location")} and ${ui("Update status")}.` }]) : ""}
          <h4>Inventory status</h4><p>${chip("Available stock", "green")} ${chip("Reserved", "violet")} ${chip("Installed", "blue")} ${chip("Maintenance", "amber")} ${chip("Defective", "red")} ${chip("Retired", "grey")}</p>
          <h4 style="margin-top:2mm">Configuration</h4><p>${chip("Configured", "green")} ${chip("Requires configuration", "amber")}</p></div></div>` },
      ...(c.devicesManage ? [
        { toc: "Add and update devices", kicker: "Devices", title: "Add and update devices", lede: "New devices start as Available stock. 4S-OMS checks each IMEI as you type it.",
          body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "device-add", title: "Add device", width: 88, bar: false, caption: "The Add device dialog", marks: [] })}</div><div>
            <h3>Add a device</h3>${steps([{ t: `Select ${ui("Add device")}, choose the <b>Device</b> (GPS, Dashcam or AI camera), fill in the fields and save.` }])}
            ${fields([["IMEI*", "15 digits; the last digit is checked. Each IMEI only once."], ["Serial number", "Dashcam. Letters, digits and “-”, 2–40 characters; unique per type."], ["A.I Camera No.*", "AI camera only."], ["Configuration*", "Configured or Requires configuration."]], { head: ["Field", "Rule"], wide: true })}
            <h3>Rules for changes</h3>${dots([
              `${ui("Update status")} on a row changes configuration, status, serial or location, with a <b>Reason for change</b> (3+ characters).`,
              "Installed and reserved devices change status only through operations.",
              `Tick devices and select ${ui("Change location (N)")} to move several; installed devices are skipped.`,
              `The tab's import button (for example ${ui("Import GPS Excel")}) reads a filled-in template; a preview shows what will be added before anything is saved.`,
            ])}</div></div>` },
      ] : []),
    ],
  });

  /* ---------------- SIM cards ---------------- */
  const sims = () => ({
    title: "SIM cards", osd: "SIM", art: "sim",
    intro: "Every GPS and Dashcam SIM, its profile, status, activation and usage, and where it is installed.",
    pages: [
      { toc: "The SIM list", kicker: "SIM cards", title: "The SIM list", lede: "Two tabs, GPS SIMs and Dashcam SIMs, each with a status filter and search.",
        body: (ctx) => figure(ctx, { shot: "sims", title: "SIM Cards · 4S-OMS", caption: "SIM Cards", marks: [{ key: "tabs" }, { key: "status" }, { key: "search" }, { key: "export" }, ...(c.simsManage ? [{ key: "add" }] : [])] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "<b>GPS SIMs</b> or <b>Dashcam SIMs</b>." },
            { m: 2, t: "Status: <b>All</b>, <b>Available</b>, <b>Public</b>, <b>Private</b>, <b>Defective</b>." },
            { m: 3, t: "Search by ICCID, MSISDN or IMSI." },
            { m: 4, t: "Export this view or all SIM cards." },
            ...(c.simsManage ? [{ m: 5, t: `${ui("Add SIM")}, with the template and import buttons beside it.` }] : []),
          ])}</div><div><h4>Columns to know</h4>${fields([["Profile", "M2MLight, Public or Private individual."], ["Activation", "<i>Active</i> and date, <i>Date not received yet</i>, or <i>Inactive</i>."], ["Usage", "Share of the monthly allowance: 10 MB for GPS, 10 GB for Dashcam. Amber from 80 %, red from 100 %."], ["Installed on", "The asset, or empty when in stock."]], { head: ["Column", "Meaning"], wide: true })}</div></div>` },
      ...(c.simsManage ? [{ toc: "Add and update SIMs", kicker: "SIM cards", title: "Add or update a SIM", lede: "Add a SIM by hand, import many from the template, or update one SIM's status.",
        body: (ctx) => `<div class="cols"><div>${figure(ctx, { shot: "sim-add", title: "Add SIM", width: 87, bar: false, caption: "Add SIM", marks: [] })}
            ${fields([["SIM type*", "GPS or Dashcam."], ["SIM profile*", "M2MLight, Public or Private individual."], ["ICCID*", "18–20 digits."], ["MSISDN", "9–15 digits."], ["IMSI", "15 digits."], ["SIM Status*", "Active or Inactive."], ["Activation date", "Not in the future."], ["Location", "Where it is kept."]], { head: ["Field", "Rule"], wide: true })}</div><div>
            <h3>Update a SIM</h3>${steps([{ t: `${ui("Update status")} on the row changes the SIM Status (Active or Inactive), activation date, profile, status and location, within these rules:` }])}${dots(["A <b>Public</b> profile cannot be changed.", "A <b>Private individual</b> SIM must be converted to <b>M2MLight</b>.", "An <b>M2MLight</b> SIM can be Available or Defective.", "An installed or reserved SIM is locked."])}
            ${card("note", "Import", "<p>Template columns: IMSI · MSISDN · ICCID · SIM TYPE · Package · SIM Status · Activation Date. The 966 country code is added to numbers without it. Duplicate ICCID, MSISDN or IMSI values are refused.</p>")}</div></div>` }] : []),
    ],
  });

  /* ---------------- Offline GPS ---------------- */
  const offline = () => ({
    title: "Offline GPS", osd: "OFFLINE", art: "radar",
    intro: c.offlineManage ? "GPS units that have stopped reporting. Import the latest offline list, follow each case and close it with its outcome and proof." : "GPS units that have stopped reporting, how long they have been offline, and how each case was closed.",
    pages: [
      { toc: "Offline devices", kicker: "Offline GPS", title: "Offline GPS devices", lede: "The figures at the top show how big the problem is; the list shows each device.",
        body: (ctx) => figure(ctx, { shot: "offline", title: "Offline GPS · 4S-OMS", caption: "Offline GPS devices", marks: [{ key: "stats" }, { key: "tabs" }, { key: "filters" }, { key: "row" }, ...(c.offlineManage ? [{ key: "import" }] : [])] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "Offline devices, offline more than 7 and 14 days, with Public SIMs (replace the SIM), with M2MLight SIMs, and completed cases." },
            { m: 2, t: "<b>Offline</b> or <b>Completed</b>." },
            { m: 3, t: "Search by asset, IMEI, ICCID or SIM number; filter by department and SIM type." },
            { m: 4, t: "<b>Offline since</b> turns amber after 7 days and red after 14." },
            ...(c.offlineManage ? [{ m: 5, t: `${ui("Import offline list")}, with the template and export buttons.` }] : []),
          ])}</div><div><h4>Badges on the asset</h4>${dots(["<b>Offline again</b>: it was closed before and is back on the list.", "<b>Unknown asset</b>: the asset is not in 4S-OMS.", "<b>Differs from system</b>: the list does not match 4S-OMS."])}${card("note", "Completed tab", "<p>Shows how each case was closed: <b>Back online</b> or <b>GPS removed</b>, the fixing operation and the proof picture.</p>")}</div></div>` },
      ...(c.offlineManage ? [{ toc: "Close an offline case", kicker: "Offline GPS", title: "Close an offline case", lede: "When a device is fixed or removed, record the outcome with its date and, for Back Online, a proof picture.",
        body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "offline-update", title: "Update status", width: 88, bar: false, caption: "Closing an offline case", marks: [] })}</div><div>${steps([
            { t: `Select ${ui("Update status")} on the row.` },
            { t: "Choose the outcome: <b>Back Online</b> or <b>GPS removed</b>, and the date." },
            { t: "Choose the fixing operation: <b>GPS replaced</b>, <b>SIM replaced</b>, <b>Configuration done</b> or <b>Maintenance</b>." },
            { t: "Attach the <b>Proof picture</b> (for example an FMS screenshot) and add notes. Save." },
          ])}${card("caution", "Messages", "<p><i>“Choose the fixing operation.”</i>, <i>“Attach the proof picture.”</i>, <i>“The date is in the future”</i>, or a date before the device went offline.</p>")}
          ${card("note", "Public SIM", "<p>For a device with a Public SIM, the fixing operation is always <b>SIM replaced</b>.</p>")}
          ${card("tip", "After an import", `<p>Devices missing from the new list appear in <b>Probably back online</b>. Tick them and select ${ui("Close the ticked devices as Back online")}.</p>`)}</div></div>` }] : []),
    ],
  });

  /* ---------------- SIM consumption ---------------- */
  const consumption = () => ({
    title: "SIM consumption", osd: "DATA USAGE", art: "radar",
    intro: "How much data each SIM uses in the billing month, from the 28th to the 27th. Weekly files show who is close to or over the allowance, and SIMs that use nothing.",
    pages: [
      { toc: "Analysis", kicker: "SIM consumption", title: "The billing month at a glance", lede: "Allowance per month: 10 MB for a GPS SIM and 10 GB for a Dashcam SIM. Each weekly file holds the usage since the 28th.",
        body: (ctx) => figure(ctx, { shot: "cons-analysis", title: "SIM Consumption · 4S-OMS", caption: "The Analysis tab", marks: [{ key: "month" }, { key: "kpis" }, { key: "warn" }, ...(c.consumptionImport ? [{ key: "import" }] : [])] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "Choose the <b>Billing month</b>. The note shows how many files and the latest <i>usage till</i> date." },
            { m: 2, t: "SIMs in the latest file, at or above 100 %, between 80 % and 100 %, and installed but 0 % used." },
            { m: 3, t: "Warnings: <b>≥ 100 %</b>, <b>≥ 80 %</b>, <b>Installed, 0 %</b> and <b>To review</b>." },
            ...(c.consumptionImport ? [{ m: 4, t: `${ui("Import weekly file")} adds the next week.` }] : []),
          ])}</div><div>${fields([["≥ 100 %", "At or above the allowance. SIMs that got there in week 1 are listed first."], ["≥ 80 %", "Between 80 % and 100 %."], ["Installed, 0 %", "Installed but used nothing: maybe offline, wiring or a SIM problem."], ["To review", "Lower than an earlier file of the same month."]], { head: ["Warning", "Meaning"], wide: true })}</div></div>` },
      { toc: "Charts and imports", kicker: "SIM consumption", title: "Charts and import history", lede: "Week-by-week usage, usage bands, billing months, top consumers and the history of files.",
        body: (ctx) => figure(ctx, { shot: "cons-charts", title: "SIM Consumption · charts", caption: "Week by week and usage bands", marks: [], maxH: 120 }) +
          `<div class="cols"><div>${dots(["<b>Week by week</b>: each week's usage. GPS and Dashcam bars are each scaled to their own largest value.", "<b>SIMs per usage band</b>: 0 %, 1–79 %, 80–99 %, ≥ 100 %.", "<b>Top consumers</b>: the highest share of allowance."])}</div><div>${dots(["<b>Imports</b>: one row per <i>usage till</i> date, with matched, unmatched, duplicate and review counts.", "<b>In use</b> or <b>Replaced</b> when a file for the same date was imported again.", `${ui("Exceptions (N)")} downloads the rows that did not match.`])}</div></div>` },
      ...(c.consumptionImport ? [{ toc: "Import a weekly file", kicker: "SIM consumption", title: "Import a weekly file", lede: "Rows are matched to the SIM inventory by ICCID. Nothing is saved until you press Import.",
        body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "cons-import", title: "Import weekly consumption file", width: 88, bar: false, caption: "The import dialog", marks: [] })}</div><div>${steps([
            { t: `Select ${ui("Import weekly file")}.` },
            { t: "Drop the weekly Excel file.", sub: "Columns: ICCID · MSISDN · IMSI · Service Profile · SIM Status · Sum of Total Volume Data (MB)." },
            { t: "Check the <b>Usage till</b> date. It is filled in from the file name when the name holds the period." },
            { t: "Read the tiles: matched SIMs, unmatched ICCIDs, duplicate and invalid rows, SIMs at 80 % or more." },
            { t: `Select ${ui("Import N SIM records")}.` },
          ])}${card("note", "Same date twice", "<p>A second file for the same date replaces the first; the earlier one stays in the history as <b>Replaced</b>. The exact same file is refused.</p>")}
          ${card("caution", "Messages", "<p><i>“The “usage till” date is in the future”</i>, <i>“Missing column: Sum of Total Volume Data (MB)”</i>, <i>“No row matches a SIM in the inventory, so nothing was imported”</i>.</p>")}</div></div>` }] : []),
    ],
  });

  /* ---------------- Cancellation batches ---------------- */
  const cancellation = () => ({
    title: "Cancellation batches", osd: "CANCEL", art: "flow",
    intro: c.cancellationManage ? "Public SIMs removed from vehicles are sent to IOT for cancellation in batches. Create a batch, export it, mark it sent, and confirm when IOT has cancelled the SIMs." : "Public SIMs removed from vehicles are sent to IOT for cancellation in batches. Follow each batch from draft to confirmation.",
    pages: [
      { toc: "Batches", kicker: "Cancellation", title: "Cancellation batches", lede: "Confirming a cancellation does not change the SIM status: the SIM stays Public, and the SIM list shows its confirmed batch.",
        body: (ctx) => figure(ctx, { shot: "cancellation", title: "Cancellation Batches · 4S-OMS", caption: "Cancellation batches", marks: [{ key: "stats" }, ...(c.cancellationManage ? [{ key: "new" }] : []), { key: "row" }, { key: "open" }] }) +
          chain([{ t: "Draft", s: "SIMs can be\nadded or taken out", tone: "grey" }, { t: "Exported", s: "Contents frozen;\nExcel for IOT", tone: "amber" }, { t: "Sent to IOT", s: "Date recorded", tone: "blue" }, { t: "Confirmed", s: "IOT cancelled\nthe SIMs", tone: "green" }], { title: "Batch progress", h: 34 }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "Public SIMs still installed (replace them first), removed and waiting, in a draft or exported batch, sent and confirmed." },
            ...(c.cancellationManage ? [{ m: 2, t: `${ui("New batch from Public SIMs (N waiting)")}.` }] : []),
          ])}</div><div>${steps([
            { m: c.cancellationManage ? 3 : 2, t: "Each batch: number (CB-…), GPS and Dashcam SIMs, created, progress, sent and confirmation." },
            { m: c.cancellationManage ? 4 : 3, t: `${ui("Open")} shows the SIMs in the batch.` },
          ])}</div></div>` },
      { toc: c.cancellationManage ? "Work a batch" : "Inside a batch", kicker: "Cancellation", title: c.cancellationManage ? "Work a batch" : "Inside a batch", lede: "Only Public SIMs that have been removed from a vehicle can go into a batch, and a SIM can be in only one open batch.",
        body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "cancellation-batch", title: "Batch", width: 96, bar: false, caption: "An open batch", marks: [] })}</div><div>${c.cancellationManage ? steps([
            { t: `${ui("New batch from Public SIMs")}, then ${ui("Create draft batch")}. All waiting SIMs go in.` },
            { t: `In the draft: ${ui("Take out")} any SIM that should not go, or ${ui("Add waiting SIMs (N)")}.` },
            { t: `${ui("Export Excel (freezes the batch)")}. Send the file to IOT.` },
            { t: `${ui("Mark as sent to IOT…")} with the date sent.` },
            { t: `When IOT replies, ${ui("Confirm cancellation…")} with the date and the IOT reference.` },
          ]) + card("caution", "Cancel a batch", `<p>A draft or exported batch can be cancelled with a reason. It stays in the list as <b>Cancelled</b> and its SIMs wait for a new batch.</p>`) : dots(["The batch header shows its status, progress and how many GPS and Dashcam SIMs it holds.", "Each SIM: ICCID, SIM number, type, provider status and the asset it was last installed on.", "Dates: when it was sent to IOT and when IOT confirmed the cancellation, with its reference."])}
          ${card("note", "Cancelled before 4S-OMS", "<p>When shown, this card lists SIMs cancelled before 4S-OMS, from the old workbook. They are not in the SIM inventory.</p>")}</div></div>` },
    ],
  });

  /* ---------------- WASL & TGA ---------------- */
  const wasl = () => ({
    title: "WASL & TGA", osd: "WASL", art: "truck",
    intro: "Trucks (asset numbers starting 007-) with a GPS installed need a WASL form for the transport authority. Prepare forms, track their status, keep the drivers list and watch operation cards.",
    pages: [
      { toc: "New installations", kicker: "WASL & TGA", title: "Trucks waiting for a WASL form", lede: "Each truck that had a GPS installed and approved appears here until its form is created.",
        body: (ctx) => figure(ctx, { shot: "wasl-new", title: "WASL & TGA · 4S-OMS", caption: "New GPS installations", marks: [{ key: "tabs" }, { key: "create" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "Tabs: <b>New GPS installations</b>, <b>Operation cards expiring</b>, <b>All trucks</b>, <b>WASL forms log</b>, <b>WASL drivers</b> and <b>WASL template</b>." },
            { m: 2, t: `${ui("Create WASL form")} on a truck.` },
          ])}</div><div><h4>Operation card</h4><p>${chip("Valid", "green")} ${chip("Expires in N days", "amber")} ${chip("Expired", "red")} ${chip("No date", "grey")} ${chip("Not required (20+ years)", "grey")}</p></div></div>` },
      { toc: "Create a WASL form", kicker: "WASL & TGA", title: "Create and export a WASL form", lede: "The form is filled from 4S-OMS. Check each row, add the Istimara picture and the driver, then export.",
        body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "wasl-form", title: "Create WASL form", width: 96, maxH: 200, bar: false, caption: "The WASL form", marks: [] })}</div><div>${steps([
            { t: `Select ${ui("Create WASL form")} on the truck.` },
            { t: "Check the vehicle rows (shown in English and Arabic)." },
            { t: "Upload the <b>Istimara</b> picture: the form cannot be exported without it." },
            { t: `Select ${ui("⤓ Export WASL form")}. The file is named <i>WASL Form - asset - date.xlsx</i>.` },
          ])}${card("caution", "Before exporting", "<p>Anything missing is listed in a message that starts <i>“Before exporting: …”</i>.</p>")}</div></div>` },
      { toc: "Forms log and statuses", kicker: "WASL & TGA", title: "The WASL forms log", lede: "Every exported form is kept with its status and latest remark.",
        body: (ctx) => figure(ctx, { shot: "wasl-log", title: "WASL & TGA · forms log", caption: "WASL forms log", marks: [], maxH: 96 }) +
          `<div class="cols"><div><h4>Form status</h4><p>${chip("Exported", "grey")} ${chip("Sent to IOT", "blue")} ${chip("Integration completed", "violet")} ${chip("OC Printed", "green")}</p>${steps([{ t: `${ui("Update status")} on the form, choose the new status and add a remark.` }, { t: "⤓ downloads the form again." }])}</div><div>${card("note", "Any order", "<p>Statuses can be chosen in any order. Choosing the current one again is refused: <i>“The form is already …”</i>.</p>")}</div></div>` +
          card("tip", "Operation cards expiring", "<p>The <b>Operation cards expiring</b> tab lists trucks whose operation card has expired or expires within 30 days. Trucks 20 years or older are left out.</p>") },
      { toc: "WASL drivers", kicker: "WASL & TGA", title: "WASL drivers", lede: "The drivers used on WASL forms, with their ID, date of birth, mobile and Iqama picture.",
        body: (ctx) => figure(ctx, { shot: "wasl-drivers", title: "WASL & TGA · drivers", caption: "WASL drivers", marks: [] }) +
          `<div class="cols"><div>${steps([{ t: `${ui("+ Add driver")}, or ${ui("⤒ Import drivers")} from the template with Iqama pictures named <i>ID.jpg</i>.` }, { t: "Edit or remove a driver from the row." }])}</div><div>${fields([["Driver name*", ""], ["ID number*", "10 digits starting with 1 or 2."], ["Date of birth*", "In the past."], ["Mobile*", "05XXXXXXXX."], ["Iqama picture*", "A picture of the Iqama."]], { head: ["Field", "Rule"], wide: true })}</div></div>` },
    ],
  });

  /* ---------------- AI Lookup ---------------- */
  const lookup = () => ({
    title: "AI Lookup", osd: "LOOKUP", art: "radar",
    intro: c.lookupRun ? "Compare a department file or a driver file with 4S-OMS. The lookup lists the differences; nothing changes until you confirm them." : "See how a department file or a driver file compares with 4S-OMS: which rows match, which differ and which have problems.",
    pages: [
      { toc: "Department and driver lookup", kicker: "AI Lookup", title: "Department and driver lookup", lede: "Two tabs, one for departments and one for drivers. Each run is kept; choose it from Showing.",
        body: (ctx) => figure(ctx, { shot: "lookup", title: "AI Lookup · 4S-OMS", caption: "Department Lookup", marks: [{ key: "tabs" }, { key: "template" }, ...(c.lookupRun ? [{ key: "import" }] : []), { key: "tiles" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "<b>Department Lookup</b> or <b>Driver Lookup</b>." },
            { m: 2, t: `${ui("Template")} downloads the file layout.` },
            ...(c.lookupRun ? [{ m: 3, t: `${ui("Import department file")} (or driver file) reads the file straight away.` }] : []),
            { m: c.lookupRun ? 4 : 3, t: "Rows read, differences to confirm, confirmed, already matching, problems, only in the file." },
          ])}</div><div><h4>Problems (not applied)</h4>${dots(["Asset No. is empty, or listed twice.", "Department is empty, not in the list or inactive.", "Badge not in the employee list, or the employee is inactive."])}</div></div>` },
      { toc: c.lookupRun ? "Confirm differences" : "Differences", kicker: "AI Lookup", title: c.lookupRun ? "Confirm the differences" : "The differences", lede: "Each difference shows the value in 4S-OMS and the value in the file.",
        body: (ctx) => figure(ctx, { shot: "lookup-driver", title: "AI Lookup · Driver", caption: "Driver Lookup", marks: [] }) +
          `<div class="cols"><div>${c.lookupRun ? steps([{ t: `Read each row and select ${ui("Confirm")}, or ${ui("Confirm all (N)")}.` }, { t: "A driver already on another asset asks what to do; <b>Keep both</b> keeps both assignments." }]) : dots(["<b>To confirm</b> marks a difference waiting for confirmation.", "Rows only in the file are ignored."])}</div><div>${card("note", "Nothing changes on its own", "<p>Importing a file only compares. Department and driver changes happen only when a difference is confirmed, and each creates an FMS Updates task.</p>")}</div></div>` },
    ],
  });

  return { assets, devices, sims, offline, consumption, cancellation, wasl, lookup };
};
