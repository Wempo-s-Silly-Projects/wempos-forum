-- 0154: hiding and deleting posts stop reading whole tables (free-plan cost
-- work, 2026-12-26).
--
-- 1. The 0151 tally triggers took a level-2 reply out of its thread's tally
--    with an UPDATE that named the thread only inside a correlated EXISTS, so
--    SQLite walked the entire tally for every post hidden or deleted (84,000
--    rows each on a 100,000-post forum; hiding a spammer's last 25 posts read
--    2.1 million). The two triggers are the same as before plus one test on
--    root_id, the first primary-key column. That test was already implied by
--    the EXISTS, so they change exactly the rows they changed before, and the
--    stored tallies stay as they are.
-- 2. Deleting a post cascades to bells and bookmarks, which had no index on
--    the post, so each deleted post read both tables end to end.
DROP TRIGGER IF EXISTS thread_reply_tally_delete;
DROP TRIGGER IF EXISTS thread_reply_tally_update;

CREATE TRIGGER IF NOT EXISTS thread_reply_tally_delete
BEFORE DELETE ON posts
BEGIN
  DELETE FROM thread_reply_tally WHERE OLD.parent_id IS NULL AND root_id = OLD.id;
  UPDATE thread_reply_tally SET n = n - 1
    WHERE OLD.parent_id IS NOT NULL AND OLD.visibility = 'public'
      AND EXISTS (SELECT 1 FROM posts rt WHERE rt.id = OLD.parent_id AND rt.parent_id IS NULL)
      AND root_id = OLD.parent_id AND lvl = 1 AND a_id = OLD.author_id AND b_id = OLD.author_id;
  UPDATE thread_reply_tally SET n = n - 1
    WHERE OLD.visibility = 'public'
      AND EXISTS (SELECT 1 FROM posts q JOIN posts rt ON rt.id = q.parent_id AND rt.parent_id IS NULL
        WHERE q.id = OLD.parent_id AND q.visibility = 'public'
          AND thread_reply_tally.root_id = q.parent_id AND thread_reply_tally.a_id = q.author_id)
      AND root_id = (SELECT parent_id FROM posts WHERE id = OLD.parent_id) AND lvl = 2 AND b_id = OLD.author_id;
  UPDATE thread_reply_tally SET n = n - (SELECT COUNT(*) FROM posts c
      WHERE c.parent_id = OLD.id AND c.visibility = 'public' AND c.author_id = thread_reply_tally.b_id)
    WHERE OLD.parent_id IS NOT NULL AND OLD.visibility = 'public'
      AND EXISTS (SELECT 1 FROM posts rt WHERE rt.id = OLD.parent_id AND rt.parent_id IS NULL)
      AND root_id = OLD.parent_id AND lvl = 2 AND a_id = OLD.author_id;
  DELETE FROM thread_reply_tally WHERE n <= 0 AND root_id IN (OLD.id, OLD.parent_id, (SELECT parent_id FROM posts WHERE id = OLD.parent_id));
END;

CREATE TRIGGER IF NOT EXISTS thread_reply_tally_update
AFTER UPDATE OF parent_id, author_id, visibility ON posts
WHEN OLD.parent_id IS NOT NEW.parent_id OR OLD.author_id IS NOT NEW.author_id
  OR OLD.visibility IS NOT NEW.visibility
