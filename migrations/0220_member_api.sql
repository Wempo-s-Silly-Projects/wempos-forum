-- 0220_member_api.sql: what the "member-api" and "webhooks" modules keep, both
-- off by default. New tables only; nothing else in the forum reads them.

-- Requests per key per UTC day (api/core/key-usage.js). The member is in the
-- key too, so deleting an API key and making a new one doesn't start the day
-- over. Kept for 35 days.
CREATE TABLE IF NOT EXISTS api_key_usage (
  day TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key_id INTEGER NOT NULL,
  requests INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, user_id, key_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_api_key_usage_user ON api_key_usage (user_id);

-- Addresses the forum calls when something happens (api/webhooks.js). events
-- is a comma list from a fixed list in code. The secret that signs the calls is
-- made from salt and PASSWORD_PEPPER, so it isn't in here. failures counts the
-- tries in a row that failed; off_at is set when it was switched off for that.
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  events TEXT NOT NULL,
  salt TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  last_status INTEGER,
  last_sent_at INTEGER,
  off_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_webhooks_user ON webhooks (user_id);

-- Calls that didn't arrive and get another try. Only ids: what a call says is
-- read, and checked again, at the moment it is sent. subject_id is a post or a
-- report, and type says which. A row goes away once the call arrived.
CREATE TABLE IF NOT EXISTS webhook_calls (
  webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  subject_id INTEGER NOT NULL,
  attempts INTEGER NOT NULL,
  next_at INTEGER NOT NULL,
  PRIMARY KEY (webhook_id, type, subject_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_webhook_calls_next ON webhook_calls (next_at);
