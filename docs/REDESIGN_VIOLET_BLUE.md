# Redesign: Violet + Blue glass (3 Dec 2026)

Chosen style: "Option 3 · Violet + Blue" (Premium Hybrid base, no orange), with a transparent glass
sidebar, the Field Pin app icon as the logo, and full-page details.

## Rule followed

Visual only. Page content and structure are unchanged: no section, field, button, table column or
text was removed, moved or replaced. APIs, database, permissions and business logic are untouched,
except for the driver card addition below, which was a separate request.

## What changed

| File | Change |
| --- | --- |
| `src/public/shared/css/tokens.css` | Colour tokens remapped. The `--brand-red-*` names now hold violet and `--brand-orange-*` hold blue, so every existing component picks up the new colours. Warnings are gold instead of orange/amber. New glass tokens (`--glass-*`, `--hero-bg`). Fonts: Segoe UI Variable first. Dark theme updated to match. |
| `src/public/shared/css/shell.css` | Transparent frosted sidebar over a soft violet/blue background. The logo badge shows `/t/icon.svg` (Field Pin) through CSS, so the "BQ" text stays in the HTML for screen readers. Active menu item is a violet-to-blue pill. Glass top bar, user menu and bell panel. **Sidebar toggle**: the top-bar menu button collapses the sidebar to icons on desktop (the choice is remembered in this browser, `localStorage "its-sidebar"`). In a narrow window it still opens the slide-out menu. |
| `src/public/shared/js/theme.js`, `shell.js` | Apply the saved sidebar state before the page paints; toggle behaviour; menu items get a tooltip with their name (useful when only icons show). |
| `src/public/shared/css/base.css` | Glass cards, gradient primary buttons, badge/avatar/selection colours. |
| `src/public/shared/css/pages.css` | All hard-coded red/orange/amber colours replaced (sign-in panel, home banner, charts, bars, legends, checklists). Glass stat tiles, dashboard tiles, module cards, dialogs, menus, toasts. The dashboard's existing header is styled as the dark violet banner (CSS only). |
| `src/public/admin/js/dashboard.js` | Decorative icon on each dashboard tile (same tiles, same figures, same links). |
| `src/public/shared/img/favicon.svg` | Browser-tab icon is now the Field Pin icon. |

## Driver card: assigned assets (separate request, per the mockup)

The asset profile's Driver card now has an **Assigned assets** row listing every asset the driver is
currently assigned to. The current asset is marked "this asset"; each other asset number links to
that asset's profile. If there is more than one asset, a "Duplicate driver" badge shows.

- `src/services/assets.service.js`: `driverDetails.assignedAssets` (`[{ id, assetNo, current }]`).
- `src/public/admin/js/asset.js`: renders the row.
- Test: `test/integration/technicianTogether.test.js`.

## Notes

- The technician form (`/t/`) uses the same tokens, so it also turns violet/blue.
- The design exploration files (`design-exploration/`) are kept locally and are not committed.

## Round 2 (3 Dec 2026): page backgrounds, new sign-in page, Remember me

### Page background illustrations

Faint technical line drawings in the empty lower part of each page, matched to its purpose (Option C,
redrawn as mature technical line art: tractor-trailer and pickup to real proportions, GPS tracker with
harness and antenna, windscreen dashcam, ISO SIM cards, lattice mast, technician in hard hat and hi-vis).

| Pages | Scene |
| --- | --- |
| Home | Road with the fleet on a tracked route, pins, mast, technician at a parked cab (end of the page) plus line art in the welcome banner |
| Assets | Tractor-trailer, pickup, tracking pin |
| Devices (GPS tab), Offline GPS | GPS tracker with harness and antenna, signals, pickup with pin |
| Devices (Dashcam / AI camera tab) | Windscreen dashcam with mirror, tractor unit |
| SIM Cards, Cancellation Batches | SIM cards and a telecom mast |
| SIM Consumption | SIM card, signal bars, data meter |
| Operations, Approvals, FMS Updates, Technicians | Technician at a tractor cab, tablet checklist, approval flow |
| Integrations, Legacy Data, AI Lookup | GPS tracker, harness connector, settings panel |
| Dashboard, Audit | Telemetry chart, timeline, small route |
| Drivers, Employees | Pickup, steering wheel |
| WASL & TGA | Tractor-trailer and tablet |
| Users, Departments | Technician and route |

