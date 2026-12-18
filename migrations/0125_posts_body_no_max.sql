-- Owner order 2026-12-18 ("remove the length limit for staff", "remove the
-- d1 constraint"): posts.body loses its 4750-char CHECK. The length cap now
-- lives only in the app (members keep 4750; admins and the owner get the
-- much larger safety cap in api/posts-write.ts, well under D1's limits).
--
-- Why not the 0034 full-tree rebuild: SQLite can drop a column whose CHECK
-- belongs only to that column, so we swap the column instead of rebuilding
-- posts and every table that points at it (28+ now, all ON DELETE CASCADE).
-- Ids, foreign keys, indexes and AUTOINCREMENT are untouched. The body column
-- moves to the end of the table; nothing reads posts positionally.
--
-- The only schema object naming posts.body is the 0116 guest-cache trigger,
-- which would block DROP COLUMN, so it is dropped and recreated verbatim.
-- The default '-' exists only so ADD COLUMN can check the non-empty CHECK
-- against existing rows; every INSERT sets body, and step 3 overwrites it.

DROP TRIGGER IF EXISTS guest_cache_gen_post_update;

ALTER TABLE posts ADD COLUMN body_new TEXT NOT NULL DEFAULT '-'
  CHECK (length(trim(body_new)) >= 1);

UPDATE posts SET body_new = body;

ALTER TABLE posts DROP COLUMN body;

ALTER TABLE posts RENAME COLUMN body_new TO body;

CREATE TRIGGER guest_cache_gen_post_update
AFTER UPDATE OF visibility, staged_at, body, parent_id ON posts
WHEN OLD.visibility IS NOT NEW.visibility OR OLD.staged_at IS NOT NEW.staged_at
  OR OLD.body IS NOT NEW.body OR OLD.parent_id IS NOT NEW.parent_id
BEGIN
  UPDATE guest_cache_gen SET gen = gen + 1 WHERE id = 1;
END;
