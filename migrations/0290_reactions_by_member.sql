-- 0290: finding what one member reacted to.
--
-- reactions had no index on who reacted, so the year in review, a profile's
-- summary, a member's export and deleting an account read every reaction on
-- the forum (150,000 rows a time on one with 100,000 posts). This adds one
-- index and changes no data. It costs one more written row per reaction.
CREATE INDEX IF NOT EXISTS idx_reactions_member ON reactions(user_id, created_at);
