"use strict";
/* Per-photo overlay: a targeting ring on the dashcam, a small ring on the GPS unit, and a dotted
   signal line to the sky. Coordinates are in the 1440 x 900 login view (photo shown left-aligned, cover). */
const fs = require("node:fs");
const path = require("node:path");
// Wide (zoomed-out) photos, shown centred with "cover" in the 1440 x 900 view.
const SPOTS = { 1: { cam: [506, 260], gps: [509, 335] }, 2: { cam: [440, 419], gps: null }, 3: { cam: [487, 176], gps: [415, 169] } };
const reticle = ([x, y], r, c) => `<g stroke="${c}" fill="none" stroke-linecap="round">
  <circle cx="${x}" cy="${y}" r="${r}" stroke-opacity=".75" stroke-width="1.2"/>
  <circle cx="${x}" cy="${y}" r="${r + 9}" stroke-opacity=".3" stroke-width="1" stroke-dasharray="2 6"/>
  <path d="M${x - r - 16} ${y} H${x - r - 5} M${x + r + 5} ${y} H${x + r + 16} M${x} ${y - r - 16} V${y - r - 5} M${x} ${y + r + 5} V${y + r + 16}" stroke-width="1.2" stroke-opacity=".8"/></g>`;
for (const [n, s] of Object.entries(SPOTS)) {
  const [cx, cy] = s.cam;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
<defs><radialGradient id="g"><stop offset="0" stop-color="#9d8bff" stop-opacity=".35"/><stop offset="1" stop-color="#9d8bff" stop-opacity="0"/></radialGradient></defs>
<circle cx="${cx}" cy="${cy}" r="70" fill="url(#g)"/>
${reticle(s.cam, 30, "#c2b4ff")}
${s.gps ? reticle(s.gps, 16, "#ff9f91") : ""}
<path d="M${cx + 30} ${cy - 22} C ${cx + 180} ${cy - 150} ${cx + 360} ${cy - 160} 1440 60" fill="none" stroke="#b9a8ff" stroke-opacity=".45" stroke-width="1.2" stroke-dasharray="2 9" stroke-linecap="round"/>
<g fill="none" stroke="#c2b4ff" stroke-linecap="round" stroke-width="1.3">${[14, 24, 34].map((r, i) => `<path d="M${cx + 22 + r * 0.2} ${cy - 22 - r * 0.9} a${r} ${r} 0 0 1 ${r * 0.9} ${r * 0.9}" stroke-opacity="${0.7 - i * 0.2}"/>`).join("")}</g>
</svg>`;
  fs.writeFileSync(path.join(__dirname, `overlay-${n}.svg`), svg);
}
console.log("overlays written");
