-- 0111_post_votes.sql: up/down votes on help-board posts and their answers
-- (Discourse-parity C3, the "discourse-post-voting" module, off by default;
-- api/post-votes.ts). One vote per member per post: direction 1 (up) or -1
-- (down). A score is the sum over voters who aren't banned. Who voted is
-- never sent anywhere; only scores and the viewer's own vote leave the server.
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
-- Both references cascade: deleting the post or the account takes the row.
CREATE TABLE IF NOT EXISTS post_votes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  direction INTEGER NOT NULL CHECK (direction IN (-1, 1)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
-- The FK child-side index for the account cascade (the PK covers post_id).
CREATE INDEX IF NOT EXISTS idx_post_votes_user ON post_votes (user_id);
