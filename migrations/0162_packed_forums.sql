-- 0162: old forums kept in packs.
--
-- A post of its own costs 16 written rows with its indexes, so a million old
-- posts would take the free plan's daily writes for the better part of a
-- year, and wouldn't fit. Old threads nobody writes to are kept together
-- instead: one row holds many whole threads, gzipped
-- (public/js/shared/thread-pack.js says how). A thread becomes ordinary posts
-- when somebody writes to it (api/packed/wake.js).
--
-- Ids come out of the same numbers as posts and users, in one block per
-- import that nothing else will ever get, so a packed post keeps its address
-- when it becomes an ordinary one.

-- One import. 'filling' is invisible to everyone, 'open' is there for
-- everyone who may read it, 'removing' is on its way out. engine is the
-- software whose old addresses lead here (the same as source, for a backup).
CREATE TABLE packed_forums (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 40),
  engine TEXT NOT NULL CHECK (length(engine) BETWEEN 1 AND 40),
  name TEXT NOT NULL DEFAULT '' CHECK (length(name) <= 200),
  old_site TEXT NOT NULL DEFAULT '' CHECK (length(old_site) <= 500),
  status TEXT NOT NULL DEFAULT 'filling' CHECK (status IN ('filling', 'open', 'removing')),
  created_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  opened_at INTEGER,
  file_bytes INTEGER NOT NULL DEFAULT 0,
  first_post INTEGER,
  last_post INTEGER,
  first_member INTEGER,
  last_member INTEGER,
  summary_json TEXT NOT NULL DEFAULT '{}',
  key_json TEXT NOT NULL DEFAULT '{}' -- the hash of the one-time key of `pnpm import:run`, while it fills
);
-- One at a time.
CREATE UNIQUE INDEX idx_packed_forums_filling ON packed_forums(status) WHERE status = 'filling';

-- The threads. A pack is found by any post id in it: the last one that starts
-- at or before that id.
CREATE TABLE packed_threads (
  first_id INTEGER PRIMARY KEY,
  last_id INTEGER NOT NULL,
  data BLOB NOT NULL
);

-- What a list shows of a thread, so a page of twenty doesn't open twenty packs.
CREATE TABLE packed_cards (
  first_id INTEGER PRIMARY KEY,
  last_id INTEGER NOT NULL,
  data BLOB NOT NULL
);

-- The order of a list: thread ids by last activity. scope is 'all', 'tag:<id>'
-- or 'board:<name>', and 'new:' in front of one is the same threads by id;
-- low_* is the last entry of the row.
CREATE TABLE packed_lists (
  forum_id INTEGER NOT NULL,
  scope TEXT NOT NULL,
  low_at INTEGER NOT NULL,
  low_id INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (scope, low_at, low_id)
) WITHOUT ROWID;

-- Old addresses: the old forum's ids, sorted, with ours next to them. kind is
-- 'post', 'topic' or 'member'.
CREATE TABLE packed_links (
  forum_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  first_key TEXT NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (forum_id, kind, first_key)
) WITHOUT ROWID;

-- Old members without an account here yet, by id, and their names (kind
-- 'name', sorted) to find them by when they sign in.
CREATE TABLE packed_members (
  first_id INTEGER PRIMARY KEY,
  last_id INTEGER NOT NULL,
  data BLOB NOT NULL
);
CREATE TABLE packed_names (
  forum_id INTEGER NOT NULL,
  first_key TEXT NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (first_key, forum_id)
) WITHOUT ROWID;

-- Old password hashes, sealed. A table of their own, so they can all go at
-- once and no other query comes near them.
CREATE TABLE packed_secrets (
  first_id INTEGER PRIMARY KEY,
  last_id INTEGER NOT NULL,
  data BLOB NOT NULL
);

-- What couldn't come along, gzipped lines, for the owner's list.
CREATE TABLE packed_missing (
  forum_id INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (forum_id, seq)
) WITHOUT ROWID;

-- Threads somebody wrote to. is_whole: every post of it is in posts now and the
-- pack no longer counts. Otherwise (a very long thread) only some are, and the
-- pack still has the rest: left_json counts those replies per pair of authors,
-- like thread_reply_tally ([level, a, b, n]). is_clean: the pack has been
-- rewritten without what is in posts or gone. posts and woken_at keep one busy
-- day from using up the free plan's writes.
CREATE TABLE packed_awake (
  root_id INTEGER PRIMARY KEY,
  last_id INTEGER NOT NULL,
  is_whole INTEGER NOT NULL CHECK (is_whole IN (0, 1)),
  left_json TEXT NOT NULL DEFAULT '[]',
  is_clean INTEGER NOT NULL DEFAULT 0 CHECK (is_clean IN (0, 1)),
  posts INTEGER NOT NULL DEFAULT 0,
  woken_at INTEGER NOT NULL
);
CREATE INDEX idx_packed_awake_dirty ON packed_awake(root_id) WHERE is_clean = 0;

-- How many old posts and members each member woke today, for their daily share.
-- Yesterday's lines go when the next one wakes something.
CREATE TABLE packed_wakes (
  day INTEGER NOT NULL,
  member_id INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY (day, member_id)
) WITHOUT ROWID;

-- Posts that were removed while their pack still holds a copy.
CREATE TABLE packed_gone (
  post_id INTEGER PRIMARY KEY
);

-- Old members whose posts must go, before they ever had an account here.
CREATE TABLE packed_erased (
  member_id INTEGER PRIMARY KEY,
  is_clean INTEGER NOT NULL DEFAULT 0 CHECK (is_clean IN (0, 1))
);

-- Removing a post that came out of a pack must not bring the packed copy back.
CREATE TRIGGER packed_post_removed
AFTER DELETE ON posts
WHEN EXISTS (SELECT 1 FROM packed_forums f WHERE OLD.id BETWEEN f.first_post AND f.last_post)
BEGIN
  INSERT OR IGNORE INTO packed_gone (post_id) VALUES (OLD.id);
  UPDATE packed_awake SET is_clean = 0 WHERE root_id = (
    SELECT a.root_id FROM packed_awake a WHERE a.root_id <= OLD.id ORDER BY a.root_id DESC LIMIT 1) AND last_id >= OLD.id;
END;


-- The same for an account: whoever closes theirs is gone from the packs too.
CREATE TRIGGER packed_member_removed
AFTER DELETE ON users
WHEN EXISTS (SELECT 1 FROM packed_forums f WHERE OLD.id BETWEEN f.first_member AND f.last_member)
BEGIN
  INSERT OR IGNORE INTO packed_erased (member_id) VALUES (OLD.id);
END;
