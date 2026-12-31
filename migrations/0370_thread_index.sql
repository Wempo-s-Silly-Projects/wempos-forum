-- 0370: an index of each thread, so a reader can jump to a date, a member's
-- replies or a word without the forum reading the whole thread.
--
-- D1 bills rows, not bytes. So thread_index packs up to 200 readable replies
-- (direct ones and the ones under them) into one row: a thread with 50,000
-- replies is a few hundred rows. api/thread-jumps.js reads it.
--
--   who:   <RS> then one  parent @author id time <RS>  per reply
--   words: <RS> then one  id <US> text <RS>       per reply, lower case (A-Z only)
--
-- newest is at least the time of the newest reply in it, for the jump to a date:
-- replies that were moved or brought over needn't be in order of time.
--
-- RS is char(30) and US is char(31). Entries stand in no fixed order. It holds
-- public replies only: hiding, deleting, moving or editing one changes its
-- entry in the same transaction, so hidden text is gone from here at once.
-- Bans and blocks aren't baked in, and neither is a hidden reply's effect on
-- the ones under it. The reader checks those against posts every time.
--
-- Only the first 20,000 characters are kept, and none when the row already
-- holds 400,000: D1 takes at most 2 MB a row. Such a reply is still in `who`.
CREATE TABLE IF NOT EXISTS thread_index (
  root_id INTEGER NOT NULL,
  first_id INTEGER NOT NULL,
  n INTEGER NOT NULL,
  newest INTEGER NOT NULL,
  who TEXT NOT NULL,
  words TEXT NOT NULL,
  PRIMARY KEY (root_id, first_id)
) WITHOUT ROWID;

-- The thread of each public reply to a reply. When posts are deleted in a
-- cascade the reply above is already gone, and this still knows the thread.
CREATE TABLE IF NOT EXISTS thread_index_nested (
  post_id INTEGER PRIMARY KEY,
  root_id INTEGER NOT NULL
);

-- How many public replies each member has under a reply, so "12 replies" on a
-- card doesn't count them one by one: {"author id": how many}. Bans and blocks
-- are taken off when read.
CREATE TABLE IF NOT EXISTS thread_index_under (
  parent_id INTEGER PRIMARY KEY,
  who TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS thread_index_insert
AFTER INSERT ON posts
WHEN NEW.parent_id IS NOT NULL AND NEW.visibility = 'public'
BEGIN
  INSERT INTO thread_index_nested (post_id, root_id)
    SELECT NEW.id, up.parent_id FROM posts up WHERE up.id = NEW.parent_id AND up.parent_id IS NOT NULL;
  INSERT INTO thread_index_under (parent_id, who)
    SELECT NEW.parent_id, json_object(CAST(NEW.author_id AS TEXT), 1) FROM thread_index_nested WHERE post_id = NEW.id
    ON CONFLICT (parent_id) DO UPDATE SET who = json_set(who, '$."' || NEW.author_id || '"', COALESCE(json_extract(who, '$."' || NEW.author_id || '"'), 0) + 1);
  -- A new row when the thread's last one is full.
  INSERT INTO thread_index (root_id, first_id, n, newest, who, words)
    SELECT t.root_id, NEW.id, 0, NEW.created_at, char(30), char(30) FROM (SELECT COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = NEW.id), NEW.parent_id) AS root_id) t
    WHERE NOT EXISTS (SELECT 1 FROM thread_index i WHERE i.root_id = t.root_id
      AND i.first_id = (SELECT MAX(first_id) FROM thread_index WHERE root_id = t.root_id AND first_id <= NEW.id)
      AND ((i.n < 200 AND length(i.words) < 48000) OR EXISTS (SELECT 1 FROM thread_index later WHERE later.root_id = t.root_id AND later.first_id > NEW.id)));
  UPDATE thread_index SET n = n + 1, newest = MAX(newest, NEW.created_at),
      who = who || NEW.parent_id || ' @' || NEW.author_id || ' ' || NEW.id || ' ' || NEW.created_at || char(30),
      words = words || NEW.id || char(31) || CASE WHEN length(words) < 400000 THEN lower(replace(substr(NEW.body, 1, 20000), char(30), ' ')) ELSE '' END || char(30)
    WHERE root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = NEW.id), NEW.parent_id)
      AND first_id = (SELECT MAX(first_id) FROM thread_index WHERE root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = NEW.id), NEW.parent_id)
        AND first_id <= NEW.id);
END;

