# 4S-OMS User Manual: five design directions

Each concept has a real sample: a cover and the same how-to page, "Update a device's status". That page is built on a masked screenshot of the live system. The pages are A4 and print-ready.

- `<n>-<name>/sample.html` is the editable source.
- `page-1.png` and `page-2.png` are the renders.
- `concepts-board.png` shows all five side by side; its source is `board.html`.

To re-render one concept:
`node user-manual/tools/render-pages.js user-manual/concepts/<dir>/sample.html user-manual/concepts/<dir> --prefix page`

| | 1 Technical Atlas | 2 Hi-Vis Field Guide | 3 Engineering Drawing | 4 Night Shift Editorial | 5 Telemetry (dark) |
|---|---|---|---|---|---|
| **Idea** | The system as a map sheet. Modules are places, and a red route traces an operation from the technician's phone to the FMS. | A field guide made from safety-vest materials, built to be read quickly on the depot floor. | A general-arrangement drawing set. Every page is a numbered sheet with a title block. | A premium company quarterly about the fleet, its people and its machines. | A dashcam or telematics feed seen from a control room at night. |
| **Palette** | Paper #f5f7f3, ink #18241f, contour sage #a9bcae, route red #d4202a, water blue #3a7aa3 | Fluoro #d6f21a, black #0d0f0c, reflective silver, alert red | Paper #fbfbfa, ink #111, drafting red #d0202b, grid hairlines | White, near-black #15131a, Bin Quraya red #d31f27, dusk violet #3a2a6e | Graphite #0e1014, white, REC red #ff3b3f, signal violet #7c8cff and blue #58a6ff |
| **Type** | Source Serif 4 (italic place names) + Source Sans 3 | Barlow Condensed (heavy) + Barlow | IBM Plex Sans Condensed + Plex Sans + Plex Mono | Fraunces (display serif) + Inter | Chakra Petch + Inter + JetBrains Mono |
| **Layout** | Map frame with A–H / 1–11 border ticks; steps carry grid references | Black header with a hazard stripe; coloured thumb tabs on the right edge for each section | Zoned drawing border; title block at bottom right; Step / Action / Result tables | 12-column magazine grid: headline, standfirst, figure, two-column text and a pull quote | Dark pages; screenshots framed as feeds; steps laid out as a procedure log |
| **Background** | Procedurally drawn contour lines and a river | Fluoro field with reflective stripes; grayscale depot photo | 5 mm drafting grid | Full-bleed depot photo at dusk on the cover; white pages inside | Scan-lined photo feed with OSD overlays; waveform |
| **Graphic elements** | Map pins, dashed zones, legend, route lines | Fluoro highlight boxes, black step blocks, pill chips | Balloons with leader lines, parts list, schematic truck elevation | Red rings and numbers, drop cap, pull quote | Viewfinder brackets, labelled "lock" boxes, REC and LIVE lights |
| **Screenshots** | Inset with a lettered grid; red pins and dashed zones | Heavy black device frame; fluoro outlines | Thin drawing frame, labelled "View A"; red boxes with balloons | Clean figure with a caption line | Dark-theme captures inside feed brackets |

All screenshots come from the live system. Before capture, personal data (names, ID numbers, mobiles, plates, IMEIs, ICCIDs and photos) was blurred in the browser, and an automatic check refused to save any image where it found unblurred data.
