"use strict";
/* Reader profiles for the five desktop manuals. Each profile describes ONLY its own reader's workspace.
   The flags in `can` decide which chapters, pages, buttons and help entries are written; nothing in a manual
   names, compares or hints at what anyone else sees. Verified against src/auth/permissions.js and the local survey. */

const NAV = [
  ["Overview", [["Dashboard", "dashboard"]]],
  ["Operations", [["Approvals", "approvals"], ["FMS Updates", "fms"], ["Duplicate Drivers", "drivers"], ["Operations", "operations"]]],
  ["Fleet & Inventory", [["Assets", "assets"], ["Devices", "devices"], ["SIM Cards", "sims"], ["Offline GPS", "offline"]]],
  ["SIM Management", [["SIM Consumption", "consumption"], ["Cancellation Batches", "cancellation"]]],
  ["Trucks", [["WASL & TGA", "wasl"]]],
  ["Tools", [["AI Lookup", "lookup"]]],
];
const ALWAYS = new Set(["dashboard", "fms", "drivers", "assets", "devices", "sims", "offline", "consumption"]);
const navFor = (can) => NAV.map(([name, items]) => ({ name, items: items.filter(([, k]) => ALWAYS.has(k) || can[k]).map(([l]) => l) })).filter((g) => g.items.length);

const counts = (can) => [
  ...(can.approvals ? [{ t: "<b>Approvals</b>: operations waiting for your review, plus returned operations." }] : []),
  { t: "<b>FMS Updates</b>: changes still waiting to be entered in the FMS." },
  { t: "<b>Duplicate Drivers</b>: drivers on more than one asset." },
  { t: "<b>Offline GPS</b>: open offline cases." },
];

const pending = (can) => [
  "<b>Operations waiting for approval</b>: technician submissions not yet decided.",
  "<b>FMS updates waiting</b>: and how old the oldest one is, or <i>the FMS is up to date</i>.",
  "<b>Duplicate drivers</b>: drivers on more than one asset.",
  ...(can.wasl ? ["<b>New WASL forms to create</b>: trucks with a new GPS and no WASL form yet."] : []),
];

const bell = (can) => [
  ...(can.approvals ? ["A new operation to review.", "An approved operation returned to approval.", "A new asset that matches several BQ FLEET records and needs your choice."] : []),
  ...(can.fmsConfirm ? ["A new asset found in BQ FLEET and linked (with its new number if it changed)."] : []),
  "The weekly SIM consumption summary: how many SIMs are at 100 % and at 80 % or more.",
];

const excel = (can) => [
  [`<span class="ui">Export</span> / <span class="ui">Export to Excel</span>`, "Downloads the list as an Excel file. Most exports follow the search and filters you have set; some offer <b>This view</b> or <b>All</b>."],
  ...(can.devicesManage || can.simsManage || can.offlineManage ? [[`<span class="ui">Template</span>`, "Downloads an empty Excel file with the right columns, ready to fill in."],
    [`<span class="ui">Import</span>`, "Reads a filled-in file and shows a preview: what will be added, notes, and rejected rows with the reason. Nothing is saved until you confirm."]] : []),
];

function profile(o) {
  const can = o.can;
  return {
    landingText: "Your Dashboard opens.",
    navGroups: navFor(can), sidebarMarks: [], sidebarCounts: counts(can), pendingTiles: pending(can),
    bellLede: "The bell in the top bar tells you when something needs your attention.",
    bellTypes: bell(can), excel: excel(can),
    ...o,
  };
}

