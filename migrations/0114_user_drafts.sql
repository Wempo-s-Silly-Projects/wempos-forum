-- 0114_user_drafts.sql: server-side drafts (Discourse-parity A23, module server-drafts): a copy of
-- each member's unsent composer text, so it follows them between devices.
-- Owner-keyed; the API caps the key (96 chars), the body (the composer's own
-- 4750-char limit) and the row count per member (max_drafts_per_user), and
-- prunes rows older than delete_drafts_older_than_n_days on every save.
CREATE TABLE IF NOT EXISTS user_drafts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  draft_key TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, draft_key)
);
CREATE INDEX IF NOT EXISTS idx_user_drafts_recent ON user_drafts (user_id, updated_at);
