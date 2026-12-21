-- 0128: optional recovery email (2026-12-20). Wempo: "we are going to collect
-- emails now for password recovery". Used ONLY to send password reset links
-- and account security notices; never shown to other members or staff, never
-- used for marketing.
--
-- account_emails holds an address only after its owner clicked the verify
-- link, one per account. The same address may sit on several accounts, so
-- adding one never tells anybody it's already in use. email is stored
-- trimmed and lowercased (the lookup key). consent_version records which
-- wording of the "use this address for resets and notices only" box was
-- ticked.
CREATE TABLE account_emails (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  consent_version TEXT NOT NULL,
  verified_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_account_emails_email ON account_emails(email);

-- Single-use links. Only a SHA-256 of the token is stored; the token itself
-- is only in the email. 'verify' rows carry the address waiting to be
-- confirmed (24 hours); 'reset' rows carry none (30 minutes). Rows are
-- deleted when used, replaced, or by the daily sweep once expired.
CREATE TABLE email_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
  email TEXT CHECK (email IS NULL OR length(email) BETWEEN 3 AND 254),
  consent_version TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_email_tokens_user ON email_tokens(user_id, purpose);
CREATE INDEX idx_email_tokens_expires ON email_tokens(expires_at);

-- Send counter for the quiet caps (per account per hour/day, whole site per
-- day). No address and no content: just who and when. Pruned after 2 days.
CREATE TABLE email_sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('verify', 'reset', 'notice')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_email_sends_user ON email_sends(user_id, created_at);
CREATE INDEX idx_email_sends_created ON email_sends(created_at);
