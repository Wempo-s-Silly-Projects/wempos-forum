-- 0102_post_translations.sql (owner ask 2026-12-15): auto-translated posts.
-- CREATE-only — no existing table is altered.
--
-- A cache of machine translations of post bodies (api/post-translations.mjs),
-- one row per (post, source language, target language). body_hash is the
-- SHA-256 of the body the row was made from: an edited post no longer
-- matches and is translated afresh. The rows are only served through
-- GET /api/posts/:id/translation under canViewPost, so a hidden, banned-author
-- or block-paired post never serves one. No reader identity is stored.
-- D1 enforces foreign keys, so deleting the post takes its rows with it.
CREATE TABLE IF NOT EXISTS post_translations (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  source_lang TEXT NOT NULL CHECK (length(source_lang) BETWEEN 2 AND 3),
  target_lang TEXT NOT NULL CHECK (length(target_lang) BETWEEN 2 AND 3),
  body_hash TEXT NOT NULL CHECK (length(body_hash) = 64),
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, source_lang, target_lang)
);

-- The daily cap sums today's rows by created_at.
CREATE INDEX IF NOT EXISTS idx_post_translations_created_at ON post_translations(created_at);
