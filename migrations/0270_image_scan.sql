-- 0270: the picture scanner (docs/image-scanner.md). Off unless the Worker
-- variable IMAGE_SCAN is "on"; nothing reads or writes these tables while it
-- is off, so the forum runs the same with or without this migration.
--
-- image_scans: one verdict per picture (SHA-256 of the cleaned bytes).
-- image_scan_progress: how far the background check of stored pictures got.
-- image_scan_holds + chunks: a locked copy of a picture the provider matched,
-- kept as evidence. No route reads it. The uploader and post are plain numbers
-- without a foreign key on purpose: the copy outlives a deleted account.
CREATE TABLE image_scans (
  hash TEXT PRIMARY KEY,
  verdict TEXT NOT NULL CHECK (verdict IN ('clear', 'match', 'unsure')),
  checked_at INTEGER NOT NULL
);

CREATE TABLE image_scan_progress (
  source TEXT PRIMARY KEY,
  last_row INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0,
  no_answers INTEGER NOT NULL DEFAULT 0
);
-- So the job finds the next profile picture without reading every account.
CREATE INDEX idx_users_scan_avatar ON users(id) WHERE avatar_mime IS NOT NULL;
CREATE INDEX idx_users_scan_pending_avatar ON users(id) WHERE pending_avatar_mime IS NOT NULL;

CREATE TABLE image_scan_holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hash TEXT NOT NULL,
  mime TEXT NOT NULL,
  source TEXT NOT NULL,
  source_ref TEXT,
  post_id INTEGER,
  uploader_id INTEGER,
  uploader_name TEXT,
  classification TEXT NOT NULL,
  match_type TEXT,
  held_at INTEGER NOT NULL,
  alerted_at INTEGER
);
CREATE INDEX idx_image_scan_holds_unsent ON image_scan_holds(id) WHERE alerted_at IS NULL;

CREATE TABLE image_scan_hold_chunks (
  hold_id INTEGER NOT NULL REFERENCES image_scan_holds(id) ON DELETE RESTRICT,
  seq INTEGER NOT NULL,
  data BLOB NOT NULL CHECK (length(data) <= 2000000),
  PRIMARY KEY (hold_id, seq)
);
