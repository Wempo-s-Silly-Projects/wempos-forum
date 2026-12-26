-- 0250: illegal-content reports from anyone (2026-12-26).
--
-- illegal_notices: reports of illegal content (EU Digital Services Act,
-- Regulation (EU) 2022/2065, Art. 16; UK Online Safety Act 2023, s. 20 and
-- s. 21), filed from /report-illegal by anyone, signed in or not. It holds
-- what Art. 16(2) asks for: where the content is, why it's illegal, a
-- good-faith statement (good_faith = 1) and, only if the person chooses to
-- give them, a name and an email. Never the material itself, never an age,
-- and no account id, so nothing here says which member filed it.
--
-- ref_hash: SHA-256 of the reference code shown once after filing. The code
-- is the only way to check the outcome; it is never stored.
-- post_ids: JSON list of the forum post numbers named in the locations.
-- complaint / complained_at: "you got it wrong", once per report, after a
-- "no action" decision. It reopens the report; first_decided_at and
-- first_decided_by keep who decided before that and when.
-- One year after the decision (personal_cleared_at) the daily cron clears the
-- name, email and every free-text column. Kind, post numbers, the decision
-- and the dates stay as the record.
CREATE TABLE illegal_notices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref_hash TEXT NOT NULL UNIQUE CHECK (length(ref_hash) = 64),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
  kind TEXT NOT NULL DEFAULT 'other' CHECK (length(kind) BETWEEN 1 AND 30),
  locations TEXT NOT NULL CHECK (length(locations) <= 2000),
  post_ids TEXT NOT NULL DEFAULT '[]' CHECK (length(post_ids) <= 500),
  reason TEXT NOT NULL CHECK (length(reason) <= 2000),
  law TEXT NOT NULL DEFAULT '' CHECK (length(law) <= 200),
  good_faith INTEGER NOT NULL CHECK (good_faith = 1),
  name TEXT CHECK (name IS NULL OR length(name) BETWEEN 1 AND 200),
  email TEXT CHECK (email IS NULL OR length(email) BETWEEN 1 AND 320),
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decision_note TEXT NOT NULL DEFAULT '' CHECK (length(decision_note) <= 500),
  hidden_posts INTEGER NOT NULL DEFAULT 0,
  complaint TEXT NOT NULL DEFAULT '' CHECK (length(complaint) <= 2000),
  complained_at INTEGER,
  first_decided_at INTEGER,
  first_decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  personal_cleared_at INTEGER
);
CREATE INDEX idx_illegal_notices_status ON illegal_notices(status, created_at);
-- Counts the day's receipts (api/illegal-report-mail.ts).
CREATE INDEX idx_illegal_notices_emailed ON illegal_notices(created_at) WHERE email IS NOT NULL;
CREATE INDEX idx_illegal_notices_decided ON illegal_notices(decided_at) WHERE personal_cleared_at IS NULL;
