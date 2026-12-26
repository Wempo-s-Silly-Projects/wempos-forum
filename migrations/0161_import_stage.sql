-- 0161: old-forum backups through the owner page (2026-12-26).
-- The owner's browser runs the reader on the backup file (the raw dump
-- never leaves their computer) and uploads the converted bundle here in
-- gzip-compressed pieces. The every-minute cron drains them through the
-- same budgeted writer as Discord (api/import/jobs-staged.ts), and deletes
-- each piece once it's written.
--
--   kind 'records'  gzip of JSONL lines {"t":"member"|"place"|"post"|"missing","v":<bundle record>}
--                   seq 1 .. 999,999,999, drained in seq order
--   kind 'image'    gzip of one framed picture: a JSON header line, "\n",
--                   then the raw bytes (api/import/forums/upload-format.ts)
--                   seq 1,000,000,000 + n, read when a post needs picture n
--
-- D1 counts written rows, not bytes, so pieces are big (up to 1.9 MB, D1's
-- value limit is 2 MB) and the table has no index past its primary key
-- (WITHOUT ROWID: one written row per piece).
--
-- import_jobs needs no new CHECK values: an upload still coming in is
-- status 'scanning' on a non-discord source (the browser is doing the
-- scan), and the runner leaves those alone (jobs-store.ts). That avoids
-- rebuilding import_jobs, whose rebuild would cascade into its maps.
CREATE TABLE import_stage (
  job_id INTEGER NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL CHECK (seq > 0),
  kind TEXT NOT NULL CHECK (kind IN ('records', 'image')),
  data BLOB NOT NULL,
  PRIMARY KEY (job_id, seq)
) WITHOUT ROWID;
