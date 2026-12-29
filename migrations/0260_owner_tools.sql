-- 0260: handing the forum over, getting back in, and the staff action log.
--
-- ownership_offers holds at most one offer: the owner offers the forum to an
-- admin, who accepts or not before it runs out (api/ownership.js).
CREATE TABLE ownership_offers (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- An offer ends when either side's role changes. (The role statement itself
-- still sees it: this runs after.)
CREATE TRIGGER ownership_offer_ends AFTER UPDATE OF role ON users
WHEN NEW.role <> OLD.role
BEGIN
  DELETE FROM ownership_offers WHERE from_id = OLD.id OR to_id = OLD.id;
END;

-- The forum always has an owner: hand it over before deleting the account.
-- The worker turns this into a 409 (owner_must_stay).
CREATE TRIGGER owner_must_stay BEFORE DELETE ON users
WHEN OLD.role = 'admin'
BEGIN
  SELECT RAISE(ABORT, 'owner_must_stay');
END;

-- An OWNER_RECOVERY_KEY works once. Only its SHA-256 is kept.
CREATE TABLE used_recovery_keys (
  key_hash TEXT PRIMARY KEY CHECK (length(key_hash) = 64),
  used_at INTEGER NOT NULL
);

-- Who on staff did what, and when (api/core/staff-log.js). The route says
-- what it was; what they typed isn't kept. Rows go after a year.
CREATE TABLE staff_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL CHECK (length(path) <= 300),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_staff_actions_time ON staff_actions (created_at);
