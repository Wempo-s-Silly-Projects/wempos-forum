-- 0134_push_subscriptions.sql: phone notifications (Web Push) for members who
-- turn them on (api/push.ts, docs/push-notifications.md).
--
-- Additive only: three new tables, nothing dropped, nothing rewritten.
--
-- push_subscriptions: one row per browser/device that said yes. endpoint is
-- the push service URL the browser gave us (unique: a device belongs to the
-- last account that turned notifications on in it). p256dh and auth are the
-- browser's public encryption key and auth secret (RFC 8291); they are not
-- the forum's secrets, but they and the endpoint never leave the server (the
-- export and the device list show only the label and the times).
-- last_success_at = the last push the service accepted. A 404/410 from the
-- push service deletes the row. Rows cascade away with the account.
-- session_hash is the sign-in the browser said yes in: when that session ends
-- (sign out, "sign out everywhere", a password reset, a ban), the row goes
-- with it, so nobody keeps getting notifications from an account they lost.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE CHECK (length(endpoint) BETWEEN 1 AND 1024),
  p256dh TEXT NOT NULL CHECK (length(p256dh) BETWEEN 1 AND 128),
  auth TEXT NOT NULL CHECK (length(auth) BETWEEN 1 AND 64),
  label TEXT NOT NULL DEFAULT '' CHECK (length(label) <= 60),
  created_at INTEGER NOT NULL,
  last_success_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_session ON push_subscriptions(session_hash);

-- push_prefs: which kinds may buzz the phone. No row = replies, mentions and
-- private messages all on, and a private message shows NO sender and NO
-- text on the lock screen (dm_preview 'none'). 'sender' adds who it's from;
-- 'text' adds who and the start of the message.
CREATE TABLE IF NOT EXISTS push_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  reply INTEGER NOT NULL DEFAULT 1 CHECK (reply IN (0, 1)),
  mention INTEGER NOT NULL DEFAULT 1 CHECK (mention IN (0, 1)),
  dm INTEGER NOT NULL DEFAULT 1 CHECK (dm IN (0, 1)),
  dm_preview TEXT NOT NULL DEFAULT 'none' CHECK (dm_preview IN ('none', 'sender', 'text')),
  updated_at INTEGER NOT NULL
);

-- push_daily: totals per UTC day and kind, for the staff page. Never who.
-- sent = the push service took it, failed = it didn't, gone = the device had
-- dropped its subscription (404/410), opened = tapped within an hour.
CREATE TABLE IF NOT EXISTS push_daily (
  day TEXT NOT NULL CHECK (length(day) = 10),
  kind TEXT NOT NULL CHECK (kind IN ('reply', 'mention', 'thread', 'dm')),
  sent INTEGER NOT NULL DEFAULT 0,
  failed INTEGER NOT NULL DEFAULT 0,
  gone INTEGER NOT NULL DEFAULT 0,
  opened INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind)
) WITHOUT ROWID;