-- Cascaded deletes come through here too.
CREATE TRIGGER IF NOT EXISTS thread_index_delete
BEFORE DELETE ON posts
WHEN OLD.visibility = 'public' OR OLD.parent_id IS NULL
BEGIN
  DELETE FROM thread_index WHERE OLD.parent_id IS NULL AND root_id = OLD.id;
  UPDATE thread_index SET n = n - 1,
      who = replace(who, char(30) || OLD.parent_id || ' @' || OLD.author_id || ' ' || OLD.id || ' ' || OLD.created_at || char(30), char(30)),
      words = replace(replace(words, char(30) || OLD.id || char(31) || lower(replace(substr(OLD.body, 1, 20000), char(30), ' ')) || char(30), char(30)),
        char(30) || OLD.id || char(31) || char(30), char(30))
    WHERE OLD.parent_id IS NOT NULL AND root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = OLD.id), OLD.parent_id)
      AND first_id = (SELECT MAX(first_id) FROM thread_index WHERE root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = OLD.id), OLD.parent_id)
        AND first_id <= OLD.id);
  DELETE FROM thread_index WHERE OLD.parent_id IS NOT NULL AND n <= 0 AND root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = OLD.id), OLD.parent_id)
      AND first_id = (SELECT MAX(first_id) FROM thread_index WHERE root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = OLD.id), OLD.parent_id)
        AND first_id <= OLD.id);
  UPDATE thread_index_under SET who = CASE WHEN json_extract(who, '$."' || OLD.author_id || '"') > 1
      THEN json_set(who, '$."' || OLD.author_id || '"', json_extract(who, '$."' || OLD.author_id || '"') - 1) ELSE json_remove(who, '$."' || OLD.author_id || '"') END
    WHERE parent_id = OLD.parent_id AND EXISTS (SELECT 1 FROM thread_index_nested WHERE post_id = OLD.id);
  DELETE FROM thread_index_under WHERE parent_id = OLD.parent_id AND who = '{}';
  DELETE FROM thread_index_nested WHERE post_id = OLD.id;
END;

-- Takes the old entry out and puts the new one in. The last test is for a
-- reply whose own row stayed the same while the reply above it moved.
CREATE TRIGGER IF NOT EXISTS thread_index_update
AFTER UPDATE OF parent_id, author_id, visibility, body, created_at ON posts
WHEN (OLD.visibility = 'public' OR NEW.visibility = 'public') AND (OLD.parent_id IS NOT NULL OR NEW.parent_id IS NOT NULL)
  AND (OLD.parent_id IS NOT NEW.parent_id OR OLD.author_id IS NOT NEW.author_id
    OR OLD.visibility IS NOT NEW.visibility OR OLD.body IS NOT NEW.body OR OLD.created_at IS NOT NEW.created_at
    OR (SELECT root_id FROM thread_index_nested WHERE post_id = NEW.id) IS NOT (SELECT up.parent_id FROM posts up WHERE up.id = NEW.parent_id))
