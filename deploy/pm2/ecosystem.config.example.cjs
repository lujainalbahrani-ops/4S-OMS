"use strict";

// TEMPLATE ONLY - NOT DEPLOYED. Requires server administrator approval.
// A separate PM2 app for the Installations Tracking System. It must not replace,
// restart or share a process with DMS. Paths and the port are placeholders.
// The production environment file lives outside the repository (mode 600).

module.exports = {
  apps: [
    {
      name: "installations-tracking",
      cwd: "/srv/installations-tracking/current",
      script: "server.js",
      exec_mode: "fork",
      instances: 1, // in-process jobs assume a single instance
      node_args: "--max-old-space-size=512",
      max_memory_restart: "600M",
      kill_timeout: 15000, // allows the 10 s graceful shutdown to finish
      env: {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: "3100",
      },
      // Secrets (DATABASE_URL, SESSION_SECRET, ...) come from the release tool's env file, never from this file.
      time: true,
    },
  ],
};
