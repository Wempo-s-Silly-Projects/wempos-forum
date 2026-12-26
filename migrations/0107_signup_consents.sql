-- 0107_signup_consents.sql: what each new member agreed to at sign-up
-- (api/core/signup-consent.mjs). One row per account, written on register.
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
-- country = the country the form was filled in for (guessed from the
-- connection, correctable by the person); detected_country = the guess.
-- mode 'itemized' (KR, CN: separate boxes) or 'combined' (one box).
-- items = comma list of what was ticked; notice_version = which wording
-- (CONSENT_NOTICE_VERSION). Older accounts have no row.
CREATE TABLE IF NOT EXISTS signup_consents (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  country TEXT NOT NULL DEFAULT '',
  detected_country TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL CHECK (mode IN ('itemized', 'combined')),
  items TEXT NOT NULL,
  notice_version TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
