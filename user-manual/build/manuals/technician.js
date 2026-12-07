"use strict";
/* The Technician Manual: the phone form at /t/. Written for technicians only. */
const GLOSSARY = require("../content/glossary");

module.exports = (L) => {
  const { phone, steps, card, fields, dots, chip, ui, chain } = L;
  const two = (a, b) => `<div class="cols">${"<div>" + a + "</div><div>" + b + "</div>"}</div>`;
  const P = (o) => o;

  const about = P({ chTag: "INTRO", crumb: "About this manual", kicker: "Before you start", title: "About this manual",
    lede: "This manual shows you how to record your field work on your phone with the 4S-OMS technician form: installations, replacements, removals, configuration and maintenance.",
    body: () => two(`<h3>How this manual is organised</h3><p>Chapter 1 gets the form onto your phone. Chapter 2 walks through the form from top to bottom. Chapter 3 sums up what each operation asks for and the rules the form checks, Chapter 4 covers photos and sending, and Chapter 5 working without signal. The last chapter has problems and fixes and a glossary.</p>
      <h3>Conventions</h3><table class="ft wide"><tr><th>You see</th><th>It means</th></tr>
      <tr><td>${ui("Submit for approval")}</td><td>A button, written exactly as on screen.</td></tr>
      <tr><td><span class="steps"><span class="k m" style="display:inline-grid">1</span></span></td><td>A numbered marker beside a screenshot.</td></tr>
      <tr><td><b>Bold text</b></td><td>The name of a field or a screen.</td></tr>
      <tr><td><span style="color:var(--rec)">*</span></td><td>A required field.</td></tr></table>`,
      `${card("note", "The screenshots", "<p>The pictures were taken on a phone using demonstration data. Names, asset numbers and serial numbers are examples, not real records.</p>")}
      ${card("caution", "A light screen", "<p>The technician form has a single, light appearance that stays readable in bright sunlight. Unlike the rest of this manual's pictures, its screenshots are therefore light: they show the form exactly as it appears on your phone.</p>")}
      ${card("tip", "Every field visit", "<p>Record each piece of work as soon as it is done, while you are still at the asset. Photos and the time are then right first time.</p>")}`) });

  const ch1 = { title: "Getting started", osd: "FIELD LINK", pos: "24% 34%",
    intro: "No account and no password: the form opens from a link on your phone. Open it once with signal, add it to your home screen, and it is always ready.",
    pages: [
      P({ toc: "Open the technician link", kicker: "Getting started", title: "Open the form on your phone", lede: "The form is a single page that opens in your phone's browser. You choose your name from a list; there is nothing to sign in to.",
        body: (ctx) => two(phone(ctx, { shot: "t-top", width: 62, caption: "The top of the form", marks: [{ key: "title" }, { key: "status" }, { key: "update" }, { key: "tech" }] }),
          steps([
            { t: "Open the technician link you received, on your own phone.", sub: "The first time, make sure you have signal: the form saves the lists it needs on the phone." },
            { m: 1, t: "The form opens at <b>New operation</b>. Submissions go to approval; maintenance is recorded at once." },
            { m: 2, t: "The status line shows <b>Online</b> or <b>No signal</b>, and how old the lists on the phone are." },
            { m: 3, t: `${ui("Update lists")} refreshes the lists now (only with signal).` },
            { m: 4, t: "Choose your name. The form remembers it on this phone." },
          ]) + card("warn", "Keep the link to yourself", "<p>The link opens the form for anyone who has it. Do not post it in public groups or share it outside the team.</p>")) }),
      P({ toc: "Add it to your home screen", kicker: "Getting started", title: "Add the form to your home screen", lede: "With an icon on the home screen, the form opens like an app, even without signal.",
        body: () => `<div class="tiles t2">
          <div class="tile"><div class="ic">Android</div><b>Chrome</b><p>Open the form, tap the <b>⋮</b> menu, then <b>Add to Home screen</b> or <b>Install app</b>.</p></div>
          <div class="tile"><div class="ic">iPhone</div><b>Safari</b><p>Open the form, tap <b>Share</b>, then <b>Add to Home Screen</b>.</p></div></div>
          ${two(card("tip", "From the icon", "<p>The icon is named <b>4S-OMS</b>. It opens the form directly; you do not need the link again.</p>") + card("caution", "If the icon asks for the link", "<p>Some phones keep the home-screen app separate from the browser. If the form asks you to open the technician link, open the link once from inside the home-screen app.</p>"),
            card("note", "Lists on this phone", "<p>The form keeps a copy of the technicians, assets and available stock on your phone, so it works without signal. The copy is refreshed by itself when you have signal and it is older than 10 minutes, after each operation is sent, and when you tap <b>Update lists</b>.</p>") + card("warn", "Do not clear the browser data", "<p>Clearing your browser's data removes the lists and any operation still waiting to be sent.</p>"))}` }),
    ] };

  const ch2 = { title: "The form", osd: "NEW OPERATION", art: "route",
    intro: "One form for every job. Choose the asset, the device category and the operation; the form then shows only the fields that job needs.",
    pages: [
      P({ toc: "Find the asset", kicker: "The form", title: "Choose the asset", lede: "Every operation belongs to one asset. Search for it by number or type.",
        body: (ctx) => two(phone(ctx, { shot: "t-asset-results", width: 62, caption: "Searching for an asset", marks: [{ key: "ownership" }, { key: "search" }, { key: "results" }, { key: "add" }] }),
          steps([
            { m: 1, t: "<b>Asset ownership</b>: <b>Company asset</b> or <b>Rental asset</b>. Changing it clears the asset and operation." },
            { m: 2, t: "Type part of the <b>Asset No.</b> or the asset type." },
            { m: 3, t: "Tap the right asset in the list (up to 15 are shown, with maker and description)." },
            { m: 4, t: "Not in the list? Tap <b>＋ Add asset (not in the list)</b> (next page)." },
          ]) + card("tip", "Change the asset", "<p>The chosen asset shows as a chip. Tap <b>×</b> on it to choose another one.</p>") + card("note", "Without signal", "<p>The search uses the list on your phone and shows <i>From the list on this phone</i> with its age.</p>")) }),
      P({ toc: "Add an asset that is not listed", kicker: "The form", title: "Add an asset that is not listed", lede: "A new or rental asset can be added from the form. It is created only when your operation is approved.",
        body: (ctx) => two(phone(ctx, { shot: "t-add-asset", width: 62, caption: "Add asset", marks: [{ key: "reason" }, { key: "number" }, { key: "chassis" }, { key: "use" }] }),
          steps([
            { m: 1, t: "<b>Reason</b>: <b>New Asset</b> or <b>Rental Asset</b>." },
            { m: 2, t: "<b>Asset Number</b>: letters, digits and “-”, up to 10 characters, for example 007-09-140." },
            { m: 3, t: "<b>Chassis — last 5</b>: exactly 5 letters or digits. Add the <b>Asset Type</b> and <b>Plate</b> if you have them." },
            { m: 4, t: `Tap ${ui("Use this asset")}. It shows the badge <b>New asset · created when approved</b>.` },
          ]) + card("caution", "Start with the GPS", "<p>A new asset has nothing installed yet. Its first operation must be a <b>GPS New installation</b> (or a <b>PWAS Install</b>). A Dashcam or weight sensor can then be added straight after the GPS.</p>")) }),
      P({ toc: "Category and operation", kicker: "The form", title: "Choose the category and the operation", lede: "The operation buttons depend on the device category.",
        body: (ctx) => two(phone(ctx, { shot: "t-ops", width: 62, caption: "Device category and operation", marks: [{ key: "category" }, { key: "ops" }, { key: "block" }] }),
          steps([
            { m: 1, t: "<b>Device category</b>: <b>GPS</b>, <b>Dashcam</b>, <b>Weight sensor</b> or <b>PWAS</b>." },
            { m: 2, t: "<b>Operation</b>: tap the work you did." },
            { m: 3, t: "The fields for that operation appear below." },
          ]) + fields([["GPS", "New installation · SIM replacement · Device replacement · Removal · Configuration · Maintenance"], ["Dashcam", "The same six, plus Replace AI camera"], ["Weight sensor", "Installation · Removal · Maintenance"], ["PWAS", "Install · Remove · Maintenance"]], { head: ["Category", "Operations"], wide: true })) }),
    ] };

  const ch3 = { title: "Operations", osd: "FIELD WORK", art: "truck",
    intro: "What each operation asks for, and the rules the form checks before you can send it.",
    pages: [
      P({ toc: "What each operation asks for", kicker: "Operations", title: "What each operation asks for", lede: "After you tap an operation, the form shows only the fields it needs. Devices, SIMs and AI cameras are chosen from the stock list.",
        body: (ctx) => two(phone(ctx, { shot: "t-new-install", width: 62, caption: "Example: Dashcam New installation", marks: [{ key: "device" }, { key: "sim" }, { key: "ai" }] }),
          steps([
            { m: 1, t: "Device: type any digits of the IMEI, for example the last 5, and tap the right one." },
            { m: 2, t: "SIM: type any digits of the ICCID or SIM number." },
            { m: 3, t: "AI camera (Dashcam only), if one is fitted." },
          ]) + fields([
            ["New installation", "New device and SIM."],
            ["SIM replacement", "New SIM. The old SIM becomes Available or Defective."],
            ["Device replacement", "New device and new SIM. The old device goes to Available stock, Maintenance or Defective; the old SIM becomes Available or Defective."],
            ["Removal", "Where the removed device (and AI camera) goes and what the removed SIM becomes."],
            ["Configuration", "Nothing to choose. The device is recorded as configured once approved."],
            ["Maintenance", "Nothing to choose. Nothing changes on the asset, so it is recorded at once, without approval."],
            ["Replace AI camera", "New AI camera, and where the old one goes."],
            ["Weight sensor", "No serial, stock item or SIM."],
            ["PWAS Install", "The PWAS model, or Other model… and type it (up to 40 characters)."],
          ], { head: ["Operation", "The form asks for"], wide: true })) }),
      P({ toc: "Rules the form checks", kicker: "Operations", title: "Rules the form checks", lede: "If the asset does not allow the operation you chose, an orange warning replaces the fields and the button is disabled. The warning names the asset and, when something is waiting, its reference (TX-…).",
        body: () => two(`<h3>When an operation is not possible</h3>${fields([
            ["Already waiting", "This category on the asset already has an operation waiting for approval. Wait until it is decided."],
            ["Already installed", "An asset can have one GPS and one Dashcam. Use Device replacement or Removal."],
            ["Nothing installed", "Replacement, removal, configuration and maintenance need an installed device. Use New installation."],
            ["No GPS", "A Dashcam or weight sensor needs a GPS on the asset first (or its New installation waiting)."],
            ["New asset", "Start with a GPS New installation or a PWAS Install."],
            ["GPS removal", "Remove the Dashcam and weight sensor first, or use Device replacement."],
            ["PWAS", "Remove and Maintenance need a PWAS already recorded. PWAS does not need a GPS."],
          ], { head: ["Warning", "What to do"], wide: true })}`,
          `<h3>Stock you can choose</h3>${dots([
            "Only <b>Available</b>, unreserved items of the right type are listed.",
            "GPS and Dashcam SIMs: only M2MLight SIMs of the right type.",
            "Each device result shows <i>Configured</i> or <i>Requires configuration</i> and its serial; each SIM its number and <i>Active</i> or <i>Inactive</i>.",
            "What you choose is reserved for your operation while it is reviewed.",
          ])}
          ${card("note", "Public SIM", "<p>A SIM with a Public profile has no choice when it is taken off: <i>Public — set automatically</i>.</p>")}
          ${card("caution", "No longer available", "<p>If someone else took the device or SIM you chose, the form says so when you send. Choose another one.</p>")}`) }),
    ] };

  const ch4 = { title: "Photos and sending", osd: "SUBMIT", art: "flow",
    intro: "Add the date, your photos and notes, send the operation, and keep the reference you get back.",
    pages: [
      P({ toc: "Date, photos and notes", kicker: "Photos and sending", title: "Date, photos and notes", lede: "Every operation needs the date performed and at least one photo.",
        body: (ctx) => two(phone(ctx, { shot: "t-photos", width: 62, caption: "Date, photos, notes and the submit button", marks: [{ key: "date" }, { key: "photos" }, { key: "notes" }, { key: "submit" }] }),
          steps([
            { m: 1, t: "<b>Date performed</b>: now, or the time you did the work. It cannot be in the future." },
            { m: 2, t: "<b>Photos</b>: tap <b>＋ Camera or gallery</b>. Add 1 to 10 photos (JPEG, PNG or WebP, up to 10 MB each); tap <b>×</b> to remove one." },
            { m: 3, t: "<b>Notes</b> (optional, up to 1000 characters)." },
            { m: 4, t: `Tap ${ui("Submit for approval")}, or ${ui("Record maintenance")} for maintenance.` },
          ]) + card("tip", "Good photos", dots(["The device and its label, readable.", "The SIM label (ICCID).", "Where it is fitted on the asset.", "The asset number."])) +
          card("caution", "If something is missing", "<p>A red box lists what to complete: your name, the asset, the operation, the device or SIM, where an old item goes, or a photo. Nothing is sent until it is complete.</p>")) }),
      P({ toc: "The receipt", kicker: "Photos and sending", title: "The receipt and your reference", lede: "When the operation is received, the form shows a receipt with its reference.",
        body: (ctx) => two(phone(ctx, { shot: "t-receipt", width: 62, caption: "Submitted for approval", marks: [{ key: "ref" }, { key: "same" }, { key: "again" }] }),
          steps([
            { m: 1, t: "<b>Submitted for approval</b> (or <b>Maintenance recorded</b>) and the reference <b>TX-YYYY-NNNNNN</b>. Keep it for your records." },
            { m: 2, t: `${ui("Add another operation on …")}: another job on the same asset. After a GPS New installation it goes straight to Dashcam.` },
            { m: 3, t: `${ui("Submit another operation")}: a new asset. Your name is kept.` },
          ]) + card("note", "After you send", "<p>The operation is checked and decided. Once it is approved, it is recorded on the asset. The device and SIM you chose stay reserved for it until then.</p>")) }),
    ] };

  const ch5 = { title: "Working without signal", osd: "NO SIGNAL", art: "radar",
    intro: "No signal at the depot? Record the work anyway. The phone keeps it and sends it by itself when signal returns.",
    pages: [
      P({ toc: "Saved on this phone", kicker: "Without signal", title: "Saved on this phone", lede: "Without signal, the status line reads No signal. Fill in the form as usual: the receipt then reads Saved on this phone, and the operation waits in the On this phone box at the top of the form.",
        body: (ctx) => two(phone(ctx, { shot: "t-outbox", width: 62, caption: "Waiting on the phone", marks: [{ key: "box" }, { key: "send" }] }),
          steps([
            { m: 1, t: "Each line shows the asset, operation, your name and when it was done, with its state." },
            { m: 2, t: `${ui("Send now")} tries to send everything that is waiting. With signal, it is also sent by itself while the form is open.` },
          ]) + fields([["⏳ Waiting to send", "Kept on the phone; it will be sent with signal."], ["✓ Sent · TX-…", "Received. The reference is shown (kept for 7 days)."], ["⚠ Not accepted", `Refused when it was sent; the reason is shown. ${ui("Fix and send again")} returns it to the form with its photos; ${ui("Delete")} removes it from the phone.`]], { head: ["State", "Meaning"], wide: true }) +
          card("warn", "Until it is sent", dots(["Do not clear the browser data.", "Open the form again once you have signal.", "Stock you chose is checked again when it is sent."]))) }),
    ] };

  const issues = [
    ["The form says “This link no longer works”", "The link was replaced. Ask for the current technician link and open it on this phone. Operations saved on the phone are kept and sent once you open the new link."],
    ["“Cannot load the form”", "The first time, the form needs signal to save its lists. Move to a place with signal and open it again."],
    ["“Open the technician link”", "The form was opened without the link. Open the technician link you received."],
    ["My name is not in the list", "Tap Update lists with signal. If it is still missing, ask for your name to be added to the technician list."],
    ["The asset is not in the list", "Check ownership (Company or Rental) and the number. If it really is not there, use Add asset."],
    ["The device or SIM I have is not offered", "Only Available, unreserved items of the right type are listed, and only M2MLight SIMs. Tap Update lists; if it is still missing, report the number."],
    ["“The server is busy or not reachable”", "Wait a moment and try again. Without signal, the operation is kept on the phone."],
    ["A photo is refused", "Use a JPEG, PNG or WebP photo of at most 10 MB."],
  ];
  const ch6 = { title: "Help and reference", osd: "SUPPORT", pos: "62% 46%",
    intro: "Answers to the problems technicians meet most, and the words used on the form.",
    pages: [
      P({ toc: "Problems and fixes", kicker: "Help", title: "Problems and fixes", lede: "If the form does not do what you expect, look here first.",
        body: two(issues.slice(0, 4).map((i) => card("note", i[0], `<p>${i[1]}</p>`)).join(""), issues.slice(4).map((i) => card("note", i[0], `<p>${i[1]}</p>`)).join("")) }),
      P({ toc: "Glossary", kicker: "Reference", title: "Glossary", lede: "The words used on the form and in this manual.",
        body: `<div class="gl">${GLOSSARY.filter((g) => g[2].includes("all") || g[2].includes("tech")).filter((g) => !["Approval", "Asset No. / Door No."].includes(g[0])).sort((a, b) => a[0].localeCompare(b[0])).map((g) => `<div><b>${g[0]}</b><span>${g[1]}</span></div>`).join("")}</div>` }),
      P({ toc: "Getting help", kicker: "Help", title: "Getting help", lede: "When this manual does not answer your question.",
        body: two(card("tip", "Before you ask", dots(["Note the asset number and the operation.", "Copy the exact message on the screen.", "Keep the reference (TX-…) if you have one."])), card("note", "Contact", "<p>4S-OMS is developed by <b>Bin Quraya Research &amp; Development</b>. Contact them with the details on the left.</p>")) }),
    ] };

  return {
    id: "technician", folder: "03-technician", fileBase: "4S-OMS Technician Manual", shots: "technician", title: "4S-OMS · The Technician Manual",
    osdName: "TECHNICIAN GUIDE", footName: "Technician Manual", backLine: "Technician Manual", tocKicker: "The Technician Manual",
    cover: { issueTitle: "The Technician Manual", issueLine: "Edition 1 · In the field",
      dek: "Record every installation, replacement and repair from your phone, with or without signal, in under two minutes.",
      lines: [["One form, every job", "GPS, Dashcam, weight sensor and PWAS."], ["Photos that prove it", "What to capture, and how to send it."], ["No signal? No problem", "Saved on the phone, sent by itself later."]] },
    front: [about],
    chapters: [ch1, ch2, ch3, ch4, ch5, ch6],
  };
};
