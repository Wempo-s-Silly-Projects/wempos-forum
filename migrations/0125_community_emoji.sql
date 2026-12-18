-- 0125: community emoji (2026-12-18). Members upload a small picture under a
-- :name: shortcode; it waits in the desk's media queue until an admin
-- approves it, then anyone can use it in posts, replies and chat.
--
-- The picture lives in the row itself (emoji are capped at 128 KiB, far under
-- D1's row limit), so no chunk table and no R2. A rejected upload is deleted,
-- which frees its name. One name per row across pending and approved, so two
-- members can't queue the same :name:. The uploader goes NULL when their
-- account is deleted; an approved emoji stays usable for everyone.
CREATE TABLE community_emoji (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 32),
  uploader_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  mime TEXT NOT NULL CHECK (mime IN ('image/png', 'image/webp', 'image/gif')),
  data BLOB NOT NULL,
  hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved')),
  version TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at INTEGER
);
CREATE UNIQUE INDEX idx_community_emoji_name ON community_emoji(name);
CREATE INDEX idx_community_emoji_status ON community_emoji(status, created_at);
CREATE INDEX idx_community_emoji_uploader ON community_emoji(uploader_id, status);