BEGIN
  -- A post that became a reply has no thread of its own any more.
  DELETE FROM thread_index WHERE OLD.parent_id IS NULL AND NEW.parent_id IS NOT NULL AND root_id = OLD.id;
  UPDATE thread_index SET n = n - 1,
      who = replace(who, char(30) || OLD.parent_id || ' @' || OLD.author_id || ' ' || OLD.id || ' ' || OLD.created_at || char(30), char(30)),
      words = replace(replace(words, char(30) || OLD.id || char(31) || lower(replace(substr(OLD.body, 1, 20000), char(30), ' ')) || char(30), char(30)),
        char(30) || OLD.id || char(31) || char(30), char(30))
    WHERE OLD.visibility = 'public' AND OLD.parent_id IS NOT NULL AND root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = OLD.id), OLD.parent_id)
      AND first_id = (SELECT MAX(first_id) FROM thread_index WHERE root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = OLD.id), OLD.parent_id)
        AND first_id <= OLD.id);
  DELETE FROM thread_index WHERE OLD.visibility = 'public' AND OLD.parent_id IS NOT NULL AND n <= 0 AND root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = OLD.id), OLD.parent_id)
      AND first_id = (SELECT MAX(first_id) FROM thread_index WHERE root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = OLD.id), OLD.parent_id)
        AND first_id <= OLD.id);
  UPDATE thread_index_under SET who = CASE WHEN json_extract(who, '$."' || OLD.author_id || '"') > 1
      THEN json_set(who, '$."' || OLD.author_id || '"', json_extract(who, '$."' || OLD.author_id || '"') - 1) ELSE json_remove(who, '$."' || OLD.author_id || '"') END
    WHERE parent_id = OLD.parent_id AND EXISTS (SELECT 1 FROM thread_index_nested WHERE post_id = OLD.id);
  DELETE FROM thread_index_under WHERE parent_id = OLD.parent_id AND who = '{}';
  DELETE FROM thread_index_nested WHERE post_id = OLD.id;
  INSERT INTO thread_index_nested (post_id, root_id)
    SELECT NEW.id, up.parent_id FROM posts up WHERE up.id = NEW.parent_id AND up.parent_id IS NOT NULL AND NEW.visibility = 'public';
  INSERT INTO thread_index_under (parent_id, who)
    SELECT NEW.parent_id, json_object(CAST(NEW.author_id AS TEXT), 1) FROM thread_index_nested WHERE post_id = NEW.id
    ON CONFLICT (parent_id) DO UPDATE SET who = json_set(who, '$."' || NEW.author_id || '"', COALESCE(json_extract(who, '$."' || NEW.author_id || '"'), 0) + 1);
  -- A new row when the thread's last one is full.
  INSERT INTO thread_index (root_id, first_id, n, newest, who, words)
    SELECT t.root_id, NEW.id, 0, NEW.created_at, char(30), char(30) FROM (SELECT COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = NEW.id), NEW.parent_id) AS root_id) t
    WHERE NEW.visibility = 'public' AND NEW.parent_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM thread_index i WHERE i.root_id = t.root_id
      AND i.first_id = (SELECT MAX(first_id) FROM thread_index WHERE root_id = t.root_id AND first_id <= NEW.id)
      AND ((i.n < 200 AND length(i.words) < 48000) OR EXISTS (SELECT 1 FROM thread_index later WHERE later.root_id = t.root_id AND later.first_id > NEW.id)));
  UPDATE thread_index SET n = n + 1, newest = MAX(newest, NEW.created_at),
      who = who || NEW.parent_id || ' @' || NEW.author_id || ' ' || NEW.id || ' ' || NEW.created_at || char(30),
      words = words || NEW.id || char(31) || CASE WHEN length(words) < 400000 THEN lower(replace(substr(NEW.body, 1, 20000), char(30), ' ')) ELSE '' END || char(30)
    WHERE NEW.visibility = 'public' AND root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = NEW.id), NEW.parent_id)
      AND first_id = (SELECT MAX(first_id) FROM thread_index WHERE root_id = COALESCE((SELECT root_id FROM thread_index_nested WHERE post_id = NEW.id), NEW.parent_id)
        AND first_id <= NEW.id);
END;

-- A reply moved with the ones under it, whose rows don't change: this has the
-- trigger above look at each of them.
CREATE TRIGGER IF NOT EXISTS thread_index_moved
AFTER UPDATE OF parent_id ON posts
WHEN OLD.parent_id IS NOT NEW.parent_id
BEGIN
  UPDATE posts SET author_id = author_id WHERE parent_id = NEW.id AND visibility = 'public';
END;

-- What's already there, 200 replies to a row. Running it twice changes nothing.
DELETE FROM thread_index;
DELETE FROM thread_index_nested;
DELETE FROM thread_index_under;
INSERT INTO thread_index_nested (post_id, root_id)
  SELECT p.id, up.parent_id FROM posts p JOIN posts up ON up.id = p.parent_id WHERE p.visibility = 'public' AND up.parent_id IS NOT NULL;
INSERT INTO thread_index_under (parent_id, who)
  SELECT parent_id, json_group_object(CAST(author_id AS TEXT), n) FROM
    (SELECT p.parent_id, p.author_id, COUNT(*) AS n FROM thread_index_nested t JOIN posts p ON p.id = t.post_id GROUP BY p.parent_id, p.author_id)
  GROUP BY parent_id;
INSERT INTO thread_index (root_id, first_id, n, newest, who, words)
  WITH reply AS (
    SELECT COALESCE(t.root_id, p.parent_id) AS root_id, p.id, p.parent_id, p.author_id, p.created_at, lower(replace(substr(p.body, 1, 20000), char(30), ' ')) AS text
    FROM posts p LEFT JOIN thread_index_nested t ON t.post_id = p.id
    WHERE p.parent_id IS NOT NULL AND p.visibility = 'public'
  ), numbered AS (
    SELECT *, (row_number() OVER (PARTITION BY root_id ORDER BY id) - 1) / 200 AS part FROM reply
  ), sized AS (
    SELECT *, sum(length(text)) OVER (PARTITION BY root_id, part ORDER BY id) AS so_far FROM numbered
  )
  SELECT root_id, MIN(id), COUNT(*), MAX(created_at),
    char(30) || group_concat(parent_id || ' @' || author_id || ' ' || id || ' ' || created_at, char(30)) || char(30),
    char(30) || group_concat(id || char(31) || CASE WHEN so_far < 400000 THEN text ELSE '' END, char(30)) || char(30)
  FROM sized GROUP BY root_id, part;
