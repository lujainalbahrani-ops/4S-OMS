"use strict";
/* Dashboard, Approvals, FMS Updates, Duplicate Drivers, Operations. Written for the reader only (R.can.*). */
module.exports = (L, R) => {
  const { figure, steps, card, fields, dots, chip, ui, chain } = L;
  const c = R.can;

  /* ---------------- Dashboard ---------------- */
  const dashboard = () => ({
    title: "Dashboard", osd: "OVERVIEW", art: "radar",
    intro: "The fleet at a glance: what is installed, what is waiting, and what needs attention today. Every figure on the dashboard comes from approved work.",
    pages: [
      { toc: "Fleet installation overview", kicker: "Dashboard", title: "Fleet installation overview", lede: "The dashboard is your starting page. It counts approved installations only, so submissions that are still waiting do not change these figures.",
        body: (ctx) => figure(ctx, { shot: "dash-top", title: "Dashboard · 4S-OMS", tag: "OVERVIEW", caption: "The top of the dashboard", marks: [{ key: "filter" }, { key: "installed" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "<b>Department / project</b>: show the whole fleet, or one department or project." },
            { m: 2, t: "<b>Installed</b>: GPS units, Dashcams (with the share of GPS assets that also have one), AI cameras, weight sensors and PWAS currently installed." },
          ])}</div><div><h4>Pending work</h4>${dots(R.pendingTiles)}</div></div>` + figure(ctx, { shot: "dash-pending", title: "Dashboard · Pending work", bar: false, width: c.wasl ? 180 : 140, caption: "The Pending work row", marks: [] }) },
      { toc: "Needs attention", kicker: "Dashboard", title: "Needs attention", lede: "This row collects the things that usually need action: configuration, missing drivers, offline GPS units and SIM data usage.",
        body: (ctx) => figure(ctx, { shot: "dash-attention", title: "Dashboard · Needs attention", bar: true, caption: "The Needs attention row", marks: [] }) +
          `<table class="ft wide"><tr><th>Tile</th><th>What it tells you</th></tr>
            ${c.wasl ? `<tr><td>Operation cards · 007- trucks</td><td>Trucks' operation cards: total, valid, expiring within 30 days and expired.</td></tr>` : ""}
            <tr><td>SIM consumption</td><td>For the current billing month: SIMs at 100 % or more of their allowance, at 80 % or more, and installed SIMs that used nothing. Before the first weekly file it reads <i>“no weekly file imported yet”</i>.</td></tr>
            <tr><td>Devices requiring configuration</td><td>GPS units and Dashcams that still need to be set up.</td></tr>
            <tr><td>Assets without a driver</td><td>Assets with a GPS but no driver assigned.</td></tr>
            <tr><td>Offline GPS devices</td><td>GPS units that stopped reporting, and how many have been offline more than 7 and 14 days.</td></tr></table>
          ${card("tip", "Jump straight in", "<p>Many tiles are links. Select one to open the page behind the figure.</p>")}` },
      { toc: "Charts, stock and ranking", kicker: "Dashboard", title: "Charts, stock and technician ranking", lede: "Lower on the page, cards break the fleet down by department, asset type and stock, and rank technicians by approved work.",
        body: (ctx) => figure(ctx, { shot: "dash-cards", title: "Dashboard · cards", caption: "Cards further down the dashboard", marks: [{ key: "offline" }, { key: "stock" }, { key: "ranking" }, { key: "period" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "<b>Offline GPS devices by department / project</b>: coloured by how long they have been offline (≤ 7, 8–14, > 14 days)." },
            { m: 2, t: "<b>Stock available</b>: GPS units, Dashcams, AI cameras and M2MLight SIMs in stock. Each shows <span class='chip red'>Low · below 80</span> or <span class='chip green'>OK</span>." },
          ])}</div><div>${steps([
            { m: 3, t: "<b>Technician ranking</b>: the top 10 technicians by approved operations." },
            { m: 4, t: "Choose the period: <b>Today</b>, <b>Week</b>, <b>Month</b> (the default) or <b>All</b>. Weeks start on Saturday." },
          ])}${card("note", "Also on this page", "<p><b>Asset type distribution</b>, <b>Installed by department / project</b> and <b>Public SIMs</b>, which follows Public SIMs from <i>still installed</i> through to <i>cancellation confirmed</i>.</p>")}</div></div>` },
    ],
  });

  /* ---------------- Approvals ---------------- */
  const approvals = () => ({
    title: "Approvals", osd: "REVIEW QUEUE", art: "flow",
    intro: "Every installation, removal, replacement and configuration recorded in the field arrives here. You check it, then approve it, which applies every change in one step, or reject it with a reason.",
    pages: [
      { toc: "The approval queue", kicker: "Approvals", title: "The approval queue", lede: "Operations submitted from the technician form wait here. The list is on the left; the operation you select opens on the right.",
        body: (ctx) => figure(ctx, { shot: "appr-queue", title: "Approvals · 4S-OMS", tag: "WAITING FOR REVIEW", caption: "Approvals, Waiting for review", marks: [{ key: "search" }, { key: "queue" }, { key: "detail" }, { key: "photos" }, { key: "reject" }, { key: "approve" }] }) +
          `<div class="cols"><div>${steps([
            { t: "Above the list, tabs split the operations: <b>Waiting for review</b>, <b>Approved</b>, <b>Rejected</b>, <b>Returned</b> and <b>Awaiting BQ FLEET</b>, each with a count." },
            { m: 1, t: "Search by <b>reference, asset or technician</b>." },
            { m: 2, t: "Select an operation in the list. The oldest waiting operation is at the top." },
            { m: 3, t: "Read the details: technician, asset, when it was done and submitted." },
          ])}</div><div>${steps([
            { m: 4, t: "Open the photos taken in the field." },
            { m: 5, t: `${ui("Reject…")} sends it back with a reason.` },
            { m: 6, t: `${ui("Approve & apply changes")} applies everything shown.` },
          ])}${card("note", "Maintenance", "<p>Maintenance never waits here. It is recorded at once and appears under <b>Approved</b> as <i>“Recorded without approval”</i>.</p>")}</div></div>` },
      { toc: "Review an operation", kicker: "Approvals", title: "Review an operation", lede: "Before deciding, compare what is on the asset now with what will be there after approval, and check the photos and notes.",
        body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "appr-detail", title: "Operation detail", width: 82, maxH: 190, caption: "An operation waiting for review", marks: [{ key: "reject" }, { key: "approve" }] })}</div><div>
          <h3>What the detail shows</h3>
          ${fields([["Technician", "Who did the work, chosen on the phone."], ["Asset · Asset model", "The asset, as a link to its profile."], ["Performed", "When the work was done."], ["Submitted", "When it reached 4S-OMS. <i>“(recorded offline on the phone, sent later)”</i> means the phone had no signal at the time."], ["Ownership", "<b>Company asset</b> or <b>Rental asset</b>."]], { head: ["Item", "Meaning"], wide: true })}
          <h3>Current → After approval</h3>
          <p>The two panels show the devices and SIMs on the asset when the work was submitted, and what will be there once you approve. Chips under removed items say where each one goes: back to <b>Available stock</b>, to <b>Maintenance</b> or <b>Defective</b>.</p>
          ${card("note", "Reserved stock", "<p>While the operation waits, the devices and SIMs it chose are <b>reserved</b>, so nobody else can pick them. Everything is checked again at the moment you approve.</p>")}
          ${card("warn", "New assets", "<p>If the technician added an asset that was not in the list, a note says it will be <b>created when this operation is approved</b>, with its type, chassis (last 5) and plate.</p>")}
          </div></div>` },
      { toc: "Approve or reject", kicker: "Approvals", title: "Approve or reject", lede: "Approving applies every assignment and status change in one step. Rejecting releases the reserved stock. Both are final for that operation.",
        body: (ctx) => `<div class="cols"><div>${figure(ctx, { shot: "appr-reject", title: "Reject", width: 87, caption: "The reject dialog", bar: false, marks: [{ key: "reason", n: "R" }] })}</div><div>
          <h3>Approve</h3>${steps([{ t: `Select ${ui("Approve & apply changes")}, read the confirmation, then confirm.`, sub: "The asset, devices and SIMs are updated as shown under <b>After approval</b>, the reserved items are released and the change is recorded in the log." }])}
          <h3>Reject</h3>${steps([{ t: `Select ${ui("Reject…")}.` }, { m: "R", t: "Type the <b>Reason</b> (at least 3 characters, up to 300). Be specific: it tells the field team what to fix." }, { t: "Confirm. The reserved items are released." }])}</div></div>
          <div class="cols"><div>${card("caution", "If approval is refused", "<p><b>The asset changed</b> since the technician submitted: reject this operation and ask for it to be submitted again.<br><b>GPS first</b>: a Dashcam or weight sensor installed together with a GPS can only be approved after that GPS installation.</p>")}</div>
          <div>${card("tip", "After approving", "<p>A message confirms the approval and, for GPS and Dashcam changes, names the new <b>FMS Updates</b> task (FMS-…), so the same change is also entered in the FMS.</p>")}</div></div>` },
      { toc: "From submission to decision", kicker: "Approvals · How it works", title: "From the field to the record", lede: "Each operation follows the same path. Knowing it makes the screens easier to read.",
        body: () => chain([{ t: "Recorded", s: "On the technician's\nphone", tone: "violet" }, { t: "Waiting", s: "Stock reserved;\nyou are notified", tone: "amber" }, { t: "Approved", s: "Changes applied;\nFMS task created", tone: "green" }, { t: "FMS updated", s: "Change confirmed\nin the FMS", tone: "blue" }], { title: "The usual path" }) +
          `<div class="cols"><div>${chain([{ t: "Waiting", tone: "amber" }, { t: "Rejected", s: "Reserved stock\nreleased", tone: "red" }], { title: "When you reject" })}</div><div>${chain([{ t: "Maintenance", tone: "violet" }, { t: "Approved", s: "Recorded at once,\nno review", tone: "green" }], { title: "Maintenance" })}</div></div>
          <h3>What each operation changes when approved</h3>
          ${fields([["New installation", "The device and SIM are installed on the asset (a Dashcam may bring an AI camera)."], ["SIM replacement", "The new SIM is installed; the old one becomes Available or Defective."], ["Device replacement", "The new device and SIM are installed; the old device goes to stock, Maintenance or Defective."], ["Removal", "The device (and AI camera) leave the asset and go where the technician chose."], ["Configuration", "The installed device is recorded as configured."], ["Replace AI camera", "Only the AI camera changes; the Dashcam and its SIM stay."], ["Weight sensor · PWAS", "The asset is recorded as having, or no longer having, the equipment."]], { head: ["Operation", "Applied on approval"], wide: true })}
          ${card("note", "One at a time", "<p>An asset can have only one operation waiting per device category. A Public SIM taken off a vehicle always goes to a cancellation batch.</p>")}` },
      { toc: "Returned operations", kicker: "Approvals", title: "Returned operations", lede: "An approved operation can be returned to approval when something looks wrong after it was applied. Nothing is undone until you decide.",
        body: (ctx) => figure(ctx, { shot: "appr-returned", title: "Approvals · Returned", bar: false, caption: "A returned operation, on the Returned tab", marks: [{ key: "card" }, { key: "keep" }, { key: "reverse" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "Each card compares <b>Before the approval</b> with <b>Applied by the approval</b>, and shows what was reported as wrong." },
            { m: 2, t: `${ui("Keep as approved")}: nothing is undone and the FMS task is waiting again. You can add a note.` },
            { m: 3, t: `${ui("Reverse & send back to review")}: the approval is undone and the operation returns to <b>Waiting for review</b> with a <b>Reversed</b> badge.` },
          ])}</div><div>${card("caution", "When a reversal is refused", `<p>4S-OMS will not reverse an approval if things have moved on, for example:</p>${dots(["A newer operation exists for this asset.", "A SIM involved has a different status now.", "A device involved is installed on another asset."])}<p>The message lists every reason. Keep the operation as approved and correct it with a new operation instead.</p>`)}</div></div>` },
      { toc: "Awaiting BQ FLEET", kicker: "Approvals", title: "Assets awaiting BQ FLEET", lede: "Assets added from the field are created when their first operation is approved. Until they are matched with their BQ FLEET record, they wait here.",
        body: (ctx) => figure(ctx, { shot: "appr-bq", title: "Approvals · Awaiting BQ FLEET", caption: "The Awaiting BQ FLEET tab", marks: [{ key: "choose" }] }) +
          `<div class="cols"><div><h3>How matching works</h3>${dots(["On every BQ FLEET update, 4S-OMS looks for the same Asset No., otherwise for the same chassis (last 5 characters) among unused records.", "Exactly one match: the asset is linked automatically.", "Several matches: the status shows <b>Needs your decision</b>."])}</div><div>${steps([
            { m: 1, t: `Select ${ui("Choose record")} on a row that needs your decision.` },
            { t: `Pick the correct BQ FLEET record and select ${ui("Link to selected record")}.`, sub: "Each link creates an FMS Updates task <i>“New asset linked to BQ FLEET”</i>." },
          ])}<p class="muted">Below the table, <b>Recently linked</b> shows each link, when and by whom.</p>
          ${card("note", "Approved and Rejected tabs", "<p>The full history of decided operations, newest first: <i>Approved by … on …</i>, the reason for a rejection, and the FMS Updates task the approval created.</p>")}</div></div>` },
    ],
  });

  /* ---------------- FMS Updates ---------------- */
  const fms = () => ({
    title: "FMS Updates", osd: "FMS SYNC", pos: "62% 46%",
    intro: c.fmsConfirm ? "Approved changes must also be entered in the FMS. This page is your to-do list: open each change, enter it in the FMS, then confirm it here." : "Approved changes must also be entered in the FMS. This page shows each change, what to enter, and whether it has been done.",
    pages: [
      { toc: "The FMS Updates list", kicker: "FMS Updates", title: "The FMS Updates list", lede: "Each row is one change to make in the FMS, created automatically by 4S-OMS.",
        body: (ctx) => figure(ctx, { shot: "fms-list", title: "FMS Updates · 4S-OMS", caption: "FMS Updates", marks: [{ key: "stats" }, { key: "status" }, { key: "row" }, { key: "details" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "<b>Waiting for FMS update</b> (and how long the oldest has waited) and <b>Confirmed this month</b>." },
            { m: 2, t: "Show <b>Waiting</b>, <b>Confirmed (log)</b> or <b>All</b>; search by asset, change or name." },
            { m: 3, t: "Each row: the change, the asset, <b>What to update in FMS</b>, what triggered it, and its status." },
            { m: 4, t: `${ui("Show details")} opens the change.` },
          ])}</div><div><h4>Statuses</h4><p>${chip("Waiting", "amber")} ${chip("FMS updated", "green")} ${chip("Returned to approver", "violet")} ${chip("Cancelled", "red")}</p>
          <h4 style="margin-top:3mm">What creates a task</h4>${dots(["GPS or Dashcam installation, replacement or removal, once approved.", "A driver change, or a department / project change, on an asset.", "A new asset linked to BQ FLEET."])}</div></div>` },
      { toc: c.fmsConfirm ? "Confirm an FMS update" : "Change details", kicker: "FMS Updates", title: c.fmsConfirm ? "Confirm an FMS update" : "Open a change", lede: c.fmsConfirm ? "Enter the change in the FMS first. Then confirm it here, so the log shows who did it and when." : "The details window shows exactly what changed, so you can check it against the FMS.",
        body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "fms-detail", title: "FMS update", width: 84, maxH: 200, bar: false, caption: "Change details", marks: c.fmsConfirm ? [{ key: "check", n: 3 }, { key: "confirm", n: 4 }] : [] })}</div><div>${c.fmsConfirm ? steps([
            { t: `Select ${ui("Show details")} on a waiting row.` },
            { t: "Compare <b>Before</b> with <b>After (enter this in FMS)</b>, and read any technician notes. Make the change in the FMS." },
            { m: 3, t: "Optionally add an <b>FMS reference / note</b>, then tick <b>I have entered this change in the FMS.</b>" },
            { m: 4, t: `Select ${ui("Confirm FMS updated")}. The row moves to the log with your name.` },
          ]) : steps([{ t: `Select ${ui("Show details")} on a row.` }, { t: "<b>Before</b> shows the record as it was; <b>After (enter this in FMS)</b> shows what the FMS should now hold." }, { t: "Technician notes from the field appear below." }])}
          ${c.fmsConfirm ? card("caution", "Messages", "<p><i>“Tick ‘I have entered this change in the FMS’ first.”</i><br>A task that was already confirmed, returned or reversed cannot be confirmed again.</p>") : ""}
          ${c.fmsReturn ? card("warn", "Something looks wrong?", `<p>For a waiting GPS or Dashcam change that came from an operation, select ${ui("↩ Return to Approval")}. Say what is wrong (at least 3 characters) and select ${ui("↩ Return to approver")}. The task shows <b>Returned to approver</b> until a decision is made.</p>`) : ""}
          </div></div>` },
    ],
  });

  /* ---------------- Duplicate Drivers ---------------- */
  const drivers = () => ({
    title: "Duplicate Drivers", osd: "DRIVERS", pos: "38% 30%",
    intro: c.driversManage ? "A driver should be assigned to one asset at a time. Find drivers who appear on several assets, and assets with no driver, and put them right." : "A driver should be assigned to one asset at a time. These lists show drivers on several assets, and assets that have no driver.",
    pages: [
      { toc: "Duplicate drivers", kicker: "Duplicate Drivers", title: "Drivers on more than one asset", lede: "The first tab lists every driver assigned to two or more assets.",
        body: (ctx) => figure(ctx, { shot: "drivers", title: "Duplicate Drivers · 4S-OMS", caption: "Duplicate drivers", marks: [{ key: "tabs" }, { key: "inspect" }] }) +
          `<div class="cols"><div>${steps([{ m: 1, t: "<b>Duplicate drivers</b> and <b>No Driver</b>, each with a count." }, { m: 2, t: `${ui("Inspect")} lists the driver's assets.` }])}</div><div>${card("note", "Columns", "<p><b>Driver badge</b>, <b>Driver name</b>, <b>Assigned assets</b> (how many) and <b>Assets</b>.</p>")}</div></div>` },
      { toc: c.driversManage ? "Resolve a duplicate" : "Inspect a driver", kicker: "Duplicate Drivers", title: c.driversManage ? "Resolve a duplicate" : "Inspect a driver", lede: "The inspect window shows each asset the driver is on, with its department and when and by whom the driver was assigned.",
        body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "drivers-inspect", title: "Inspect driver", width: 96, bar: false, caption: "Inspect a driver", marks: c.driversManage ? [{ key: "cancel" }] : [] })}</div><div>${c.driversManage ? steps([
            { t: `Select ${ui("Inspect")} beside the driver.` },
            { m: 1, t: `On each asset the driver should leave, select ${ui("Cancel assignment")} and confirm with ${ui("Remove")}.` },
            { t: "When one asset is left, the window shows <b>Resolved</b>." },
          ]) + card("note", "FMS task", "<p>Each removal creates a <b>Driver change</b> task in FMS Updates, so the FMS is updated too.</p>") : steps([{ t: `Select ${ui("Inspect")} beside the driver.` }, { t: "Read the list: Asset No., Model, Department / Project, Assigned since and Assigned by." }])}</div></div>` },
      { toc: "Assets with no driver", kicker: "Duplicate Drivers", title: "Assets with no driver", lede: "The No Driver tab lists GPS-equipped assets that have no driver.",
        body: (ctx) => figure(ctx, { shot: "drivers-none", title: "Duplicate Drivers · No Driver", caption: "The No Driver tab", marks: [] }) +
          `<div class="cols"><div>${dots(["Search by asset, model or department / project, or choose a department.", "<b>Last driver</b> shows who drove it before, or <i>Never had a driver</i>."])}</div><div>${c.driversManage ? card("tip", "Assign a driver", `<p>Select ${ui("Assign driver")} to open the asset's profile and assign one there (see the Assets chapter).</p>`) : card("note", "Empty list", "<p><i>“Every GPS asset has a driver.”</i> means there is nothing to show.</p>")}</div></div>` },
    ],
  });

  /* ---------------- Operations ---------------- */
  const operations = () => ({
    title: "Operations report", osd: "REPORT", art: "route",
    intro: "Every operation recorded in the field, with filters, charts and a technician summary. This page is a report: nothing is changed here.",
    pages: [
      { toc: "Filters and figures", kicker: "Operations", title: "Filters, figures and charts", lede: "Choose a period and the filters; every figure, chart and list on the page follows them.",
        body: (ctx) => figure(ctx, { shot: "ops-top", title: "Operations · 4S-OMS", caption: "The Operations report", marks: [{ key: "filters" }, { key: "kpis" }, { key: "export" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: `Filter by <b>Technician</b>, <b>Department / Project</b>, <b>Device</b> and <b>Operation type</b>, between <b>From</b> and <b>To</b>. Quick periods: <b>Today</b>, <b>This week</b>, <b>This month</b> (default), <b>Last month</b>. ${ui("Clear filters")} resets them.` },
            { m: 2, t: "Totals: <b>Operations</b>, <b>Approved</b>, <b>Pending approval</b> and <b>Rejected</b>." },
            { m: 3, t: `${ui("Export report (Excel)")} downloads the report with the current filters: notes, a summary and the operations.` },
          ])}</div><div><h4>Charts</h4>${dots(["<b>Operations per day</b>, grouped by week when the period is longer than 62 days.", "<b>Operations per technician</b>."])}${card("caution", "Dates", "<p><i>“‘From’ is after ‘To’ — no operations can match.”</i> means the two dates are the wrong way round.</p>")}</div></div>` },
      { toc: "Summary and list", kicker: "Operations", title: "Technician summary and list", lede: "Further down, a summary per technician and the list of operations.",
        body: (ctx) => figure(ctx, { shot: "ops-list", title: "Operations · list", caption: "Technician summary and the list", marks: [{ key: "summary" }, { key: "status" }] }) +
          `<div class="cols"><div>${steps([
            { m: 1, t: "<b>Technician summary</b>: per technician, installations, device and SIM replacements, removals, configuration, maintenance, AI camera replacements, total, approved, rejected and pending. Select a number to filter the list." },
            { m: 2, t: "Filter the list by status, or search by <b>Transaction ID or Asset No.</b> The latest 100 are shown." },
          ])}</div><div>${card("note", "Reviewer", "<p>Maintenance shows <i>No approval needed</i> in the Reviewer column.</p>")}</div></div>` },
    ],
  });

  return { dashboard, approvals, fms, drivers, operations };
};
