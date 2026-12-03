# File storage (database)

Decision 3 Dec 2026: every file the app keeps is stored in PostgreSQL, so nothing depends on the
server's disk (needed for hosting such as Replit, where the disk is wiped on restart or republish).
No Object Storage, S3 or other file service is used. Logos, icons, fonts, CSS and JavaScript stay in
the repository (`src/public`).

## What is stored

| File | Saved when | Recorded in (foreign key to `stored_files`) |
|---|---|---|
| Technician photos | the technician form is submitted | `attachments.storage_key` (also keeps the original file name) |
| Offline-report proof pictures | an offline case is closed with a picture | `offline_gps_cases.proof_storage_key` |
| WASL template | the template is uploaded (earlier versions are kept as history) | `wasl_templates.storage_key` (+ file name) |
| Iqama pictures | a WASL driver is saved; a replaced picture is deleted with the change | `wasl_drivers.iqama_storage_key` |
| Exported WASL forms | a WASL form is exported | `wasl_forms.storage_key` (+ file name) |

The Istimara picture is used for one export only and is deleted right after (it is inside the exported form).
Imported Excel files (devices, SIMs, consumption, offline report, lookups, legacy workbook) are read in
memory and never stored.

## How it works

- Table `stored_files` (migration `022_stored_files.sql`): storage key, type, size, SHA-256 and the bytes
  (`bytea`, not Base64; stored out of line by PostgreSQL). The key format is `<category>/YYYY/MM/<uuid>.<ext>`.
- Migration `023_stored_files_links.sql`: every column above is a foreign key to `stored_files`
  (`ON DELETE RESTRICT`), so a file still in use can never be deleted and no record can point to a file
  that does not exist. The file names stay in the owning records, next to their business data.
- Uploads (`src/middleware/uploads.js`) stream to `UPLOADS_ROOT/tmp` while they are size-limited, hashed and
  checked by their content (JPEG / PNG / WebP signatures, whatever the name says); then they are saved in
  the database and the temp file is removed. If anything fails, every file of the request is removed again.
  The temp folder only keeps memory use low during an upload; nothing stays there.
- `src/services/files.service.js` saves, reads, deletes and sends files. Files are only served through
  signed-in routes with the screen's permission (photos: `operations.view`, proof pictures: `offline.view`,
  WASL files: `wasl.manage`), looked up through their own record (a photo only through its own operation),
  never as public static files.
- Lists, searches, dashboards and record details never read `stored_files`: they show the name, type and size
  from the owning record. The bytes are read only when a file is opened or downloaded (one file at a time,
  at most `UPLOAD_MAX_FILE_MB` in memory).
- Size limits are unchanged: `UPLOAD_MAX_FILE_MB` (default 10 MB) and `UPLOAD_MAX_FILES_PER_REQUEST`.

## Checking the files

`npm run files:check` prints counts only: stored files and their size, files no record uses, records whose
file is missing, and files whose bytes do not match their SHA-256. `npm run files:check -- --delete-orphans`
deletes files no record uses that are older than one hour (newer ones may belong to an upload in progress).

## Files written to disk before migration 022

`npm run files:to-db` copies every recorded file that is still on disk (`UPLOADS_ROOT`) into the database
and verifies each one by SHA-256 (the disk copy, the stored checksum and the bytes in the database must
match). Files already copied are skipped and verified again, so it can be run again safely; it prints counts
only and deletes nothing. At the end it validates the foreign keys of migration 023 when no file is missing.

Before removing the old folders under `storage/uploads` (except `tmp`):
1. `npm run files:to-db` reports no mismatch and nothing "not found anywhere";
2. `npm run files:check` reports no missing file and no checksum mismatch;
3. a database backup was taken and restored somewhere as a test (see below).

## Backup and restore

The database holds everything, including the files, so one PostgreSQL backup is complete:

```
pg_dump --format=custom --file=4s-oms.dump "<DATABASE_URL>"
pg_restore --no-owner --clean --if-exists --dbname="<DATABASE_URL of the target>" 4s-oms.dump
```

Run these from a trusted computer and keep the backup file private (it holds employee data and pictures);
never commit it. After a restore, `npm run files:check` against the restored database confirms every file
matches its checksum. The automated test `test/integration/fileStorage.test.js` does exactly this with
`pg_dump` / `pg_restore` and compares every file byte for byte.
