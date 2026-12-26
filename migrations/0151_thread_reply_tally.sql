-- 0151: stored reply tallies for the feed cards' reply counts (free-plan
-- cost work, 2026-12-26).
--
-- A feed card's replyCount used to be counted live from every reply of the
-- 20 roots on the page (api/posts-feed.ts replyCountsSql), so a page cost
-- every reply in its busiest threads. This table keeps the same count
-- pre-summed, split so the per-viewer rules still apply at read time:
--
--   lvl 1: one row per (root, reply author)         - public level-1 replies
--   lvl 2: one row per (root, level-1 author, author) - public level-2 replies
--          under a PUBLIC level-1 reply
--
-- A reader sums n over rows whose a_id and b_id are both not actively banned
-- and not in a block pair with the viewer (lvl 1 also drops when the root's
-- author is in a block pair), which is exactly replyCountsSql's rule. Bans
-- and blocks are NOT baked in: a ban that lapses or a block that is lifted
-- changes the count at once, with no write here.
--
-- Triggers keep it exact on every write path, in the same transaction as the
-- write (no rebuild window, no stale count): insert, delete (a BEFORE DELETE
-- trigger sees the post's replies; cascaded child deletes then find their
-- parent gone and add nothing), and any UPDATE of parent_id, author_id or
-- visibility (subtract the old state's share, add the new state's).
-- tests/thread-reply-tally.test.ts checks the table against the live count
-- after random writes.
CREATE TABLE IF NOT EXISTS thread_reply_tally (
  root_id INTEGER NOT NULL,
  lvl INTEGER NOT NULL CHECK (lvl IN (1, 2)),
  a_id INTEGER NOT NULL,
  b_id INTEGER NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (root_id, lvl, a_id, b_id)
) WITHOUT ROWID;
-- Readers look up only the rows of authors who are banned or in a block pair
-- with the viewer (usually none), by either author column.
CREATE INDEX IF NOT EXISTS idx_thread_reply_tally_a ON thread_reply_tally(root_id, a_id);
CREATE INDEX IF NOT EXISTS idx_thread_reply_tally_b ON thread_reply_tally(root_id, b_id);

-- thread_reply_totals: SUM(n) per (root, lvl), kept by triggers on the tally
-- itself, so a feed card reads one or two rows for its count and then
-- subtracts only the excluded authors' rows.
CREATE TABLE IF NOT EXISTS thread_reply_totals (
  root_id INTEGER NOT NULL,
  lvl INTEGER NOT NULL CHECK (lvl IN (1, 2)),
  n INTEGER NOT NULL,
  PRIMARY KEY (root_id, lvl)
) WITHOUT ROWID;

CREATE TRIGGER IF NOT EXISTS thread_reply_totals_insert
AFTER INSERT ON thread_reply_tally
BEGIN
  INSERT INTO thread_reply_totals (root_id, lvl, n) VALUES (NEW.root_id, NEW.lvl, NEW.n)
    ON CONFLICT (root_id, lvl) DO UPDATE SET n = n + excluded.n;
END;

CREATE TRIGGER IF NOT EXISTS thread_reply_totals_update
AFTER UPDATE OF n ON thread_reply_tally
BEGIN
  UPDATE thread_reply_totals SET n = n + NEW.n - OLD.n WHERE root_id = NEW.root_id AND lvl = NEW.lvl;
END;

CREATE TRIGGER IF NOT EXISTS thread_reply_totals_delete
AFTER DELETE ON thread_reply_tally
BEGIN
  UPDATE thread_reply_totals SET n = n - OLD.n WHERE root_id = OLD.root_id AND lvl = OLD.lvl;
  DELETE FROM thread_reply_totals WHERE root_id = OLD.root_id AND lvl = OLD.lvl AND n = 0;
END;

DELETE FROM thread_reply_tally;
DELETE FROM thread_reply_totals;
INSERT INTO thread_reply_tally (root_id, lvl, a_id, b_id, n)
  SELECT root_id, lvl, a_id, b_id, COUNT(*) FROM (
    SELECT c.parent_id AS root_id, 1 AS lvl, c.author_id AS a_id, c.author_id AS b_id
    FROM posts c JOIN posts rt ON rt.id = c.parent_id AND rt.parent_id IS NULL
    WHERE c.visibility = 'public'
    UNION ALL
    SELECT c.parent_id, 2, c.author_id, g.author_id
    FROM posts g JOIN posts c ON c.id = g.parent_id
      JOIN posts rt ON rt.id = c.parent_id AND rt.parent_id IS NULL
    WHERE c.visibility = 'public' AND g.visibility = 'public'
  ) WHERE true GROUP BY root_id, lvl, a_id, b_id
  ON CONFLICT (root_id, lvl, a_id, b_id) DO UPDATE SET n = n + excluded.n;

CREATE TRIGGER IF NOT EXISTS thread_reply_tally_insert
AFTER INSERT ON posts
WHEN NEW.parent_id IS NOT NULL AND NEW.visibility = 'public'
BEGIN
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
END;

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
      AND lvl = 2 AND b_id = OLD.author_id;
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
      AND lvl = 2 AND b_id = OLD.author_id;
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
