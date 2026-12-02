# Sprint 3 — Progress

Sprint 3 = **technician submissions**: the phone form technicians use (Data Model v0.3, §9; mockup "Technician App"). Nothing changes on an asset until an administrator approves; approvals are Sprint 4.

| Part | Status |
|---|---|
| **1. Access link, technician form, submission rules, reservations, photos** (migration `011_technician_submissions.sql`) | ✅ Built and tested 2 Dec 2026 (local) |
| **2. QR code for the link, Approvals page (review, read-only)** | ✅ Built and tested 2 Dec 2026 (local) |
| Approve / Reject (applying the changes, FMS Updates) | Sprint 4 |

## Part 2 (2 Dec 2026)

- **QR code:**
  - When a link is created or replaced, **Technician List** shows it as a QR code as well, so technicians scan it with the phone camera.
  - The QR code is drawn in the browser by `src/public/shared/js/qr.js`; no new package, and the link is never sent anywhere.
  - Like the link, it is shown only once.
  - A unit test checks the code against the QR standard: the published format and version values, the error correction of every block, and reading each code back to the original text.
- **Approvals** (Operations → Approvals; mockup "queue + detail"; System Administrator by default):
  - Tabs: Waiting for review (oldest first) / Approved / Rejected, with search by reference, asset or technician.
  - The detail shows:
    - technician, asset, when it was performed and submitted, company or rental, and new-asset details;
    - **Current (when submitted) → After approval**;
    - where old items go (e.g. "Old SIM → Public");
    - the **photos** and the technician's notes.
  - Photos are served only to signed-in users, from private storage.
  - **Review only:** Approve and Reject come in Sprint 4. Until then the reserved inventory stays reserved.

## Access (decision R-02, 2 Dec 2026)

One **shared link** for all technicians, managed in **Technician List → Technician link**:
- **Create link:** the link is shown **once**, with a Copy button. Only its hash is stored, so a lost link cannot be shown again; replace it instead.
- **Replace link:** a new link is made and the old one stops working at once.
- **Revoke:** nobody can submit until a new link is created.
- The card shows when the link was created, by whom, and when it was last used. Creating, replacing and revoking are audited.

How the key is kept:
- The key is in the address fragment (`/t/#k=…`), so it never reaches server logs.
- The phone keeps it and removes it from the address bar, then sends it with every request.
- A revoked link shows "This link no longer works" on the phone.

There are two switches:
- `TECHNICIAN_SUBMISSION_ENABLED` in `.env` must be `true`. It is off by default and acts as a kill switch.
- **and** every request needs the current link.

## The form (`/t/`, phone-first, can be added to the home screen)

Fields, as in the mockup:
- Technician (from the Technician List, active only).
- Company / Rental asset.
- Asset search, or **Add asset** (New / Rental; number, type, chassis last 5, plate). The asset is created only on approval.
- Category: GPS / Dashcam / Weight sensor / PWAS.
- Operation.
- Only the fields that operation needs.
- Date performed, photos (at least 1, up to 10, large photos shrunk on the phone), notes.

| Category | Operations | Asks for |
|---|---|---|
| GPS | New installation, SIM replacement, Device replacement, Removal, Configuration, Maintenance | New installation: device + SIM. SIM replacement: new SIM + what the old SIM becomes. Device replacement: device + SIM + where the old device / SIM go. Removal: where the device / SIM go. Configuration / Maintenance: nothing extra. |
| Dashcam | the same + Replace AI camera | AI camera optional on New installation (some Dashcams have none). Replace AI camera: new AI camera + where the old one goes. |
| Weight sensor | Installation, Removal, Maintenance | nothing extra |
| PWAS | Install (with the **model**), Remove | the model, from the models in the PWAS list or "Other" |

Rules (checked on the phone **and** again on the server):
- **One per asset:** one GPS and one Dashcam per asset. A Dashcam needs a GPS, and so does a weight sensor.
- **GPS removal:** a GPS cannot be removed while a Dashcam or a weight sensor is on the asset.
- **Pickers:** they offer only **Available, unreserved, not installed** items of the right type, and SIMs must be **M2MLight**. A Public old SIM stays Public automatically.
- **Waiting operations:** one operation per asset and category may wait for approval at a time.
- **New assets:** they must not already exist. Only a GPS New installation or a PWAS Install can start on one.
- **Dates:** the date performed cannot be in the future.

When a technician submits:
- The chosen device, SIM and AI camera are **reserved**. Devices show **Reserved** in Devices, and they disappear from every picker.
- The photos are stored privately, outside the web folder.
- The technician sees only the **reference** (e.g. `TX-2026-000001`) and a one-line summary.
- The audit log records the submission under "Technician <name>".

## Tests (2 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **137 passed, 0 failed**, 1 skipped by design. 7 technician tests: link create / replace / revoke, what the form may see, a full submission with reservations and photos, every rule, other operations and new rental asset, Approvals data and private photos, the kill switch. 2 QR tests |
| `npm run test:e2e` (Edge) | ✅ **11 passed** (new: link + QR code, Approvals page, form without a link) |
| Browser (fictional data, phone size 375×812) | Link created in Technician List → opened on the phone → GPS New installation with photo submitted → reference shown; waiting-operation and GPS-first warnings shown; revoked link shows "This link no longer works" |
| Browser (fictional data, desktop) | QR code shown with the new link; Approvals shows the queue, before → after, photos (loaded from private storage) and notes |

## Try it locally

1. **Technician List → Create link**, then copy the link.
2. Open it in a browser window (or on this PC's browser at phone size) and submit an operation.

Your local `.env` now has `TECHNICIAN_SUBMISSION_ENABLED=true`. The local app runs only on this PC, so phones cannot reach it until the system is hosted.
