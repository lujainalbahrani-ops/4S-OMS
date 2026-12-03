/* Navigation registry for the admin shell (plain browser script).
   Each entry names the permission that gates it; the sidebar and the home page
   show only what the signed-in user may open. The server enforces
   permissions; the screens only mirror them. Entries without `available` are
   modules planned for a later sprint (Data Model v0.3, section 9). */
(function (global) {
  "use strict";

  global.ItsNavRegistry = [
    {
      heading: "Overview",
      items: [
        // Home (system status, every module) is for System Administrators only; everyone else starts on the Dashboard.
        { id: "home", label: "Home", icon: "house", href: "/admin/", available: true, role: "system_administrator" },
        { id: "dashboard", label: "Dashboard", icon: "layout-dashboard", href: "/admin/dashboard.html", permission: "dashboard.view", available: true, desc: "Fleet-wide figures, warnings and charts per department." },
      ],
    },
    {
      heading: "Operations",
      items: [
        { id: "approvals", label: "Approvals", icon: "clipboard-check", href: "/admin/approvals.html", permission: "operations.approve", available: true, desc: "Review technician submissions and apply them." },
        { id: "fms", label: "FMS Updates", icon: "refresh-cw", href: "/admin/fms.html", permission: "fms.confirm", available: true, desc: "Changes to enter in the FMS, confirmed with your name." },
        { id: "drivers", label: "Duplicate Drivers", icon: "users", href: "/admin/drivers.html", permission: "assets.view", available: true, desc: "Drivers on more than one asset, and GPS assets with no driver." },
        { id: "operations", label: "Operations", icon: "history", href: "/admin/operations.html", permission: "operations.view", available: true, desc: "Every operation, with technician reports." },
      ],
    },
    {
      heading: "Fleet & Inventory",
      items: [
        { id: "assets", label: "Assets", icon: "truck", href: "/admin/assets.html", permission: "assets.view", available: true, desc: "BQ FLEET assets, departments, drivers and document expiry." },
        { id: "devices", label: "Devices", icon: "cpu", href: "/admin/devices.html", permission: "inventory.view", available: true, desc: "GPS, Dashcam, AI camera and PWAS inventory." },
        { id: "sims", label: "SIM Cards", icon: "card-sim", href: "/admin/sims.html", permission: "inventory.view", available: true, desc: "GPS and Dashcam SIM inventory and status." },
        { id: "offline", label: "Offline GPS", icon: "satellite-dish", href: "/admin/offline.html", permission: "inventory.view", available: true, desc: "Offline GPS devices and how they were fixed." },
      ],
    },
    {
      heading: "SIM Management",
      items: [
        { id: "consumption", label: "SIM Consumption", icon: "gauge", href: "/admin/consumption.html", permission: "inventory.view", available: true, desc: "Weekly usage imports, analysis and warnings." },
        { id: "cancellation", label: "Cancellation Batches", icon: "ban", href: "/admin/cancellation.html", permission: "inventory.view", available: true, desc: "Public SIMs sent to IOT for cancellation." },
      ],
    },
    {
      heading: "Trucks",
      items: [
        { id: "wasl", label: "WASL & TGA", icon: "file-check", href: "/admin/wasl.html", permission: "wasl.manage", available: true, desc: "007- trucks: WASL forms in the vendor's format, operation cards and WASL drivers." },
      ],
    },
    {
      heading: "Tools",
      items: [
        { id: "lookup", label: "AI Lookup", icon: "search", href: "/admin/lookup.html", permission: "lookup.run", available: true, desc: "Compare a Department or Driver file with the system and confirm the differences." },
      ],
    },
    {
      heading: "Administration",
      items: [
        { id: "users", label: "Users & Roles", icon: "shield-check", href: "/admin/users.html", permission: "users.manage", available: true, desc: "Who can sign in and what each user type may do." },
        { id: "technicians", label: "Technician List", icon: "hard-hat", href: "/admin/technicians.html", permission: "technicians.manage", available: true, desc: "Names offered in the technician form." },
        { id: "audit", label: "Audit Log", icon: "scroll-text", href: "/admin/audit.html", permission: "audit.view", available: true, desc: "Every change and sign-in, permanently recorded." },
        { id: "employees", label: "Employees", icon: "id-card", href: "/admin/employees.html", permission: "employees.view", available: true, desc: "BQ EMP employees, imported from the Excel file." },
        { id: "departments", label: "Departments", icon: "building-2", href: "/admin/departments.html", permission: "settings.manage", available: true, desc: "The Department / Project list used for assets." },
        { id: "integrations", label: "Google Sheets Sync", icon: "database", href: "/admin/integrations.html", permission: "integrations.manage", available: true, desc: "Connect Google and sync BQ FLEET." },
        { id: "legacy", label: "Legacy Data", icon: "layers", href: "/admin/legacy.html", permission: "legacy.import", available: true, desc: "Bring the history kept in the old Installations Tracking workbook into 4S-OMS." },
      ],
    },
  ];
})(window);
