-- 0350: smaller copies of post pictures (docs/picture-sizes.md).
-- Only adds things. Nothing reads or writes these tables until PICTURE_SIZES
-- is "on".
--
-- picture_sizes: one row per attachment whose copies were checked and show the
-- same picture. The copies sit behind each other in one R2 object at
-- 'picture-sizes/<attachment id>'; `parts` says where each one is
-- ([{width, height, mime, at, size}]). `blur` is what a reader sees until the
-- picture is there: a few colours, base64.
--
-- No foreign key, for the same reason as r2_attachment_objects (0142): a
-- rebuild of attachments would empty this list. A rebuild also drops the first
-- trigger here, so it has to make it again.
CREATE TABLE IF NOT EXISTS picture_sizes (
  attachment_id TEXT PRIMARY KEY,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  parts TEXT NOT NULL,
  blur TEXT NOT NULL DEFAULT '',
  stored_at INTEGER NOT NULL
);

-- Which picture a smaller copy belongs to, by SHA-256. It outlives both, so a
-- copy somebody kept of a removed picture is refused like the picture itself.
CREATE TABLE IF NOT EXISTS picture_size_hashes (
  hash TEXT NOT NULL,
  original_hash TEXT NOT NULL,
  PRIMARY KEY (hash, original_hash)
) WITHOUT ROWID;

-- However a picture goes (its post or its member deleted, rejected, taken
-- down), its copies go too: the row at once, the R2 object with the next
-- every-minute tick.
CREATE TRIGGER IF NOT EXISTS attachments_drop_picture_sizes
AFTER DELETE ON attachments
BEGIN
  DELETE FROM picture_sizes WHERE attachment_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS picture_sizes_queue_delete
AFTER DELETE ON picture_sizes
BEGIN
  INSERT OR REPLACE INTO r2_deletions (key, queued_at)
  VALUES ('picture-sizes/' || OLD.attachment_id, CAST(strftime('%s', 'now') AS INTEGER));
END;

-- Guests' pages are kept for a while (0116): a post shown before its copies
-- were checked is made again.
CREATE TRIGGER IF NOT EXISTS guest_cache_gen_picture_sizes_insert
AFTER INSERT ON picture_sizes
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;
