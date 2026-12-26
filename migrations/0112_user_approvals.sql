-- 0112_user_approvals.sql: admins approve new members (Discourse-parity E3,
-- the "must-approve-users" module, off by default; api/member-approval.ts).
-- While the module is on, every new sign-up gets a 'pending' row in the same
-- batch as its users row, and createSession refuses a signed-in session to a
-- pending or rejected account. No row means approved, so every member who
-- joined before this needs nothing. Approving keeps the row as 'approved'
-- (who and when); rejecting keeps the account blocked and deletes nothing.
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
-- The member reference cascades (deleting the account takes the row); the
-- deciding admin's reference is cleared if that admin's account goes.
CREATE TABLE IF NOT EXISTS user_approvals (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at INTEGER NOT NULL,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at INTEGER
);
-- The staff queue: oldest pending first.
CREATE INDEX IF NOT EXISTS idx_user_approvals_status ON user_approvals (status, created_at);
-- The FK child-side index for the deciding admin's cascade.
CREATE INDEX IF NOT EXISTS idx_user_approvals_decided_by ON user_approvals (decided_by);
