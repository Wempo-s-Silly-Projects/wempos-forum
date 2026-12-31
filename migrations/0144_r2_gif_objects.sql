-- 0144: gallery image (gifs) bytes in R2 (docs/r2-migration.md), 2026-12-26.
-- Same design as the attachment ledger (r2_attachment_objects): nothing here
-- moves a byte; the tables fill only once the MEDIA binding exists and
-- MEDIA_STEP is 1 or more (api/gif-media.js). Needs r2_deletions (created
-- with r2_attachment_objects).
--
-- r2_gif_objects: one row per gallery image whose bytes are in R2 at key
-- 'gifs/<gif id>', with the size and SHA-256 R2 confirmed (head) after the
-- upload. Reads use R2 only when this row exists. When the bytes live only in
-- R2, gif_chunks keeps ONE zero-length row (seq 0, the marker) so every
-- "has bytes" check (the library list, the mod desk, library-GIF references
-- in attachments.js) keeps working unchanged.
-- No foreign key, for the reason in 0142: a rebuild of gifs mustn't empty it.
CREATE TABLE IF NOT EXISTS r2_gif_objects (
  gif_id TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  stored_at INTEGER NOT NULL
);

-- Any way a gifs row goes away (reject, revoke, TAKE IT DOWN, a merged twin)
-- drops its row here, and that queues the object in r2_deletions. The minute
-- cron deletes a 'gifs/' key only when no gifs row with that id is left.
CREATE TRIGGER IF NOT EXISTS gifs_drop_r2_object
AFTER DELETE ON gifs
BEGIN
  DELETE FROM r2_gif_objects WHERE gif_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS r2_gif_objects_queue_delete
AFTER DELETE ON r2_gif_objects
BEGIN
  INSERT OR REPLACE INTO r2_deletions (key, queued_at)
  VALUES ('gifs/' || OLD.gif_id, CAST(strftime('%s', 'now') AS INTEGER));
END;

-- r2_gif_copy_state: the gif copy job's own keyset cursor over gifs.id (apart
-- from the attachment cursor), the mode of the pass ('copy', 'move' or
-- 'restore'), and when its last full pass ended (it then rests, unless the
-- mode changed).
CREATE TABLE IF NOT EXISTS r2_gif_copy_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cursor TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT '',
  -- images the current pass has started and not finished
  failures INTEGER NOT NULL DEFAULT 0,
  finished_at INTEGER
);
INSERT OR IGNORE INTO r2_gif_copy_state (id, cursor, mode, finished_at) VALUES (1, '', '', NULL);
