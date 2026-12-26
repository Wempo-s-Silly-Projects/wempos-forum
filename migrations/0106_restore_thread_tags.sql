-- 0106: thread tags are back (owner, 2026-12-16). Recreates forum_tags and
-- thread_tags exactly as 0070 made them. Everything is IF NOT EXISTS: on a
-- database where 0101 never dropped them (production, a fresh local one)
-- this changes nothing and keeps every existing tag; on beta, where the old
-- 0101 dropped the (empty) tables, it builds them again.

-- forum_tags: staff-made thread tags (at most 50, checked by the route);
-- slug [a-z0-9-]{2,24}, label ≤ 24 chars, word-filtered at create.
CREATE TABLE IF NOT EXISTS forum_tags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS forum_tags_creator_idx ON forum_tags (created_by);

-- thread_tags: up to 3 tags per thread ROOT (checked by the route). The
-- (tag_id, post_id) index serves the newest-first tag listing's keyset walk.
CREATE TABLE IF NOT EXISTS thread_tags (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES forum_tags(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, tag_id)
);

CREATE INDEX IF NOT EXISTS thread_tags_tag_idx ON thread_tags (tag_id, post_id);
