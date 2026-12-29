-- 0133_fediverse.sql: ActivityPub federation (api/fediverse/*). Off until the
-- owner turns it on (site_settings key 'fediverse.enabled').
--
-- fedi_sent is the ledger of every local post the forum has decided about:
-- 'live' (sent out), 'withheld' (not federatable when checked) or 'deleted'
-- (a Delete went out). The minute sweep rechecks rows oldest-checked first;
-- the triggers below set checked_at = 0 so anything that may have become
-- private (hidden, deleted, banned, unlisted, held for approval, kid account,
-- opted out) is rechecked on the very next sweep, from every code path.

CREATE TABLE IF NOT EXISTS fedi_keys (
  id TEXT PRIMARY KEY,
  public_pem TEXT NOT NULL,
  private_sealed TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS fedi_member_prefs (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  opt_out INTEGER NOT NULL DEFAULT 0 CHECK (opt_out IN (0, 1)),
  updated_at INTEGER NOT NULL
);

-- Remote actors we have seen (key cache). One row per actor URL.
CREATE TABLE IF NOT EXISTS fedi_actors (
  id TEXT PRIMARY KEY CHECK (length(id) <= 500),
  domain TEXT NOT NULL CHECK (length(domain) <= 253),
  handle TEXT NOT NULL DEFAULT '' CHECK (length(handle) <= 300),
  name TEXT NOT NULL DEFAULT '' CHECK (length(name) <= 200),
  inbox TEXT NOT NULL CHECK (length(inbox) <= 500),
  shared_inbox TEXT CHECK (shared_inbox IS NULL OR length(shared_inbox) <= 500),
  key_id TEXT NOT NULL DEFAULT '' CHECK (length(key_id) <= 600),
  public_pem TEXT NOT NULL DEFAULT '' CHECK (length(public_pem) <= 4000),
  fetched_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fedi_actors_domain ON fedi_actors (domain);

CREATE TABLE IF NOT EXISTS fedi_followers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board TEXT NOT NULL,
  actor_id TEXT NOT NULL CHECK (length(actor_id) <= 500),
  inbox TEXT NOT NULL CHECK (length(inbox) <= 500),
  follow_id TEXT NOT NULL DEFAULT '' CHECK (length(follow_id) <= 600),
  created_at INTEGER NOT NULL,
  UNIQUE (board, actor_id)
);
CREATE INDEX IF NOT EXISTS idx_fedi_followers_actor ON fedi_followers (actor_id);

CREATE TABLE IF NOT EXISTS fedi_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('domain', 'actor')),
  value TEXT NOT NULL CHECK (length(value) BETWEEN 1 AND 500),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (kind, value)
);
CREATE INDEX IF NOT EXISTS idx_fedi_blocks_created_by ON fedi_blocks (created_by);

-- Remote threads (parent_post_id NULL, board set) and remote replies.
-- Text only (remote HTML is flattened to text on arrival), capped length.
CREATE TABLE IF NOT EXISTS fedi_remote_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ap_id TEXT NOT NULL UNIQUE CHECK (length(ap_id) <= 600),
  actor_id TEXT NOT NULL CHECK (length(actor_id) <= 500),
  domain TEXT NOT NULL CHECK (length(domain) <= 253),
  board TEXT NOT NULL,
  root_post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  parent_post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  parent_remote_id INTEGER REFERENCES fedi_remote_posts(id) ON DELETE CASCADE,
  root_remote_id INTEGER REFERENCES fedi_remote_posts(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '' CHECK (length(title) <= 300),
  text TEXT NOT NULL CHECK (length(text) <= 6000),
  status TEXT NOT NULL CHECK (status IN ('pending', 'visible', 'hidden', 'deleted')),
  created_at INTEGER NOT NULL,
  edited_at INTEGER,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_fedi_remote_root ON fedi_remote_posts (root_post_id, status, id);
CREATE INDEX IF NOT EXISTS idx_fedi_remote_parent ON fedi_remote_posts (parent_post_id);
CREATE INDEX IF NOT EXISTS idx_fedi_remote_parent_remote ON fedi_remote_posts (parent_remote_id);
CREATE INDEX IF NOT EXISTS idx_fedi_remote_root_remote ON fedi_remote_posts (root_remote_id, status, id);
CREATE INDEX IF NOT EXISTS idx_fedi_remote_board ON fedi_remote_posts (board, status, id);
CREATE INDEX IF NOT EXISTS idx_fedi_remote_status ON fedi_remote_posts (status, created_at);
CREATE INDEX IF NOT EXISTS idx_fedi_remote_actor ON fedi_remote_posts (actor_id);
CREATE INDEX IF NOT EXISTS idx_fedi_remote_domain ON fedi_remote_posts (domain, created_at);
CREATE INDEX IF NOT EXISTS idx_fedi_remote_decided_by ON fedi_remote_posts (decided_by);

-- Likes/upvotes from outside on local posts. One per actor per post.
CREATE TABLE IF NOT EXISTS fedi_likes (
  ap_id TEXT PRIMARY KEY CHECK (length(ap_id) <= 600),
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL CHECK (length(actor_id) <= 500),
  created_at INTEGER NOT NULL,
  UNIQUE (post_id, actor_id)
);
CREATE INDEX IF NOT EXISTS idx_fedi_likes_actor ON fedi_likes (actor_id);

CREATE TABLE IF NOT EXISTS fedi_sent (
  post_id INTEGER PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('live', 'withheld', 'deleted')),
  content_hash TEXT NOT NULL DEFAULT '',
  board TEXT NOT NULL DEFAULT 'general',
  author_id INTEGER,
  root_id INTEGER,
  version INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL,
  checked_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_fedi_sent_checked ON fedi_sent (checked_at);
CREATE INDEX IF NOT EXISTS idx_fedi_sent_author ON fedi_sent (author_id);
CREATE INDEX IF NOT EXISTS idx_fedi_sent_root ON fedi_sent (root_id);

-- Outgoing delivery chunks: one activity to at most a few inboxes, so one
-- queue message or sweep step stays inside the free plan's CPU time.
CREATE TABLE IF NOT EXISTS fedi_deliveries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity TEXT NOT NULL CHECK (length(activity) <= 60000),
  signer TEXT NOT NULL,
  inboxes TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sending', 'done', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fedi_deliveries_due ON fedi_deliveries (status, next_at);

-- Inbound activity ids already handled (dedupe; pruned after two days).
CREATE TABLE IF NOT EXISTS fedi_seen (
  ap_id TEXT PRIMARY KEY CHECK (length(ap_id) <= 600),
  seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fedi_seen_at ON fedi_seen (seen_at);

-- Recheck triggers: anything that can make a sent post private puts it (and
-- the replies under it) at the front of the sweep.
CREATE TRIGGER IF NOT EXISTS fedi_recheck_post_update
AFTER UPDATE OF visibility, staged_at, body, parent_id, board, edited_at ON posts
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE post_id = NEW.id OR root_id = NEW.id
    OR post_id IN (SELECT id FROM posts WHERE parent_id = NEW.id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_post_delete
AFTER DELETE ON posts
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE post_id = OLD.id OR root_id = OLD.id;
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_ban_insert
AFTER INSERT ON bans
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL)
    OR post_id IN (SELECT r.id FROM posts r JOIN posts p ON r.parent_id = p.id WHERE p.author_id = NEW.user_id);
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_ban_update
AFTER UPDATE ON bans
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL);
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_settings
AFTER INSERT ON site_settings
WHEN NEW.key LIKE 'unlisted.%' OR NEW.key LIKE 'hide_profile.%'
BEGIN
  UPDATE fedi_sent SET checked_at = 0
    WHERE root_id = CAST(substr(NEW.key, instr(NEW.key, '.') + 1) AS INTEGER)
       OR post_id = CAST(substr(NEW.key, instr(NEW.key, '.') + 1) AS INTEGER)
       OR author_id = CAST(substr(NEW.key, instr(NEW.key, '.') + 1) AS INTEGER);
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_approval
AFTER INSERT ON post_approvals
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE post_id = NEW.post_id OR root_id = NEW.post_id;
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_approval_update
AFTER UPDATE ON post_approvals
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE post_id = NEW.post_id OR root_id = NEW.post_id;
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_kid
AFTER INSERT ON kid_accounts
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL);
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_opt_out
AFTER INSERT ON fedi_member_prefs
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL);
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_opt_out_update
AFTER UPDATE ON fedi_member_prefs
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE author_id = NEW.user_id
    OR root_id IN (SELECT id FROM posts WHERE author_id = NEW.user_id AND parent_id IS NULL);
END;

CREATE TRIGGER IF NOT EXISTS fedi_recheck_user_approval
AFTER INSERT ON user_approvals
BEGIN
  UPDATE fedi_sent SET checked_at = 0 WHERE author_id = NEW.user_id;
END;
