# Concept C — Precision Industrial

**Idea.** 4S-OMS as a precision instrument datasheet: an engineering document you read and act on. Paper-white sheets, ink-black type, hairline rules and a strict 12-column Swiss grid. The beauty is in typography, alignment and data, not decoration. Every screen is a numbered "document" (01.2, 03.1, 04.1–04.2) with an issue date, like a controlled spec.

Open `index.html` from disk. Routes: `#dashboard` (default), `#assets`, `#workflow`. All data is `../shared/sample-data.js` (fictional); every screen carries a "Sample data — design exploration" tag.

## Layout and navigation
- **Ink header band**: small BQ mark (brand red only inside the mark), then a numbered **section index** `01 Overview · 02 Operations · 03 Fleet & Inventory · 04 SIM Management · 05 Trucks · 06 Tools · 07 Administration`.
- Hover or click a section to open the **mega-index**: one sheet listing all 7 sections and 26 real modules as a numbered table of contents (02.1 Approvals, 03.4 Offline GPS…), with live sample counts. The hovered section gets a cobalt rule. Esc closes it.
- **Document path** under the band: `4S-OMS / 02 OPERATIONS / APPROVALS`, plus document number and revision date.
- Pages are composed like report spreads: a document head (title, lede, key/value block), then lettered sections (A, B, C…) that start with a heavy 2 px rule.

**01.2 Operations ledger.** A headline row of large numerals separated by vertical hairlines, each with a thin share bar. Below it: (A) a department × measure matrix with micro-bars and unit-square dot plots, where a row opens that department's assets; (B) an inverse **Attention register** with numbered entries, each giving an owner module and a next action (some link to filtered assets or the SIM lifecycle); (C) a strip plot of installed SIMs' usage % with 80 % and 100 % reference lines and medians, which you can hover to read a SIM; (D) device stock and locations; (E) the operations log.

**03.1 Asset register.** A dense sortable table with a sticky header and its own scroll area. Search by asset number, IMEI or ICCID (matches are highlighted), filter by department, Dashcam yes/no and flag. Clicking a row turns it ink-black and unfolds an **inverse spec sheet** inline: fleet details and document expiry; GPS + SIM and Dashcam + SIM + AI camera side by side; sensors; department and driver (current, who set it, previous); operations history as a ruled timeline with technicians; devices history as from–to range bars.

**04 SIM lifecycle.** A process rail (A → B → C) over three working areas: (A) the week 1 file of billing month 28 Nov – 27 Dec on a month ruler, with ≥ 100 % / 80–99 % / 0 % installed tabs and an explanation of each; (B) Public SIMs still installed, with a sample "Replace" action that moves the SIM to C; (C) removed Public SIMs → **Create batch CB-2026-015** (Draft) → **Export for IOT** (contents freeze) → **Mark sent to IOT** (date) → **Confirm cancellation** (date and optional IOT reference). A horizontal **step ledger** records the user and time of each step, and the batch register shows the new batch next to CB-2026-012…014.

## Typography
Fira Sans (400–700) and Fira Code (400/500), loaded locally from `src/public/shared/fonts`. Very large numerals (50 px) for key figures. Uppercase micro-labels (10–10.5 px, +0.09 em) for every label. Tabular numerals everywhere. Monospace for every identifier (IMEI, ICCID, MSISDN, TX-…, FMS-…, CB-…) and for dates (ISO).

## Colour, light and dark
Light-dominant: paper `#f5f5f2`, white sheets, ink `#0c0e12`. Dark is used only with meaning: the header band, and **inverse panels** for things that need focus or action (the Attention register, the open spec sheet, the batch and its step ledger). One accent, cobalt `#2340d8` (a lighter `#8fa0ff` on ink), for links, selection, focus, the primary action and medians. Status is shown as small squares **with a label**: green ok, yellow `#d4b106` warning, red problem, grey or outline for neutral. No orange or amber, no shadows, radius 0–1 px.

## Interaction and motion
Motion is quiet and precise, 150–460 ms: numbers roll like an odometer when they change, the register row expands with a height and opacity transition, the step ledger's progress rule advances and the new step flashes once, and a replaced SIM leaves list B and is highlighted in C. Keyboard: arrows move through register rows, Enter/Space expands, Esc closes the index, and focus is always visible. `prefers-reduced-motion` shows the final state with no animation.

## Applying it to other modules
- **Approvals**: a ledger of waiting operations; selecting one opens an inverse sheet with the photos, the device picked and the GPS-before-Dashcam dependency, and Approve/Reject lives in the sheet's step ledger (Waiting → Approved / Returned / Reversed).
- **Devices / SIM Cards**: the same register with status columns (Available stock · Reserved · Installed · Maintenance · Defective · Retired) and location; the spec sheet shows the device's assets from–to.
- **WASL & TGA**: per-truck datasheets (WASL form, operation card expiry, WASL driver), using the same document-expiry rows.
- **Administration**: plain ruled tables (users, roles, technicians, departments) and the Audit log as a ruled timeline.

## Risks / trade-offs
- The density and small micro-labels suit desk users on 1280–1440 px screens. They need care for accessibility and would need a separate phone layout (the technician form is out of scope here).
- Inverse panels must stay rare, or they lose their meaning.
- Usage on the asset is the last closed billing month. The week 1 lists show different numbers, labelled by period, and the real UI must keep the periods this explicit.
- Some sample-derived fields are synthesised deterministically from the sample: who set the department or driver, the previous driver, configuration and weight-sensor dates, and the week 1 percentages. MVPI and chassis are not in the sample data and are shown as such.
