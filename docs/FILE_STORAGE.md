# File storage (database)

Decision 3 Dec 2026: every file the app keeps is stored in PostgreSQL, so nothing depends on the
server's disk (needed for hosting such as Replit, where the disk is wiped on restart or republish).

## What is stored

| File | Saved when | Recorded in |
|---|---|---|
| Technician photos | the technician form is submitted | `attachments.storage_key` |
| Offline-report proof pictures | an offline case is closed with a picture | `offline_gps_cases.proof_storage_key` |
| WASL template | the template is uploaded | `wasl_templates.storage_key` |
| Iqama pictures | a WASL driver is saved | `wasl_drivers.iqama_storage_key` |
| Exported WASL forms | a WASL form is exported | `wasl_forms.storage_key` |

The Istimara picture is used for one export only and is deleted right after (it is inside the exported form).
Imported Excel files (devices, SIMs, consumption, offline report, lookups, legacy workbook) are read in
memory and never stored.

## How it works

- Table `stored_files` (migration `022_stored_files.sql`): storage key, type, size, SHA-256 and the bytes.
  The key format is unchanged: `<category>/YYYY/MM/<uuid>.<ext>`.
- Uploads (`src/middleware/uploads.js`) still stream to `UPLOADS_ROOT/tmp` while they are size-limited,
  hashed and checked by their content (JPEG / PNG / WebP only); then they are saved in the database and
  the temp file is removed. If anything fails, every file of the request is removed again.
- `src/services/files.service.js` saves, reads, deletes and sends files. Files are only served through
  signed-in routes (photos, proof pictures, Iqama pictures, WASL files), never as public static files.
- Size limits are unchanged: `UPLOAD_MAX_FILE_MB` (default 10 MB) and `UPLOAD_MAX_FILES_PER_REQUEST`.
- Database backups now include the files.

## Files written to disk before this change

`npm run files:to-db` copies every recorded file that is still on disk (`UPLOADS_ROOT`) into the
database. It skips files already copied, so it can be run again, prints counts only, and deletes
nothing. After checking the app, the old folders under `storage/uploads` (except `tmp`) can be removed.