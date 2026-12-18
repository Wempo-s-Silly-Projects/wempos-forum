-- 0122_api_keys.sql: members' read-only API keys (Discourse-parity G7, the
-- "user-api-keys" module, off by default; api/api-keys.ts). Only the SHA-256
-- digest of a key is stored (the key itself is shown once, at creation), plus
-- a short prefix so a member can tell their keys apart. Deleting the account
-- deletes its keys. scopes is a comma list from a fixed allow-list in code.
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_prefix TEXT NOT NULL,
  scopes TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys (user_id, id DESC);
