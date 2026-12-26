-- 0113_post_approvals.sql: admins approve a new member's first posts
-- (Discourse-parity F1, the "approve-post-count" module, off by default;
-- api/post-approvals.ts). While the module is on, a member with fewer than
-- approve_post_count public posts has each new post or reply written as
-- 'hidden' with a 'pending' row here, in the same D1 batch. Approving makes
-- the post public; rejecting keeps it hidden and deletes nothing.
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
-- The post reference cascades (deleting the post takes the row); the
-- deciding admin's reference is cleared if that admin's account goes.
CREATE TABLE IF NOT EXISTS post_approvals (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at INTEGER NOT NULL,
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at INTEGER
);
-- The staff queue: oldest pending first.
CREATE INDEX IF NOT EXISTS idx_post_approvals_status ON post_approvals (status, created_at);
-- The FK child-side index for the deciding admin's cascade.
CREATE INDEX IF NOT EXISTS idx_post_approvals_decided_by ON post_approvals (decided_by);
