-- 0105_chat_link_codes.sql: one-time codes for linking a Wempo Chat account
-- to a forum account (api/chat-link.mjs).
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
-- A code lives for a minute, works once, and only its SHA-256 is stored.
-- state_hash ties it to the one link attempt the chat started.
CREATE TABLE IF NOT EXISTS chat_link_codes (
  code_hash TEXT PRIMARY KEY CHECK (length(code_hash) = 64),
  state_hash TEXT NOT NULL CHECK (length(state_hash) = 64),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_link_codes_expires ON chat_link_codes (expires_at);
