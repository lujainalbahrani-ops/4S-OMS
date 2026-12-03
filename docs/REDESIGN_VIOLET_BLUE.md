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
