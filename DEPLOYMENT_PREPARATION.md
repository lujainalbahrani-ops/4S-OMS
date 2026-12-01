# Deployment Preparation (future — not executed)

> **Nothing in this document has been done.** There is no deployment, no server access, no DNS/TLS change and no PM2 or nginx change. Every step below needs **explicit approval from the server administrator** first, and then from you. The templates in `deploy/` are examples with placeholder values.

## 1. Target architecture

```
Browser (admin desktop / technician phone)
        │ HTTPS 443  (new subdomain, own certificate)
        ▼
nginx — NEW site file, separate from fleet.bqs-fleet.com
        │ http://127.0.0.1:<approved port, e.g. 3100>
        ▼
PM2 app "installations-tracking" (Node.js, single instance, own process)
        │                               │
        ▼                               ▼
PostgreSQL — NEW database           Private uploads root outside releases
(e.g. its_prod), own roles          (e.g. /srv/installations-tracking/shared/uploads)
```

It shares nothing with DMS except, if the administrator approves, the physical host and the PostgreSQL cluster. It needs its own database, roles, PM2 process, nginx site, certificate, uploads root, backups and release tool (Technical Architecture v0.2 §1, §3; DMS audit §7.3).

## 2. Decisions needed from the server administrator

| Item | Why |
|---|---|
| Approval to host on the existing DMS server, or a separate server | The DMS host is 4 vCPU / 7.8 GiB with past disk pressure (audit §4.1, §7.4) |
| Subdomain, DNS record and certificate | New nginx site and certbot certificate |
| Free local port (not 3000, 3002, 3018, 5001, 33000, 33010) | Avoid clashes with DMS and the other apps |
| PostgreSQL database and roles on the cluster | Separate `its_prod` with an owner role and a least-privilege app role |
| Node.js version | Node 20 is end-of-life since 30 Apr 2026. Recommend Node 24 LTS (the code supports 20+) |
| Which PM2 daemon runs the app | DMS runs under root's PM2; a dedicated service user is preferable |
| Backup location, retention and off-server copy | Not identified for DMS (audit §3.6) |
| Disk quota for photo storage | Photos accumulate with no fixed count limit |

## 3. Server prerequisites (when approved)

- Ubuntu 24.04 LTS, nginx 1.24+, certbot, PM2, Node.js (approved version), PostgreSQL 16 client tools.
- A dedicated OS user (e.g. `its`) owning `/srv/installations-tracking/` with:
  - `releases/<commit>/`: immutable checkouts; `current` → symlink to the active release
  - `shared/uploads/`: private uploads (mode 700), outside the release folders
  - `shared/env/production.env`: environment file (mode 600), never in Git
- PostgreSQL roles following the DMS pattern: `its_ddl_owner` (NOLOGIN, owns the schema, used only for migrations) and `its_app` (LOGIN, DML only). Pool size ≤ 10 (audit §7.4).

## 4. Configuration templates

- nginx: [deploy/nginx/installations-tracking.conf.example](deploy/nginx/installations-tracking.conf.example). HTTP→HTTPS redirect, proxy to 127.0.0.1, 25 MB body limit, request buffering off for streamed uploads, no static serving of uploads.
- PM2: [deploy/pm2/ecosystem.config.example.cjs](deploy/pm2/ecosystem.config.example.cjs). One fork-mode instance bound to 127.0.0.1, memory restart limit, 15 s kill timeout for graceful shutdown. Secrets come from the env file.

Production environment (values chosen at deployment time, not here):

| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` |
| `HOST` / `PORT` | `127.0.0.1` / approved port |
| `TRUST_PROXY` | `true` (behind nginx) |
| `COOKIE_SECURE` | `true` (required; startup fails otherwise) |
| `SESSION_SECRET` | ≥ 32 random characters (startup fails otherwise) |
| `DATABASE_URL` | `its_app` role on `its_prod` (DMS names are refused) |
| `UPLOADS_ROOT` | `/srv/installations-tracking/shared/uploads` |
| `TECHNICIAN_SUBMISSION_ENABLED` | `false` until the technician access mechanism is approved |

## 5. Release procedure (to build later, modelled on `bqs-release`)

A dedicated release script for this app only. **Never** use or modify `/usr/local/sbin/bqs-release`.

1. Accept only an exact commit that is on GitHub `main` with green CI.
2. Check free disk space, then `pg_dump -Fc` the app database and verify the dump (`pg_restore --list`, SHA-256).
3. Check out the commit into `releases/<commit>`, run `npm ci --omit=dev`.
4. Run pending migrations as `its_ddl_owner` (`lock_timeout=10s`). The runner refuses edited migrations.
5. Switch the `current` symlink and `pm2 reload installations-tracking` (this app only).
6. Check `GET /api/health/live` and `GET /api/health/ready` through nginx. Roll back automatically on failure.
7. Record a deployment ID, commit, migration list and result. Support `rollback <id>`.

## 6. Security considerations

- HSTS and a strict CSP are already on in production mode (no inline scripts).
- The technician no-login surface stays disabled until an access mechanism is approved (revocable QR/link token, site network, …). Keep rate limits and minimal responses (Architecture §6).
- Upload files are private, type-checked by content and served only through authorised routes. Consider antivirus scanning (not present in DMS).
- Personal employee data (ID/Iqama, mobile) must be access-restricted and kept out of logs. The logger redacts secrets but not personal fields, so services must not log them.
- Daily database **and uploads** backups with an off-server copy and a tested restore.
- Log rotation for PM2 logs (`pm2-logrotate`) or journald limits.
- Login: rate limit and same-origin check are in place; decide on password policy, lockout and MFA before go-live.

## 7. Pre-deployment checklist

- [ ] Server administrator approval in writing (host, port, subdomain, database, backups)
- [ ] Technician access mechanism approved
- [ ] Node.js version agreed
- [ ] GitHub repository created, CI green on `main`
- [ ] Release script written and rehearsed on a non-production machine
- [ ] Backup and restore rehearsed
- [ ] Data migration rehearsed with reconciliation reports
- [ ] UAT sign-off
