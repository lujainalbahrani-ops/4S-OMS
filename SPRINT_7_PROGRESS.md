# Sprint 7 — Progress

Sprint 7 = **WASL & TGA** (CR-9; the mockup's "Trucks Management", renamed on 3 Dec 2026) and the new system name **4S-OMS : Operations & Maintenance System**. Migration `018_wasl.sql`.

| Part | Status |
|---|---|
| System renamed to **4S-OMS : Operations & Maintenance System**; module **WASL & TGA** | ✅ 3 Dec 2026 |
| WASL & TGA: the mockup's six tabs, Create WASL form (preview + export into the vendor template), forms log with status history, WASL drivers, WASL template | ✅ Built and tested 3 Dec 2026 (local) |

## Names (decision 3 Dec 2026)

- **System name:** **4S-OMS : Operations & Maintenance System**. It appears in the sidebar ("4S-OMS" over "Operations & Maintenance System"), every page title ("… · 4S-OMS"), the home page, the technician form, the operations report and the README. The repository and the code name are unchanged.
- **Module name:** **WASL & TGA** (was "Trucks Management"), in the menu under *Trucks*.
- **Who can use it:** `wasl.manage`, a new permission. Only the System Administrator has it by default; it is hidden from Operators (CR-9) and can be granted later.

## WASL & TGA — as the mockup

Trucks are assets numbered **007-** with a GPS installed.

| Tab | What it shows |
|---|---|
| **New GPS installations** | Approved GPS *New installation* / *Device replacement* on a 007- truck. A truck leaves the list once its WASL form is exported (it is then in the WASL forms log). Door No. · Model · Operation (by technician) · Approved · Operation card · **Create WASL form** |
| **Operation cards expiring** | Within 30 days and already expired. Trucks 20 years or older (by M.Year) do not need one and are not listed. Operation card · Registration · MVPI |
| **All trucks** | Search door number, model or plate · Operation card · Last WASL form (status + number) |
| **WASL forms log** | Every exported form: Form (WF-0001…) · Truck · Driver · Exported (by) · Status · Latest remark · **⤓** download again · **Update status** |
| **WASL drivers** | Name · ID number (masked) · Date of birth · Mobile · Iqama picture · Edit / Remove · **Template** · **Import drivers** (Excel + Iqama pictures named with the ID number) · **+ Add driver** |
| **WASL template** | The template in use, its customer details (locked, read from the file) and the list of cells the export fills · Download current template · Replace template |

**Create WASL form** works as in the mockup:
1. **The preview** shows the form as it will be filled:
   - the title with today's date;
   - the customer block (locked, from the template);
   - vehicle details:
     - Vehicle Sequence Number = BQ FLEET Serial Registration No.;
     - Plate;
     - Door Number = Asset No., which is also the sheet name;
     - IMEI of the active GPS;
     - Registration Type = BQ FLEET "Use", as it is;
     - Wasl Activity always empty;
   - the driver chosen from the WASL drivers list (ID number, date of birth, mobile);
   - the **Istimara** picture, uploaded for this form only;
   - the driver's **Iqama** picture, added automatically.

   "Before exporting: …" lists what is missing; **Export** is enabled only when everything is ready.
2. **Export** copies the vendor template and fills **only**:
   - B1, the date inside the rich-text title ("Date: Month/DD/YYYY");
   - the sheet name;
   - C15, C16, C20, C21, C22;
   - C25–C28;
   - the Istimara picture fitted in B30:B39 and the Iqama in C30:C39.

   Layout, styles and the vendor logo are not changed. The rest stays empty (C23, truck & trailer picture, C.R copy).
3. **The file** is downloaded as **"WASL Form - <door no> - <YYYY-MM-DD>.xlsx"**. It is added to the log as **WF-0001…** with status **Exported**, kept privately, and can be downloaded again.
4. **Status:** Exported → Sent to IOT → Integration completed → **OC Printed**, which completes the process. Remarks can be added with each change. The full history (status, remarks, user, time) is kept.

**WASL drivers** — the mockup's checks:
- name of at least 3 characters;
- ID number of 10 digits starting with 1 or 2, unique;
- date of birth in the past;
- mobile optional, 05XXXXXXXX;
- **Iqama picture required**.

**Import drivers:** uses the WASL DRIVERS TEMPLATE (Driver Name · Driver ID Number · Date of Birth DD/MM/YYYY · Mobile Number). Pictures are matched by the ID number in the file name. The result per row is Added / Updated · Iqama picture attached / no picture found (name it 2XXXXXXXXX.jpg), or why the row was rejected.

**Pictures:** they are turned into JPEG in the browser, as in the mockup, before upload.

**Dashboard** (WASL & TGA users only):
- **New WASL forms to create**;
- **Operation cards · 007- trucks** (total · valid · expiring ≤ 30 days · expired).

**Asset profile:** an old 007- truck shows its operation card as **Not required (20+ years)**.

**Personal data:** the WASL drivers' ID numbers, dates of birth and Iqama pictures are kept privately.
- Lists show the ID number masked (••••••1234).
- The audit log keeps only the name and the last 4 digits.

**What is not taken from the mockup:**
- the *Use sample* buttons and sample drivers / pictures. They made fake documents, which must never go into a real form.
- *Use default* (template). The vendor file holds the customer's contact details and stays out of git, so the template is uploaded once on the **WASL template** tab. The cleaned vendor file is in `mockups/templates/WASL Form.xlsx` on this computer.

## Before the first real WASL form
1. **WASL template:** open the tab and upload the vendor's **WASL Form.xlsx**. The file is checked: Customer Name B6, Vehicle Sequence B15, IMEI B21, Driver Name B25, Istimara B30, Driver ID C30, and a picture layer for the logo.
2. **WASL drivers:** add or import them, with their Iqama pictures.

## Tests (3 Dec 2026)

| Check | Result |
|---|---|
| `npm run lint` | ✅ clean |
| `npm test` | ✅ **163 passed, 0 failed**, 1 skipped by design. 5 new tests: trucks, new installations, operation cards (exempt, expiring, expired); template check and customer details; WASL drivers (checks, Iqama required, masked ID, import); Create WASL form (every filled cell, date in the title, sheet name, 3 pictures with the logo kept, Istimara not kept on its own, status history with remarks, form kept after removing the driver, no full ID number in the audit log); dashboard tiles for WASL users only |
| `npm run test:e2e` (Edge) | ✅ **15 passed** (WASL & TGA tabs, driver check, the 4S-OMS name) |
| Browser (fictional data and a fictional template) | New GPS installations → Create WASL form → preview → driver + Istimara → Export → file downloaded, "Exported … added to the WASL forms log as WF-0001" → log → status dialog. The exported file was checked: every cell, the sheet name, the title date and the picture positions |