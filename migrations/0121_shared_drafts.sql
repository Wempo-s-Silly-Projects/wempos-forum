-- 0121_shared_drafts.sql: drafts staff write together before one of them
-- publishes (Discourse-parity A8, the "shared-drafts" module, off by default;
-- api/shared-drafts.ts). Staff only, always. author_id goes NULL if the
-- author's account is deleted (the draft stays for the team). claimed_at is a
-- short lease so two admins can't publish the same draft at once.
CREATE TABLE IF NOT EXISTS shared_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  board TEXT,
  claimed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shared_drafts_updated ON shared_drafts (updated_at DESC, id DESC);
