-- 0430: the words in a picture (api/picture-words.js).
--
-- A member's own device reads them from a screenshot and the member checks
-- them before posting. They belong to the picture: whoever may see it may see
-- them, and they go when its row goes.
--
-- The search index is a database of its own and learns about changes late, so
-- picture_words_stale lists the posts whose picture words changed since they
-- were indexed. Word search leaves those out, and the minute job indexes them
-- again. The triggers write that list, so no way of removing a picture can
-- forget to. post_id and hash are copies, so a trigger never has to name the
-- attachments table: that would break rebuilding it one day.
CREATE TABLE IF NOT EXISTS attachment_words (
  attachment_id TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL,
  hash TEXT,
  words TEXT NOT NULL CHECK (length(words) BETWEEN 1 AND 20000),
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attachment_words_hash ON attachment_words(hash);

CREATE TABLE IF NOT EXISTS picture_words_stale (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_picture_words_stale_post ON picture_words_stale(post_id);

CREATE TRIGGER IF NOT EXISTS picture_words_insert
AFTER INSERT ON attachment_words
BEGIN
  INSERT INTO picture_words_stale (post_id) VALUES (NEW.post_id);
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

CREATE TRIGGER IF NOT EXISTS picture_words_update
AFTER UPDATE ON attachment_words
BEGIN
  INSERT INTO picture_words_stale (post_id) VALUES (NEW.post_id);
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

-- Also when the picture, its post or its writer went.
CREATE TRIGGER IF NOT EXISTS picture_words_delete
AFTER DELETE ON attachment_words
BEGIN
  INSERT INTO picture_words_stale (post_id) VALUES (OLD.post_id);
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;

-- Approved, or not any more.
CREATE TRIGGER IF NOT EXISTS picture_words_attachment_status
AFTER UPDATE OF status ON attachments
WHEN OLD.status IS NOT NEW.status
BEGIN
  INSERT INTO picture_words_stale (post_id) SELECT post_id FROM attachment_words WHERE attachment_id = NEW.id;
END;

-- The picture scanner can put another hash on a picture; the copy follows.
CREATE TRIGGER IF NOT EXISTS picture_words_attachment_hash
AFTER UPDATE OF hash ON attachments
WHEN OLD.hash IS NOT NEW.hash
BEGIN
  UPDATE attachment_words SET hash = NEW.hash WHERE attachment_id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS picture_words_revoke_insert
AFTER INSERT ON revoked_attachment_hashes
BEGIN
  INSERT INTO picture_words_stale (post_id) SELECT DISTINCT post_id FROM attachment_words WHERE hash = NEW.hash;
END;

CREATE TRIGGER IF NOT EXISTS picture_words_revoke_delete
AFTER DELETE ON revoked_attachment_hashes
BEGIN
  INSERT INTO picture_words_stale (post_id) SELECT DISTINCT post_id FROM attachment_words WHERE hash = OLD.hash;
END;

CREATE TRIGGER IF NOT EXISTS picture_words_ncii_insert
AFTER INSERT ON ncii_hashes
BEGIN
  INSERT INTO picture_words_stale (post_id) SELECT DISTINCT post_id FROM attachment_words WHERE hash = NEW.hash;
END;
