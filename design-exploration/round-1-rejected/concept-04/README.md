# Concept D — Connected Asset Universe

Design exploration for 4S-OMS (Bin Quraya). Open `index.html` from disk; no network, no build. All data is the shared fictional sample (`../shared/sample-data.js`), labelled "Sample data — design exploration" in the top bar.

## Idea
Everything in 4S-OMS is a relationship: asset to GPS to SIM, asset to Dashcam to SIM to AI camera, asset to driver to other assets, asset to department, asset to previous devices. The UI is graph-native: you move by following connections instead of opening tables.

## Layout and navigation
- No sidebar. A floating dark **lens dock** (bottom centre) switches three views of the same graph: **Constellation** (`#dashboard`), **Explorer** (`#assets`), **Trace** (`#workflow`).
- Top bar: small BQ mark (brand red only inside the mark), a **universal search** that detects the kind of identifier (asset no., IMEI, ICCID, driver badge), groups results and offers "Trace" on every hit, and a **Modules** menu listing the real modules (violet dot = reachable here).
- **Constellation:** Canvas 2D graph, one cluster per department / project, one node per asset (size = equipment fitted). Outer glyphs: broken red ring = GPS offline, yellow notch = Public SIM, yellow dash = requires configuration, open dot = GPS asset without driver; thin violet arcs join assets sharing a driver. The dark **Signals** dock holds the real dashboard figures and the attention list; hovering an item lights the matching nodes and labels them (collision-checked) with asset no. plus the relevant value; click pins it, a second click follows the next action. Clicking a cluster zooms into it with a figures card and labels for every asset that needs something.
- **Explorer:** light result list (search by asset no. / IMEI / ICCID / badge, department filter, Dashcam any / yes / no, optional signal filter) and an **ego network** of the selected asset: ring 1 equipment, ring 2 SIMs and AI camera, ring 3 driver / department / last technician, dashed outer ring = previous devices with from – to. Edges explain themselves on hover. Every node opens the dark **inspector drawer**: asset (fleet details, document expiry, department and driver with who set it and the previous driver, operations timeline with technicians, devices history), SIM (ICCID, MSISDN, profile, provider status, usage against 10 MB / 10 GB, Public SIM rule and cancellation batch), GPS / Dashcam, AI camera, driver, department, technician, previous device.
- **Trace & resolve:** type or pick an identifier; the path SIM → device → asset → driver → department lights up step by step, starting at the matched node. If the driver is on two assets, the second asset forks below and the dock offers the real Duplicate Drivers choices: "Move the driver to <asset>" (ends the other assignment, FMS update created) or "Keep both" (stays listed). Applying it animates the graph, records "changed by <user> · FMS update created" and updates the sample state everywhere (Constellation arcs and counts, Explorer driver card). Undo is available.

## Typography
Segoe UI Variable Display for headings and figures, Segoe UI Variable Text for UI, Cascadia Mono / Consolas for every identifier (asset numbers, IMEI, ICCID, badges, dates in timelines). Small uppercase tracked labels name rings, sections and graph roles.

## Colour, light and dark
Light warm-grey canvas (#edeeec) is where the graph lives; dark slate (#1b1f24) is where you read and decide (Signals dock, inspector drawer, resolution dock, lens dock, tooltips). One accent, signal violet #6a5ae0, means "selected / traced / same driver". Status uses green, yellow #d4b106 (outlined for contrast), red and grey, always paired with a shape (dot, triangle, diamond, dash) or a graph glyph. No orange anywhere.

## Interaction and motion
Short, purposeful motion only: graph settle on first load (~0.7 s), arcs drawn after, cluster focus zoom (~0.4 s), ego network fade/scale on selection, drawer slide, path tracing (~165 ms per hop), resolution cut / fade. Canvas redraws only on change; no idle loops. `prefers-reduced-motion` shows final states immediately.

## Applying it to other modules
- **Approvals:** an approval is a proposed edge (new device on an asset); the inspector shows photos and the edge turns solid when approved. A Dashcam waiting on its GPS is a dependent edge.
- **Devices / SIM Cards:** the same ego view centred on a device or SIM (asset, SIM, history, location / store), with inventory status as the node state.
- **SIM Consumption / Cancellation Batches:** a lens on the Constellation that colours SIM glyphs by usage; a batch is a group node moving through Draft → Exported → Sent to IOT → Confirmed.
- **WASL & TGA:** a lens filtering 007- trucks, with WASL forms and operation cards as document nodes.
- **Administration:** users, technicians and departments are nodes too; the Audit Log becomes the history ring of any node.

## Risks and trade-offs
- Graphs are less scannable than tables for bulk work (export, sorting 240 rows); the list stays necessary and should get a dense table mode.
- Canvas content is not readable by screen readers; the Signals dock, cluster buttons and Explorer list carry the same facts in HTML, but a full table fallback would be needed.
- Layout is hand-tuned for 7 departments; many more clusters would need an automatic packing.
- Sample gaps shown honestly: MVPI expiry, PWAS model and chassis are not in the sample. "Previous driver" and "set by" are derived deterministically for the demo. Duplicate drivers show 5 (badges actually shared in the sample) versus the summary's 6.
- SIM figures: the dashboard uses the week-1 counts (3 / 11); per-SIM usage in the inspector is labelled as the last closed billing month, and the dashboard highlights the top SIMs by usage as a stand-in.
