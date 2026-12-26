-- 0110_bookmark_reminders.sql: "remind me about this" on a saved post
-- (Discourse-parity A29, the "bookmark-reminders" module, off by default;
-- api/bookmark-reminders.ts). One reminder per member per saved post. The
-- every-minute cron sends a notification when remind_at passes, then drops
-- the row; a reminder whose bookmark is gone is dropped without a ping.
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
-- Both references cascade: deleting the post or the account takes the row.
CREATE TABLE IF NOT EXISTS bookmark_reminders (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  remind_at INTEGER NOT NULL,
  set_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, post_id)
);
-- The cron reads only due rows, oldest first (no table scan per minute).
CREATE INDEX IF NOT EXISTS idx_bookmark_reminders_due ON bookmark_reminders (remind_at);
-- The FK child-side index for the post cascade (the PK covers user_id).
CREATE INDEX IF NOT EXISTS idx_bookmark_reminders_post ON bookmark_reminders (post_id);
