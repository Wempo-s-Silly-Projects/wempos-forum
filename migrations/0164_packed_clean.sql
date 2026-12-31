-- 0164: what is removed, or awake as ordinary posts, leaves the packs of 0162.
--
-- Nobody sees such text any more, but its bytes are still there. A pack can't
-- be edited in SQL, so everything that takes something out of one puts the pack
-- on a work list, and the scheduled job rewrites it (api/packed/clean.js).

-- The work list. kind says what id means:
--   1 packed_members, 2 packed_secrets, 4 packed_threads, 5 packed_cards:
--     first_id of the row to rewrite
--   3 packed_names: scope is a key of member id
--   6 packed_lists: thread id leaves the list `scope`, where it stood at `at`
--   7 packed_picture_sources (0165): scope is the forum, id is first_n
-- The lowest go first: names and passwords before anything else.
CREATE TABLE packed_clean_work (
  kind INTEGER NOT NULL CHECK (kind BETWEEN 1 AND 7),
  scope TEXT NOT NULL DEFAULT '',
  id INTEGER NOT NULL,
  at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, scope, id)
) WITHOUT ROWID;

-- Goes up with everything that changes what belongs in a pack. The job reads it
-- first and writes only if it is still the same, so a post that wakes up or
-- goes in between is never overlooked.
CREATE TABLE packed_clean (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version INTEGER NOT NULL
);
INSERT INTO packed_clean (id, version) VALUES (1, 0);

-- Nothing finds a member's posts or old logins by member, so for an erased one
-- the job walks through all of them, first packed_names, then packed_threads.
-- next_name and next_post are where it goes on; next_name is NULL when the
-- names are done. name is only kept until the member's entry is out.
ALTER TABLE packed_erased ADD COLUMN name TEXT;
ALTER TABLE packed_erased ADD COLUMN next_name TEXT DEFAULT '';
ALTER TABLE packed_erased ADD COLUMN next_post INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_packed_erased_dirty ON packed_erased(member_id) WHERE is_clean = 0;

DROP TRIGGER packed_member_removed;
CREATE TRIGGER packed_member_removed
AFTER DELETE ON users
WHEN EXISTS (SELECT 1 FROM packed_forums f WHERE OLD.id BETWEEN f.first_member AND f.last_member)
BEGIN
  INSERT OR IGNORE INTO packed_erased (member_id, name) VALUES (OLD.id, lower(OLD.username));
END;

-- The triggers below ask NOT EXISTS instead of saying OR IGNORE: the statement
-- that fires a trigger may have a conflict rule of its own, and that one wins.
CREATE TRIGGER packed_clean_erased
AFTER INSERT ON packed_erased
BEGIN
  UPDATE packed_clean SET version = version + 1 WHERE id = 1;
  INSERT INTO packed_clean_work (kind, id)
    SELECT 1, first_id FROM (SELECT first_id, last_id FROM packed_members WHERE first_id <= NEW.member_id ORDER BY first_id DESC LIMIT 1)
    WHERE last_id >= NEW.member_id AND NOT EXISTS (SELECT 1 FROM packed_clean_work w WHERE w.kind = 1 AND w.scope = '' AND w.id = first_id);
  INSERT INTO packed_clean_work (kind, id)
    SELECT 2, first_id FROM (SELECT first_id, last_id FROM packed_secrets WHERE first_id <= NEW.member_id ORDER BY first_id DESC LIMIT 1)
    WHERE last_id >= NEW.member_id AND NOT EXISTS (SELECT 1 FROM packed_clean_work w WHERE w.kind = 2 AND w.scope = '' AND w.id = first_id);
END;

CREATE TRIGGER packed_clean_gone
AFTER INSERT ON packed_gone
BEGIN
  UPDATE packed_clean SET version = version + 1 WHERE id = 1;
  INSERT INTO packed_clean_work (kind, id)
    SELECT 4, first_id FROM (SELECT first_id, last_id FROM packed_threads WHERE first_id <= NEW.post_id ORDER BY first_id DESC LIMIT 1)
    WHERE last_id >= NEW.post_id AND NOT EXISTS (SELECT 1 FROM packed_clean_work w WHERE w.kind = 4 AND w.scope = '' AND w.id = first_id);
END;

-- Of a very long thread only the pack with the first post is marked here, and
-- the packs of the other posts that wake by wake.js, which knows them.
CREATE TRIGGER packed_clean_awake
AFTER INSERT ON packed_awake
BEGIN
  UPDATE packed_clean SET version = version + 1 WHERE id = 1;
  INSERT INTO packed_clean_work (kind, id)
    SELECT 4, first_id FROM (SELECT first_id, last_id FROM packed_threads WHERE first_id <= NEW.root_id ORDER BY first_id DESC LIMIT 1)
    WHERE last_id >= NEW.root_id AND NOT EXISTS (SELECT 1 FROM packed_clean_work w WHERE w.kind = 4 AND w.scope = '' AND w.id = first_id);
  INSERT INTO packed_clean_work (kind, id)
    SELECT 5, first_id FROM (SELECT first_id, last_id FROM packed_cards WHERE first_id <= NEW.root_id ORDER BY first_id DESC LIMIT 1)
    WHERE last_id >= NEW.root_id AND NOT EXISTS (SELECT 1 FROM packed_clean_work w WHERE w.kind = 5 AND w.scope = '' AND w.id = first_id);
END;

CREATE TRIGGER packed_clean_awake_again
AFTER UPDATE OF is_clean ON packed_awake
WHEN NEW.is_clean = 0
BEGIN
  UPDATE packed_clean SET version = version + 1 WHERE id = 1;
  INSERT INTO packed_clean_work (kind, id)
    SELECT 4, first_id FROM (SELECT first_id, last_id FROM packed_threads WHERE first_id <= NEW.root_id ORDER BY first_id DESC LIMIT 1)
    WHERE last_id >= NEW.root_id AND NOT EXISTS (SELECT 1 FROM packed_clean_work w WHERE w.kind = 4 AND w.scope = '' AND w.id = first_id);
END;
