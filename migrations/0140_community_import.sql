-- 0140: community import (2026-12-26). Moves a Discord server or an old
-- forum into this forum, with the owner's agreement. Readers turn a source
-- into the neutral bundle (api/import/bundle.ts); the one writer
-- (api/import/writer.ts) puts it in here, inside a daily write budget, and
-- can stop and pick up again any time.
--
-- Indexes are kept to the bare minimum: on the free plan every index entry
-- is one more written row. The WITHOUT ROWID maps store their primary key
-- as the table itself, so they cost one row per entry.
--
-- No message text is stored in these tables: posts live in posts, and the
-- missing list carries only ids, places and short details (file names).

-- One run of an import. cursor_json says where the writer stopped;
-- budget_day/budget_used count today's written rows (UTC day).
CREATE TABLE import_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL CHECK (source IN ('discord', 'phpbb', 'xenforo', 'nodebb', 'discourse', 'mybb', 'flarum')),
  status TEXT NOT NULL DEFAULT 'scanning'
    CHECK (status IN ('scanning', 'scanned', 'importing', 'paused', 'done', 'failed', 'cancelled')),
  community_name TEXT NOT NULL DEFAULT '' CHECK (length(community_name) <= 200),
  settings_json TEXT NOT NULL DEFAULT '{}',
  scan_json TEXT,
  cursor_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_error TEXT,
  rows_written_total INTEGER NOT NULL DEFAULT 0,
  budget_day TEXT,
  budget_used INTEGER NOT NULL DEFAULT 0
);

-- Old member -> placeholder account. claim_code_hash: SHA-256 of the code
-- the person uses to claim the account (never the code itself).
CREATE TABLE import_members (
  job_id INTEGER NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claim_code_hash TEXT,
  is_bot INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0, 1)),
  PRIMARY KEY (job_id, source_id)
) WITHOUT ROWID;

-- Old channel/forum -> the tag its topics carry and the board they go on.
-- tag_id is NULL when the forum's tag limit was reached.
CREATE TABLE import_places (
  job_id INTEGER NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  board TEXT NOT NULL DEFAULT 'general',
  tag_id INTEGER REFERENCES forum_tags(id) ON DELETE SET NULL,
  PRIMARY KEY (job_id, source_id)
) WITHOUT ROWID;

-- Source post -> forum post, for replies, re-runs and link rewriting.
CREATE TABLE import_posts (
  job_id INTEGER NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  root_post_id INTEGER NOT NULL,
  PRIMARY KEY (job_id, source_id)
) WITHOUT ROWID;

-- Everything that couldn't come, for the owner's report. Never message text.
CREATE TABLE import_missing (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  reason TEXT NOT NULL,
  source_id TEXT NOT NULL DEFAULT '',
  place TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '' CHECK (length(detail) <= 300)
);
CREATE INDEX idx_import_missing_reason ON import_missing(job_id, reason);
