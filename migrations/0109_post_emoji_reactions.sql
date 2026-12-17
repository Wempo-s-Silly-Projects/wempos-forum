-- 0109_post_emoji_reactions.sql: emoji reactions on posts and replies
-- (Discourse-parity C5, the "discourse-reactions" module, off by default;
-- api/post-emoji-reactions.ts). One emoji per member per post, picked from
-- the admin's reaction set (site setting discourse_reactions_enabled_reactions).
-- The like/dislike table (reactions) is untouched: the like stays the
-- one-click main reaction.
--
-- Additive only: one new table, nothing dropped, nothing rewritten.
-- emoji holds the Unicode emoji itself (1-32 bytes). An emoji later removed
-- from the set keeps its rows (shown, but frozen), so nothing is lost.
-- Both references cascade: deleting the post or the account takes the row.
CREATE TABLE IF NOT EXISTS post_emoji_reactions (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL CHECK (length(CAST(emoji AS BLOB)) BETWEEN 1 AND 32),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
-- The FK child-side index for the account cascade (the PK covers post_id).
CREATE INDEX IF NOT EXISTS idx_post_emoji_reactions_user ON post_emoji_reactions (user_id);
