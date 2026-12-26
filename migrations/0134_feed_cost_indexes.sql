-- 0134: indexes for the two-phase feed reads (free-plan cost work, 2026-12-26).
-- Pure additions: no table or row changes, safe to apply before or after the
-- code that uses them.
--
-- Each one starts with the feed's own equality terms (parent_id IS NULL,
-- visibility = 'public'), so SQLite's planner picks it without hints or
-- statistics, then carries the feed's sort order, so a page stops after the
-- rows it shows instead of sorting every root ever posted.
--
-- Recent activity (home) and its page cursor.
CREATE INDEX IF NOT EXISTS idx_posts_root_activity
  ON posts(parent_id, visibility, last_activity_at DESC, id DESC);
-- A board's activity feed, and the board-scoped Newest/Suggestions filters.
CREATE INDEX IF NOT EXISTS idx_posts_root_board_activity
  ON posts(parent_id, visibility, board, last_activity_at DESC, id DESC);
-- The pinned section: only roots with a pin.
CREATE INDEX IF NOT EXISTS idx_posts_root_pinned
  ON posts(parent_id, visibility, pinned_at);
-- Newest sort (created_at, id).
CREATE INDEX IF NOT EXISTS idx_posts_root_created
  ON posts(parent_id, visibility, created_at DESC, id DESC);
-- A thread's newest replies (feed cards show the latest 3 per root).
CREATE INDEX IF NOT EXISTS idx_posts_parent_created
  ON posts(parent_id, created_at DESC, id DESC);
