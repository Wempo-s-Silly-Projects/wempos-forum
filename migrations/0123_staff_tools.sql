-- Staff tools that sit next to moderation v4 (Discourse-parity F2 silence, A26
-- bulk actions, A10 move replies, A7 whispers). All four modules are off by
-- default. Create-only: nothing is revoked, hidden, moved or deleted.
--
--   user_silences    a member who can read but not publish (module user-silence)
--   mod_staff_events the mod log's second table: staff actions that are not part
--                    of a case. mod_case_events.action is a fixed CHECK list and
--                    0100 is shipped, so these get a sibling with the same shape.
--   whispers         staff-only notes inside a thread (module whispers). A table
--                    of their own on purpose: no posts query can ever return one.

CREATE TABLE IF NOT EXISTS user_silences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoked_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_user_silences_active ON user_silences (user_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS mod_staff_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN ('silence', 'unsilence', 'bulk_hide', 'move', 'whisper', 'whisper_delete')),
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 500),
  before_json TEXT,
  after_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mod_staff_events_recent ON mod_staff_events (id DESC);

CREATE TABLE IF NOT EXISTS whispers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  root_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_whispers_root ON whispers (root_id, id);