- Source: `scripts/build-backgrounds.js` (run `node scripts/build-backgrounds.js`). It writes
  `src/public/shared/img/bg/*.svg`, a still copy of each (`*-still.svg`, used when the system asks for
  reduced motion) and `src/public/shared/css/backgrounds.css` (imported by `shell.css`). Edit the script,
  not the generated files.
- The layer is fixed behind the content and fades out towards the top; it follows the collapsed sidebar.
  Each scene also has a dark-theme version (`*-dark.svg`: brighter lavender lines, deep violet fills, no glow). Home gets extra empty space at the end of the page for its scene.
- Ambient motion: route dots move slowly and pins pulse (SVG animation, no JavaScript).

### Sign-in page

Full-bleed photo of a technician fitting a dashcam in a cab-over truck at a depot (AI-generated for this
page from a text-only prompt; stored in the app as `shared/img/login/depot-technician.jpg`, 2400 px,
about 300 KB), markers on the dashcam and GPS unit (`markers.svg`), Bin Quraya logo top-left, the 4S-OMS
mark and "Every installation, tracked end to end." centred over a dark glass sign-in card, R&D credit
bottom-left. The description, feature list and footer note were removed on request. Logos:
`shared/img/brand/binquraya-dark.jpg`, `shared/img/brand/rnd.png`.

### Remember me for 30 days on this device

A checkbox on the sign-in form. Ticked, the session cookie of that browser lasts `SESSION_REMEMBER_DAYS`
(default 30, 1 to 90) instead of `SESSION_TTL_HOURS` (12); either way it is renewed while in use, every
request still checks the user is active, and Sign out ends it at once. Unticked, nothing changes.
Files: `models/access.schemas.js` (`remember`), `controllers/auth.controller.js`, `config/env.js`,
`app.js`, `public/admin/js/login.js`, `.env.example`. Test: `test/integration/access.test.js`.

### Dark / light theme button

A moon / sun button in the top bar, next to the notification bell, switches the theme in one click
(the user menu keeps its Dark theme / Light theme option; both stay in sync through the `its:theme` event
from `theme.js`). The choice is saved in this browser. Files: `shared/js/theme.js`, `shared/js/shell.js`,
`shared/css/shell.css`.

### Dark is the default theme

A browser that has never chosen a theme opens the app in dark mode (`shared/js/theme.js`). Anyone who
switches to light (top-bar sun / moon button or the user menu) keeps light in that browser. The sign-in
page is dark in both themes. The technician phone form (`/t/`) is not affected.

### First page per role (3 Dec 2026)

- **System Administrators** land on **Home** (welcome banner, System status, every module). System status is shown and checked for System Administrators only.
- **Everyone else** lands on the **Dashboard**, which now opens with the welcome ("Good afternoon, <first name>") above "Fleet installation overview". Home is not in their menu, and opening `/admin/` takes them to the Dashboard (or, without Dashboard access, to the first screen they may open). Files: `shared/js/nav-registry.js` (Home `role`), `shared/js/shell.js` (`ItsLandingPage`, Home guard), `admin/js/login.js`, `admin/js/home.js`, `admin/index.html`, `admin/dashboard.html`, `admin/js/dashboard.js`.
- The Dashboard banner sentence is now only "Approved installations only; pending submissions do not change these figures."
- Fixed: users without WASL & TGA access saw the word "null" in the Dashboard's Needs attention row.
- Browser tests: the shell marks the page with `data-app-ready` once every page script has started; the tests wait for it before clicking (this removed random failures). New test: an Operator starts on the Dashboard and never sees Home.
