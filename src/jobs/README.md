# src/jobs

In-process background jobs (asset sync, cleanup, health). Each job will persist its last/next run in PostgreSQL so restarts do not lose or duplicate runs (Technical Architecture v0.2 section 3). No jobs exist in Sprint 0.