BEGIN
  UPDATE thread_reply_tally SET n = n - 1
    WHERE OLD.parent_id IS NOT NULL AND OLD.visibility = 'public'
      AND EXISTS (SELECT 1 FROM posts rt WHERE rt.id = OLD.parent_id AND rt.parent_id IS NULL)
      AND root_id = OLD.parent_id AND lvl = 1 AND a_id = OLD.author_id AND b_id = OLD.author_id;
  UPDATE thread_reply_tally SET n = n - 1
    WHERE OLD.visibility = 'public'
      AND EXISTS (SELECT 1 FROM posts q JOIN posts rt ON rt.id = q.parent_id AND rt.parent_id IS NULL
        WHERE q.id = OLD.parent_id AND q.visibility = 'public'
          AND thread_reply_tally.root_id = q.parent_id AND thread_reply_tally.a_id = q.author_id)
      AND root_id = (SELECT parent_id FROM posts WHERE id = OLD.parent_id) AND lvl = 2 AND b_id = OLD.author_id;
  UPDATE thread_reply_tally SET n = n - (SELECT COUNT(*) FROM posts c
      WHERE c.parent_id = OLD.id AND c.visibility = 'public' AND c.author_id = thread_reply_tally.b_id)
    WHERE OLD.parent_id IS NOT NULL AND OLD.visibility = 'public'
      AND EXISTS (SELECT 1 FROM posts rt WHERE rt.id = OLD.parent_id AND rt.parent_id IS NULL)
      AND root_id = OLD.parent_id AND lvl = 2 AND a_id = OLD.author_id;
  -- A root that became a reply no longer owns a tally.
  DELETE FROM thread_reply_tally WHERE OLD.parent_id IS NULL AND NEW.parent_id IS NOT NULL AND root_id = OLD.id;
  INSERT INTO thread_reply_tally (root_id, lvl, a_id, b_id, n)
    SELECT NEW.parent_id, 1, NEW.author_id, NEW.author_id, 1
    WHERE NEW.parent_id IS NOT NULL AND NEW.visibility = 'public'
      AND EXISTS (SELECT 1 FROM posts rt WHERE rt.id = NEW.parent_id AND rt.parent_id IS NULL)
    ON CONFLICT (root_id, lvl, a_id, b_id) DO UPDATE SET n = n + 1;
  INSERT INTO thread_reply_tally (root_id, lvl, a_id, b_id, n)
    SELECT q.parent_id, 2, q.author_id, NEW.author_id, 1
    FROM posts q JOIN posts rt ON rt.id = q.parent_id AND rt.parent_id IS NULL
    WHERE q.id = NEW.parent_id AND q.visibility = 'public' AND NEW.visibility = 'public'
    ON CONFLICT (root_id, lvl, a_id, b_id) DO UPDATE SET n = n + 1;
  INSERT INTO thread_reply_tally (root_id, lvl, a_id, b_id, n)
    SELECT NEW.parent_id, 2, NEW.author_id, c.author_id, COUNT(*)
    FROM posts c
    WHERE c.parent_id = NEW.id AND c.visibility = 'public' AND NEW.parent_id IS NOT NULL AND NEW.visibility = 'public'
      AND EXISTS (SELECT 1 FROM posts rt WHERE rt.id = NEW.parent_id AND rt.parent_id IS NULL)
    GROUP BY c.author_id
    ON CONFLICT (root_id, lvl, a_id, b_id) DO UPDATE SET n = n + excluded.n;
  -- A reply that became a root gets its tally built from its replies.
  INSERT INTO thread_reply_tally (root_id, lvl, a_id, b_id, n)
    SELECT root_id, lvl, a_id, b_id, COUNT(*) FROM (
      SELECT c.parent_id AS root_id, 1 AS lvl, c.author_id AS a_id, c.author_id AS b_id
      FROM posts c JOIN posts rt ON rt.id = c.parent_id AND rt.parent_id IS NULL
      WHERE c.visibility = 'public' AND OLD.parent_id IS NOT NULL AND NEW.parent_id IS NULL AND c.parent_id = NEW.id
      UNION ALL
      SELECT c.parent_id, 2, c.author_id, g.author_id
      FROM posts g JOIN posts c ON c.id = g.parent_id
        JOIN posts rt ON rt.id = c.parent_id AND rt.parent_id IS NULL
      WHERE c.visibility = 'public' AND g.visibility = 'public' AND OLD.parent_id IS NOT NULL AND NEW.parent_id IS NULL AND c.parent_id = NEW.id
    ) WHERE true GROUP BY root_id, lvl, a_id, b_id
    ON CONFLICT (root_id, lvl, a_id, b_id) DO UPDATE SET n = n + excluded.n;
  DELETE FROM thread_reply_tally WHERE n <= 0 AND root_id IN (OLD.id, OLD.parent_id, (SELECT parent_id FROM posts WHERE id = OLD.parent_id));
  DELETE FROM thread_reply_tally WHERE n <= 0 AND root_id IN (NEW.id, NEW.parent_id, (SELECT parent_id FROM posts WHERE id = NEW.parent_id));
END;

CREATE INDEX IF NOT EXISTS idx_notifications_reply ON notifications(reply_id);
CREATE INDEX IF NOT EXISTS idx_notifications_target ON notifications(target_post_id);
CREATE INDEX IF NOT EXISTS idx_bookmarks_post ON bookmarks(post_id);
