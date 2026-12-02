# Sprint 4 — Progress

Sprint 4 = **approvals and history** (Data Model v0.3, §9; mockup "Approvals" and "FMS Updates").

| Part | Status |
|---|---|
| **1. Approve / Reject, FMS Updates, FMS tasks for driver and department changes** (migration `012_approvals_fms.sql`) | ✅ Built and tested 2 Dec 2026 (local) |
| **2. Return to Approval and reversing an approval (CR-5), Awaiting BQ FLEET (CR-3, CR-4), Operations page and report (CR-15), operations history on the asset profile** (migration `013_returns_bq_link.sql`) | ✅ Built and tested 2 Dec 2026 (local) |

# Part 2

## Return to Approval (CR-5, design approved 30 Nov 2026)

1. **FMS Updates → Show details → ↩ Return to Approval** (`operations.return`: Operators and the System Administrator).
   - What it applies to: approved GPS / Dashcam installations, replacements and removals, while their FMS task is Waiting. Driver and department changes are corrected on the asset profile instead.
   - A reason is required. Nothing changes on the asset; the task shows **Returned to approver** and can't be confirmed meanwhile.
2. **Approvals → Returned by Operator** (deciding needs `operations.approve`). Each card shows who returned it and why, what the approval changed, and two buttons:
   - **Keep as approved**: closes the request with an optional note; the FMS task waits again.
   - **Reverse & send back to review**: reverses the approval (details below).
3. **What Reverse does, in one step:**
   - It closes the installations the approval opened.
   - It restores the ones the approval closed, **as new rows**. The original dates are kept, and history is never rewritten.
   - Device and SIM statuses go back to what they were.
   - The items the technician picked are reserved again.
   - The FMS task becomes **Cancelled**.
   - The operation goes back to **Waiting for review**, with a "Reversed by … after … returned it" banner. Approve it again (corrected) or reject it.
4. **When Reverse is refused:** if something newer has used the asset or its items, the card lists exactly what blocks it. Examples:
   - a newer operation on the asset;
   - the old GPS sent to stock is now reserved or installed elsewhere;
   - a SIM's status changed since.

   In that case, correct the mistake with a new operation.
5. **What is recorded:**
   - every approval now records exactly what it changed (`transactions.applied_changes`), which is what a reversal undoes;
   - returns and decisions are kept in `operation_returns` and in the audit log (`operation.returned`, `operation.return_kept`, `operation.reversed`).

## Awaiting BQ FLEET (CR-3, CR-4)

- **Approvals → Awaiting BQ FLEET** lists the technician-added **New assets** (rental assets are not expected in BQ FLEET).
- **Each BQ FLEET sync then links them:**
  - **The same Asset No.** is in BQ FLEET: linked.
  - **Otherwise, by chassis last 5:** compared against BQ FLEET records not used in this system yet.
    - **One match:** linked automatically. The asset takes the BQ FLEET number and details. Its GPS, operations and history stay with it, and the typed number stays in the number history.
    - **Several matches:** shown as **Needs your decision**. Use **Choose record** to pick the right one.
- **Every link creates an FMS Updates task** "New asset linked to BQ FLEET" (before: what the technician typed; after: the BQ FLEET number and details). The "Recently linked" list shows each link and who made it.
- **Not checked on real data yet:** the BQ FLEET sync only runs once Google is connected. The matching is tested with fictional data.

## Operations page (CR-15, mockup "Operations")

- **Filters:** technician, department / project (the asset's department **at the time of the work**), device, operation type, and From – To with Today / This week / This month / Last month.
- **Figures:** KPIs (operations, approved, pending, rejected), operations per day, and operations per technician.
- **Technician summary:** click any number to list exactly those operations.
- **Operations list:** search and status filters. A reference opens the operation in Approvals; an asset opens its profile.
- **Export report (Excel):** a Report sheet (period, filters, totals), a Summary sheet (per technician) and an Operations sheet (every listed operation).

## Asset profile

- **Operations history card:** every technician operation on the asset, newest first. Each entry shows the technician's name, its status, and Returned / Reversed tags.
- **Open:** a link that opens the operation in Approvals, for approvers.

## Tests, part 2 (2 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **148 passed, 0 failed**, 1 skipped by design. 5 new tests: return → reverse → approve again; keep as approved; driver changes not returnable; reversal blocked by newer work, then allowed; BQ FLEET links (same number, single chassis match, approver's choice); Operations report filters, export and asset history |
| `npm run test:e2e` (Edge) | ✅ **11 passed** (Approvals tabs and Operations page added) |
| Browser (fictional data) | FMS → Return to Approval → Approvals → Reverse → back in Waiting for review with the banner; Awaiting BQ FLEET → Choose record → linked, FMS task created; Operations filters, click-through and Excel; asset Operations history → Open |

---

# Part 1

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
