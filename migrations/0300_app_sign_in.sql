-- 0300: signing in to the forum's apps through the browser (module app-sign-in,
-- off until the owner switches it on; api/app-signin.js, docs/native-clients.md).
--
-- Additive only: two new tables, nothing dropped, nothing rewritten.
--
-- app_sessions: which sessions belong to an app. The session itself is an
-- ordinary row in sessions; when that one goes (sign out, a new password, a
-- ban, a deleted account), this one goes with it. desk = 1 is an app that may
-- use the admin tools; without it a staff member's app is a plain member.
-- device is what the app calls itself, never checked.
CREATE TABLE IF NOT EXISTS app_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE REFERENCES sessions(token_hash) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app TEXT NOT NULL CHECK (app IN ('cli', 'desktop', 'mobile', 'admin')),
  device TEXT NOT NULL DEFAULT '' CHECK (length(device) <= 40),
  desk INTEGER NOT NULL DEFAULT 0 CHECK (desk IN (0, 1)),
  created_at INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_sessions_user ON app_sessions(user_id);

-- app_signin_codes: a yes on the website, waiting for the app to pick it up. A
-- few minutes at most, and once. Only the code's SHA-256 is kept. challenge is
-- the SHA-256 of a secret only the app that asked has. session_hash is the
-- website session that said yes: when it ends, the code is worth nothing.
CREATE TABLE IF NOT EXISTS app_signin_codes (
  challenge TEXT PRIMARY KEY CHECK (length(challenge) = 43),
  code_hash TEXT NOT NULL CHECK (length(code_hash) = 64),
  session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  app TEXT NOT NULL CHECK (app IN ('cli', 'desktop', 'mobile', 'admin')),
  device TEXT NOT NULL DEFAULT '' CHECK (length(device) <= 40),
  desk INTEGER NOT NULL DEFAULT 0 CHECK (desk IN (0, 1)),
  tries INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_signin_codes_session ON app_signin_codes(session_hash);
CREATE INDEX IF NOT EXISTS idx_app_signin_codes_user ON app_signin_codes(user_id);
CREATE INDEX IF NOT EXISTS idx_app_signin_codes_end ON app_signin_codes(expires_at);
