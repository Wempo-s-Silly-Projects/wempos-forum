-- 0261: handing the forum over, getting back in, and the staff action log.
--
-- This takes 0260's place, which only ever ran on beta. 0260 also had a
-- trigger, owner_must_stay, that made the database refuse to delete the owner.
-- The running code can't live with that during a release or after a rollback,
-- so the app refuses instead (api/core/account-deletion.js). IF NOT EXISTS:
-- a database that had 0260 already has all of this, and keeps its trigger.
--
-- ownership_offers holds at most one offer: the owner offers the forum to an
-- admin, who accepts or not before it runs out (api/ownership.js).
CREATE TABLE IF NOT EXISTS ownership_offers (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- An offer ends when either side's role changes. (The role statement itself
-- still sees it: this runs after.)
CREATE TRIGGER IF NOT EXISTS ownership_offer_ends AFTER UPDATE OF role ON users
WHEN NEW.role <> OLD.role
BEGIN
  DELETE FROM ownership_offers WHERE from_id = OLD.id OR to_id = OLD.id;
END;

-- An OWNER_RECOVERY_KEY works once. Only its SHA-256 is kept.
CREATE TABLE IF NOT EXISTS used_recovery_keys (
  key_hash TEXT PRIMARY KEY CHECK (length(key_hash) = 64),
  used_at INTEGER NOT NULL
);

-- Who on staff did what, and when (api/core/staff-log.js). The route says
-- what it was; what they typed isn't kept. Rows go after a year.
CREATE TABLE IF NOT EXISTS staff_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL CHECK (length(path) <= 300),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_staff_actions_time ON staff_actions (created_at);
