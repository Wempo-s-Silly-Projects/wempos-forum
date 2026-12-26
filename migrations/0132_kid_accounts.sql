-- 0132: kid accounts with a parent's consent (2026-12-21). Wempo: "9+".
-- COPPA (16 CFR 312) path for U.S. kids aged 9-12, behind the owner switch
-- kid_accounts_enabled (OFF by default; 13+ stays the rule until a responsible
-- adult reviews it). Design: docs/kid-accounts.md.
--
-- NEVER stored anywhere here: a birthdate, a birth month or year, an age.
-- The age GROUP lives in member_facts.age_bracket ('9-12', 0131) only.
--
-- kid_requests: the only thing taken before consent is the parent's email
-- (312.5(c)(1)), sealed with AES-GCM (api/core/parent-email-box.ts), plus the
-- U.S. state the kid picked (so the account's member facts are complete).
-- No username, password or account exists until a reviewer approves the
-- signed form AND the kid finishes setup. Unapproved rows go after 14 days.
CREATE TABLE kid_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE CHECK (length(code) BETWEEN 6 AND 16),
  parent_email TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT '' CHECK (length(region) <= 2),
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'parent_ticked', 'approved')),
  public_posts_ok INTEGER NOT NULL DEFAULT 0 CHECK (public_posts_ok IN (0, 1)),
  dms_ok INTEGER NOT NULL DEFAULT 0 CHECK (dms_ok IN (0, 1)),
  created_at INTEGER NOT NULL,
  ticked_at INTEGER,
  approved_at INTEGER,
  reviewer_id INTEGER
);
CREATE INDEX idx_kid_requests_created ON kid_requests(status, created_at);

-- Short-lived links. Only a SHA-256 of the token is stored.
-- consent: the parent's notice + tick page (14 days). setup: the kid picks a
-- username and password after approval (14 days). parent: the parent
-- dashboard (30 minutes; an action that changes anything uses it up).
CREATE TABLE kid_tokens (
  token_hash TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('consent', 'setup', 'parent')),
  request_id INTEGER REFERENCES kid_requests(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK ((request_id IS NULL) <> (user_id IS NULL))
);
CREATE INDEX idx_kid_tokens_expires ON kid_tokens(expires_at);
CREATE INDEX idx_kid_tokens_request ON kid_tokens(request_id);
CREATE INDEX idx_kid_tokens_user ON kid_tokens(user_id);

-- A live kid account. parent_email is re-sealed to the user id. dms_allowed
-- is the one limit a parent may loosen. 'suspended' = the parent stopped
-- collection (312.6(a)(2)): nothing new is collected, nothing is deleted.
CREATE TABLE kid_accounts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  parent_email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'suspended')),
  dms_allowed INTEGER NOT NULL DEFAULT 0 CHECK (dms_allowed IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Proof we asked (312.5): kept 3 years after the account closes. No child
-- data beyond the user id; no FK on purpose, so the record outlives the
-- account. method is the signed form (Wempo's pick, 2026-12-21).
CREATE TABLE parental_consents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_code TEXT NOT NULL,
  user_id INTEGER,
  method TEXT NOT NULL CHECK (method IN ('signed_form')),
  public_posts_ok INTEGER NOT NULL CHECK (public_posts_ok IN (0, 1)),
  dms_ok INTEGER NOT NULL CHECK (dms_ok IN (0, 1)),
  reviewer_id INTEGER NOT NULL,
  consented_at INTEGER NOT NULL,
  revoked_at INTEGER,
  closed_at INTEGER
);
CREATE INDEX idx_parental_consents_user ON parental_consents(user_id);
CREATE INDEX idx_parental_consents_closed ON parental_consents(closed_at);

-- Every change to a kid account's limits, and who made it.
CREATE TABLE kid_limit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  change TEXT NOT NULL CHECK (length(change) BETWEEN 1 AND 40),
  changed_by TEXT NOT NULL CHECK (changed_by IN ('parent', 'owner')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_kid_limit_log_user ON kid_limit_log(user_id);
