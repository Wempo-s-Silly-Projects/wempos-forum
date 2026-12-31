-- 0241_fediverse_limits.sql: a new ledger for the fediverse module and a count
-- of what comes in, after a review of 0240. Only adds things. Needed before the
-- module is switched on; while it's off nothing here matters.
--
-- fedi_ledger replaces 0240's fedi_sent, which stays empty and unused: its
-- trigger flagged every reply in a thread whenever the first post was edited.
-- One row per post the forum has decided about: 'live' (sent out), 'withheld'
-- (may not go out) or 'deleted' (a Delete went out). checked_at = 0 means "look
-- again on the next sweep" and NULL "only when something changes".
CREATE TABLE IF NOT EXISTS fedi_ledger (
  post_id INTEGER PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('live', 'withheld', 'deleted')),
  content_hash TEXT NOT NULL DEFAULT '',
  board TEXT NOT NULL,
  author_id INTEGER,
  root_id INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  checked_at INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_fedi_ledger_due ON fedi_ledger (checked_at) WHERE checked_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_fedi_ledger_author ON fedi_ledger (author_id);
CREATE INDEX IF NOT EXISTS idx_fedi_ledger_root ON fedi_ledger (root_id);

-- Every inbox one of our posts was ever sent to, also once it stopped following,
-- so a Delete can go to all of them.
CREATE TABLE IF NOT EXISTS fedi_reached (
  inbox TEXT PRIMARY KEY CHECK (length(inbox) <= 500),
  since INTEGER NOT NULL
) WITHOUT ROWID;

-- What came in per day: `who` is the sending site (example.org for all its
-- subdomains) or '*' for everybody together.
CREATE TABLE IF NOT EXISTS fedi_budget (
  day INTEGER NOT NULL,
  who TEXT NOT NULL CHECK (length(who) <= 253),
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, who)
) WITHOUT ROWID;

-- Anything that can change whether a post may be out there flags it and
-- everything under it.
CREATE TRIGGER IF NOT EXISTS fedi_ledger_post_text
AFTER UPDATE OF body, edited_at ON posts
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE post_id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_post_reach
AFTER UPDATE OF visibility, staged_at, parent_id, board ON posts
WHEN OLD.visibility IS NOT NEW.visibility OR OLD.staged_at IS NOT NEW.staged_at
  OR OLD.parent_id IS NOT NEW.parent_id OR OLD.board IS NOT NEW.board
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE post_id = NEW.id OR root_id = NEW.id
    OR post_id IN (SELECT id FROM posts WHERE parent_id = NEW.id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_post_delete
AFTER DELETE ON posts
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE post_id = OLD.id OR root_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_approval_insert
AFTER INSERT ON post_approvals
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE post_id = NEW.post_id OR root_id = NEW.post_id
    OR post_id IN (SELECT id FROM posts WHERE parent_id = NEW.post_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_approval_update
AFTER UPDATE ON post_approvals
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE post_id = NEW.post_id OR root_id = NEW.post_id
    OR post_id IN (SELECT id FROM posts WHERE parent_id = NEW.post_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_ban_insert
AFTER INSERT ON bans
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_ban_update
AFTER UPDATE ON bans
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_kid
AFTER INSERT ON kid_accounts
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_choice_insert
AFTER INSERT ON fedi_member_prefs
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_choice_update
AFTER UPDATE ON fedi_member_prefs
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_member_approval_insert
AFTER INSERT ON user_approvals
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_member_approval_update
AFTER UPDATE ON user_approvals
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_age_insert
AFTER INSERT ON member_facts WHEN NEW.age_bracket IN ('under', '9-12')
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_age_update
AFTER UPDATE OF age_bracket ON member_facts WHEN OLD.age_bracket IS NOT NEW.age_bracket
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_unlisted
AFTER INSERT ON site_settings WHEN NEW.key LIKE 'unlisted.%'
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE post_id = CAST(substr(NEW.key, 10) AS INTEGER) OR root_id = CAST(substr(NEW.key, 10) AS INTEGER)
    OR post_id IN (SELECT id FROM posts WHERE parent_id = CAST(substr(NEW.key, 10) AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_listed_again
AFTER DELETE ON site_settings WHEN OLD.key LIKE 'unlisted.%'
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE post_id = CAST(substr(OLD.key, 10) AS INTEGER) OR root_id = CAST(substr(OLD.key, 10) AS INTEGER)
    OR post_id IN (SELECT id FROM posts WHERE parent_id = CAST(substr(OLD.key, 10) AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_hidden_profile
AFTER INSERT ON site_settings WHEN NEW.key LIKE 'hide_profile.%'
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE author_id = CAST(substr(NEW.key, 14) AS INTEGER)
    OR root_id IN (SELECT id FROM posts WHERE author_id = CAST(substr(NEW.key, 14) AS INTEGER) AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = CAST(substr(NEW.key, 14) AS INTEGER));
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_hiding_allowed
AFTER INSERT ON site_settings WHEN NEW.key = 'setting.allow_users_to_hide_profile'
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE state = 'live';
END;

CREATE TRIGGER IF NOT EXISTS fedi_ledger_hiding_allowed_update
AFTER UPDATE OF value ON site_settings
WHEN NEW.key = 'setting.allow_users_to_hide_profile' AND OLD.value IS NOT NEW.value
BEGIN
  UPDATE fedi_ledger SET checked_at = 0 WHERE state = 'live';
END;
