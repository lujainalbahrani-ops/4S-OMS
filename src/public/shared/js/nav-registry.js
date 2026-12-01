/* Navigation registry for the admin shell (plain browser script).
   Each entry names the permission that gates it; the sidebar shows only what
   the signed-in user may open. The server enforces permissions; the sidebar
   only mirrors them. Entries with `available: false` are placeholders for
   modules planned in later sprints (Data Model v0.3, section 9). */
(function (global) {
  "use strict";

  global.ItsNavRegistry = [
    {
      heading: "Overview",
      items: [
        { id: "home", label: "Home", href: "/admin/", available: true },
        { id: "dashboard", label: "Dashboard", permission: "dashboard.view", sprint: 6 },
      ],
    },
    {
      heading: "Operations",
      items: [
        { id: "approvals", label: "Approvals", permission: "operations.approve", sprint: 4 },
        { id: "fms", label: "FMS Updates", permission: "fms.confirm", sprint: 4 },
        { id: "operations", label: "Operations", permission: "operations.view", sprint: 4 },
      ],
    },
    {
      heading: "Fleet & Inventory",
      items: [
        { id: "assets", label: "Assets", permission: "assets.view", sprint: 1 },
        { id: "devices", label: "Devices", permission: "inventory.view", sprint: 2 },
        { id: "sims", label: "SIM Cards", permission: "inventory.view", sprint: 2 },
      ],
    },
    {
      heading: "SIM Management",
      items: [
        { id: "consumption", label: "SIM Consumption", permission: "consumption.import", sprint: 5 },
        { id: "cancellation", label: "Cancellation Batches", permission: "cancellation.manage", sprint: 5 },
      ],
    },
    {
      heading: "Administration",
      items: [
        { id: "users", label: "Users & Roles", href: "/admin/users.html", permission: "users.manage", available: true },
        { id: "technicians", label: "Technician List", href: "/admin/technicians.html", permission: "technicians.manage", available: true },
        { id: "audit", label: "Audit Log", href: "/admin/audit.html", permission: "audit.view", available: true },
        { id: "employees", label: "Employees", permission: "employees.view", sprint: 1 },
        { id: "integrations", label: "Google Sheets Sync", permission: "integrations.manage", sprint: 1 },
      ],
    },
  ];
})(window);
