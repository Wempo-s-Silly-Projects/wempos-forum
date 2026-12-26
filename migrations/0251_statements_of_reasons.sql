-- 0251_statements_of_reasons.sql: one row per moderation decision that
-- restricts a member's content or account (EU DSA Art. 17; also the written
-- record of decisions the UK Online Safety Act asks for). The member reads
-- their own at GET /api/me/statements; api/core/statements.ts writes them, in
-- the same batch as the restriction.
--
-- Apply this BEFORE deploying the code: the insert shares the restriction's
-- transaction, so without the table those staff actions would fail.
--
-- decided_by is for admins only and is never sent to the member. No column
-- holds who reported something, and nothing here may name them.
--
-- user_id cascades: deleting the account deletes its statements, like its
-- cases and bans. Kept 6 months after the restriction ends, 3 years at most
-- (pruneStatements, daily cron).
--
-- Additive only: one new table and two indexes.
CREATE TABLE IF NOT EXISTS moderation_statements (
  id INTEGER PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE CHECK (length(public_id) BETWEEN 8 AND 32),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 40),
  target_kind TEXT NOT NULL CHECK (target_kind IN
    ('post', 'reply', 'account', 'avatar', 'profile_field', 'profile_css', 'image', 'gif', 'emoji', 'lobby', 'dm', 'wall')),
  target_id TEXT NOT NULL CHECK (length(target_id) BETWEEN 1 AND 64),
  restriction TEXT NOT NULL CHECK (restriction IN
    ('removal', 'visibility', 'account_suspension', 'account_termination', 'feature_limit')),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER,
  territory TEXT NOT NULL DEFAULT 'everywhere' CHECK (length(territory) BETWEEN 1 AND 100),
  facts TEXT NOT NULL CHECK (length(facts) BETWEEN 1 AND 500),
  origin TEXT NOT NULL CHECK (origin IN ('notice', 'own_initiative')),
  automated_detection INTEGER NOT NULL DEFAULT 0 CHECK (automated_detection IN (0, 1)),
  automated_decision INTEGER NOT NULL DEFAULT 0 CHECK (automated_decision IN (0, 1)),
  ground TEXT NOT NULL CHECK (ground IN ('legal', 'house_rule')),
  ground_ref TEXT NOT NULL CHECK (length(ground_ref) BETWEEN 1 AND 200),
  explanation TEXT NOT NULL CHECK (length(explanation) BETWEEN 1 AND 1000),
  redress TEXT NOT NULL CHECK (redress IN ('case_appeal', 'ban_appeal', 'contact')),
  case_id TEXT CHECK (case_id IS NULL OR length(case_id) <= 32),
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  reversed_at INTEGER,
  reversal TEXT CHECK (reversal IS NULL OR reversal IN ('overturned', 'appeal', 'restored', 'lifted', 'replaced'))
);

-- The member's list and the admin filter by member.
CREATE INDEX IF NOT EXISTS idx_moderation_statements_user
  ON moderation_statements(user_id, id);

-- Reversals look up the live statements on one target.
CREATE INDEX IF NOT EXISTS idx_moderation_statements_live
  ON moderation_statements(target_id, target_kind) WHERE reversed_at IS NULL;
