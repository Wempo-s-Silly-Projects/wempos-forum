-- 0145: avatar bytes in R2 (docs/r2-migration.md, api/avatar-media.js), 2026-12-26.
-- Nothing here moves a byte; the tables fill only once MEDIA_STEP is 1 or more.
--
-- r2_avatar_objects: one row per avatar version whose bytes are in R2 at key
-- 'avatars/<user id>/v/<version>', with the size and SHA-256 R2 confirmed
-- (head) after the upload. The version is users.avatar_version or
-- users.pending_avatar_version; approving a pending upload moves its version
-- into avatar_version, so the same object serves before and after approval.
-- When the bytes live only in R2, avatar_data / pending_avatar_data hold a
-- zero-length X'' marker: NOT NULL, so "has an avatar" checks and the
-- mirror-set CHECKs from 0002 keep holding.
-- The old keys 'avatars/<user id>' (no '/v/') are never read, written or
-- deleted by this design.
-- No foreign key, for the reason in 0142: a rebuild of users mustn't empty it.
CREATE TABLE IF NOT EXISTS r2_avatar_objects (
  user_id INTEGER NOT NULL,
  version TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  stored_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, version)
);

-- A ledger row that goes away (version replaced, rejected, account deleted)
-- queues its object in r2_deletions (made by the attachment ledger's
-- migration). The minute cron deletes it from R2, but only when no users row
-- still names that version.
CREATE TRIGGER IF NOT EXISTS users_drop_r2_avatars
AFTER DELETE ON users
BEGIN
  DELETE FROM r2_avatar_objects WHERE user_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS r2_avatar_objects_queue_delete
AFTER DELETE ON r2_avatar_objects
BEGIN
  INSERT OR REPLACE INTO r2_deletions (key, queued_at)
  VALUES ('avatars/' || OLD.user_id || '/v/' || OLD.version, CAST(strftime('%s', 'now') AS INTEGER));
END;

-- Upload, approve, reject and re-upload all assign the version columns; any
-- ledger row whose version the row no longer names is dropped (and queued
-- by the trigger above). Fires only when a statement assigns one of these
-- columns, so ordinary profile edits never touch the ledger.
CREATE TRIGGER IF NOT EXISTS users_avatar_version_ledger_cleanup
AFTER UPDATE OF avatar_version, pending_avatar_version ON users
BEGIN
  DELETE FROM r2_avatar_objects
  WHERE user_id = NEW.id
    AND version <> COALESCE(NEW.avatar_version, '')
    AND version <> COALESCE(NEW.pending_avatar_version, '');
END;

-- r2_avatar_copy_state: the copy job's keyset cursor over users.id, the mode
-- (copy, move or restore) of the current pass, and when the last full pass
-- ended. A finished pass rests a day; a new mode starts a new pass at once.
CREATE TABLE IF NOT EXISTS r2_avatar_copy_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cursor TEXT NOT NULL DEFAULT '',
  finished_at INTEGER,
  -- images the current pass has started and not finished
  failures INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO r2_avatar_copy_state (id, cursor, finished_at, mode) VALUES (1, '', NULL, '');
