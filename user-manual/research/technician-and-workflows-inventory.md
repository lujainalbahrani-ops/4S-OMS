# Technician form, workflows, roles, auth and glossary — verified inventory

Research for the 4S-OMS user manual. Everything below was read from the code on 6 Dec 2026 (local copy).
Labels and messages in "quotes" are verbatim from the code. Where something is inferred and not stated in
code or docs it is marked **(inferred)**. Where the code and the docs disagree, it is marked **DIFFERENCE**.

Main sources:
- Phone form: `src/public/t/index.html`, `t.js`, `outbox.js`, `sw.js`, `manifest.webmanifest`
- Server: `src/routes/technician.routes.js`, `src/middleware/auth.js`, `src/routes/index.js`,
  `src/services/technicianForm.service.js`, `technicianAccess.service.js`, `approvals.service.js`,
  `transactions.service.js`, `returns.service.js`, `fms.service.js`, `bqLink.service.js`,
  `operations.service.js`, `inventory.service.js`, `cancellation.service.js`
- Admin screens: `src/public/admin/js/approvals.js`, `fms.js`, `technician-link.js`, `login.js`, `users.js`,
  `src/public/shared/js/shell.js`, `nav-registry.js`
- Roles/auth: `src/auth/permissions.js`, `src/auth/password.js`, `src/services/auth.service.js`,
  `src/services/users.service.js`, `src/config/session.js`, `src/config/env.js`, `src/middleware/rateLimiters.js`
- Docs: `docs/PERMISSIONS_MATRIX.md`, `docs/DATA_MODEL.md`, `CHANGE_REQUESTS.md`, `SPRINT_3_PROGRESS.md`,
  `SPRINT_8_PROGRESS.md`, `README.md`

---

## 1. The technician phone form (`/t/#k=<key>`)

### 1.1 What it is

- A single mobile page, no sign-in. Title bar: **"New operation"**, sub-line: "No sign-in needed · submissions go
  to approval (maintenance is recorded at once)". Browser tab title "New operation · 4S-OMS".
- Technicians are **not users**: they never get a session. They pick their name from the Technician List.
- `src/public/technician/index.html` is **something different**: an old Sprint 0 placeholder that still gets
  served at `/technician/`. It only says "Technician operation form" / "The mobile submission form is not
  available yet." It is not linked from anywhere relevant; the real form is `/t/`. Do not document
  `/technician/` as a feature (consider mentioning it nowhere, or as "ignore").

### 1.2 Access: the shared link and the kill switch

Two independent gates (server: `technicianSubmissionScope` in `src/middleware/auth.js`):

1. **`TECHNICIAN_SUBMISSION_ENABLED`** (env). Default `false` in code (`env.js`), `.env.example` = false.
   Production: **on** (`deploy/env/production.env.example` = true; README, PERMISSIONS_MATRIX and
   REPLIT_DEPLOYMENT all say "on in production, decision 3 Dec 2026"). I did not read the live `.env`
   (forbidden), so "on in production" is from docs only. When off, every `/api/technician/*` call answers
   **503** "Technician submission is not enabled".
2. **The shared technician link key**, sent by the page in the `X-Technician-Key` header on every request.
   Invalid / replaced / revoked key → **401** "This technician link is no longer valid. Ask your administrator
   for the current link."

