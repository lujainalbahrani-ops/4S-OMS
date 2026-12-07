"use strict";
/* Troubleshooting and glossary for the desktop manuals. Entries are kept only when the
   reader has the screen or action they talk about (flags in R.can); nothing refers to anyone else's access. */
const GLOSSARY = require("./glossary");

module.exports = (L, R) => {
  const { card, dots } = L;
  const c = R.can;
  const has = (flag) => flag === true || flag === undefined || Boolean(c[flag]);

  const ISSUES = [
    [true, "I cannot sign in", "Check the email and password and type them again. After 5 wrong passwords the account is locked for 15 minutes: wait, then try once more. If you still cannot sign in, contact Bin Quraya Research &amp; Development."],
    [true, "I was signed out", "Sessions end after 12 hours, or after 30 days with <b>Remember me</b>. Sign in again; nothing you saved is lost."],
    [true, "A list looks empty", "Check the search box, the tabs and the filters: one of them may hide the rows. Clear the search and choose <b>All</b>."],
    [true, "The screen is too bright or too dark", `Switch the theme with the theme button in the top bar or in the user menu.`],
    ["approvals", "Approval was refused because the asset changed", "Someone else changed the asset after the technician submitted. Reject the operation with a clear reason so it is submitted again from the current state."],
    ["approvals", "A Dashcam cannot be approved", "If it was installed together with a GPS, approve the GPS installation first."],
    ["approvals", "A reversal was refused", "The message lists why: a newer operation, a SIM or a device that has moved on. Keep the operation as approved and correct it with a new operation."],
    ["fmsConfirm", "Confirm FMS updated does nothing", "Tick <b>I have entered this change in the FMS.</b> first."],
    ["driversManage", "An employee is not in the driver search", "Only active employees from the latest BQ EMP file are listed. Type at least 2 characters of the badge or name."],
    ["devicesManage", "An IMEI is refused", "IMEIs have 15 digits and the last one is a check digit. Read the number again from the device label. An IMEI already in inventory cannot be added twice."],
    ["devicesManage", "A device's status cannot be changed", "Installed and reserved devices change only through operations. Wait until the operation is decided, or record a removal or replacement."],
    ["simsManage", "A SIM cannot be updated", "Installed and reserved SIMs are locked, and a Public profile cannot be changed."],
    ["offlineManage", "An offline case cannot be closed", "Choose the fixing operation and attach the proof picture. The date cannot be in the future or before the device went offline."],
    ["consumptionImport", "A weekly file is refused", "Check that it is an .xlsx file with an ICCID column and <b>Sum of Total Volume Data (MB)</b>, and that the <b>Usage till</b> date is correct."],
    ["cancellationManage", "A batch cannot be marked as sent", "Export the batch first: the exported file is what IOT receives."],
    ["wasl", "A WASL form cannot be exported", "Read the message that starts <i>“Before exporting”</i>. Most often the Istimara picture or a driver detail is missing."],
    ["lookupRun", "A lookup row is under Problems", "The reason is shown on the row: an empty Asset No., a department that is not in the list, or a badge that is not an active employee. Correct the file and import it again."],
  ];

  // A compact problem / fix table: the rule to follow, not a worked example.
  const troubleshooting = () => {
    const list = ISSUES.filter((i) => has(i[0]));
    const pages = [];
    const per = 20;
    for (let s = 0; s < list.length; s += per) {
      const part = list.slice(s, s + per);
      pages.push({ toc: s ? "Problems and fixes (continued)" : "Problems and fixes", kicker: "Help", title: s ? "Problems and fixes (continued)" : "Problems and fixes", lede: s ? "" : "If something does not work as you expect, look for it here first.",
        body: `<table class="ft wide"><tr><th style="width:34%">Problem</th><th>What to do</th></tr>${part.map((i) => `<tr><td><b>${i[1]}</b></td><td>${i[2]}</td></tr>`).join("")}</table>` });
    }
    return pages;
  };

  const glossary = () => {
    const topics = new Set(["all", ...(R.glossaryTopics || [])]);
    const rows = GLOSSARY.filter((g) => g[2].some((t) => topics.has(t))).sort((a, b) => a[0].localeCompare(b[0]));
    const per = 25;
    const pages = [];
    for (let s = 0; s < rows.length; s += per) {
      const part = rows.slice(s, s + per);
      pages.push({ toc: s ? "Glossary (continued)" : "Glossary", kicker: "Reference", title: s ? "Glossary (continued)" : "Glossary", lede: s ? "" : "The words used in 4S-OMS and in this manual.",
        body: `<div class="gl">${part.map((g) => `<div><b>${g[0]}</b><span>${g[1]}</span></div>`).join("")}</div>` });
    }
    return pages;
  };

  const help = () => ({
    title: "Help and reference", osd: "SUPPORT", art: "radar",
    intro: "Quick answers when something does not go as planned, and the words used in 4S-OMS.",
    pages: [...troubleshooting(), ...glossary(),
      { toc: "Getting help", kicker: "Help", title: "Getting help", lede: "When this manual does not answer your question.",
        body: `<div class="cols"><div>${card("tip", "Before you ask", dots(["Note the page you were on and what you selected.", "Copy the exact message shown on screen.", "Note the reference: asset number, TX-…, FMS-… or CB-…."]))}</div><div>${card("note", "Contact", "<p>4S-OMS is developed by <b>Bin Quraya Research &amp; Development</b>. Contact them with the details on the left.</p>")}${card("warn", "Never share your password", "<p>Nobody needs your password to help you.</p>")}</div></div>` },
    ],
  });

  return { help };
};