module.exports = {
  admin: profile({
    id: "admin", folder: "01-admin", fileBase: "4S-OMS Admin Manual", shots: "admin", roleLabel: "Admin", osdName: "ADMIN GUIDE", footName: "Admin Manual",
    can: { approvals: 1, fmsConfirm: 1, fmsReturn: 1, driversManage: 1, operations: 1, assetsManage: 1, assetsImport: 1, devicesManage: 1, simsManage: 1, offlineManage: 1, consumptionImport: 1, cancellation: 1, cancellationManage: 1, wasl: 1, lookup: 1, lookupRun: 1 },
    cover: { issueTitle: "The Admin Manual", issueLine: "Edition 1 · Operations desk",
      dek: "From the technician's phone at the depot to an approved record, an FMS that matches, and a fleet that keeps reporting.",
      lines: [["The approval desk", "Review field work, approve it in one step, or send it back."], ["Inventory, in order", "Devices and SIM cards, from stock to cancellation."], ["Trucks and lookups", "WASL forms, operation cards and file comparisons."]] },
    aboutLede: "This manual is your guide to the 4S-OMS screens you work with every day as an Admin.",
    aboutOrg: "Chapters 1 and 2 cover signing in and finding your way around. Each following chapter covers one page of your sidebar, from the Dashboard to AI Lookup, with step-by-step tasks. The last chapter has problems and fixes, and a glossary.",
    glossaryTopics: ["desk", "approvals", "ops", "sims", "consumption", "cancellation", "wasl", "lookup"],
  }),

  approver: profile({
    id: "approver", folder: "04-approver", fileBase: "4S-OMS Approver Manual", shots: "approver", roleLabel: "Approver", osdName: "APPROVER GUIDE", footName: "Approver Manual",
    can: { approvals: 1, operations: 1, assetsImport: 1, devicesManage: 1, simsManage: 1, offlineManage: 1, cancellation: 1 },
    cover: { issueTitle: "The Approver Manual", issueLine: "Edition 1 · Review desk",
      dek: "Every installation, replacement and removal passes your desk before it changes the fleet. This is how to review it well.",
      lines: [["The approval queue", "Read an operation, check the photos, decide."], ["Stock that tells the truth", "Devices and SIM cards, ready for the field."], ["Offline, then online", "Close each offline GPS case with proof."]] },
    aboutLede: "This manual is your guide to the 4S-OMS screens you work with as an Approver.",
    aboutOrg: "Chapters 1 and 2 cover signing in and finding your way around. Chapter 4, Approvals, is the heart of your work. The other chapters follow your sidebar, page by page. The last chapter has problems and fixes, and a glossary.",
    glossaryTopics: ["desk", "approvals", "ops", "sims", "consumption", "cancellation"],
  }),

  operator: profile({
    id: "operator", folder: "02-operator", fileBase: "4S-OMS Operator Manual", shots: "operator", roleLabel: "Operator", osdName: "OPERATOR GUIDE", footName: "Operator Manual",
    can: { fmsConfirm: 1, fmsReturn: 1, driversManage: 1, assetsManage: 1 },
    cover: { issueTitle: "The Operator Manual", issueLine: "Edition 1 · Fleet records",
      dek: "Keep the FMS in step with the field, put every driver on the right asset, and know where every device is.",
      lines: [["FMS, in step", "Every approved change, entered and confirmed."], ["One driver, one asset", "Find duplicates and put them right."], ["The asset file", "Department, driver, devices and history."]] },
    aboutLede: "This manual is your guide to the 4S-OMS screens you work with as an Operator.",
    aboutOrg: "Chapters 1 and 2 cover signing in and finding your way around. Each following chapter covers one page of your sidebar, with step-by-step tasks. The last chapter has problems and fixes, and a glossary.",
    glossaryTopics: ["desk", "ops", "sims", "consumption"],
  }),

  viewer: profile({
    id: "viewer", folder: "06-viewer", fileBase: "4S-OMS Viewer Manual", shots: "viewer", roleLabel: "Viewer", osdName: "VIEWER GUIDE", footName: "Viewer Manual",
    can: {},
    cover: { issueTitle: "The Viewer Manual", issueLine: "Edition 1 · Fleet at a glance",
      dek: "Every figure, asset, device and SIM card in one place, ready to answer the question in front of you.",
      lines: [["The dashboard", "The fleet in one page, by department."], ["Find any asset", "Devices, SIMs, driver and history."], ["Read the inventory", "Stock, status, usage and offline units."]] },
    aboutLede: "This manual is your guide to the 4S-OMS screens you use as a Viewer: how to find information and read it correctly.",
    aboutOrg: "Chapters 1 and 2 cover signing in and finding your way around. Each following chapter covers one page of your sidebar and how to read it. The last chapter has problems and fixes, and a glossary.",
    glossaryTopics: ["desk", "sims", "consumption"],
  }),

  tga: profile({
    id: "tga", folder: "05-tga-agent", fileBase: "4S-OMS TGA Agent Manual", shots: "tga", roleLabel: "TGA Agent", osdName: "TGA AGENT GUIDE", footName: "TGA Agent Manual",
    can: { operations: 1, cancellation: 1, wasl: 1, lookup: 1 },
    cover: { issueTitle: "The TGA Agent Manual", issueLine: "Edition 1 · Trucks & WASL",
      dek: "Every 007- truck with a GPS needs its WASL form, a valid operation card and the right driver. This is how you keep them all in order.",
      lines: [["WASL forms", "Create, export and follow each form."], ["Operation cards", "See what expires before it does."], ["The whole fleet", "Assets, devices, SIMs and reports."]] },
    aboutLede: "This manual is your guide to the 4S-OMS screens you work with as a TGA Agent.",
    aboutOrg: "Chapters 1 and 2 cover signing in and finding your way around. The WASL & TGA chapter is the heart of your work; the other chapters follow your sidebar, page by page. The last chapter has problems and fixes, and a glossary.",
    glossaryTopics: ["desk", "ops", "sims", "consumption", "cancellation", "wasl", "lookup"],
  }),
};