Link management (Administration › **Technician List** › card **"Technician link"**, System Administrator only,
permission `technicians.manage`; `technician-link.js`, `technicianAccess.service.js`):
- One link at a time. Buttons: **"Create link"** (when none), **"Replace link"** and **"Revoke"** (when active).
- The link is `https://<host>/t/#k=<key>` (key = 24 random bytes, base64url, 32 chars). Shown **once** with a
  **Copy** button and a **QR code** ("Technicians can scan this QR code with the phone camera. Like the link, it
  is shown only now."). Only a SHA-256 hash is stored, so a lost link cannot be shown again: replace it.
- Success text: "Share this link with your technicians now (for example in the technicians' group). It is shown
  only once; if it is lost, replace it."
- Replace confirm: "Replace the technician link? The current link stops working at once, and you will need to
  share the new one." Toast: "New link created — the old one no longer works" (or "Technician link created").
- Revoke confirm: "Revoke the technician link? Technicians will not be able to submit until you create a new
  one." Toast: "Technician link revoked".
- Status line: "Active" + "Created <date> by <name> · last used <relative>" (or "not used yet"); or "No link" +
  "Technicians cannot open the form until you create a link."
- Hint: "Technicians open the link on their phone and add the page to the home screen. They pick their name
  from this list; there is no sign-in. Replacing or revoking the link cuts off everyone who has the old one."
- Create / replace / revoke are audited (`technician_link.created|replaced|revoked`).
- The key is in the URL fragment (never reaches server logs). On first open the page saves the key
  (localStorage `its.technicianKey` and IndexedDB meta `key`) and **removes it from the address bar**
  (`history.replaceState`). Key format accepted by the page: `[A-Za-z0-9_-]{16,100}`.

Rate limit on the technician API: **30 requests per minute per IP** (`TECHNICIAN_RATE_LIMIT_MAX`, default 30).
A 429 is shown to the technician as "The server is busy or not reachable. Try again in a moment."
**(inferred risk)** several technicians behind one mobile-carrier IP, or fast typing in the stock pickers
(each keystroke search after 200 ms is a server call when online), could hit this.

### 1.3 Screens / states the page can show (in order of priority)

| State | When | What the technician sees (verbatim) |
|---|---|---|
| Blocked: no key | page opened without `#k=` and no key saved | Title "Open the technician link"; text "Open the technician link your administrator shared with you. Then add this page to your home screen." (lock icon) |
| Blocked: link revoked/replaced | any request answers 401 | Title "This link no longer works"; text "Ask your administrator for the current technician link, then open it on this phone." + if operations are queued: " N operation(s) is/are saved on this phone and will be sent once you open the new link." The key and the offline lists are deleted from the phone; queued operations stay. |
| Blocked: cannot load | first load fails and no lists on phone | Title "Cannot load the form"; text "No signal. The first time, open the form with signal so it can save the lists on this phone; after that it also works without signal." (or the server message) |
| Blocked: form switched off | intended for 503 | Title "The form is switched off"; text "Technician submissions are not open at the moment. Ask your administrator." — **BUG / unreachable**: in `t.js` `api()` the check `res.status === 429 \|\| res.status >= 502` runs before the 503 check, so a 503 is treated as "server busy / no signal". With the kill switch off the technician actually sees "Cannot load the form" + the *No signal* text (first time), or, if lists are already on the phone, the form opens in offline mode and operations are queued "Saved on this phone" ("There is no signal…"). The integration test only checks the server's 503, not this UI. |
| Status bar | whenever a key is present | "Online · Lists on this phone: 5 min ago" / "No signal: operations are saved on this phone and sent later · Lists not saved on this phone yet"; button **"Update lists"** (online only; shows "Updating…") |
| "On this phone" box | when any operation is stored on the phone | Heading "On this phone"; button **"Send now"** (when something waits). Rows: asset · "<operation> · <category>", "<technician> · performed <date>", and a state: "⏳ Waiting to send", "⚠ Not accepted" (+ server reason, buttons **"Delete"** and **"Fix and send again"**), "✓ Sent · TX-…" |
| The form | normal | see 1.4 |
| Receipt | after submit | see 1.7 |

### 1.4 The form, field by field (top to bottom)

All required fields carry a red `*`. The form uses `novalidate`; all checks are in `t.js` `validate()` and
again on the server (`technicianForm.service.js` `check()`).

| # | Label (verbatim) | Control | Required | Notes |
|---|---|---|---|---|
| 1 | "Technician *" | dropdown, first option "Select your name" | yes | Active technicians from the Technician List, alphabetical. Last choice remembered on the phone (localStorage `its.technicianId`) and kept between operations. |
| 2 | "Asset ownership *" | 2 buttons "Company asset" (default) / "Rental asset" | yes | Changing it clears the chosen asset and operation. |
| 3 | "Asset No. *" | search box, placeholder "Type to search asset number or type…" (rental: "Type to search rental assets…") | yes (or add one) | Results (max 15): asset number with the typed part highlighted + maker · description. Empty: "No company asset matches “q”." / "No rental asset matches …". Last row always "＋ Add asset (not in the list)". Chosen asset shows as a chip with "×" ("Change asset"), badges "Rental", "From the list on this phone (<age>)" (offline), or "New asset · created when approved". Offline with no lists: "No signal, and the lists are not on this phone yet. Open the form once with signal." |
| 3a | **Add asset** sub-form | "Add asset" + note "Created only when the operation is approved." | — | Fields: "Reason" (buttons "New Asset" / "Rental Asset"; default follows ownership), "Asset Number *" (placeholder "e.g. 007-09-140 (max 10)"), "Asset Type" (placeholder "e.g. Tractor Head"), "Chassis — last 5 *" (placeholder "letters or digits"), "Plate" (placeholder "optional"). Buttons "Cancel", "Use this asset" (disabled until valid). Inline errors: "Only letters, digits and “-” (max 10 characters)." / "Exactly 5 letters or digits." Values are upper-cased. Choosing it resets category to GPS. |
| 4 | "Device category *" | 4 buttons "GPS" (default) / "Dashcam" / "Weight sensor" / "PWAS" | yes | Changing it clears the operation. |
| 5 | "Operation *" | buttons, depend on category (table 1.5) | yes | |
| 6 | (dynamic block) | only what the chosen operation needs (1.6) | | Before choosing: hint "Choose the asset and the operation. The form then shows only the fields that operation needs." (PWAS: "Choose the asset and Install, Remove or Maintenance.") |
| 7 | "Date performed *" | date-time picker | yes | Defaults to now; max = now. Hidden when the operation is blocked. |
| 8 | "Photos *" (+ count "(n)") | tile "＋ Camera or gallery", thumbnails with "×" | yes, at least 1, max 10 | see 1.8 |
| 9 | "Notes" | text area, placeholder "Optional notes…", max 1000 chars | no | |
| 10 | Submit button | "Submit for approval" (all operations except Maintenance) / "Record maintenance" (Maintenance); shows "Submitting…" while sending | | Disabled when the operation is blocked. |

Client validation messages (shown in a red box headed "Please complete the form:" as a list):
- "Select your name"
- "Select the asset (or add it)"
- "Choose the operation"
- "<field label>: choose one" (e.g. "New GPS device: choose one", "New GPS SIM: choose one"; the optional
  Dashcam AI camera picker is excluded)
- "New AI camera: choose one" (Replace AI camera)
- "<field label>: choose an option" for each disposition (e.g. "Removed device goes to: choose an option")
- "Choose the PWAS model"
- "Enter the date performed"
- "Date performed cannot be in the future" (client allows 5 min of clock skew; server 10 min)
- "Add at least one photo"

Server-side validation messages (shown in the same box, or as "⚠ Not accepted" + reason for queued ones):
"Select your name", "Select your name from the list", "Choose the device category", "Choose the operation",
"Enter the date performed", "Date performed cannot be in the future", "Date performed is not valid" (before
2015), "Asset Number: letters, digits and “-” only (max 10 characters)", "Chassis — last 5: exactly 5 letters or
digits", "Asset <no> already exists — select it from the list", "Asset <no> is already waiting for approval
(<TX>). Only a Dashcam or weight sensor installation can be added after its GPS installation.", "A new asset has
nothing installed yet: start with a GPS New installation (or a PWAS Install)", "Select the asset (or add it)",
"<Category> on this asset already has an operation waiting for approval (<TX>)." (HTTP 409), "Choose the PWAS
model", "Select the new <GPS|Dashcam> device", "The new <GPS|Dashcam> device you chose is no longer available.
Choose another one.", "The SIM you chose is no longer available. Choose another one.", "The AI camera you chose
is no longer available. Choose another one.", "<label>: choose Available stock, Maintenance or Defective", "Old
SIM: choose Available or Defective", "Add at least one photo", "The operation id from the phone is not valid",
plus the rule messages in 1.6. Upload errors: "Each file must be at most 10 MB", "At most 10 files per request",
"File type is not allowed. Allowed: image/jpeg, image/png, image/webp", "Empty files are not allowed".

### 1.5 Operations per category (verified: `OPS` in t.js = `OPS_BY_CATEGORY` in the service)

| Category | Operations (button labels, verbatim) | Goes to |
|---|---|---|
| GPS | "New installation", "SIM replacement", "Device replacement", "Removal", "Configuration", "Maintenance" | Approvals, except Maintenance (recorded at once) |
| Dashcam | same six + "Replace AI camera" | Approvals, except Maintenance |
| Weight sensor | "Installation", "Removal", "Maintenance" | Approvals, except Maintenance |
| PWAS | "Install", "Remove", "Maintenance" | Approvals, except Maintenance |

- **AI camera is not a category**; it is an optional extra on a Dashcam New installation and the subject of the
  Dashcam-only "Replace AI camera" operation. AI cameras are inventory items (`devices.device_type = ai_camera`).
- **CR-16 / SPRINT_3 DIFFERENCE**: CHANGE_REQUESTS says PWAS has "Install / Remove" only; SPRINT_3 table lists
  Install/Remove. Code (5 Dec 2026) also has **Maintenance** for PWAS and weight sensor.
- Internal codes: new, sim, dev, rem, cfg, mnt, ai (used in data attributes / API).

### 1.6 What each operation asks for, and the rules (dynamic block)

Common: the current state of the asset is loaded (from the server when online, otherwise from the phone's list).
If a rule blocks the operation, an orange warning replaces the fields, the date/photos/notes are hidden and
Submit is disabled.

Rules (client `blocker()`, repeated on the server):
- One operation per asset **and category** may wait for approval: "<Category> on <asset> already has an
  operation waiting for approval (<TX or "saved on this phone, not sent yet">). Wait until it is approved or
  rejected."
- New asset (added, not approved yet): only GPS New installation or PWAS Install first: "A new asset has nothing
  installed yet: start with a GPS New installation (or a PWAS Install)." A Dashcam or weight sensor
  New installation may **follow** a waiting GPS New installation ("installed together").
- GPS/Dashcam New installation when one is installed: "<asset> already has a <GPS> installed (<IMEI>). An asset
  can only have one active <GPS>. Use Device replacement or Removal instead."
- Any other GPS/Dashcam operation when none is installed: "No <GPS> is installed on <asset>. <Operation> needs an
  installed <GPS>. Use New installation instead."
- Dashcam New installation without GPS: "<asset> has no GPS installed. A Dashcam can only be installed on an asset
  that has a GPS. Submit the GPS New installation first; the Dashcam can then be submitted straight after it (the
  GPS is approved first)."
- GPS Removal while a Dashcam / weight sensor is on the asset: "<asset> also has a Dashcam installed. A Dashcam
  cannot stay on an asset without a GPS. Remove the Dashcam first, or use Device replacement to swap the GPS." (and
  the weight-sensor equivalent).
- Replace AI camera without an AI camera: "No AI camera is recorded on the Dashcam of <asset>. Replace AI camera
  needs an existing AI camera."
- Weight sensor: Installation needs a GPS (installed or its New installation waiting) and no weight sensor;
  Removal / Maintenance need one recorded.
- PWAS: Install needs none recorded ("…already has a PWAS installed. Use Remove if it has been taken off."),
  Remove/Maintenance need one ("…has no PWAS recorded. Use Install instead." / "…Maintenance needs an installed
  PWAS."). PWAS does **not** need a GPS.

Pickers (type-to-search, "Type any digits of the IMEI, e.g. the last 5" / "Type any digits of the ICCID or SIM
number" / "Type the AI camera number"): list only items that are **Available, not reserved, not installed, of the
right type**; SIMs must also have the **M2MLight** profile and the right SIM category (GPS SIM / Dashcam SIM).
Max 20 results; result line = IMEI/ICCID, sub-line = "Configured"/"Requires configuration" · "Serial …" for
devices, "<MSISDN> · Active/Inactive" for SIMs, "AI camera" for AI cameras. Empty: "Nothing available matches.
Only Available, unreserved items are listed." Offline: "No signal: from the list saved on this phone (<age>).
Checked again when the operation is sent." Note under New installation: "Only Available, unreserved <GPS>
items are listed."

"Currently installed" card (shown for replacements, removal, configuration, maintenance): "<Category> device"
IMEI + "Configured"/"Requires configuration"; "AI camera" serial if any; "SIM" ICCID + "<MSISDN> · Public profile
/ M2MLight profile / Private individual" or "No SIM recorded".

| Category · Operation | Fields shown (verbatim labels) |
|---|---|
| GPS/Dashcam · New installation | "New <GPS> device *", "New <GPS> SIM *"; Dashcam also "AI camera fitted with this Dashcam (if any)" (optional) |
| GPS/Dashcam · SIM replacement | Currently installed; "New <GPS> SIM *"; "Old SIM (…1234) becomes *" = "Available" / "Defective" |
| GPS/Dashcam · Device replacement | Currently installed; "New <GPS> device *"; "New <GPS> SIM *" (a new SIM is **always required**, even if the old one is fine); "Old device (…1234) goes to *" = "Available stock" / "Maintenance" / "Defective"; "Old SIM (…1234) becomes *" |
| GPS/Dashcam · Removal | Currently installed; "Removed device goes to *"; "Removed SIM becomes *"; Dashcam with AI camera: "Removed AI camera (<serial>) goes to *"; note "After approval the asset will have no <GPS> [and no AI camera]." |
| GPS/Dashcam · Configuration | Currently installed (device only); note "Submitting records the device as configured once approved. Configuration does not change the installed device or SIM." |
| GPS/Dashcam · Maintenance | Currently installed; note "Maintenance only — the installed device and SIM stay as they are. Nothing changes on the asset, so no approval is needed: the work, photos and notes are recorded in the asset's history as soon as it is sent." |
| Dashcam · Replace AI camera | "Current AI camera" card; "New AI camera *"; "Old AI camera (<serial>) goes to *"; note "The Dashcam and its SIM stay the same; only the AI camera changes after approval." |
| Weight sensor · any | Card "Weight sensor": "After approval, <asset> will be recorded as having a weight sensor." / "…as having no weight sensor." / maintenance text; plus "No serial number, inventory item or SIM card is needed." |
| PWAS · Install | "PWAS model *" dropdown ("Select the PWAS model", models already in the PWAS list, "Other model…" → free text "Type the model", max 40); card "After approval, <asset> will be recorded as having a PWAS installed." |
| PWAS · Remove / Maintenance | card text only |

Old-SIM rule: if the old SIM has the **Public** profile there is no choice: "Public — set automatically: this SIM
has a Public profile and goes to a cancellation batch." If no SIM is recorded, no SIM question is shown.
"Retired" is never a technician choice.

### 1.7 After submitting: what the technician sees

- Every operation is **first saved on the phone** (IndexedDB), then sent if online.
- Sent and accepted → receipt: tick "✓", title **"Submitted for approval"** (or **"Maintenance recorded"**),
  text "Keep this reference for your records." (maintenance: "No approval is needed for maintenance. Keep this
  reference for your records."), the reference **TX-YYYY-NNNNNN** (e.g. TX-2026-000001), and a summary
  "<Operation> · <Category> · Asset <no>" (new asset: "<no> (new asset)").
- No signal → receipt "⏳" **"Saved on this phone"**: "There is no signal. It will be sent by itself when the phone
  has signal again: keep the form open, or open it again when you have signal. Do not clear the browser data."
- Refused by the server (online) → nothing is kept; the form stays filled and shows the reasons; the asset state
  is reloaded and pickers cleared.
- Buttons on the receipt: **"Add another operation on <asset>"** (after a GPS New installation: "…(Dashcam,
  weight sensor…)" and the category switches to Dashcam) and **"Submit another operation"**. The technician name
  is kept.
- The technician **never sees** whether the operation was later approved or rejected — there is no status
  lookup on the phone; the "On this phone" list only shows "✓ Sent · TX-…" receipts (kept 7 days, max 20).

### 1.8 Photos

- At least 1, at most 10 per operation ("＋ Camera or gallery" opens the camera/gallery; `accept="image/*"`).
- Phone-side: JPEG/PNG/WebP photos ≥ 600 KB are shrunk to max 1600 px on the longest side, JPEG quality 0.82.
- Server: only JPEG, PNG, WebP (detected from the file bytes), max 10 MB each (`UPLOAD_MAX_FILE_MB`), stored
  privately in the database, served only to signed-in users with `operations.view`.
- No rule about **what** the photos must show (not enforced). The reject dialog's placeholder "e.g. Photo of the
  SIM label is missing" hints at expectations. **(inferred)** HEIC photos would be refused by the server unless
  the phone converts them (iPhone Safari normally converts to JPEG on upload).

### 1.9 Offline mode and outbox (3 Dec 2026)

- **Service worker** `/t/sw.js` (scope `/t/`, cache `its-technician-v3`) keeps the form's own files so it opens
  without signal; it never touches `/api/`. The form must be opened **once with signal** first.
- **Lists on the phone** ("offline pack", `GET /api/technician/offline-pack`): technicians, PWAS models, every
  asset with what is installed and what is waiting, and pickable stock. Refreshed when online and older than
  10 minutes, after a successful send, or with "Update lists". No drivers, departments or personal data
  (SPRINT_8), but it does contain asset numbers, IMEIs, ICCIDs and MSISDNs.
- **Sending**: tried on page load, when the phone reports signal ("online" event), every 60 s while the page is
  open, with **"Send now"**, and (Chrome on Android, Background Sync tag `its-outbox`) by the service worker
  with the page closed. Oldest first; stops at the first network problem.
- **Duplicate-safe**: each operation has a phone-made `clientId` (UUID); if sent twice the server returns the
  first reference and stores nothing new.
- **Rules on the phone**: a saved, unsent operation counts as "waiting" for its asset+category; items chosen in
  a saved operation are not offered again.
- **Not accepted**: if the server refuses a queued operation it becomes "⚠ Not accepted" with the reason. **"Fix
  and send again"** reloads it (with photos) into the form, showing "Not accepted when it was sent: <reason> Fix it
  and press <Submit for approval|Record maintenance>."; **"Delete"** asks "Delete this operation from the phone?
  It was not accepted, so it is not in the system."
- **Storage**: `navigator.storage.persist()` requested. Clearing browser data loses unsent operations. If the
  phone cannot save: "This operation could not be saved on the phone (<reason>). Free some space or send it when
  you have signal." / "No connection, and this phone could not keep the operation. Try again when you have
  signal."
- Approvers see "(recorded offline on the phone, sent later)" next to *Submitted*.

### 1.10 PWA install ("add to home screen")

- Manifest: name "4S-OMS – Technician operations", short name "4S-OMS", `start_url` and `scope` `/t/`,
  `display: standalone`, theme `#1f2328`, icons 192/512/maskable/SVG; `apple-touch-icon.png` for iOS.
- The page itself has **no install button / prompt**; it only tells the user to "add this page to your home
  screen" (blocked screen text and the admin hint). Installing is done from the browser menu
  **(inferred: Chrome "Add to Home screen"/"Install app", Safari Share › "Add to Home Screen")**.
- Opening from the home screen starts at `/t/` without `#k=`; the saved key is used. **(inferred)** On iOS, a
  home-screen app has separate storage from Safari, so the key saved in Safari may not be available — the
  technician may need to open the link once inside the installed app. Not tested in code; flag for testing.

---

## 2. What each submission becomes on the server (end-to-end)

### 2.1 On submit (`technicianForm.service.js` `submit`)

- Row in `transactions`, reference `TX-<year>-<6 digits>`, with a **before snapshot** of the asset.
- **All operations except Maintenance** → status `pending` ("Waiting for review" in Approvals). The chosen new
  device / SIM / AI camera are **reserved** (`inventory_reservations`); **devices** change to inventory status
  **Reserved**. **SIMs keep their status "Available"** (reservation is only a hidden link; they disappear from
  pickers). A bell notification "New operation to review: <Operation> · <Category> · <asset>" goes to everyone
  with `operations.approve`. Audit "transaction.submitted" by "Technician <name>".
- **Maintenance** (any category) → recorded at once as `approved` with **no approver**, nothing reserved,
  nothing applied, **no notification, no FMS task**. Audit "transaction.recorded" (approval: "not needed
  (maintenance)"). Shown in Approvals detail as "Recorded without approval (maintenance changes nothing on the
  asset) on <date>"; in Operations the reviewer column says "No approval needed".
- A new/rental asset typed by the technician is **not created** yet; it lives on the transaction.

### 2.2 Approve (`approvals.service.js` `approve`; button "Approve & apply changes", permission `operations.approve`)

Dialog: "Approve <TX>?" — "<Operation> · <Category> · Asset <no> (the asset is created now)" and "In one step the
asset, devices and SIMs are updated as shown under After approval, the reserved items are released and the change
is recorded in the audit log. If the asset changed since the technician submitted, approval is refused."
Toast: "<TX> approved — changes applied; FMS Updates task FMS-NNNNNN created".

Order / checks:
1. A Dashcam / weight sensor New installation that was "installed together" with a waiting GPS New installation
   is refused until the GPS is approved: "Approve the GPS installation <TX> first: this <Dashcam> was installed
   with it." (409 GPS_FIRST)
2. Technician-added asset is **created now**: New asset → BQ link status **awaiting** (appears in "Awaiting BQ
   FLEET"); Rental asset → **not_applicable**. Other operations waiting on the same typed number are re-pointed.
3. Re-check against the current asset; any change → 409 "… Reject this operation and ask the technician to submit
   it again." e.g. "The GPS on <asset> is not the one the technician saw."
4. Apply:

| Operation | Effect on approval |
|---|---|
| GPS/Dashcam New installation | new installation row; new device → **Installed**; AI camera (if any) → **Installed** |
| SIM replacement | close installation ("SIM replaced (TX)"), open one with the new SIM; old SIM → Available / Defective (Public stays **Public**) |
| Device replacement | close/open installation (AI camera stays with the new Dashcam); new device → Installed; old device → Available stock / Maintenance / Defective; old SIM as chosen |
| Removal | close installation; device → chosen; AI camera → chosen (default Available stock); SIM → chosen / Public stays Public |
| Configuration | device configuration → **Configured** |
| Replace AI camera | close/open installation with the new AI camera; new → Installed; old → chosen |
| Weight sensor Installation / Removal | equipment record added / closed |
| PWAS Install / Remove | PWAS record added (model) / closed |

5. Reservations released, transaction → `approved` (decided by, at), everything applied is recorded (`applied_changes`)
   so it can be reversed.
6. **FMS Updates task** created only for GPS/Dashcam **New installation, Device replacement, Removal**
   (types "GPS installation", "GPS replacement", "GPS removal", "Dashcam installation", "Dashcam replacement",
   "Dashcam removal"). **No FMS task** for SIM replacement, Configuration, Replace AI camera, weight sensor, PWAS
   or Maintenance (observation: a new SIM number is not pushed to FMS — confirm with business).

New SIM installed by an approval: its status is **not** changed (stays "Available"); installed SIMs are identified
by the "Installed on" column on SIM Cards. **(Note)** `updateSimStatus` has `const inUse = false`, so the "installed
SIMs change only through operations" guard is disabled: an admin with `sims.manage` can set an installed M2MLight
SIM to Defective by hand. CHANGE_REQUESTS Q31 says that should not be possible — **DIFFERENCE**.

### 2.3 Reject (button "Reject…", permission `operations.approve`)

Dialog "Reject <TX>", field "Reason" (placeholder "e.g. Photo of the SIM label is missing", max 300), hint "A
reason is required. The reserved inventory is released and the technician's submission is kept in history."
Message if too short: "Give the reason for rejecting (at least 3 characters)." Effect: reservations released,
reserved devices → Available stock, status `rejected` with reason. Toast "<TX> rejected — reserved items
released". The technician is not notified; to retry they submit a new operation (new TX).

### 2.4 FMS Updates (permission `fms.view`; confirm with `fms.confirm`)

- Filter buttons "Waiting" (includes returned), "Confirmed (log)", "All". Row status badges: **"Waiting"**,
  **"Returned to approver"**, **"FMS updated"**, **"Cancelled"** ("operation reversed by …").
- "Show details" dialog: Before → "After (enter this in FMS)", dispositions, technician notes. To confirm: tick "I
  have entered this change in the FMS.", optional "FMS reference / note (optional)", button **"Confirm FMS
  updated"**. Error without the tick: "Tick “I have entered this change in the FMS” first." Toast "FMS update
  confirmed — kept in the log".
- Other task sources: "Driver change", "Department / project change" (asset profile, Duplicate Drivers, AI
  Lookup), "New asset linked to BQ FLEET" (BQ FLEET link).
- Operator sees "(see Approvals)" next to the photo count but has no access to Approvals (no `operations.view`).

### 2.5 Return to Approval (CR-5; permission `operations.return`, Operator/Admin)

- Only on FMS tasks from an approved GPS/Dashcam installation, replacement or removal, **while Waiting**.
  Button "↩ Return to Approval" → dialog "Return to Approval", field "What is wrong?" (placeholder "e.g. Wrong SIM
  recorded — the label on the truck shows …9530"), button "↩ Return to approver". Hint: "Nothing changes on the
  asset now. The approver decides whether to reverse the operation." Min 3 chars: "Say what is wrong (at least 3
  characters)."
- FMS task → "Returned to approver"; the transaction stays `approved` but shows a **"Returned"** badge; bell
  notification "Returned to approval: <TX> · <asset>" to `operations.approve`.
- Approvals › **"Returned by Operator"** tab. Buttons:
  - **"Keep as approved"** (optional note) → return closed, FMS task back to **Waiting**. Toast "Kept as approved —
    the FMS task is waiting again".
  - **"Reverse & send back to review"** → dialog "Reverse <TX>?" (button "Reverse"). Effect in one step: what the
    approval installed is closed, what it removed is restored (as new rows), device/SIM/configuration statuses go
    back, the items are **reserved again**, FMS task → **Cancelled**, transaction → `pending` ("Waiting for
    review", with a **"Reversed"** badge and the note "Reversed by <name> on <date> after <name> returned it:
    “reason”. Approve it again (corrected) or reject it."). Toast "<TX> reversed — back in Waiting for review".
  - Reversal is **refused** ("Cannot reverse." + list) when something newer used the asset/items, e.g. "A newer
    operation exists for this asset: …", "GPS <IMEI> is now Installed (the approval set it to Available stock).",
    "SIM <ICCID> is now …", "Device <x> is installed on <asset> now.", "… is reserved by <TX>." The approver then
    corrects with a new operation.
- Operations approved before reversal tracking cannot be reversed: "This operation was approved before reversals
  were recorded, so it cannot be reversed. Correct it with a new operation."

### 2.6 "Correcting an operation (System Administrator only)" — NOT IMPLEMENTED

- Permission `operations.edit` exists ("Correct an operation (System Administrator only, with a reason)" in
  migration 002) and PERMISSIONS_MATRIX says "Correcting an operation stays System Administrator only".
- **No route, service or screen uses `operations.edit`.** There is no edit/correct button anywhere. The only ways
  to correct are: reject (pending), Return to Approval → Reverse → approve again/reject (only GPS/Dashcam
  install/replace/remove while the FMS task waits), or submit a new operation. Document it as "not available" or
  omit. Same for `operations.submit` ("Submit operations on behalf of a technician", given to Admin) and
  `reports.view` (given to Admin/Approver/Operator): defined but unused by any route or menu.

### 2.7 Awaiting BQ FLEET (CR-3/CR-4; tab in Approvals)

- After approval, a technician-added **New asset** waits here ("Waiting for BQ FLEET"); rental assets do not.
- Every BQ FLEET sync: same Asset No. in BQ FLEET → linked; else match by chassis last 5 among unused BQ FLEET
  records: one match → linked automatically (asset takes the BQ FLEET number; typed number kept in history,
  "number changed" badge); several → **"Needs your decision"** + bell notification; approver clicks **"Choose
  record"** → dialog "Choose the BQ FLEET record", button "Link to selected record".
- Each link creates an FMS task "New asset linked to BQ FLEET" and a notification to `fms.confirm` holders.
- Columns: "Asset No. (typed)", "Type", "Chassis last 5", "Plate", "Added by · approved", "Status". Second card
  "Recently linked": "Typed number", "BQ FLEET record", "Linked", "By".

### 2.8 State diagram (text)

```
Technician form
  ├─ Maintenance ───────────────────────────────► APPROVED (recorded, no approver)   [end; no FMS task]
  └─ other ops ─► PENDING ("Waiting for review" / "Pending approval")
                    │   items reserved (devices = Reserved)
                    ├─ Reject (reason) ─► REJECTED   [items released → Available stock]   [end]
                    └─ Approve ─► APPROVED  [changes applied; items released]
                                   ├─ (new asset typed by technician) → asset created
                                   │       New asset: BQ link Awaiting ─sync─► Linked (auto)
                                   │                                  └► Needs your decision ─Choose record─► Linked
                                   │       (each link → FMS task "New asset linked to BQ FLEET")
                                   └─ GPS/Dashcam new/dev/rem → FMS task WAITING
                                          ├─ Confirm FMS updated ─► CONFIRMED ("FMS updated")   [end]
                                          └─ Return to Approval (Operator) ─► FMS RETURNED; tx shows "Returned"
                                                 ├─ Keep as approved ─► FMS WAITING again
                                                 └─ Reverse ─► FMS CANCELLED; tx back to PENDING ("Reversed")
                                                        (blocked if anything newer used the asset/items)
Offline: operation saved on phone ("⏳ Waiting to send") ─send─► as above, or "⚠ Not accepted" (fix/delete)
```

### 2.9 Status glossary (exact UI labels)

| Object | Code value → label | Where |
|---|---|---|
| Operation (transaction) | pending → "Waiting for review" (Approvals tab/badge) / "Pending approval" (Operations page, Excel) — **two labels for the same state** | Approvals, Operations |
| | approved → "Approved"; rejected → "Rejected" | |
| | flags: "Returned" (open return), "Reversed" (pending after reversal), "(returned)" suffix in Excel, "Recorded without approval…", reviewer "No approval needed", "(recorded offline on the phone, sent later)" | |
| Approvals tabs | "Waiting for review", "Approved", "Rejected", "Returned by Operator", "Awaiting BQ FLEET" | |
| Phone outbox | "⏳ Waiting to send", "⚠ Not accepted", "✓ Sent · TX-…" | technician form |
| Device inventory status | available → "Available stock", reserved → "Reserved", installed → "Installed", maintenance → "Maintenance", defective → "Defective", retired → "Retired". By hand (Devices › Update status, with reason): only Available stock / Maintenance / Defective / Retired; Reserved/Installed only via operations | Devices |
| Device configuration | "Configured" / "Requires configuration" (AI cameras: none). Offline GPS section uses "Configured / Pending" | |
| Technician dispositions | device: "Available stock" / "Maintenance" / "Defective"; SIM: "Available" / "Defective" / automatic "Public" | form, Approvals chips "Old device → Maintenance" |
| SIM status | available → "Available", public → "Public", private → "Private", defective → "Defective" (no "Installed"/"Reserved"; see "Installed on" column) | SIM Cards |
| SIM profile | "M2MLight", "Public", "Private individual" (profile decides status: M2MLight → Available/Defective, Public → Public, Private individual → Private) | |
| SIM activation (provider) | "Active" (with date) / "Inactive" — information only | |
| FMS task | waiting → "Waiting", returned → "Returned to approver", confirmed → "FMS updated", cancelled → "Cancelled" | FMS Updates |
| FMS task types | "GPS installation", "GPS replacement", "GPS removal", "Dashcam installation", "Dashcam replacement", "Dashcam removal", "Driver change", "Department / project change", "New asset linked to BQ FLEET" | |
| BQ link (asset) | awaiting → "Waiting for BQ FLEET", needs_decision → "Needs your decision", linked, not_applicable (rental) | Approvals › Awaiting BQ FLEET |
| Return request | open, "kept as approved", "reversed" | Approvals detail "Returns by Operators" |
| Cancellation batch | "Draft" → "Exported" → "Sent to IOT" → "Confirmed"; or "Cancelled" (only from Draft/Exported) | Cancellation Batches |
| WASL form | "Exported" → "Sent to IOT" → "Integration completed" → "OC Printed" | WASL & TGA |
| Offline GPS case | offline / back_online / gps_removed (labels per CR-14: Offline, Back Online, GPS removed); fixes "GPS replaced", "SIM replaced", "Configuration done", "Maintenance", "Not in latest report" | Offline GPS |
| PWAS record | Installed / Removed | Devices › PWAS |
| User | "Locked" badge | Users & Roles |

---

## 3. Roles (six user types)

Source of truth: `DEFAULT_ROLE_PERMISSIONS` in `src/auth/permissions.js` (= migration 021), menu gates in
`nav-registry.js`. The System Administrator can change a role's permissions or grant extras in Users & Roles;
SA-only permissions can never be granted to others.

| Role | Summary |
|---|---|
| System Administrator | Every permission + Home (system status) + Administration (Users & Roles, Technician List incl. technician link, Audit Log, Employees, Departments, Google Sheets Sync, Legacy Data) + full ID/mobile numbers. Lands on Home. |
| Admin | Full on every operational screen; no Administration. |
| Approver | Approvals; Full on Operations, Devices, SIM Cards, Offline GPS; View on FMS Updates, Duplicate Drivers, Assets, SIM Consumption, Cancellation Batches; no WASL & TGA, no AI Lookup. |
| Operator | Full on FMS Updates (confirm + Return to Approval), Duplicate Drivers, Assets (department/driver); View on Devices, SIM Cards, Offline GPS, SIM Consumption; no Approvals, Operations, WASL & TGA, AI Lookup, Cancellation Batches. |
| Viewer | View on Dashboard, FMS Updates, Duplicate Drivers, Assets, Devices, SIM Cards, Offline GPS, SIM Consumption. |
| TGA Agent | Full on WASL & TGA; View on Dashboard, FMS, Duplicate Drivers, Assets, Operations, Devices, SIM Cards, Offline GPS, AI Lookup, SIM Consumption, Cancellation Batches; no Approvals. |

Per screen (menu label → permission; F = Full, V = View, — = hidden and refused):

| Screen (menu label) | Gate | Admin | Approver | Operator | Viewer | TGA Agent |
|---|---|---|---|---|---|---|
| Dashboard | dashboard.view | F | F | F | V | V |
| Approvals | operations.approve | F | F | — | — | — |
| FMS Updates | fms.view / fms.confirm | F | V | F | V | V |
| Duplicate Drivers | assets.view / assets.manage | F | V | F | V | V |
| Operations | operations.view | F | F | — | — | V |
| Assets | assets.view / assets.manage | F | V | F | V | V |
| Devices | devices.view / devices.manage | F | F | V | V | V |
| SIM Cards | sims.view / sims.manage | F | F | V | V | V |
| Offline GPS | offline.view / offline.manage | F | F | V | V | V |
| AI Lookup | lookup.view / lookup.run | F | — | — | — | V |
| WASL & TGA | wasl.manage | F | — | — | — | F |
| SIM Consumption | consumption.view / consumption.import | F | V | V | V | V |
| Cancellation Batches | cancellation.view / cancellation.manage | F | V | — | — | V |

Verification of `docs/PERMISSIONS_MATRIX.md` against code: **the table matches the code cell for cell.** Small
differences / notes:
- The doc calls the screen "Offline Report (Offline GPS)"; the menu label is **"Offline GPS"**.
- Dashboard / Operations: "Full" vs "View" means nothing there (same single permission; nothing to edit).
- `operations.edit`, `operations.submit`, `reports.view` exist but are **not used** by any route or menu (2.6).
- Approver "Full" on Operations = view + Excel export (no actions).
- "Correcting an operation stays System Administrator only" — there is no such feature (2.6).
- Notifications (bell) per doc and code: new operation / returned / BQ FLEET decision → `operations.approve`;
  asset linked to BQ FLEET → `fms.confirm`; consumption warnings → `consumption.view`.
- Technicians are not a role; the form is governed by the link key, not by permissions.

---

## 4. Sign-in, lockout, passwords, session, sign-out

- Sign-in page `/admin/login.html`: "Sign in", "Welcome back. Use your work email to continue.", fields "Email"
  (placeholder "name@binquraya.com"), "Password", checkbox "Remember me for 30 days on this device", button
  "Sign in", note "Technicians do not sign in here: they use the technician form on their phone."
- Any failure (unknown email, wrong password, locked, inactive): **"Sign-in failed. Check your email and
  password, or try again later."** (same message, so accounts are not revealed).
- **Lockout**: after **5** consecutive wrong passwords the account is locked for **15 minutes**
  (`app_settings` `auth.max_failed_logins` = 5, `auth.lock_minutes` = 15; code defaults the same). While
  locked even the correct password fails with the same message; wrong attempts during the lock do not extend it.
  After the lock expires the count restarts at 1; a successful sign-in resets it. The values can only be changed
  in the database (no settings screen found).
- **Who can unlock**: waiting 15 minutes, or the **System Administrator** (Users & Roles › "Reset password", key
  icon; `users.manage`): "Set a new password for <name>. They are signed out everywhere; a locked account is
  unlocked." There is no separate "unlock" button. Users & Roles shows a **"Locked"** badge and a stat
  "Locked (too many failed sign-ins)".
- Separate **rate limit**: 20 sign-in requests per 15 minutes per IP (`LOGIN_RATE_LIMIT_MAX`) → page shows "Too
  many sign-in attempts. Wait a few minutes and try again."
- **Password rules: verified — none except not empty** (`checkPasswordPolicy`: "No password rules (decision 5 Dec
  2026): any password is accepted, only an empty one is refused."). Message "Password is required". Max length
  1024 (request validation). Applies to admin-created, admin-reset and self-changed passwords.
- **Change own password**: user menu / sidebar "Change password" → form "Change your password": "Current or
  temporary password", "New password", "Repeat new password", "Save new password", "Cancel". Messages: "The two
  new passwords do not match.", "Current password is not correct".
- **Temporary password flow is effectively dead**: the page supports a forced change ("You signed in with a
  temporary password. Choose your own password to continue."), but every code path (create user, reset password,
  `admin:create`) sets `must_change_password = false`. Admin-set passwords are not forced to change.
- **Session**: server-side session (PostgreSQL), cookie `its.sid`, **12 hours** (`SESSION_TTL_HOURS`), rolling
  (renewed on every request, so effectively 12 h of inactivity); "Remember me" → **30 days**
  (`SESSION_REMEMBER_DAYS`), also renewed while in use. Deactivating a user or resetting their password ends their
  sessions; rights are re-read on every request.
- **Sign-out**: user menu (top right, name + chevron) › **"Sign out"**, or the sidebar "Sign out" button →
  session destroyed, cookie cleared, back to the sign-in page. The user menu also has "Dark theme"/"Light theme"
  and "Change password".
- Landing after sign-in: System Administrator → Home (`/admin/`); others → Dashboard.
- Safeguards (users.service): you cannot deactivate yourself or remove your own SA role; the last active System
  Administrator cannot be deactivated/demoted ("This is the last active System Administrator. Add another one
  first."). No default accounts; the first SA is made with `npm run admin:create`.

---

## 5. Glossary of domain terms

| Term | Meaning (source) |
|---|---|
| 4S-OMS | "4S-OMS : Operations & Maintenance System", formerly Installations Tracking System (README). |
| Asset / Asset No. | A fleet vehicle or equipment, identified by its door number (e.g. 007-04-292). Most come from BQ FLEET; technicians can add New/Rental assets (max 10 chars, letters/digits/"-"). |
| Company asset / Rental asset | Ownership. Rental assets are not expected in BQ FLEET (bqLink.service). |
| BQ FLEET | Bin Quraya's fleet master list, a Google Sheet (default sheet "BQFLEET FULL") read with the owner's Google account; source of asset details (maker, model, chassis, plate, M.Year, Use, document expiry). Synced in Google Sheets Sync. |
| Awaiting BQ FLEET | Technician-added New assets, after approval, waiting to appear in BQ FLEET; matched on every sync by Asset No. or chassis last 5. |
| Chassis last 5 | Last 5 letters/digits of the chassis (VIN); used to match technician-added assets to BQ FLEET. |
| BQ EMP | Employee list imported from an Excel file (Employees page); drivers are picked from it. |
| FMS | External Fleet Management System where tracking units are mapped to vehicles **(expansion inferred; code only says "external FMS")**. "FMS Updates" lists approved changes an Operator must enter there and confirm. |
| GPS | GPS tracking device (IMEI, 15 digits). One active GPS per asset. |
| Dashcam | Camera device (IMEI + D_Serial). One per asset; needs a GPS. |
| AI camera | Camera unit fitted with a Dashcam (serial number, no IMEI). |
| Weight sensor | Yes/no equipment per asset, no serial or stock; needs a GPS. |
| PWAS | Equipment recorded per asset as asset number + model (Devices › PWAS tab, Excel import). Expansion not stated in code or docs — **unclear**; **(inferred)** possibly a pressure/weight axle sensor system. Ask the business. CR-16 speaks of a "Reference No."; current code uses **Model** (decision 2 Dec 2026) — **DIFFERENCE** in CHANGE_REQUESTS. |
| IMEI | Device identifier (15 digits) for GPS/Dashcam. |
| ICCID | SIM card serial number, 18–20 digits. |
| MSISDN / "SIM No" | The SIM's phone number, 9–15 digits; numbers starting 8 + 11 digits get 966 added. |
| IMSI | SIM subscriber identity, 15 digits (optional). |
| SIM category | GPS SIM or Dashcam SIM — a GPS SIM fits only a GPS, a Dashcam SIM only a Dashcam. |
| M2MLight | SIM profile for machine-to-machine data; the only profile technicians can install; status Available or Defective. |
| Public SIM | SIM with the Public profile; status always "Public"; not to be installed — installed ones must be replaced, and once removed they go into a Cancellation batch. **(inferred)** a regular public/consumer data plan rather than an M2M plan. |
| Private individual | SIM profile → status "Private"; must be converted to M2MLight before technicians can install it. |
| Active / Inactive | Provider's activation status of a SIM, information only. |
| Cancellation batch | A batch of removed Public SIMs sent to IOT for cancellation: Draft → Exported → Sent to IOT → Confirmed (or Cancelled). Confirming does not change the SIM status. |
| IOT | The party that receives cancellation batches and WASL forms ("Sent to IOT"). **(inferred)** the provider's IoT/M2M team or vendor — not defined in code. |
| SIM consumption | Weekly usage import (columns IMSI, MSISDN, ICCID, Package, SIM Status, Sum of Total Volume Data (MB)). Billing month 28th → 27th; figures are month-to-date; allowance GPS 10 MB, Dashcam 10 GB; warnings ≥ 100 %, ≥ 80 %, installed with 0 %. |
| Offline GPS | Log of GPS devices reported offline (imported offline report, "Last Communication Date" = offline since); cases closed as Back Online (with fixing operation + proof picture) or GPS removed; ageing > 7 days amber, > 14 days red. Not linked to technician operations. |
| Duplicate Drivers / No Driver | Drivers (badge) currently assigned to more than one asset; second tab lists assets with a GPS and no driver. Cancelling an assignment creates an FMS task. |
| AI Lookup | Import a Department or Driver file (Asset Number + Department / Driver Badge), compare with the system, confirm differences (each → FMS task). Not artificial intelligence in the code — it is a file comparison **(observation)**. |
| WASL | WASL form = vendor-format Excel form filled for 007- trucks with a GPS (plate, sequence number, door number, IMEI, driver, Istimara, Iqama). **(inferred)** WASL is the Saudi vehicle-tracking integration platform the GPS must be registered with. |
| TGA | Part of the screen name "WASL & TGA" (formerly Trucks Management). **(inferred)** Transport General Authority (Saudi Arabia), which issues Operation Cards. Not defined in code. |
| Operation Card (OC) | Truck document whose expiry is synced from BQ FLEET; trucks ≥ 20 years (by M.Year) don't need one; "OC Printed" is the last WASL status. |
| Istimara / Iqama | Vehicle registration card picture (uploaded per WASL form) / driver's residence ID picture (WASL drivers). Personal data. |
| MVPI | Document type synced from BQ FLEET with Registration and Operation Card. **(inferred)** Motor Vehicle Periodic Inspection. |
| Department / Project | App-managed list (e.g. 4S, Logistics, Facility, MGS Project, Jafurah Project, Ras Tanura Project, Yanbu Project); history kept so reports use the department at the time of work. |
| Technician List | Names offered in the technician form (Administration, SA only). |
| Technician link | The single shared no-sign-in link (and QR) to `/t/`. |
| TX-YYYY-NNNNNN | Operation (transaction) reference. FMS-NNNNNN = FMS task reference. WF-NNNN = WASL form number. |
| Reserved | A device/SIM chosen in a pending operation; nobody else can pick it until approval/rejection. |
| Disposition | Where the old item goes: Available stock / Maintenance / Defective (device), Available / Defective / Public (SIM). |
| Return to Approval / Returned by Operator / Reverse / Keep | CR-5 flow (2.5). |
| Installed together | A Dashcam or weight sensor submitted right after a GPS New installation still waiting; approved after the GPS. |
| Offline mode / "On this phone" | Technician form's queue of operations saved without signal. |
| Legacy Data | Import of the old Installations Tracking workbook (SA only). |

---

## 6. Screenshot privacy: what to blur

Technician form (`/t/`):
- `[data-tech]` dropdown and the outbox rows (`[data-outbox-list] .tnote`): **technician names**.
- Asset search results / chip (`[data-asset-results]`, `[data-asset-chosen]`): asset numbers + maker/description
  (company data; blur if real).
- Add-asset form: Asset Number, **Plate**, Chassis last 5 (vehicle identifiers).
- "Currently installed" cards (`.tcard .mono`, `.tnote`), picker results (`.tresults`), chips: **IMEI, ICCID,
  MSISDN**, AI camera serial.
- Photo thumbnails (`[data-photos] img`): may show plates, faces, labels with ICCID/IMEI.
- Notes (`[data-notes]`): free text, could contain anything.
- Receipt `[data-ref]`, `[data-summary]`: TX reference and asset number (low risk).
- **The link key**: removed from the address bar after load, but any screenshot taken *before* load, or of
  the Technician List card (`[data-link-value]` input, `[data-link-qr]` QR code), exposes a working key — always
  blur/never capture on the live system. Capturing a live link = anyone could submit.
Admin side (for the workflow chapters): approver/operator names and emails (user menu `[data-user-menu]`,
"by <name>" lines), technician names, IMEI/ICCID/MSISDN in before/after (`.kv-list dd.mono`), photos
(`.photo-grid img`), plates/chassis in Awaiting BQ FLEET, driver names/badges, Employees ID/Iqama/mobile
(masked unless `employees.personal`), WASL drivers and Iqama pictures, rejection/return reasons and notes.

---

## 7. Useful selectors for automation

Technician form (`/t/`; buttons use `aria-pressed`):
- Blocked panel `[data-blocked]`, `[data-blocked-title]`, `[data-blocked-text]`; status bar `[data-status]`,
  `[data-status-text]`, `[data-refresh]`.
- Form `[data-form]`; technician `[data-tech]` (#t-tech); ownership `[data-ownership] button[data-value=company|rental]`.
- Asset search `[data-asset-q]` (#t-asset), results `[data-asset-results] button` (select with **mousedown**, not
  click: results use `onmousedown`), add-asset link `.tresults__add`, add form `.taddform` with inputs
  `aria-label="Asset Number" | "Asset Type" | "Chassis last 5" | "Plate"`, chosen chip `[data-asset-chosen] .tchip`,
  change `.tchip__x`.
- Category `[data-category] button[data-value=gps|dashcam|weight_sensor|pwas]`; operations `[data-ops] button`
  (match by text, e.g. "New installation", "Install").
- Dynamic block `[data-dyn]`; pickers `[data-pick="device"|"sim"|"ai"] input`, their results `.tresults button`
  (mousedown); dispositions `[data-disp="dev"|"sim"|"ai"] button[data-value=available|maintenance|defective]`;
  PWAS model `[data-pwas-model]`; warning `.twarn`.
- Date `[data-date]` (#t-date, datetime-local), photos input `[data-photo-input]` (hidden file input; set files
  directly), notes `[data-notes]` (#t-notes), error box `[data-error]`, submit `[data-submit]`.
- Receipt `[data-receipt]`, `[data-receipt-title]`, `[data-ref]`, `[data-summary]`, `[data-same-asset]`, `[data-again]`.
- Outbox `[data-outbox]`, `[data-send-now]`, items `[data-outbox-item="waiting|attention|sent"]`.
- API: `GET /api/technician/session|assets?ownership=&q=|assets/:id|stock?category=&kind=device|sim|ai&q=|offline-pack`,
  `POST /api/technician/operations` (multipart; header `X-Technician-Key`).
Admin:
- Technician link: `[data-tech-link]`, `[data-link-create]`, `[data-link-replace]`, `[data-link-revoke]`,
  `[data-link-value]`, `[data-link-copy]`, `[data-link-qr]` (window.confirm dialogs on replace/revoke).
- Approvals: tabs `[data-status="pending|approved|rejected|returned|bq"]`, queue `[data-queue] [data-tx="<TX>"]`,
  detail `[data-detail]`, `[data-approve]`, `[data-reject]`, dialog fields `[data-field="reason"|"note"]`,
  returned cards `[data-return="<TX>"]` with `[data-keep]`, `[data-reverse]`; BQ rows `[data-bq-row]`,
  `[data-bq-choose]`, picks `.pick[data-pick]`; deep links `/admin/approvals.html?tx=<id>`, `?tab=returned`, `?tab=bq`.
- FMS Updates: filter `[data-status="waiting|confirmed|all"]`, rows `[data-fms-row="<FMS ref>"]`, `[data-fms]`
  (Show details), `[data-field="confirm"]` checkbox, `[data-field="note"]`, `[data-fms-return]`.
- Login: `[data-login-form]` (name=email, password, remember), `[data-login-error]`, `[data-change-form]`
  (currentPassword, newPassword, repeatPassword), `[data-change-cancel]`; `/admin/login.html?change=1`.
- Shell: `[data-user-menu]`, `[data-sign-out]`, `[data-theme-toggle]`.
- Launch config `.claude/launch.json` already starts a test server on port 3160 with
  `TECHNICIAN_SUBMISSION_ENABLED=true` and `UPLOADS_ROOT=./storage/preview-uploads` (fictional data).

---

## 8. Open points / unclear

1. The "form is switched off" screen is unreachable (503 handled as "busy"); technicians see "No signal"/offline
   behaviour instead when the kill switch is off. Manual should not promise the "switched off" message (or fix code).
2. "Correcting an operation" (`operations.edit`) is not implemented; `operations.submit` and `reports.view` unused.
3. Installed SIMs can be changed by hand (guard disabled, `inUse = false`), contrary to CR-10 Q31.
4. SIM replacement / Configuration / AI camera / weight sensor / PWAS approvals create no FMS task, and cannot be
   returned or reversed — only corrected with a new operation.
5. Device replacement always requires a new SIM.
6. The technician gets no feedback on approval/rejection.
7. Temporary-password forced change exists in the UI but is never triggered.
8. PWAS, FMS, IOT, WASL, TGA, MVPI expansions are not defined in code/docs (marked inferred).
9. DATA_MODEL.md is a design document and differs from the code in places (e.g. status `pending_approval` vs
   `pending`, SIM status list lacks `private`, tables like `transaction_new_assets`/`approvals` were not built
   that way). Prefer the code.
10. Whether the iOS home-screen app keeps the link key saved in Safari is untested.
11. Production value of `TECHNICIAN_SUBMISSION_ENABLED` taken from docs only (`.env` not read, by instruction).
