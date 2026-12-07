# 4S-OMS redesign — design exploration brief (shared by all four concepts)

Design exploration only. **Nothing in `src/` is changed.** Each concept is a standalone prototype in its own folder that opens straight from disk (file://) in a browser.

## The product (what actually exists — do not invent features)

**4S-OMS : Operations & Maintenance System** (Bin Quraya). It tracks GPS and Dashcam installations on the company fleet: who installed what, on which asset, with which SIM, approved by whom, and what still has to be done.

**Users**
- **System Administrator** — everything, including Administration.
- **Operator** — views assets and inventory, confirms FMS updates, changes an asset's department / driver.
- **Technicians** do not sign in. They use a phone form opened by a shared link, which also works offline. Each submission is an *operation* that waits for approval.

**Sidebar modules (the real navigation)**

| Section | Modules |
|---|---|
| Overview | Home · Dashboard |
| Operations | Approvals · FMS Updates · Duplicate Drivers · Operations |
| Fleet & Inventory | Assets · Devices (GPS / Dashcam / AI camera / PWAS) · SIM Cards · Offline GPS |
| SIM Management | SIM Consumption · Cancellation Batches |
| Trucks | WASL & TGA (007- trucks: WASL forms, operation cards, WASL drivers) |
| Tools | AI Lookup (department / driver lookup files) |
| Administration | Users & Roles · Technician List · Audit Log · Employees · Departments · Google Sheets Sync · Legacy Data |

**Entities and their relationships**
- **Asset** (from BQ FLEET):
  - fields: asset number (e.g. `007-01-158`), maker, model, model year, plate, chassis;
  - documents with expiry: registration, MVPI, operation card;
  - department / project, and one current driver (an employee).
- On an asset (installed / not installed, with history):
  - one **GPS device** (IMEI, configured / requires configuration) **+ its SIM**;
  - optionally one **Dashcam** (IMEI, serial) **+ its own SIM**, and optionally an **AI camera** fitted with the Dashcam;
  - a **weight sensor** (yes / no);
  - a **PWAS** (model).
- A Dashcam / weight sensor needs a GPS on the asset. They may be submitted together with a GPS installation that is still waiting; the GPS is approved first.
- **SIM**:
  - ICCID, MSISDN;
  - profile **M2MLight** / **Public** / Private individual;
  - status Available / Public / Defective;
  - provider status Active / Inactive;
  - usage % of the monthly allowance (GPS 10 MB, Dashcam 10 GB; billing month runs from the 28th to the 27th).
  - A **Public SIM** must be replaced and then goes to a **cancellation batch** (Draft → Exported → Sent to IOT → Confirmed).
- **Device inventory status:** Available stock · Reserved (picked by a waiting operation) · Installed · Maintenance · Defective · Retired. Each device has a location text (e.g. Dammam warehouse, Yanbu Project store).
- **Operations:**
  - categories: GPS · Dashcam · Weight sensor · PWAS;
  - operation types: New installation · SIM replacement · Device replacement · Removal · Configuration · Maintenance · Replace AI camera;
  - photos, notes, the technician's name, performed date;
  - status: Waiting for review → Approved / Rejected; an operation can be returned or reversed;
  - may be "recorded offline, sent later".
- **FMS Updates:** each approved GPS / Dashcam change, and each department / driver change, must be re-entered in the external FMS, and someone confirms it was done.
- **Offline GPS:** devices reported offline (offline since, days), closed as Back online (with the fix) or GPS removed.
- **Dashboard figures (real ones):**
  - assets;
  - installed GPS / Dashcam / AI camera / weight sensor / PWAS;
  - requiring configuration;
  - Public SIMs still installed;
  - offline GPS (> 14 days);
  - GPS assets with no driver;
  - duplicate drivers;
  - waiting approvals;
  - open FMS updates;
  - SIM usage ≥ 100 % / ≥ 80 %;
  - per-department breakdown.

## Sample data

Use `../shared/sample-data.js` (`<script src="../shared/sample-data.js"></script>` → `window.BQ_SAMPLE`). It is deterministic and fictional:
- 240 assets with GPS / Dashcam / SIMs / drivers / history;
- 9 approvals (one Dashcam follows a waiting GPS), FMS tasks, an activity feed;
- SIM weeks, cancellation batches, inventory counts;
- `summary` and `byDept`.

Read the file to see the exact shape. Every screen must show a small, visible label such as **"Sample data — design exploration"**. **No real data, no invented features:**
- no live GPS positions or tracks: the system does not store vehicle positions;
- no speeds, fuel or maintenance costs;
- a map may only place **departments / projects / stores** as sites, labelled as approximate.

## Brand and colour

- **No orange theme** (decision, 3 Dec 2026). Do not use orange for surfaces, accents, buttons, highlights or warnings.
- The Bin Quraya mark ("BQ") stays small: it may use the brand red `#c62828` inside the logo only.
- Each concept picks its own accent from the list in its section (all non-orange).
- Status colours:
  - ok: green;
  - warning: a clear **yellow** (e.g. `#d4b106` or `#e5c540`), **not amber or orange**;
  - problem: red;
  - neutral: grey.
- Never rely on colour alone: add a label or icon shape.
- **Hybrid light / dark identity:** each concept must combine light and dark surfaces in its own way, not just a dark mode.

## Technical rules

- **Files:** `index.html` + `styles.css` + `app.js` in the concept folder, plus optional extra JS/CSS/SVG files in that folder. Plain HTML / CSS / vanilla JavaScript: no frameworks, no build step, no npm packages.
- **Local only:** **no network requests at all**:
  - no CDNs, no Google Fonts, no remote images;
  - fonts: local / system stacks only, e.g. `"Bahnschrift"`, `"Segoe UI Variable"`, `"Segoe UI"`, `"Cascadia Mono"`, `Consolas`, `"Fira Sans"`, `"Fira Code"`, `system-ui`;
  - the project's Fira fonts can be loaded by `@font-face` from `../../src/public/shared/fonts/fira-sans-latin-400-normal.woff2` (also 500, 600, 700) and `fira-code-latin-400/500-normal.woff2`.
- **No Three.js** (it would need a download). Use SVG, Canvas 2D and CSS 3D transforms for spatial / pseudo-3D visuals.
- **Screens are reached by hash:** `#dashboard`, `#assets`, `#workflow`. The default (no hash) shows the dashboard. Listen to `hashchange`. The in-prototype navigation changes the hash.
- **Icons:** inline SVG only, no emoji.
- **Accessibility basics:**
  - text contrast ≥ 4.5:1;
  - visible keyboard focus;
  - buttons are `<button>`, with labels on icon-only buttons;
  - a `prefers-reduced-motion` fallback (final state, no animation).
- **Sizes:** must look right at **1440 × 900** (the screenshot size) and remain usable at 1280 wide. Phone screens are only needed where the concept shows the technician form.
- **Motion:** meaningful only (state change, spatial continuity, drawing attention to what changed), 150–450 ms, no endless decorative loops. Anything "live" must be labelled as sample / static.
- **Check:** after building, run from the project root:

  ```
  node design-exploration/shared/shoot.js concept-0X
  ```

  It opens the three screens in headless Edge, reports console errors and any network request, and saves screenshots to `concept-0X/screenshots/`. Look at the PNGs (read them as images) and fix what looks wrong. Repeat until it reports OK and the screenshots look finished: no overlapping text, no empty panels, no cut-off content in the 1440 × 900 view.

## What every concept must show

1. **Main Dashboard** — the real dashboard figures above, presented in the concept's own way:
   - not a grid of identical KPI cards;
   - the per-department picture;
   - what needs attention (approvals, FMS updates, offline GPS, Public SIMs, SIM usage), with clear next actions.
2. **Asset Explorer** — finding assets (search by asset number / IMEI / ICCID, filter by department, Dashcam yes / no), and the selected asset's full picture:
   - the GPS and Dashcam with their SIMs;
   - weight sensor and PWAS;
   - department and driver (current, who set it, the previous one);
   - documents' expiry;
   - operations history (timeline with technician names);
   - devices history (from – to).
3. **A representative interactive workflow** (named in the concept section), built so it can be clicked through with sample data.

Also write `README.md` in the folder (≤ 60 lines):
- the concept idea;
- layout and navigation model;
- typography; colour and light / dark use;
- interaction and motion;
- how it would apply to the other modules (Approvals, Devices, SIMs, WASL, Administration);
- risks / trade-offs.

## Quality bar

- **Premium industrial technology**, distinctive.
- **Not** a generic admin template:
  - no grid of identical rounded KPI cards;
  - no generic gradients, glassmorphism or neon glow;
  - no decorative 3D without a job.
- Excellent typography and alignment, deliberate density.
- Real copy from this product (module names, statuses, rules), never lorem ipsum.
- The four concepts must differ in **layout structure, navigation model, typography, density, visualization technique and interaction model**, not just colours.
