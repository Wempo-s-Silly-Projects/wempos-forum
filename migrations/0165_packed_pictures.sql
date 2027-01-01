-- 0165: the pictures of old forums kept in packs (0162).
--
-- A post in a pack has no row in posts, and attachments insists on one, so
-- its pictures wait here under the id they will have in attachments. The bytes
-- go where every picture goes: chunks in the database, or the bucket under
-- 'attachments/<id>' with a row in r2_attachment_objects
-- (docs/r2-migration.md). When the post wakes they move over
-- (api/packed/pictures.js).

-- Where each picture comes from: gzipped lines, hundreds to a row
-- (public/js/import-readers/pack-pictures.js). n counts an import's pictures
-- in the order of their posts. Both of these go once the job is through.
CREATE TABLE packed_picture_sources (
  forum_id INTEGER NOT NULL,
  first_n INTEGER NOT NULL,
  last_n INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (forum_id, first_n)
) WITHOUT ROWID;

-- The pictures a Discourse backup carries, many to a row, one after another.
-- They were not checked yet: only the job reads this.
CREATE TABLE packed_picture_files (
  forum_id INTEGER NOT NULL,
  seq INTEGER NOT NULL CHECK (seq > 0),
  data BLOB NOT NULL,
  PRIMARY KEY (forum_id, seq)
) WITHOUT ROWID;

-- How far the job is (api/packed/picture-job.js). An import without pictures
-- has no row. tries: how often it started on picture next_n and never came
-- back. day and used: what it wrote on that UTC day.
CREATE TABLE packed_picture_jobs (
  forum_id INTEGER PRIMARY KEY,
  total INTEGER NOT NULL,
  next_n INTEGER NOT NULL DEFAULT 1,
  is_done INTEGER NOT NULL DEFAULT 0 CHECK (is_done IN (0, 1)),
  is_waiting INTEGER NOT NULL DEFAULT 0 CHECK (is_waiting IN (0, 1)),
  tries INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  day TEXT NOT NULL DEFAULT '',
  used INTEGER NOT NULL DEFAULT 0,
  brought INTEGER NOT NULL DEFAULT 0,
  missing_json TEXT NOT NULL DEFAULT '{}'
);

-- One row per picture the job is through with: it has an id when it passed
-- every check, or a reason when it didn't come. is_moved is set right before
-- its row goes because the picture lives on in attachments.
CREATE TABLE packed_pictures (
  post_id INTEGER NOT NULL,
  n INTEGER NOT NULL,
  member_id INTEGER NOT NULL,
  id TEXT,
  mime TEXT CHECK (mime IS NULL OR mime IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
  version TEXT,
  hash TEXT,
  created_at INTEGER NOT NULL,
  reason TEXT,
  is_moved INTEGER NOT NULL DEFAULT 0 CHECK (is_moved IN (0, 1)),
  PRIMARY KEY (post_id, n),
  CHECK ((id IS NULL) = (reason IS NOT NULL)),
  CHECK (id IS NULL OR (mime IS NOT NULL AND version IS NOT NULL AND hash IS NOT NULL))
);
CREATE UNIQUE INDEX idx_packed_pictures_id ON packed_pictures(id) WHERE id IS NOT NULL;
CREATE INDEX idx_packed_pictures_hash ON packed_pictures(hash) WHERE hash IS NOT NULL;
CREATE INDEX idx_packed_pictures_member ON packed_pictures(member_id);

-- A zero-length chunk says the bytes are in the bucket only, as in attachment_chunks.
CREATE TABLE packed_picture_chunks (
  picture_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  data BLOB NOT NULL CHECK (length(data) <= 2000000),
  PRIMARY KEY (picture_id, seq)
) WITHOUT ROWID;

-- A picture that goes takes its bytes along, also out of the bucket. One that
-- moved to attachments keeps its place there. This doesn't name attachments
-- itself: a migration that makes that table again would trip over it.
CREATE TRIGGER packed_picture_removed
AFTER DELETE ON packed_pictures
WHEN OLD.id IS NOT NULL
BEGIN
  DELETE FROM packed_picture_chunks WHERE picture_id = OLD.id;
  DELETE FROM r2_attachment_objects WHERE attachment_id = OLD.id AND OLD.is_moved = 0;
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1 AND OLD.is_moved = 0;
END;

-- A removed post. Removing a topic takes every reply's pictures too.
CREATE TRIGGER packed_pictures_post_gone
AFTER INSERT ON packed_gone
BEGIN
  DELETE FROM packed_pictures WHERE post_id BETWEEN NEW.post_id AND
    COALESCE((SELECT a.last_id FROM packed_awake a WHERE a.root_id = NEW.post_id), NEW.post_id);
END;

-- An erased member.
CREATE TRIGGER packed_pictures_member_erased
AFTER INSERT ON packed_erased
BEGIN
  DELETE FROM packed_pictures WHERE member_id = NEW.member_id;
END;

-- A picture that was shut out for good, by staff, a TAKE IT DOWN request or the
-- scanner. One under a legal hold stays stored, but nobody is shown it
-- (the same as in api/core/removed-pictures.js).
CREATE TRIGGER packed_pictures_taken_down
AFTER INSERT ON ncii_hashes
BEGIN
  DELETE FROM packed_pictures WHERE hash = NEW.hash AND NOT EXISTS (SELECT 1 FROM legal_holds h WHERE
    (h.target_kind = 'post' AND h.target_id = packed_pictures.post_id) OR (h.target_kind = 'user' AND h.target_id = packed_pictures.member_id));
END;
CREATE TRIGGER packed_pictures_revoked
AFTER INSERT ON revoked_attachment_hashes
BEGIN
  DELETE FROM packed_pictures WHERE hash = NEW.hash AND NOT EXISTS (SELECT 1 FROM legal_holds h WHERE
    (h.target_kind = 'post' AND h.target_id = packed_pictures.post_id) OR (h.target_kind = 'user' AND h.target_id = packed_pictures.member_id));
END;
