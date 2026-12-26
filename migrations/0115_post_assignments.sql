-- 0115_post_assignments.sql: admins hand a post to another admin
-- (Discourse-parity C2, the "discourse-assign" module, off by default;
-- api/post-assign.ts). One open assignment per post; it goes away with the
-- post or the assignee's account. post_assignment_events is the audit trail
-- of every assign and unassign (who did it, for whom, when).
CREATE TABLE IF NOT EXISTS post_assignments (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  assignee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  assigned_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_post_assignments_assignee ON post_assignments (assignee_id, assigned_at);
CREATE INDEX IF NOT EXISTS idx_post_assignments_assigned_by ON post_assignments (assigned_by);
CREATE TABLE IF NOT EXISTS post_assignment_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN ('assign', 'unassign')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_post_assignment_events_post ON post_assignment_events (post_id, created_at);
CREATE INDEX IF NOT EXISTS idx_post_assignment_events_actor ON post_assignment_events (actor_id);
CREATE INDEX IF NOT EXISTS idx_post_assignment_events_assignee ON post_assignment_events (assignee_id);
