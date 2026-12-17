-- 0118_post_policies.sql: policy posts members accept (Discourse-parity C7,
-- the "discourse-policy" module, off by default; api/policy.ts). An admin
-- turns a root post into a policy; members who can see it press "I accept".
-- Bumping the version asks everyone to accept again (old acceptances stay,
-- at their old version). Stopping the policy drops it and its acceptances.
-- Acceptances go with the member's account; the policy stays when the admin
-- who made it leaves (created_by goes NULL).
CREATE TABLE IF NOT EXISTS post_policies (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS policy_acceptances (
  post_id INTEGER NOT NULL REFERENCES post_policies(post_id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  accepted_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_policy_acceptances_user ON policy_acceptances (user_id);
