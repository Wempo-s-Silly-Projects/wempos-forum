-- 0119_board_watches.sql: watch or mute whole boards (Discourse-parity A18,
-- the "category-notification-levels" module, off by default;
-- api/board-watch.ts). One row per member per board they changed from
-- normal: 'watch' (every new post and reply), 'first' (new posts only) or
-- 'mute' (no board-level pings from it). Rows go with the account.
CREATE TABLE IF NOT EXISTS board_watches (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  board TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('watch', 'first', 'mute')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, board)
);
CREATE INDEX IF NOT EXISTS idx_board_watches_board ON board_watches (board, level);
