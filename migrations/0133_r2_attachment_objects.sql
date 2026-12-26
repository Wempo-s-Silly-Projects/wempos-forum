-- 0133: attachment bytes in R2 (docs/r2-migration.md), 2026-12-26.
-- Nothing here moves a byte. The tables only start filling once the MEDIA
-- R2 binding exists (new uploads) or the MEDIA_COPY_JOB switch is on (the
-- copy job in api/attachment-media.ts).
--
-- r2_attachment_objects: one row per attachment whose bytes are in R2 at
-- key 'attachments/<attachment id>', with the size and SHA-256 R2 confirmed
-- (head) after the upload. When the bytes live only in R2, attachment_chunks
-- keeps ONE zero-length row (seq 0, same kind) so every existing "has bytes"
-- check, the approve relabel and the delete cascade keep working unchanged.
CREATE TABLE IF NOT EXISTS r2_attachment_objects (
  attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  stored_at INTEGER NOT NULL
);

-- r2_deletions: R2 keys to delete. Any way an attachment row goes away (post
-- or account deletion, reject, revoke, TAKE IT DOWN) cascades to
-- r2_attachment_objects, and this trigger queues the object. The every-minute
-- cron deletes it from R2, but only when the attachment row is really gone:
-- a future migration that rebuilds the attachments table also cascades, and
-- must never cost a stored image.
CREATE TABLE IF NOT EXISTS r2_deletions (
  key TEXT PRIMARY KEY,
  queued_at INTEGER NOT NULL
);

CREATE TRIGGER IF NOT EXISTS r2_attachment_objects_queue_delete
AFTER DELETE ON r2_attachment_objects
BEGIN
  INSERT OR IGNORE INTO r2_deletions (key, queued_at)
  VALUES ('attachments/' || OLD.attachment_id, CAST(strftime('%s', 'now') AS INTEGER));
END;

-- r2_copy_state: where the copy job is in attachment_chunks (a keyset cursor,
-- so each tick reads a handful of rows, never the whole table), and when its
-- last full pass ended (it then rests for a day).
CREATE TABLE IF NOT EXISTS r2_copy_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cursor TEXT NOT NULL DEFAULT '',
  finished_at INTEGER
);
INSERT OR IGNORE INTO r2_copy_state (id, cursor, finished_at) VALUES (1, '', NULL);
