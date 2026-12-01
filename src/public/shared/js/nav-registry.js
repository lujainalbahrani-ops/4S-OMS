/* Navigation registry for the admin shell (plain browser script).
   Each entry names the permission that will gate it. The server enforces
   permissions; the sidebar only mirrors them. Entries with `available: false`
   are placeholders for modules planned in later sprints (Implementation
   Blueprint v0.1, section 11). */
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
        { id: "operations", label: "Operations", permission: "operations.view", sprint: 4 },
      ],
    },
    {
      heading: "Inventory",
      items: [
        { id: "assets", label: "Assets", permission: "assets.view", sprint: 1 },
        { id: "devices", label: "GPS & Dashcam Devices", permission: "inventory.view", sprint: 2 },
        { id: "sims", label: "SIM Cards", permission: "inventory.view", sprint: 2 },
      ],
    },
    {
      heading: "SIM Management",
      items: [
        { id: "consumption", label: "Consumption Imports", permission: "consumption.import", sprint: 5 },
        { id: "cancellation", label: "Cancellation Batches", permission: "cancellation.manage", sprint: 5 },
      ],
    },
    {
      heading: "Administration",
      items: [
        { id: "employees", label: "Employees", permission: "employees.view", sprint: 1 },
        { id: "technicians", label: "Technician List", permission: "technicians.manage", sprint: 1 },
        { id: "users", label: "Users & Roles", permission: "users.manage", sprint: 1 },
        { id: "integrations", label: "Google Sheets Sync", permission: "integrations.manage", sprint: 1 },
        { id: "audit", label: "Audit Log", permission: "audit.view", sprint: 1 },
      ],
    },
  ];
})(window);
