# Sprint 4 — Progress

Sprint 4 = **approvals and history** (Data Model v0.3, §9; mockup "Approvals" and "FMS Updates").

| Part | Status |
|---|---|
| **1. Approve / Reject, FMS Updates, FMS tasks for driver and department changes** (migration `012_approvals_fms.sql`) | ✅ Built and tested 2 Dec 2026 (local) |
| 2. Return to Approval (CR-5) and reversing an approval, Awaiting BQ FLEET (new assets), Operations history / report | Next |

## Approve (Approvals → "Approve & apply changes"; `operations.approve`, System Administrator by default)

In one step:
- **The asset:** a technician-added asset is created first.
  - **New asset:** waits for BQ FLEET.
  - **Rental asset:** not expected in BQ FLEET.
- **Installations:** they are closed and opened, so the history is kept. Each one records the operation, the date performed and the technician.

| Operation | What approval does |
|---|---|
| New installation | Device (and AI camera) → Installed; SIM linked |
| SIM replacement | New SIM linked; old SIM → Available / Defective (a Public SIM stays Public) |
| Device replacement | New device + SIM; old device → Available stock / Maintenance / Defective; old SIM as chosen |
| Removal | No device on the asset; device, SIM and AI camera go where the technician said |
| Configuration | Device → Configured |
| Maintenance | Nothing changes; the work is recorded |
| Replace AI camera | New AI camera → Installed; old one as chosen |
| Weight sensor / PWAS | Recorded as installed / removed (PWAS with its model) |

What else happens on approval:
- **Reservations:** they are released, and the operation is marked approved by you.
- **Re-check:** validity is re-checked at the moment of approval. If the asset changed since the technician submitted (for example another GPS is on it now), approval is refused and nothing is applied. Reject it and ask for a new submission.
- **Assets module:** an asset that receives its first GPS appears in the Assets module.

## Reject ("Reject…")

- **Reason:** a reason is required.
- **Reserved items:** they are released (devices go back to Available stock).
- **History:** the submission is kept, showing who rejected it, when and why.

## FMS Updates (`fms.confirm`: Operators and the System Administrator)

- **What creates a task:**
  - approved GPS / Dashcam installation, replacement or removal;
  - a **driver change** or **department / project change** made on the asset profile.
- **The page** (as in the mockup):
  - KPIs: waiting (with the oldest), confirmed this month, and what creates a task;
  - Waiting / Confirmed (log) / All, with search;
  - each row shows what to update in the FMS and who triggered it.
- **Show details:** Before → After ("enter this in FMS"), where the old items went, the technician and the notes.
- **Confirming:** an optional FMS reference / note and "I have entered this change in the FMS". It is logged with your name and the time, and also recorded in the audit log.

## Tests (2 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **143 passed, 0 failed**, 1 skipped by design. 6 new approval tests: GPS installation end to end; device replacement, removal with AI camera, configuration, weight sensor; the re-check refusing a changed asset; reject with reason and release; technician-added rental / new asset created on approval; FMS confirm and driver / department tasks |
| `npm run test:e2e` (Edge) | ✅ **11 passed** (FMS Updates page added) |
| Browser (fictional data) | Technician submitted → **Approve** in Approvals → device Installed, asset in the Assets module → FMS task confirmed with a note → in the log |
